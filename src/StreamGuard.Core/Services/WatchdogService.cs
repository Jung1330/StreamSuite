using System.Runtime.InteropServices;
using Microsoft.Win32;
using StreamGuard.Core.Analysis;
using StreamGuard.Core.Models;
using StreamGuard.Core.Scanners;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Services;

/// <summary>
/// Real-time background persistence Watchdog using native RegNotifyChangeKeyValue (Run/RunOnce)
/// and FileSystemWatcher (Task Scheduler XML directory + Startup folders).
/// </summary>
public sealed class WatchdogService : IDisposable
{
    private readonly RiskScoringEngine _scorer = new();
    private readonly AuthenticodeVerifier _verifier = new();
    private readonly List<FileSystemWatcher> _fsWatchers = [];
    private readonly List<Task> _regMonitorTasks = [];
    private CancellationTokenSource? _cts;

    public bool IsRunning { get; private set; }
    public event Action<WatchdogEvent>? EventDetected;
    public event Action<string>? StatusChanged;

    public void Start(string? extraTestRegistrySubKey = null, string? extraTestWatchDir = null)
    {
        if (IsRunning) return;
        _cts = new CancellationTokenSource();
        var ct = _cts.Token;
        IsRunning = true;

        // 1. Registry watchers via native RegNotifyChangeKeyValue
        var regTargets = new List<(RegistryHive Hive, string SubKey, string Label)>
        {
            (RegistryHive.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\Run", "HKCU\\...\\Run"),
            (RegistryHive.CurrentUser, @"Software\Microsoft\Windows\CurrentVersion\RunOnce", "HKCU\\...\\RunOnce"),
            (RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "HKLM\\...\\Run"),
            (RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce", "HKLM\\...\\RunOnce")
        };

        if (!string.IsNullOrWhiteSpace(extraTestRegistrySubKey))
            regTargets.Add((RegistryHive.CurrentUser, extraTestRegistrySubKey, $"HKCU\\{extraTestRegistrySubKey}"));

        foreach (var (hive, subKey, label) in regTargets)
        {
            _regMonitorTasks.Add(Task.Run(() => MonitorRegistryKeyLoop(hive, subKey, label, ct), ct));
        }

        // 2. FileSystemWatchers for Startup folders & Task Scheduler XML directory
        var watchDirs = new List<(string Dir, string Source, bool Recursive)>
        {
            (Environment.GetFolderPath(Environment.SpecialFolder.Startup), "Startup (Kullanıcı)", false),
            (Environment.GetFolderPath(Environment.SpecialFolder.CommonStartup), "Startup (Genel)", false),
            (Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"System32\Tasks"), "Görev Zamanlayıcı", true)
        };

        if (!string.IsNullOrWhiteSpace(extraTestWatchDir))
            watchDirs.Add((extraTestWatchDir, "Test İzleme Klasörü", false));

        foreach (var (dir, source, recursive) in watchDirs)
        {
            TryAddFileWatcher(dir, source, recursive);
        }

        StatusChanged?.Invoke($"Canlı Bekçi aktif ({regTargets.Count} Registry anahtarı + {_fsWatchers.Count} klasör izleniyor)");
    }

    public void Stop()
    {
        if (!IsRunning) return;
        IsRunning = false;

        try { _cts?.Cancel(); } catch { }
        foreach (var w in _fsWatchers)
        {
            try
            {
                w.EnableRaisingEvents = false;
                w.Dispose();
            }
            catch { }
        }
        _fsWatchers.Clear();
        _regMonitorTasks.Clear();
        _cts?.Dispose();
        _cts = null;

        StatusChanged?.Invoke("Canlı Bekçi durduruldu.");
    }

    private void MonitorRegistryKeyLoop(RegistryHive hive, string subKey, string label, CancellationToken ct)
    {
        IntPtr hKey = IntPtr.Zero;
        using var notifyEvent = new AutoResetEvent(false);

        try
        {
            UIntPtr root = hive == RegistryHive.LocalMachine ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER;
            int openRes = RegOpenKeyEx(root, subKey, 0, KEY_NOTIFY | KEY_QUERY_VALUE, out hKey);
            if (openRes != 0 || hKey == IntPtr.Zero) return;

            var snapshot = ReadKeyValues(hive, subKey);

            while (!ct.IsCancellationRequested)
            {
                int regRes = RegNotifyChangeKeyValue(
                    hKey,
                    false,
                    REG_NOTIFY_CHANGE_LAST_SET | REG_NOTIFY_CHANGE_NAME,
                    notifyEvent.SafeWaitHandle.DangerousGetHandle(),
                    true);

                if (regRes != 0) break;

                int signaled = WaitHandle.WaitAny([notifyEvent, ct.WaitHandle]);
                if (signaled == 1 || ct.IsCancellationRequested) break;

                // Small debounce so rapid multi-writes settle
                Thread.Sleep(120);
                var updated = ReadKeyValues(hive, subKey);

                foreach (var (name, newVal) in updated)
                {
                    if (!snapshot.TryGetValue(name, out var oldVal))
                    {
                        EmitRegistryEvent("Eklendi", label, name, newVal);
                    }
                    else if (!string.Equals(oldVal, newVal, StringComparison.Ordinal))
                    {
                        EmitRegistryEvent("Değiştirildi", label, name, newVal);
                    }
                }

                foreach (var (name, oldVal) in snapshot)
                {
                    if (!updated.ContainsKey(name))
                    {
                        EventDetected?.Invoke(new WatchdogEvent
                        {
                            Source = "Kayıt Defteri",
                            ChangeKind = "Silindi",
                            Location = label,
                            Name = name,
                            Command = oldVal,
                            RiskScore = 0,
                            RiskLevel = RiskLevel.Safe,
                            Reasons = ["Kayıt Defteri başlangıç girdisi kaldırıldı."]
                        });
                    }
                }

                snapshot = updated;
            }
        }
        catch { /* graceful exit */ }
        finally
        {
            if (hKey != IntPtr.Zero) RegCloseKey(hKey);
        }
    }

    private void EmitRegistryEvent(string changeKind, string location, string name, string value)
    {
        var (target, args) = PrivilegeHelper.ParseCommandLine(value);
        var tempItem = new PersistenceItem
        {
            Category = PersistenceCategory.Registry,
            SubCategory = location,
            Name = name,
            Location = location,
            Command = value,
            TargetPath = target,
            Arguments = args,
            Signature = string.IsNullOrWhiteSpace(target) ? new SignatureInfo() : _verifier.Verify(target, computeHash: false)
        };
        _scorer.ScoreItem(tempItem);

        EventDetected?.Invoke(new WatchdogEvent
        {
            Source = "Kayıt Defteri",
            ChangeKind = changeKind,
            Location = location,
            Name = name,
            Command = value,
            RiskScore = tempItem.RiskScore,
            RiskLevel = tempItem.RiskLevel,
            Reasons = tempItem.RiskReasons
        });
    }

    private void TryAddFileWatcher(string dir, string source, bool recursive)
    {
        if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return;

        try
        {
            var fsw = new FileSystemWatcher(dir)
            {
                IncludeSubdirectories = recursive,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.CreationTime,
                EnableRaisingEvents = true
            };

            fsw.Created += (_, e) => HandleFileEvent(source, "Oluşturuldu", e.FullPath);
            fsw.Changed += (_, e) => HandleFileEvent(source, "Değiştirildi", e.FullPath);
            fsw.Renamed += (_, e) => HandleFileEvent(source, "Yeniden Adlandırıldı", e.FullPath);
            fsw.Deleted += (_, e) =>
            {
                EventDetected?.Invoke(new WatchdogEvent
                {
                    Source = source,
                    ChangeKind = "Silindi",
                    Location = Path.GetDirectoryName(e.FullPath) ?? dir,
                    Name = Path.GetFileName(e.FullPath),
                    Command = e.FullPath,
                    RiskScore = 0,
                    RiskLevel = RiskLevel.Safe,
                    Reasons = ["Dosya/Görev kaldırıldı."]
                });
            };

            _fsWatchers.Add(fsw);
        }
        catch
        {
            // e.g. non-elevated user might not have watch access on System32\Tasks
        }
    }

    private void HandleFileEvent(string source, string changeKind, string fullPath)
    {
        if (Directory.Exists(fullPath)) return;
        var fileName = Path.GetFileName(fullPath);
        if (fileName.Equals("desktop.ini", StringComparison.OrdinalIgnoreCase)) return;

        Task.Run(async () =>
        {
            await Task.Delay(200); // allow writer to finish flushing
            try
            {
                if (source == "Görev Zamanlayıcı" && File.Exists(fullPath))
                {
                    var xml = await File.ReadAllTextAsync(fullPath);
                    var rel = fullPath.Split(@"\System32\Tasks", StringSplitOptions.None).LastOrDefault() ?? @"\" + fileName;
                    var parsed = ScheduledTaskScanner.ParseTaskXml(rel, fileName, true, 3, xml);
                    if (parsed is not null)
                    {
                        parsed.Signature = _verifier.Verify(parsed.TargetPath, computeHash: false);
                        _scorer.ScoreItem(parsed);
                        EventDetected?.Invoke(new WatchdogEvent
                        {
                            Source = source,
                            ChangeKind = changeKind,
                            Location = rel,
                            Name = fileName,
                            Command = parsed.Command,
                            RiskScore = parsed.RiskScore,
                            RiskLevel = parsed.RiskLevel,
                            Reasons = parsed.RiskReasons
                        });
                        return;
                    }
                }

                string cmd = fullPath;
                string target = fullPath;
                string args = string.Empty;
                if (fullPath.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase))
                {
                    var sc = StartupShortcutScanner.ReadShortcut(fullPath);
                    target = PrivilegeHelper.ResolveExecutablePath(sc.TargetPath);
                    args = sc.Arguments;
                    cmd = string.IsNullOrWhiteSpace(args) ? target : $"\"{target}\" {args}";
                }

                var tempItem = new PersistenceItem
                {
                    Category = PersistenceCategory.StartupShortcut,
                    SubCategory = source,
                    Name = fileName,
                    Location = Path.GetDirectoryName(fullPath) ?? source,
                    Command = cmd,
                    TargetPath = target,
                    Arguments = args,
                    Signature = File.Exists(target) ? _verifier.Verify(target, computeHash: false) : new SignatureInfo()
                };
                _scorer.ScoreItem(tempItem);

                EventDetected?.Invoke(new WatchdogEvent
                {
                    Source = source,
                    ChangeKind = changeKind,
                    Location = tempItem.Location,
                    Name = fileName,
                    Command = cmd,
                    RiskScore = tempItem.RiskScore,
                    RiskLevel = tempItem.RiskLevel,
                    Reasons = tempItem.RiskReasons
                });
            }
            catch { /* file disappeared or locked */ }
        });
    }

