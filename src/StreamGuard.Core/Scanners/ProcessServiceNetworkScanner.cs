using System.Management;
using System.Net;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Scanners;

public sealed partial class ProcessServiceNetworkScanner : IPersistenceScanner
{
    public string DisplayName => "Servisler, Çalışan Süreçler & Ağ Bağlantıları";
    public PersistenceCategory Category => PersistenceCategory.ProcessServiceNetwork;

    public Task<ScannerOutput> ScanAsync(CancellationToken ct = default)
    {
        return Task.Run(() =>
        {
            var output = new ScannerOutput();
            var procByPid = new Dictionary<int, (string Name, string Path, string Cmd, DateTime? Created)>();

            // 1. Enumerate Processes via WMI Win32_Process
            try
            {
                using var searcher = new ManagementObjectSearcher(
                    "SELECT ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine, CreationDate FROM Win32_Process");
                using var results = searcher.Get();

                foreach (ManagementObject obj in results)
                {
                    ct.ThrowIfCancellationRequested();
                    using (obj)
                    {
                        var pid = Convert.ToInt32(obj["ProcessId"]);
                        var ppid = Convert.ToInt32(obj["ParentProcessId"]);
                        var name = obj["Name"]?.ToString() ?? string.Empty;
                        var exe = obj["ExecutablePath"]?.ToString() ?? string.Empty;
                        var cmd = obj["CommandLine"]?.ToString() ?? exe;
                        DateTime? createdUtc = null;
                        var rawDate = obj["CreationDate"]?.ToString();
                        if (!string.IsNullOrWhiteSpace(rawDate))
                        {
                            try { createdUtc = ManagementDateTimeConverter.ToDateTime(rawDate).ToUniversalTime(); } catch { }
                        }

                        procByPid[pid] = (name, exe, cmd, createdUtc);

                        // Skip self
                        if (pid == Environment.ProcessId) continue;

                        bool fakeSvchost = name.Equals("svchost.exe", StringComparison.OrdinalIgnoreCase) &&
                            !string.IsNullOrWhiteSpace(exe) &&
                            !exe.StartsWith(Environment.SystemDirectory, StringComparison.OrdinalIgnoreCase);

                        bool isLolBin = LolBinProcessRegex().IsMatch(name);
                        bool fromSuspiciousDir = !string.IsNullOrWhiteSpace(exe) && SuspiciousProcPathRegex().IsMatch(exe) &&
                            !KnownBenignAppDataRegex().IsMatch(exe);
                        bool suspiciousCmd = SuspiciousCmdArgRegex().IsMatch(cmd);

                        if (fakeSvchost || fromSuspiciousDir || (isLolBin && (suspiciousCmd || !string.IsNullOrWhiteSpace(cmd))))
                        {
                            // Skip noisy idle conhost or Antigravity internal wrapper if benign
                            if (name.Equals("conhost.exe", StringComparison.OrdinalIgnoreCase)) continue;

                            var (parsedTarget, parsedArgs) = PrivilegeHelper.ParseCommandLine(cmd);
                            var target = !string.IsNullOrWhiteSpace(exe) ? exe : parsedTarget;

                            output.Items.Add(new PersistenceItem
                            {
                                Id = $"PROC|{pid}|{name}",
                                Category = PersistenceCategory.ProcessServiceNetwork,
                                SubCategory = fakeSvchost ? "Sahte svchost.exe" : "Çalışan Süreç",
                                Name = $"{name} (PID: {pid})",
                                Location = string.IsNullOrWhiteSpace(exe) ? $"PID {pid} (PPID {ppid})" : Path.GetDirectoryName(exe) ?? exe,
                                Command = cmd,
                                TargetPath = target,
                                Arguments = parsedArgs,
                                CreatedUtc = createdUtc,
                                CanQuarantine = false, // Processes are inspected/terminated separately, not file-quarantined blindly
                                RequiresAdminToClean = false,
                                Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                                {
                                    ["ProcessId"] = pid.ToString(),
                                    ["ParentProcessId"] = ppid.ToString(),
                                    ["ProcessName"] = name,
                                    ["IsFakeSvchost"] = fakeSvchost.ToString()
                                }
                            });
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                output.Warnings.Add($"Süreç tarama hatası: {ex.Message}");
            }

            // 2. Suspicious or Non-Standard Windows Services
            try
            {
                using var svcSearcher = new ManagementObjectSearcher(
                    "SELECT Name, DisplayName, PathName, State, StartMode FROM Win32_Service");
                using var svcResults = svcSearcher.Get();

                var winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);

                foreach (ManagementObject obj in svcResults)
                {
                    ct.ThrowIfCancellationRequested();
                    using (obj)
                    {
                        var svcName = obj["Name"]?.ToString() ?? string.Empty;
                        var dispName = obj["DisplayName"]?.ToString() ?? svcName;
                        var pathName = obj["PathName"]?.ToString() ?? string.Empty;
                        var state = obj["State"]?.ToString() ?? string.Empty;
                        var startMode = obj["StartMode"]?.ToString() ?? string.Empty;

                        if (string.IsNullOrWhiteSpace(pathName)) continue;

                        var (target, args) = PrivilegeHelper.ParseCommandLine(pathName);

                        // Skip normal svchost / System32 / Defender services unless suspicious args
                        bool inWindowsDir = !string.IsNullOrWhiteSpace(target) &&
                            target.StartsWith(winDir, StringComparison.OrdinalIgnoreCase);
                        bool inDefender = pathName.Contains(@"Windows Defender\", StringComparison.OrdinalIgnoreCase);
                        bool hasLolBin = LolBinServiceRegex().IsMatch(pathName);
                        bool inUserSpace = SuspiciousServiceDirRegex().IsMatch(pathName);

                        if ((inWindowsDir || inDefender) && !hasLolBin && !inUserSpace)
                            continue;

                        // Include non-Windows auto/running services for signature & anomaly inspection
                        if (!hasLolBin && !inUserSpace && !startMode.Equals("Auto", StringComparison.OrdinalIgnoreCase))
                            continue;

                        output.Items.Add(new PersistenceItem
                        {
                            Id = $"SVC|{svcName}",
                            Category = PersistenceCategory.ProcessServiceNetwork,
                            SubCategory = $"Servis ({state} / {startMode})",
                            Name = $"{dispName} [{svcName}]",
                            Location = $@"HKLM\SYSTEM\CurrentControlSet\Services\{svcName}",
                            Command = pathName,
                            TargetPath = target,
                            Arguments = args,
                            CanQuarantine = hasLolBin || inUserSpace,
                            RequiresAdminToClean = true,
                            Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                            {
                                ["ServiceName"] = svcName,
                                ["ServiceState"] = state,
                                ["ServiceStartMode"] = startMode
                            }
                        });
                    }
                }
            }
            catch (Exception ex)
            {
                output.Warnings.Add($"Servis tarama hatası: {ex.Message}");
            }

            // 3. Active External TCP Connections (IPv4) mapped to owning PID
            try
            {
                var tcpEntries = GetEstablishedTcpConnections();
                var grouped = tcpEntries
                    .Where(e => !IPAddress.IsLoopback(e.RemoteAddress) && !e.RemoteAddress.Equals(IPAddress.Any))
                    .GroupBy(e => e.ProcessId);

                foreach (var grp in grouped)
                {
                    ct.ThrowIfCancellationRequested();
                    if (grp.Key <= 4 || grp.Key == Environment.ProcessId) continue;

                    procByPid.TryGetValue(grp.Key, out var pInfo);
                    var procName = string.IsNullOrWhiteSpace(pInfo.Name) ? $"PID {grp.Key}" : pInfo.Name;
                    var endpoints = grp.Select(x => $"{x.RemoteAddress}:{x.RemotePort}").Distinct().Take(6).ToList();
                    var epText = string.Join(", ", endpoints) + (grp.Count() > 6 ? $" (+{grp.Count() - 6})" : "");

                    output.Items.Add(new PersistenceItem
                    {
                        Id = $"NET|{grp.Key}|{procName}",
                        Category = PersistenceCategory.ProcessServiceNetwork,
                        SubCategory = "Aktif Dış Ağ Bağlantısı",
                        Name = $"{procName} (PID: {grp.Key})",
                        Location = string.IsNullOrWhiteSpace(pInfo.Path) ? $"PID {grp.Key}" : pInfo.Path,
                        Command = $"TCP ESTABLISHED → {epText}",
                        TargetPath = pInfo.Path ?? string.Empty,
                        CanQuarantine = false,
                        RequiresAdminToClean = false,
                        Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                        {
                            ["ProcessId"] = grp.Key.ToString(),
                            ["ProcessName"] = procName,
                            ["RemoteEndpoints"] = epText
                        }
                    });
                }
            }
            catch (Exception ex)
            {
                output.Warnings.Add($"Ağ bağlantısı okuma hatası: {ex.Message}");
            }

            return output;
        }, ct);
    }

    #region GetExtendedTcpTable P/Invoke
    private sealed record TcpConnRow(int ProcessId, IPAddress RemoteAddress, int RemotePort);

    private static List<TcpConnRow> GetEstablishedTcpConnections()
    {
        var list = new List<TcpConnRow>();
        const int AF_INET = 2;
        const int TCP_TABLE_OWNER_PID_ALL = 5;
        const uint MIB_TCP_STATE_ESTAB = 5;

        int buffSize = 0;
        _ = GetExtendedTcpTable(IntPtr.Zero, ref buffSize, true, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0);
        if (buffSize <= 0) return list;

        IntPtr buffer = Marshal.AllocHGlobal(buffSize);
        try
        {
            uint ret = GetExtendedTcpTable(buffer, ref buffSize, true, AF_INET, TCP_TABLE_OWNER_PID_ALL, 0);
            if (ret != 0) return list;

            int numEntries = Marshal.ReadInt32(buffer);
            IntPtr rowPtr = IntPtr.Add(buffer, 4);
            int rowSize = Marshal.SizeOf<MIB_TCPROW_OWNER_PID>();

            for (int i = 0; i < numEntries; i++)
            {
                var row = Marshal.PtrToStructure<MIB_TCPROW_OWNER_PID>(rowPtr);
                if (row.dwState == MIB_TCP_STATE_ESTAB)
                {
                    var remoteIp = new IPAddress(row.dwRemoteAddr);
                    var remotePort = (ushort)IPAddress.NetworkToHostOrder((short)(row.dwRemotePort & 0xFFFF));
                    list.Add(new TcpConnRow((int)row.dwOwningPid, remoteIp, remotePort));
                }
                rowPtr = IntPtr.Add(rowPtr, rowSize);
            }
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }

        return list;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MIB_TCPROW_OWNER_PID
    {
        public uint dwState;
        public uint dwLocalAddr;
        public uint dwLocalPort;
        public uint dwRemoteAddr;
        public uint dwRemotePort;
        public uint dwOwningPid;
    }

    [DllImport("iphlpapi.dll", SetLastError = true)]
    private static extern uint GetExtendedTcpTable(
        IntPtr pTcpTable,
        ref int dwOutBufLen,
        bool sort,
        int ipVersion,
        int tblClass,
        uint reserved);
    #endregion

    [GeneratedRegex(@"^(cmd|powershell|pwsh|wscript|cscript|mshta|regsvr32|rundll32|certutil|bitsadmin)\.exe$", RegexOptions.IgnoreCase)]
    private static partial Regex LolBinProcessRegex();

    [GeneratedRegex(@"\\(Temp|Users\\Public|ProgramData)\\|\\AppData\\(Roaming|Local)\\", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousProcPathRegex();

    [GeneratedRegex(@"\\(Antigravity|Vivaldi|Discord|Spotify|Programs\\Python|OneDrive|Microsoft|GitHubDesktop|Google|Steam Game Idler|Programs\\Microsoft VS Code)\\", RegexOptions.IgnoreCase)]
    private static partial Regex KnownBenignAppDataRegex();

    [GeneratedRegex(@"http://|https://|www\.|reg\s+add|-enc|-encodedcommand|bypass|hidden|iex|downloadstring|start\s+", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousCmdArgRegex();

    [GeneratedRegex(@"cmd\.exe|powershell|pwsh|wscript|cscript|mshta|regsvr32", RegexOptions.IgnoreCase)]
    private static partial Regex LolBinServiceRegex();

    [GeneratedRegex(@"\\(Temp|AppData|Users\\Public)\\|\\Users\\[^\\]+\\", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousServiceDirRegex();
}
