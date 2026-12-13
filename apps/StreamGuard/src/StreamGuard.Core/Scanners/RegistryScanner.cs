using Microsoft.Win32;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Scanners;

public sealed class RegistryScanner : IPersistenceScanner
{
    public string DisplayName => "Kayıt Defteri Kalıcılık Tarayıcısı";
    public PersistenceCategory Category => PersistenceCategory.Registry;

    private sealed record RunKeySpec(RegistryHive Hive, RegistryView View, string SubKey, string SubCategory, bool RequiresAdmin);

    private static readonly RunKeySpec[] RunKeys =
    [
        new(RegistryHive.CurrentUser, RegistryView.Default, @"Software\Microsoft\Windows\CurrentVersion\Run", "HKCU Run", false),
        new(RegistryHive.CurrentUser, RegistryView.Default, @"Software\Microsoft\Windows\CurrentVersion\RunOnce", "HKCU RunOnce", false),
        new(RegistryHive.CurrentUser, RegistryView.Default, @"Software\Microsoft\Windows\CurrentVersion\Run\AutorunsDisabled", "HKCU Run (Devre Dışı)", false),
        new(RegistryHive.CurrentUser, RegistryView.Default, @"Software\Microsoft\Windows\CurrentVersion\RunOnce\AutorunsDisabled", "HKCU RunOnce (Devre Dışı)", false),
        new(RegistryHive.CurrentUser, RegistryView.Default, @"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer\Run", "HKCU Policies Run", false),

        new(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "HKLM Run", true),
        new(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce", "HKLM RunOnce", true),
        new(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run\AutorunsDisabled", "HKLM Run (Devre Dışı)", true),
        new(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\Explorer\Run", "HKLM Policies Run", true),
        new(RegistryHive.LocalMachine, RegistryView.Registry32, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "HKLM WOW6432 Run", true),
        new(RegistryHive.LocalMachine, RegistryView.Registry32, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce", "HKLM WOW6432 RunOnce", true),
    ];

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();

            // 1. Standard Run / RunOnce / Policies / AutorunsDisabled keys
            foreach (var spec in RunKeys)
            {
                ct.ThrowIfCancellationRequested();
                ScanAllValuesInKey(spec, output);
            }

            // 2. Winlogon Shell / Userinit (HKLM & HKCU)
            ScanWinlogon(RegistryHive.LocalMachine, true, output);
            ScanWinlogon(RegistryHive.CurrentUser, false, output);

            // 3. Command Processor AutoRun (HKCU & HKLM)
            ScanSpecificValue(RegistryHive.CurrentUser, RegistryView.Default, @"Software\Microsoft\Command Processor", "AutoRun", "HKCU CMD AutoRun", false, output);
            ScanSpecificValue(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Command Processor", "AutoRun", "HKLM CMD AutoRun", true, output);

            // 4. AppInit_DLLs
            ScanSpecificValue(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Windows", "AppInit_DLLs", "AppInit_DLLs (x64)", true, output);
            ScanSpecificValue(RegistryHive.LocalMachine, RegistryView.Registry32, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Windows", "AppInit_DLLs", "AppInit_DLLs (x86)", true, output);

            // 5. Logon Script (HKCU\Environment\UserInitMprLogonScript)
            ScanSpecificValue(RegistryHive.CurrentUser, RegistryView.Default, @"Environment", "UserInitMprLogonScript", "HKCU Logon Script", false, output);

            // 6. Image File Execution Options (IFEO Debugger hijacks)
            ScanIfeoDebuggers(output, ct);

            // 7. Proxy / AutoConfigURL hijacks
            ScanProxySettings(output);

            return output;
        }, ct);
    }

    private static void ScanAllValuesInKey(RunKeySpec spec, ScannerOutput output)
    {
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(spec.Hive, spec.View);
            using var key = baseKey.OpenSubKey(spec.SubKey, false);
            if (key is null) return;

            var hivePrefix = spec.Hive == RegistryHive.CurrentUser ? "HKCU" : "HKLM";
            var viewTag = spec.View == RegistryView.Registry32 ? @"\WOW6432Node" : "";
            var displayLoc = $"{hivePrefix}\\{spec.SubKey}";
            if (spec.View == RegistryView.Registry32 && !spec.SubKey.Contains("WOW6432Node", StringComparison.OrdinalIgnoreCase))
            {
                displayLoc = $"{hivePrefix}\\SOFTWARE{viewTag}{spec.SubKey["SOFTWARE".Length..]}";
            }

            foreach (var valName in key.GetValueNames())
            {
                var raw = key.GetValue(valName, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
                if (raw is null) continue;
                var valStr = FormatRegValue(raw);
                if (string.IsNullOrWhiteSpace(valStr)) continue;

                var kind = key.GetValueKind(valName);
                var (target, args) = PrivilegeHelper.ParseCommandLine(valStr);
                var effectiveName = string.IsNullOrEmpty(valName) ? "(Default)" : valName;

                var item = new PersistenceItem
                {
                    Id = $"REG|{displayLoc}|{effectiveName}",
                    Category = PersistenceCategory.Registry,
                    SubCategory = spec.SubCategory,
                    Name = effectiveName,
                    Location = displayLoc,
                    Command = valStr,
                    TargetPath = target,
                    Arguments = args,
                    CanQuarantine = true,
                    RequiresAdminToClean = spec.RequiresAdmin,
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["RegistryHive"] = hivePrefix,
                        ["RegistryView"] = spec.View.ToString(),
                        ["RegistrySubKey"] = spec.SubKey,
                        ["RegistryValueName"] = valName,
                        ["RegistryValueKind"] = kind.ToString(),
                        ["RegistryRawValue"] = valStr
                    }
                };
                output.Items.Add(item);
            }
        }
        catch (Exception ex)
        {
            output.Warnings.Add($"Registry okuma hatası ({spec.SubKey}): {ex.Message}");
        }
    }

    private static void ScanWinlogon(RegistryHive hive, bool requiresAdmin, ScannerOutput output)
    {
        const string subKey = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon";
        var hivePrefix = hive == RegistryHive.CurrentUser ? "HKCU" : "HKLM";
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, hive == RegistryHive.LocalMachine ? RegistryView.Registry64 : RegistryView.Default);
            using var key = baseKey.OpenSubKey(subKey, false);
            if (key is null) return;

            foreach (var name in new[] { "Shell", "Userinit", "Taskman" })
            {
                var val = key.GetValue(name)?.ToString();
                if (string.IsNullOrWhiteSpace(val)) continue;

                var (target, args) = PrivilegeHelper.ParseCommandLine(val.TrimEnd(','));
                var isDefaultShell = hive == RegistryHive.LocalMachine && name == "Shell" && val.Trim().Equals("explorer.exe", StringComparison.OrdinalIgnoreCase);
                var isDefaultUserinit = hive == RegistryHive.LocalMachine && name == "Userinit" &&
                    (val.Trim().Equals(@"C:\Windows\system32\userinit.exe,", StringComparison.OrdinalIgnoreCase) ||
                     val.Trim().Equals(@"C:\Windows\system32\userinit.exe", StringComparison.OrdinalIgnoreCase));

                var item = new PersistenceItem
                {
                    Id = $"REG|{hivePrefix}\\{subKey}|{name}",
                    Category = PersistenceCategory.Registry,
                    SubCategory = $"{hivePrefix} Winlogon",
                    Name = name,
                    Location = $"{hivePrefix}\\{subKey}",
                    Command = val,
                    TargetPath = target,
                    Arguments = args,
                    CanQuarantine = !(isDefaultShell || isDefaultUserinit),
                    RequiresAdminToClean = requiresAdmin,
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["RegistryHive"] = hivePrefix,
                        ["RegistryView"] = (hive == RegistryHive.LocalMachine ? RegistryView.Registry64 : RegistryView.Default).ToString(),
                        ["RegistrySubKey"] = subKey,
                        ["RegistryValueName"] = name,
                        ["RegistryValueKind"] = "String",
                        ["RegistryRawValue"] = val,
                        ["IsWinlogonDefault"] = (isDefaultShell || isDefaultUserinit).ToString()
                    }
                };
                output.Items.Add(item);
            }
        }
        catch (Exception ex)
        {
            output.Warnings.Add($"Winlogon okuma hatası ({hivePrefix}): {ex.Message}");
        }
    }