    private static Dictionary<string, string> ReadKeyValues(RegistryHive hive, string subKey)
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, hive == RegistryHive.LocalMachine ? RegistryView.Registry64 : RegistryView.Default);
            using var key = baseKey.OpenSubKey(subKey, false);
            if (key is null) return dict;

            foreach (var name in key.GetValueNames())
            {
                var val = key.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames)?.ToString() ?? string.Empty;
                dict[name] = val;
            }
        }
        catch { }
        return dict;
    }

    public void Dispose() => Stop();

    #region Advapi32 Registry Notification P/Invoke
    private static readonly UIntPtr HKEY_CURRENT_USER = new(0x80000001);
    private static readonly UIntPtr HKEY_LOCAL_MACHINE = new(0x80000002);
    private const int KEY_QUERY_VALUE = 0x0001;
    private const int KEY_NOTIFY = 0x0010;
    private const uint REG_NOTIFY_CHANGE_NAME = 0x00000001;
    private const uint REG_NOTIFY_CHANGE_LAST_SET = 0x00000004;

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
    private static extern int RegOpenKeyEx(UIntPtr hKey, string lpSubKey, uint ulOptions, int samDesired, out IntPtr phkResult);

    [DllImport("advapi32.dll")]
    private static extern int RegNotifyChangeKeyValue(IntPtr hKey, bool bWatchSubtree, uint dwNotifyFilter, IntPtr hEvent, bool fAsynchronous);

    [DllImport("advapi32.dll")]
    private static extern int RegCloseKey(IntPtr hKey);
    #endregion
}
