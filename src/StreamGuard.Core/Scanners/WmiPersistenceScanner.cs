using System.Management;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Scanners;

public sealed class WmiPersistenceScanner : IPersistenceScanner
{
    public string DisplayName => "WMI Kalıcılık Tarayıcısı (root\\subscription)";
    public PersistenceCategory Category => PersistenceCategory.WmiPersistence;

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();
            try
            {
                var scope = new ManagementScope(@"\\.\root\subscription");
                scope.Connect();

                // 1. CommandLineEventConsumer (High-value fileless persistence!)
                QueryClass(scope, "CommandLineEventConsumer", obj =>
                {
                    var name = obj["Name"]?.ToString() ?? "(unnamed)";
                    var exe = obj["ExecutablePath"]?.ToString() ?? string.Empty;
                    var cmdTemplate = obj["CommandLineTemplate"]?.ToString() ?? string.Empty;
                    var cmd = !string.IsNullOrWhiteSpace(cmdTemplate) ? cmdTemplate : exe;
                    var (target, args) = PrivilegeHelper.ParseCommandLine(cmd);

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"WMI|CommandLineEventConsumer|{name}",
                        Category = PersistenceCategory.WmiPersistence,
                        SubCategory = "WMI CommandLineConsumer",
                        Name = name,
                        Location = @"root\subscription:CommandLineEventConsumer",
                        Command = cmd,
                        TargetPath = target,
                        Arguments = args,
                        CanQuarantine = true,
                        RequiresAdminToClean = true,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["WmiClass"] = "CommandLineEventConsumer",
                            ["WmiName"] = name,
                            ["WmiExecutablePath"] = exe,
                            ["WmiCommandLineTemplate"] = cmdTemplate
                        }
                    });
                }, ct);

                // 2. ActiveScriptEventConsumer (VBScript/JScript WMI persistence!)
                QueryClass(scope, "ActiveScriptEventConsumer", obj =>
                {
                    var name = obj["Name"]?.ToString() ?? "(unnamed)";
                    var engine = obj["ScriptingEngine"]?.ToString() ?? string.Empty;
                    var scriptFile = obj["ScriptFileName"]?.ToString() ?? string.Empty;
                    var scriptText = obj["ScriptText"]?.ToString() ?? string.Empty;
                    var preview = !string.IsNullOrWhiteSpace(scriptFile)
                        ? scriptFile
                        : (scriptText.Length > 200 ? scriptText[..200] + "..." : scriptText);

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"WMI|ActiveScriptEventConsumer|{name}",
                        Category = PersistenceCategory.WmiPersistence,
                        SubCategory = "WMI ActiveScriptConsumer",
                        Name = name,
                        Location = @"root\subscription:ActiveScriptEventConsumer",
                        Command = $"[{engine}] {preview}",
                        TargetPath = scriptFile,
                        CanQuarantine = true,
                        RequiresAdminToClean = true,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["WmiClass"] = "ActiveScriptEventConsumer",
                            ["WmiName"] = name,
                            ["WmiScriptingEngine"] = engine,
                            ["WmiScriptFileName"] = scriptFile,
                            ["WmiScriptText"] = scriptText
                        }
                    });
                }, ct);

                // 3. __EventFilter (skip standard Windows SCM Event Log Filter unless queried)
                QueryClass(scope, "__EventFilter", obj =>
                {
                    var name = obj["Name"]?.ToString() ?? "(unnamed)";
                    var query = obj["Query"]?.ToString() ?? string.Empty;
                    var ns = obj["EventNamespace"]?.ToString() ?? string.Empty;
                    bool isScmBuiltin = name.Equals("SCM Event Log Filter", StringComparison.OrdinalIgnoreCase)
                        && query.Contains("MSFT_SCMEventLogEvent", StringComparison.OrdinalIgnoreCase);

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"WMI|__EventFilter|{name}",
                        Category = PersistenceCategory.WmiPersistence,
                        SubCategory = "WMI EventFilter",
                        Name = name,
                        Location = @"root\subscription:__EventFilter",
                        Command = $"[{ns}] {query}",
                        CanQuarantine = !isScmBuiltin,
                        RequiresAdminToClean = true,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["WmiClass"] = "__EventFilter",
                            ["WmiName"] = name,
                            ["WmiQuery"] = query,
                            ["WmiEventNamespace"] = ns,
                            ["IsBuiltinWmi"] = isScmBuiltin.ToString()
                        }
                    });
                }, ct);
            }
            catch (Exception ex)
            {
                output.Warnings.Add($"WMI tarama hatası: {ex.Message}");
            }
            return output;
        }, ct);
    }

    private static void QueryClass(ManagementScope scope, string className, Action<ManagementObject> onObject, CancellationToken ct)
    {
        try
        {
            using var searcher = new ManagementObjectSearcher(scope, new ObjectQuery($"SELECT * FROM {className}"));
            using var results = searcher.Get();
            foreach (ManagementObject obj in results)
            {
                ct.ThrowIfCancellationRequested();
                using (obj)
                {
                    onObject(obj);
                }
            }
        }
        catch { /* class absent or access denied */ }
    }
}
