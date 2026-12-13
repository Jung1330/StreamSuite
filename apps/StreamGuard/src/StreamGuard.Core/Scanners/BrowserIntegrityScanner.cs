using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Win32;
using StreamGuard.Core.Models;

namespace StreamGuard.Core.Scanners;

public sealed partial class BrowserIntegrityScanner : IPersistenceScanner
{
    public string DisplayName => "Tarayıcı Politikaları, Eklentiler & Başlangıç URL";
    public PersistenceCategory Category => PersistenceCategory.BrowserIntegrity;

    private static readonly (string Name, string PolicySubKey)[] PolicyTargets =
    [
        ("Google Chrome", @"SOFTWARE\Policies\Google\Chrome"),
        ("Microsoft Edge", @"SOFTWARE\Policies\Microsoft\Edge"),
        ("Vivaldi", @"SOFTWARE\Policies\Vivaldi"),
        ("Brave", @"SOFTWARE\Policies\BraveSoftware\Brave"),
        ("Mozilla Firefox", @"SOFTWARE\Policies\Mozilla\Firefox")
    ];

    private static readonly HashSet<string> HighRiskPolicyNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "ExtensionInstallForcelist",
        "ExtensionSettings",
        "HomepageLocation",
        "RestoreOnStartupURLs",
        "DefaultSearchProviderSearchURL",
        "ProxyServer",
        "ProxyPacUrl",
        "DeveloperToolsDisabled"
    };

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();

            // 1. Browser Registry Policies (HKLM & HKCU)
            foreach (var (browserName, subKey) in PolicyTargets)
            {
                ct.ThrowIfCancellationRequested();
                ScanPolicyKey(RegistryHive.LocalMachine, browserName, subKey, true, output);
                ScanPolicyKey(RegistryHive.CurrentUser, browserName, subKey, false, output);
            }

            // 2. Chromium Browsers: Startup URLs, Homepage & Sideloaded/External Extensions
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);

            var chromiumBrowsers = new (string Name, string UserDataDir)[]
            {
                ("Vivaldi", Path.Combine(localAppData, @"Vivaldi\User Data")),
                ("Microsoft Edge", Path.Combine(localAppData, @"Microsoft\Edge\User Data")),
                ("Google Chrome", Path.Combine(localAppData, @"Google\Chrome\User Data")),
                ("Brave", Path.Combine(localAppData, @"BraveSoftware\Brave-Browser\User Data")),
                ("Opera", Path.Combine(appData, @"Opera Software\Opera Stable"))
            };

            foreach (var (browserName, userDataDir) in chromiumBrowsers)
            {
                ct.ThrowIfCancellationRequested();
                if (!Directory.Exists(userDataDir)) continue;
                ScanChromiumBrowser(browserName, userDataDir, output);
            }

            // 3. Gecko Browsers (Firefox / Floorp)
            var geckoBrowsers = new (string Name, string ProfilesDir)[]
            {
                ("Firefox", Path.Combine(appData, @"Mozilla\Firefox\Profiles")),
                ("Floorp", Path.Combine(appData, @"Floorp\Profiles"))
            };

            foreach (var (browserName, profilesDir) in geckoBrowsers)
            {
                ct.ThrowIfCancellationRequested();
                if (!Directory.Exists(profilesDir)) continue;
                ScanGeckoBrowser(browserName, profilesDir, output);
            }

            return output;
        }, ct);
    }

    private static void ScanPolicyKey(RegistryHive hive, string browserName, string subKey, bool needsAdmin, ScannerOutput output)
    {
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, hive == RegistryHive.LocalMachine ? RegistryView.Registry64 : RegistryView.Default);
            using var key = baseKey.OpenSubKey(subKey, false);
            if (key is null) return;

            var hivePrefix = hive == RegistryHive.LocalMachine ? "HKLM" : "HKCU";

            // Check high-risk subkeys like ExtensionInstallForcelist or RestoreOnStartupURLs
            foreach (var childName in key.GetSubKeyNames())
            {
                if (!HighRiskPolicyNames.Contains(childName)) continue;
                using var child = key.OpenSubKey(childName, false);
                if (child is null) continue;

                foreach (var valName in child.GetValueNames())
                {
                    var val = child.GetValue(valName)?.ToString();
                    if (string.IsNullOrWhiteSpace(val)) continue;

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"BPOL|{hivePrefix}\\{subKey}\\{childName}|{valName}",
                        Category = PersistenceCategory.BrowserIntegrity,
                        SubCategory = $"{browserName} Politika ({childName})",
                        Name = $"{browserName}: {childName}[{valName}]",
                        Location = $"{hivePrefix}\\{subKey}\\{childName}",
                        Command = val,
                        CanQuarantine = true,
                        RequiresAdminToClean = needsAdmin,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["RegistryHive"] = hivePrefix,
                            ["RegistryView"] = (hive == RegistryHive.LocalMachine ? RegistryView.Registry64 : RegistryView.Default).ToString(),
                            ["RegistrySubKey"] = $"{subKey}\\{childName}",
                            ["RegistryValueName"] = valName,
                            ["RegistryValueKind"] = "String",
                            ["RegistryRawValue"] = val,
                            ["PolicyName"] = childName
                        }
                    });
                }
            }

            // Check direct policy values
            foreach (var valName in key.GetValueNames())
            {
                if (!HighRiskPolicyNames.Contains(valName)) continue;
                var val = key.GetValue(valName)?.ToString();
                if (string.IsNullOrWhiteSpace(val)) continue;

                output.Items.Add(new PersistenceItem
                {
                    Id = $"BPOL|{hivePrefix}\\{subKey}|{valName}",
                    Category = PersistenceCategory.BrowserIntegrity,
                    SubCategory = $"{browserName} Politika",
                    Name = $"{browserName}: {valName}",
                    Location = $"{hivePrefix}\\{subKey}",
                    Command = val,
                    CanQuarantine = true,
                    RequiresAdminToClean = needsAdmin,
                    Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                    {
                        ["RegistryHive"] = hivePrefix,
                        ["RegistryView"] = (hive == RegistryHive.LocalMachine ? RegistryView.Registry64 : RegistryView.Default).ToString(),
                        ["RegistrySubKey"] = subKey,
                        ["RegistryValueName"] = valName,
                        ["RegistryValueKind"] = key.GetValueKind(valName).ToString(),
                        ["RegistryRawValue"] = val,
                        ["PolicyName"] = valName
                    }
                });
            }
        }
        catch { /* ignore */ }
    }

    private static void ScanChromiumBrowser(string browserName, string userDataDir, ScannerOutput output)
    {
        var profileDirs = new List<string>();
        try
        {
            if (File.Exists(Path.Combine(userDataDir, "Preferences")))
                profileDirs.Add(userDataDir);

            foreach (var dir in Directory.GetDirectories(userDataDir))
            {
                var name = Path.GetFileName(dir);
                if (name.Equals("Default", StringComparison.OrdinalIgnoreCase) ||
                    name.StartsWith("Profile ", StringComparison.OrdinalIgnoreCase))
                {
                    profileDirs.Add(dir);
                }
            }
        }
        catch { return; }

        foreach (var profDir in profileDirs.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var profName = Path.GetFileName(profDir);

            // Check Preferences for Homepage & Startup URLs
            var prefsPath = Path.Combine(profDir, "Preferences");
            if (File.Exists(prefsPath))
            {
                try
                {
                    using var doc = JsonDocument.Parse(File.ReadAllText(prefsPath));
                    var root = doc.RootElement;

                    if (root.TryGetProperty("homepage", out var hpProp) && hpProp.ValueKind == JsonValueKind.String)
                    {
                        var hp = hpProp.GetString();
                        if (!string.IsNullOrWhiteSpace(hp))
                        {
                            output.Items.Add(new PersistenceItem
                            {
                                Id = $"BPREF|{browserName}|{profName}|Homepage",
                                Category = PersistenceCategory.BrowserIntegrity,
                                SubCategory = $"{browserName} Ana Sayfa",
                                Name = $"{browserName} ({profName}) Homepage",
                                Location = prefsPath,
                                Command = hp,
                                CanQuarantine = false
                            });
                        }
                    }

                    if (root.TryGetProperty("session", out var sess) &&
                        sess.TryGetProperty("startup_urls", out var urls) &&
                        urls.ValueKind == JsonValueKind.Array)
                    {
                        var urlList = urls.EnumerateArray()
                            .Where(u => u.ValueKind == JsonValueKind.String)
                            .Select(u => u.GetString())
                            .Where(s => !string.IsNullOrWhiteSpace(s))
                            .ToList();

                        if (urlList.Count > 0)
                        {
                            output.Items.Add(new PersistenceItem
                            {
                                Id = $"BPREF|{browserName}|{profName}|StartupUrls",
                                Category = PersistenceCategory.BrowserIntegrity,
                                SubCategory = $"{browserName} Başlangıç URL",
                                Name = $"{browserName} ({profName}) Startup URLs",
                                Location = prefsPath,
                                Command = string.Join(", ", urlList),
                                CanQuarantine = false
                            });
                        }
                    }
                }
                catch { /* locked or invalid JSON */ }
            }

            // Check Secure Preferences for sideloaded / unpacked / registry-injected extensions
            var secPrefsPath = Path.Combine(profDir, "Secure Preferences");
            if (File.Exists(secPrefsPath))
            {
                try
                {
                    using var doc = JsonDocument.Parse(File.ReadAllText(secPrefsPath));
                    if (doc.RootElement.TryGetProperty("extensions", out var exts) &&
                        exts.TryGetProperty("settings", out var settings) &&
                        settings.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var prop in settings.EnumerateObject())
                        {
                            var extId = prop.Name;
                            var val = prop.Value;

                            int location = val.TryGetProperty("location", out var locProp) && locProp.ValueKind == JsonValueKind.Number
                                ? locProp.GetInt32()
                                : 0;

                            // Skip built-in component extensions (5 = COMPONENT, 10 = EXTERNAL_COMPONENT)
                            if (location is 5 or 10) continue;

                            string extName = extId;
                            if (val.TryGetProperty("manifest", out var man) &&
                                man.TryGetProperty("name", out var nProp) &&
                                nProp.ValueKind == JsonValueKind.String)
                            {
                                extName = nProp.GetString() ?? extId;
                            }

                            string extPath = val.TryGetProperty("path", out var pProp) && pProp.ValueKind == JsonValueKind.String
                                ? pProp.GetString() ?? string.Empty
                                : string.Empty;

                            // Location 4 = LOAD (unpacked developer extension), 2/3/8 = external policy/registry/sideload
                            string locLabel = location switch
                            {
                                1 => "Mağaza",
                                2 or 3 => "Harici/Registry",
                                4 => "Paketlenmemiş (Unpacked)",
                                8 => "Zorunlu Politika",
                                _ => $"Konum #{location}"
                            };

                            output.Items.Add(new PersistenceItem
                            {
                                Id = $"BEXT|{browserName}|{profName}|{extId}",
                                Category = PersistenceCategory.BrowserIntegrity,
                                SubCategory = $"{browserName} Eklenti ({locLabel})",
                                Name = extName,
                                Location = $"{browserName} [{profName}] • {extId}",
                                Command = string.IsNullOrWhiteSpace(extPath) ? extId : extPath,
                                TargetPath = Path.IsPathRooted(extPath) ? extPath : string.Empty,
                                CanQuarantine = false,
                                Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                                {
                                    ["ExtensionId"] = extId,
                                    ["ExtensionLocation"] = location.ToString(),
                                    ["BrowserName"] = browserName
                                }
                            });
                        }
                    }
                }
                catch { /* ignore */ }
            }
        }
    }

    private static void ScanGeckoBrowser(string browserName, string profilesDir, ScannerOutput output)
    {
        try
        {
            foreach (var dir in Directory.GetDirectories(profilesDir))
            {
                var prefsJs = Path.Combine(dir, "prefs.js");
                if (!File.Exists(prefsJs)) continue;

                var content = File.ReadAllText(prefsJs);
                foreach (Match m in GeckoPrefRegex().Matches(content))
                {
                    var prefKey = m.Groups[1].Value;
                    var prefVal = m.Groups[2].Value;
                    if (string.IsNullOrWhiteSpace(prefVal)) continue;

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"GECKO|{browserName}|{Path.GetFileName(dir)}|{prefKey}",
                        Category = PersistenceCategory.BrowserIntegrity,
                        SubCategory = $"{browserName} Tercih",
                        Name = $"{browserName}: {prefKey}",
                        Location = prefsJs,
                        Command = prefVal,
                        CanQuarantine = false
                    });
                }
            }
        }
        catch { /* ignore */ }
    }

    [GeneratedRegex(@"user_pref\(""(browser\.startup\.homepage|network\.proxy\.autoconfig_url|network\.proxy\.http)""\s*,\s*""([^""]+)""\)", RegexOptions.IgnoreCase)]
    private static partial Regex GeckoPrefRegex();
}