    private static void ScanSpecificValue(RegistryHive hive, RegistryView view, string subKey, string valName, string subCat, bool requiresAdmin, ScannerOutput output)
    {
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var key = baseKey.OpenSubKey(subKey, false);
            if (key is null) return;

            var raw = key.GetValue(valName, null, RegistryValueOptions.DoNotExpandEnvironmentNames);
            var valStr = FormatRegValue(raw);
            if (string.IsNullOrWhiteSpace(valStr)) return;

            var hivePrefix = hive == RegistryHive.CurrentUser ? "HKCU" : "HKLM";
            var (target, args) = PrivilegeHelper.ParseCommandLine(valStr);

            output.Items.Add(new PersistenceItem
            {
                Id = $"REG|{hivePrefix}\\{subKey}|{valName}",
                Category = PersistenceCategory.Registry,
                SubCategory = subCat,
                Name = valName,
                Location = $"{hivePrefix}\\{subKey}",
                Command = valStr,
                TargetPath = target,
                Arguments = args,
                CanQuarantine = true,
                RequiresAdminToClean = requiresAdmin,
                Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {
                    ["RegistryHive"] = hivePrefix,
                    ["RegistryView"] = view.ToString(),
                    ["RegistrySubKey"] = subKey,
                    ["RegistryValueName"] = valName,
                    ["RegistryValueKind"] = key.GetValueKind(valName).ToString(),
                    ["RegistryRawValue"] = valStr
                }
            });
        }
        catch (Exception ex)
        {
            output.Warnings.Add($"Registry kontrol hatası ({subKey}\\{valName}): {ex.Message}");
        }
    }

    private static void ScanIfeoDebuggers(ScannerOutput output, CancellationToken ct)
    {
        const string ifeoRoot = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options";
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
            using var key = baseKey.OpenSubKey(ifeoRoot, false);
            if (key is null) return;

            foreach (var sub in key.GetSubKeyNames())
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    using var appKey = key.OpenSubKey(sub, false);
                    var dbg = appKey?.GetValue("Debugger")?.ToString();
                    if (string.IsNullOrWhiteSpace(dbg)) continue;

                    var (target, args) = PrivilegeHelper.ParseCommandLine(dbg);
                    var fullSubKey = $"{ifeoRoot}\\{sub}";

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"REG|HKLM\\{fullSubKey}|Debugger",
                        Category = PersistenceCategory.Registry,
                        SubCategory = "IFEO Debugger",
                        Name = $"{sub} → Debugger",
                        Location = $"HKLM\\{fullSubKey}",
                        Command = dbg,
                        TargetPath = target,
                        Arguments = args,
                        CanQuarantine = true,
                        RequiresAdminToClean = true,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["RegistryHive"] = "HKLM",
                            ["RegistryView"] = RegistryView.Registry64.ToString(),
                            ["RegistrySubKey"] = fullSubKey,
                            ["RegistryValueName"] = "Debugger",
                            ["RegistryValueKind"] = "String",
                            ["RegistryRawValue"] = dbg,
                            ["IfeoTargetApp"] = sub
                        }
                    });
                }
                catch { /* skip inaccessible subkey */ }
            }
        }
        catch (Exception ex)
        {
            output.Warnings.Add($"IFEO okuma hatası: {ex.Message}");
        }
    }

    private static void ScanProxySettings(ScannerOutput output)
    {
        const string inetSubKey = @"Software\Microsoft\Windows\CurrentVersion\Internet Settings";
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(inetSubKey, false);
            if (key is null) return;

            var proxyEnable = Convert.ToInt32(key.GetValue("ProxyEnable", 0));
            var proxyServer = key.GetValue("ProxyServer")?.ToString();
            var autoConfig = key.GetValue("AutoConfigURL")?.ToString();

            if (proxyEnable == 1 && !string.IsNullOrWhiteSpace(proxyServer))
            {
                output.Items.Add(new PersistenceItem
                {
                    Id = $"REG|HKCU\\{inetSubKey}|ProxyServer",
                    Category = PersistenceCategory.Registry,
                    SubCategory = "Proxy Yönlendirmesi",
                    Name = "ProxyServer (Aktif)",
                    Location = $"HKCU\\{inetSubKey}",
                    Command = proxyServer,
                    CanQuarantine = true,
                    RequiresAdminToClean = false,
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["RegistryHive"] = "HKCU",
                        ["RegistryView"] = RegistryView.Default.ToString(),
                        ["RegistrySubKey"] = inetSubKey,
                        ["RegistryValueName"] = "ProxyEnable",
                        ["RegistryValueKind"] = "DWord",
                        ["RegistryRawValue"] = "1",
                        ["ProxyAction"] = "DisableProxy"
                    }
                });
            }

            if (!string.IsNullOrWhiteSpace(autoConfig))
            {
                output.Items.Add(new PersistenceItem
                {
                    Id = $"REG|HKCU\\{inetSubKey}|AutoConfigURL",
                    Category = PersistenceCategory.Registry,
                    SubCategory = "Proxy PAC URL",
                    Name = "AutoConfigURL",
                    Location = $"HKCU\\{inetSubKey}",
                    Command = autoConfig,
                    CanQuarantine = true,
                    RequiresAdminToClean = false,
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["RegistryHive"] = "HKCU",
                        ["RegistryView"] = RegistryView.Default.ToString(),
                        ["RegistrySubKey"] = inetSubKey,
                        ["RegistryValueName"] = "AutoConfigURL",
                        ["RegistryValueKind"] = "String",
                        ["RegistryRawValue"] = autoConfig
                    }
                });
            }
        }
        catch { /* ignore */ }
    }

    private static string FormatRegValue(object? raw) => raw switch
    {
        null => string.Empty,
        string s => s.Trim(),
        string[] arr => string.Join("; ", arr.Where(x => !string.IsNullOrWhiteSpace(x))),
        _ => raw.ToString()?.Trim() ?? string.Empty
    };
}
