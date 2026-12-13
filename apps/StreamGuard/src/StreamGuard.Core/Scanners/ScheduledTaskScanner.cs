using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Scanners;

public sealed partial class ScheduledTaskScanner : IPersistenceScanner
{
    public string DisplayName => "Görev Zamanlayıcı (XML Derin Analiz)";
    public PersistenceCategory Category => PersistenceCategory.ScheduledTask;
    public bool IncludeAllMicrosoftTasks { get; set; }

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();
            object? serviceObj = null;

            try
            {
                var progType = Type.GetTypeFromProgID("Schedule.Service");
                if (progType is null)
                {
                    output.Warnings.Add("Task Scheduler COM (Schedule.Service) bulunamadı.");
                    return output;
                }

                serviceObj = Activator.CreateInstance(progType);
                if (serviceObj is null) return output;

                dynamic service = serviceObj;
                service.Connect();
                dynamic rootFolder = service.GetFolder(@"\");
                WalkFolder(rootFolder, output, ct);
            }
            catch (Exception ex)
            {
                output.Warnings.Add($"Görev Zamanlayıcı tarama hatası: {ex.Message}");
            }
            finally
            {
                if (serviceObj is not null && Marshal.IsComObject(serviceObj))
                    Marshal.FinalReleaseComObject(serviceObj);
            }

            return output;
        }, ct);
    }

    private void WalkFolder(dynamic folder, ScannerOutput output, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();

        try
        {
            dynamic tasks = folder.GetTasks(1); // TASK_ENUM_HIDDEN = 1
            int count = tasks.Count;
            for (int i = 1; i <= count; i++)
            {
                ct.ThrowIfCancellationRequested();
                dynamic? task = null;
                try
                {
                    task = tasks.Item(i);
                    InspectTask(task, output);
                }
                catch { /* skip inaccessible task */ }
                finally
                {
                    if (task is not null && Marshal.IsComObject(task))
                        Marshal.ReleaseComObject(task);
                }
            }
            if (Marshal.IsComObject(tasks)) Marshal.ReleaseComObject(tasks);
        }
        catch { /* folder tasks inaccessible */ }

        try
        {
            dynamic subFolders = folder.GetFolders(0);
            int fCount = subFolders.Count;
            for (int i = 1; i <= fCount; i++)
            {
                ct.ThrowIfCancellationRequested();
                dynamic? sub = null;
                try
                {
                    sub = subFolders.Item(i);
                    WalkFolder(sub, output, ct);
                }
                catch { /* skip inaccessible subfolder */ }
                finally
                {
                    if (sub is not null && Marshal.IsComObject(sub))
                        Marshal.ReleaseComObject(sub);
                }
            }
            if (Marshal.IsComObject(subFolders)) Marshal.ReleaseComObject(subFolders);
        }
        catch { /* subfolders inaccessible */ }
    }

    private void InspectTask(dynamic task, ScannerOutput output)
    {
        string fullPath = task.Path;
        string name = task.Name;
        bool enabled = task.Enabled;
        int state = task.State;
        string xml = task.Xml;

        if (string.IsNullOrWhiteSpace(xml)) return;

        var parsed = ParseTaskXml(fullPath, name, enabled, state, xml);
        if (parsed is null) return;

        bool isMicrosoftInbox = fullPath.StartsWith(@"\Microsoft\Windows\", StringComparison.OrdinalIgnoreCase);
        bool hasInterestingAction = SuspiciousTaskActionRegex().IsMatch(parsed.Command);

        if (isMicrosoftInbox && !IncludeAllMicrosoftTasks && !hasInterestingAction)
            return;

        output.Items.Add(parsed);
    }

    /// <summary>
    /// Publicly callable XML parser so unit/regression tests can evaluate synthetic malicious task XMLs directly.
    /// </summary>
    public static PersistenceItem? ParseTaskXml(
        string fullPath,
        string name,
        bool enabled,
        int state,
        string xml,
        DateTime? fileCreatedUtcOverride = null,
        DateTime? fileModifiedUtcOverride = null)
    {
        XDocument doc;
        try
        {
            doc = XDocument.Parse(xml);
        }
        catch
        {
            return null;
        }

        XNamespace ns = doc.Root?.GetDefaultNamespace() ?? XNamespace.None;

        var execElements = doc.Descendants(ns + "Exec").ToList();
        if (execElements.Count == 0) return null; // COM-only tasks without executable

        var commands = new List<string>();
        string primaryTarget = string.Empty;
        string primaryArgs = string.Empty;

        foreach (var exec in execElements)
        {
            var cmd = exec.Element(ns + "Command")?.Value?.Trim() ?? string.Empty;
            var args = exec.Element(ns + "Arguments")?.Value?.Trim() ?? string.Empty;
            var combined = string.IsNullOrWhiteSpace(args) ? cmd : $"{cmd} {args}";
            if (!string.IsNullOrWhiteSpace(combined))
                commands.Add(combined);

            if (string.IsNullOrEmpty(primaryTarget) && !string.IsNullOrWhiteSpace(cmd))
            {
                primaryTarget = PrivilegeHelper.ResolveExecutablePath(cmd);
                primaryArgs = args;
            }
        }

        if (commands.Count == 0) return null;

        var regInfo = doc.Root?.Element(ns + "RegistrationInfo");
        var author = regInfo?.Element(ns + "Author")?.Value?.Trim() ?? string.Empty;
        var declaredDateRaw = regInfo?.Element(ns + "Date")?.Value?.Trim() ?? string.Empty;

        DateTime? declaredDateUtc = null;
        if (DateTime.TryParse(declaredDateRaw, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out var parsedDt))
            declaredDateUtc = parsedDt;

        // Parse triggers for delayed BootTrigger / LogonTrigger / future StartBoundary tricks
        var triggersElem = doc.Root?.Element(ns + "Triggers");
        var triggerTypes = new List<string>();
        var triggerDelays = new List<string>();
        var startBoundaries = new List<string>();
        bool hasBootOrLogon = false;

        if (triggersElem is not null)
        {
            foreach (var tr in triggersElem.Elements())
            {
                var trName = tr.Name.LocalName;
                triggerTypes.Add(trName);
                if (trName is "BootTrigger" or "LogonTrigger") hasBootOrLogon = true;

                var delay = tr.Element(ns + "Delay")?.Value?.Trim();
                if (!string.IsNullOrWhiteSpace(delay)) triggerDelays.Add(delay);

                var sb = tr.Element(ns + "StartBoundary")?.Value?.Trim();
                if (!string.IsNullOrWhiteSpace(sb)) startBoundaries.Add(sb);
            }
        }

        // Check actual NTFS file timestamps for C:\Windows\System32\Tasks<fullPath>
        DateTime? fileCreatedUtc = fileCreatedUtcOverride;
        DateTime? fileModifiedUtc = fileModifiedUtcOverride;
        var taskDiskPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            "System32", "Tasks", fullPath.TrimStart('\\'));

        if (fileCreatedUtc is null && File.Exists(taskDiskPath))
        {
            try
            {
                var fi = new FileInfo(taskDiskPath);
                fileCreatedUtc = fi.CreationTimeUtc;
                fileModifiedUtc = fi.LastWriteTimeUtc;
            }
            catch { /* non-elevated may not read protected inbox task file */ }
        }

        var folderPart = fullPath.Length > name.Length
            ? fullPath[..(fullPath.Length - name.Length)]
            : @"\";
        if (string.IsNullOrEmpty(folderPart)) folderPart = @"\";

        var stateText = state switch
        {
            1 => "Disabled",
            2 => "Queued",
            3 => "Ready",
            4 => "Running",
            _ => enabled ? "Enabled" : "Disabled"
        };

        var triggerSummary = triggerTypes.Count == 0
            ? "Tetikleyici yok"
            : string.Join(", ", triggerTypes) +
              (triggerDelays.Count > 0 ? $" (Delay: {string.Join(",", triggerDelays)})" : "") +
              (startBoundaries.Count > 0 ? $" [Start: {string.Join(",", startBoundaries)}]" : "");

        var item = new PersistenceItem
        {
            Id = $"TASK|{fullPath}",
            Category = PersistenceCategory.ScheduledTask,
            SubCategory = hasBootOrLogon ? "Açılış/Oturum Görevi" : "Zamanlanmış Görev",
            Name = name,
            Location = fullPath,
            Command = string.Join(" | ", commands),
            TargetPath = primaryTarget,
            Arguments = primaryArgs,
            CreatedUtc = fileCreatedUtc,
            ModifiedUtc = fileModifiedUtc,
            DeclaredDateUtc = declaredDateUtc,
            CanQuarantine = true,
            RequiresAdminToClean = true,
            Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["TaskFullPath"] = fullPath,
                ["TaskFolder"] = folderPart,
                ["TaskName"] = name,
                ["TaskAuthor"] = author,
                ["TaskState"] = stateText,
                ["TaskEnabled"] = enabled.ToString(),
                ["TaskTriggers"] = triggerSummary,
                ["TaskHasBootOrLogon"] = hasBootOrLogon.ToString(),
                ["TaskDelays"] = string.Join(",", triggerDelays),
                ["TaskStartBoundaries"] = string.Join(",", startBoundaries),
                ["TaskDiskPath"] = taskDiskPath,
                ["TaskXml"] = xml
            }
        };

        return item;
    }

    [GeneratedRegex(@"cmd(\.exe)?|powershell|pwsh|wscript|cscript|mshta|reg\s+add|http://|https://|www\.|\\AppData\\|\\Temp\\|\\ProgramData\\|certutil|bitsadmin|start\s+", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousTaskActionRegex();
}
