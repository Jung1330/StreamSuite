using System.Management;
using Microsoft.Win32;
using StreamGuard.Core.Models;

namespace StreamGuard.Core.Scanners;

public sealed class SystemIntegrityScanner : IPersistenceScanner
{
    public string DisplayName => "Sistem Bütünlüğü (Hosts, Defender, Profiller, Gevşek Scriptler)";
    public PersistenceCategory Category => PersistenceCategory.SystemIntegrity;

    private static readonly HashSet<string> LooseScriptExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".bat", ".cmd", ".vbs", ".vbe", ".ps1", ".hta", ".wsf", ".jse"
    };

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();

            // 1. Hosts file active entries
            ScanHostsFile(output);

            // 2. Windows Defender Exclusions & Real-time protection status
            ScanDefenderStatus(output);

            // 3. PowerShell Profile persistence
            ScanPowerShellProfiles(output);

            // 4. Loose scripts / executables sitting directly in Temp, AppData, LocalAppData, C:\Users\Public
            ScanSuspiciousLooseFiles(output, ct);

            return output;
        }, ct);
    }

    private static void ScanHostsFile(ScannerOutput output)
    {
        var hostsPath = Path.Combine(Environment.SystemDirectory, @"drivers\etc\hosts");
        if (!File.Exists(hostsPath)) return;

        try
        {
            int lineNo = 0;
            foreach (var rawLine in File.ReadLines(hostsPath))
            {
                lineNo++;
                var trimmed = rawLine.Trim();
                if (string.IsNullOrEmpty(trimmed) || trimmed.StartsWith('#')) continue;

                // Strip inline comment
                var hashIdx = trimmed.IndexOf('#');
                var effective = hashIdx >= 0 ? trimmed[..hashIdx].Trim() : trimmed;
                if (string.IsNullOrEmpty(effective)) continue;

                // Ignore standard localhost mappings
                if (effective.EndsWith("localhost", StringComparison.OrdinalIgnoreCase)) continue;

                output.Items.Add(new PersistenceItem
                {
                    Id = $"HOSTS|L{lineNo}|{effective}",
                    Category = PersistenceCategory.SystemIntegrity,
                    SubCategory = "Hosts Yönlendirmesi",
                    Name = $"hosts (Satır {lineNo})",
                    Location = hostsPath,
                    Command = effective,
                    TargetPath = hostsPath,
                    CanQuarantine = false,
                    RequiresAdminToClean = true,
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["HostsLine"] = effective
                    }
                });
            }
        }
        catch (Exception ex)
        {
            output.Warnings.Add($"Hosts dosyası okunamadı: {ex.Message}");
        }
    }

    private static void ScanDefenderStatus(ScannerOutput output)
    {
        // Check Defender exclusions via Registry (accessible when elevated) or WMI MSFT_MpPreference
        try
        {
            var scope = new ManagementScope(@"\\.\root\Microsoft\Windows\Defender");
            scope.Connect();
            using var searcher = new ManagementObjectSearcher(scope, new ObjectQuery("SELECT DisableRealtimeMonitoring, ExclusionPath, ExclusionProcess, ExclusionExtension FROM MSFT_MpPreference"));
            using var results = searcher.Get();

            foreach (ManagementObject obj in results)
            {
                using (obj)
                {
                    bool rtDisabled = obj["DisableRealtimeMonitoring"] is bool b && b;
                    if (rtDisabled)
                    {
                        output.Items.Add(new PersistenceItem
                        {
                            Id = "DEFENDER|RealtimeDisabled",
                            Category = PersistenceCategory.SystemIntegrity,
                            SubCategory = "Windows Defender",
                            Name = "Gerçek Zamanlı Koruma KAPALI",
                            Location = @"root\Microsoft\Windows\Defender:MSFT_MpPreference",
                            Command = "DisableRealtimeMonitoring = True",
                            CanQuarantine = false,
                            RequiresAdminToClean = true,
                            Metadata = new Dictionary<string, string> { ["DefenderAlert"] = "RealtimeDisabled" }
                        });
                    }

                    AddExclusions(obj["ExclusionPath"] as string[], "Defender Klasör Dışlaması", "ExclusionPath", output);
                    AddExclusions(obj["ExclusionProcess"] as string[], "Defender Süreç Dışlaması", "ExclusionProcess", output);
                    AddExclusions(obj["ExclusionExtension"] as string[], "Defender Uzantı Dışlaması", "ExclusionExtension", output);
                }
            }
        }
        catch
        {
            // Non-elevated token cannot view Defender exclusions — check registry fallback silently
            try
            {
                using var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows Defender\Exclusions\Paths", false);
                if (key is not null)
                {
                    AddExclusions(key.GetValueNames(), "Defender Klasör Dışlaması", "ExclusionPath", output);
                }
            }
            catch
            {
                output.Warnings.Add("Windows Defender dışlamaları için Yönetici yetkisi gerekiyor (tarama standart yetkide çalıştı).");
            }
        }
    }

    private static void AddExclusions(string[]? values, string subCategory, string kind, ScannerOutput output)
    {
        if (values is null) return;
        foreach (var v in values)
        {
            if (string.IsNullOrWhiteSpace(v)) continue;
            if (v.Contains("Must be an administrator", StringComparison.OrdinalIgnoreCase)) continue;

            output.Items.Add(new PersistenceItem
            {
                Id = $"DEFENDER|{kind}|{v}",
                Category = PersistenceCategory.SystemIntegrity,
                SubCategory = subCategory,
                Name = v,
                Location = @"HKLM\SOFTWARE\Microsoft\Windows Defender\Exclusions",
                Command = $"{kind} = {v}",
                CanQuarantine = false,
                RequiresAdminToClean = true,
                Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    ["DefenderAlert"] = kind,
                    ["ExclusionValue"] = v
                }
            });
        }
    }

    private static void ScanPowerShellProfiles(ScannerOutput output)
    {
        var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        var winPs = Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0");
        var profilePaths = new[]
        {
            Path.Combine(winPs, "profile.ps1"),
            Path.Combine(winPs, "Microsoft.PowerShell_profile.ps1"),
            Path.Combine(docs, @"WindowsPowerShell\profile.ps1"),
            Path.Combine(docs, @"WindowsPowerShell\Microsoft.PowerShell_profile.ps1"),
            Path.Combine(docs, @"PowerShell\profile.ps1"),
            Path.Combine(docs, @"PowerShell\Microsoft.PowerShell_profile.ps1")
        };

        foreach (var path in profilePaths)
        {
            if (!File.Exists(path)) continue;
            try
            {
                var fi = new FileInfo(path);
                var preview = File.ReadAllText(path).Trim();
                if (preview.Length > 250) preview = preview[..250] + "...";

                output.Items.Add(new PersistenceItem
                {
                    Id = $"PSPROF|{path}",
                    Category = PersistenceCategory.SystemIntegrity,
                    SubCategory = "PowerShell Profil Scripti",
                    Name = Path.GetFileName(path),
                    Location = Path.GetDirectoryName(path) ?? path,
                    Command = preview,
                    TargetPath = path,
                    CreatedUtc = fi.CreationTimeUtc,
                    ModifiedUtc = fi.LastWriteTimeUtc,
                    CanQuarantine = true,
                    RequiresAdminToClean = path.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.Windows), StringComparison.OrdinalIgnoreCase),
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["FilePath"] = path
                    }
                });
            }
            catch { /* ignore */ }
        }
    }

    private static void ScanSuspiciousLooseFiles(ScannerOutput output, CancellationToken ct)
    {
        var scanRoots = new (string Path, string Label, bool NeedsAdmin)[]
        {
            (Path.GetTempPath(), "%Temp% Gevşek Dosya", false),
            (Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "%AppData% Kök Dosya", false),
            (Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "%LocalAppData% Kök Dosya", false),
            (@"C:\Users\Public", @"C:\Users\Public Dosya", false),
            (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Temp"), @"Windows\Temp Dosya", true)
        };

        foreach (var (root, label, needsAdmin) in scanRoots)
        {
            ct.ThrowIfCancellationRequested();
            if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root)) continue;

            try
            {
                foreach (var file in Directory.EnumerateFiles(root, "*", SearchOption.TopDirectoryOnly))
                {
                    ct.ThrowIfCancellationRequested();
                    var ext = Path.GetExtension(file);
                    bool isScript = LooseScriptExts.Contains(ext);
                    bool isExe = ext.Equals(".exe", StringComparison.OrdinalIgnoreCase) || ext.Equals(".scr", StringComparison.OrdinalIgnoreCase);

                    if (!isScript && !isExe) continue;

                    var fi = new FileInfo(file);
                    string preview = isScript ? ReadHead(file) : file;

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"FILE|{file}",
                        Category = PersistenceCategory.SystemIntegrity,
                        SubCategory = label,
                        Name = fi.Name,
                        Location = root,
                        Command = preview,
                        TargetPath = file,
                        CreatedUtc = fi.CreationTimeUtc,
                        ModifiedUtc = fi.LastWriteTimeUtc,
                        CanQuarantine = true,
                        RequiresAdminToClean = needsAdmin,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["FilePath"] = file,
                            ["LooseSuspiciousFile"] = "True"
                        }
                    });
                }
            }
            catch { /* ignore inaccessible dir */ }
        }
    }

    private static string ReadHead(string file)
    {
        try
        {
            var text = File.ReadAllText(file).Replace("\r", " ").Replace("\n", " ").Trim();
            return text.Length > 200 ? text[..200] + "..." : text;
        }
        catch
        {
            return file;
        }
    }
}
