using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Win32;
using StreamGuard.Core.Models;
using StreamGuard.Core.Scanners;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Services;

public sealed class QuarantineManager
{
    private static readonly JsonSerializerOptions JsonOpts = new() { WriteIndented = true };

    public string QuarantineRoot { get; }
    private string RecordsPath => Path.Combine(QuarantineRoot, "records.json");
    private string PayloadsDir => Path.Combine(QuarantineRoot, "payloads");

    public QuarantineManager(string? customRoot = null)
    {
        QuarantineRoot = customRoot ?? Path.Combine(PrivilegeHelper.AppDataRoot, "Quarantine");
        Directory.CreateDirectory(QuarantineRoot);
        Directory.CreateDirectory(PayloadsDir);
    }

    public List<QuarantineRecord> LoadRecords()
    {
        try
        {
            if (!File.Exists(RecordsPath)) return [];
            var json = File.ReadAllText(RecordsPath);
            return JsonSerializer.Deserialize<List<QuarantineRecord>>(json, JsonOpts) ?? [];
        }
        catch
        {
            return [];
        }
    }

    private void SaveRecords(List<QuarantineRecord> records)
    {
        Directory.CreateDirectory(QuarantineRoot);
        File.WriteAllText(RecordsPath, JsonSerializer.Serialize(records, JsonOpts));
    }

    public Task<OperationResult> QuarantineItemAsync(PersistenceItem item)
    {
        return Task.Run(() => QuarantineItem(item));
    }

    public async Task<List<OperationResult>> QuarantineChainAsync(ThreatChain chain)
    {
        // Order: ScheduledTask / WMI first (so they can't re-add Run), then Registry, then Startup/Files
        var ordered = chain.Members
            .Where(m => m.CanQuarantine)
            .OrderBy(m => m.Category switch
            {
                PersistenceCategory.ScheduledTask => 0,
                PersistenceCategory.WmiPersistence => 1,
                PersistenceCategory.Registry => 2,
                PersistenceCategory.StartupShortcut => 3,
                _ => 4
            })
            .ToList();

        var results = new List<OperationResult>();
        foreach (var member in ordered)
        {
            results.Add(await QuarantineItemAsync(member).ConfigureAwait(false));
        }
        return results;
    }

    public OperationResult QuarantineItem(PersistenceItem item)
    {
        if (!item.CanQuarantine)
            return OperationResult.Fail("Bu kayıt güvenlik nedeniyle otomatik karantinaya alınamaz (yalnızca inceleme amaçlıdır).");

        if (item.RequiresAdminToClean && !PrivilegeHelper.IsElevated())
            return OperationResult.Fail("Bu öğeyi temizlemek için Yönetici (UAC) yetkisi gerekiyor. Üstteki 'Yönetici Olarak Başlat' butonunu kullanın.", needsAdmin: true);

        return item.Category switch
        {
            PersistenceCategory.Registry or PersistenceCategory.BrowserIntegrity => QuarantineRegistry(item),
            PersistenceCategory.ScheduledTask => QuarantineScheduledTask(item),
            PersistenceCategory.StartupShortcut => QuarantineShortcutOrStartup(item),
            PersistenceCategory.WmiPersistence => QuarantineWmi(item),
            PersistenceCategory.SystemIntegrity => QuarantineFile(item),
            PersistenceCategory.ProcessServiceNetwork => QuarantineService(item),
            _ => OperationResult.Fail($"Desteklenmeyen kategori: {item.Category}")
        };
    }

    public OperationResult RestoreRecord(string quarantineId)
    {
        var records = LoadRecords();
        var rec = records.FirstOrDefault(r => r.QuarantineId.Equals(quarantineId, StringComparison.OrdinalIgnoreCase));
        if (rec is null)
            return OperationResult.Fail("Karantina kaydı bulunamadı.");

        if (rec.IsRestored)
            return OperationResult.Fail("Bu kayıt zaten geri yüklenmiş.");

        OperationResult res = rec.Category switch
        {
            PersistenceCategory.Registry or PersistenceCategory.BrowserIntegrity => RestoreRegistry(rec),
            PersistenceCategory.ScheduledTask => RestoreScheduledTask(rec),
            PersistenceCategory.StartupShortcut => RestoreShortcutOrStartup(rec),
            PersistenceCategory.SystemIntegrity => RestoreFile(rec),
            PersistenceCategory.ProcessServiceNetwork => RestoreService(rec),
            _ => OperationResult.Fail("Bu tür kayıtlar için otomatik geri yükleme desteklenmiyor.")
        };

        if (res.Success)
        {
            rec.IsRestored = true;
            rec.RestoredAtUtc = DateTime.UtcNow;
            SaveRecords(records);
        }

        return res;
    }

    private OperationResult QuarantineRegistry(PersistenceItem item)
    {
        try
        {
            var hiveStr = item.Metadata.GetValueOrDefault("RegistryHive", "HKCU");
            var viewStr = item.Metadata.GetValueOrDefault("RegistryView", "Default");
            var subKey = item.Metadata.GetValueOrDefault("RegistrySubKey", "");
            var valName = item.Metadata.GetValueOrDefault("RegistryValueName", "");

            if (string.IsNullOrWhiteSpace(subKey))
                return OperationResult.Fail("Registry alt anahtar bilgisi eksik.");

            var hive = hiveStr.Equals("HKLM", StringComparison.OrdinalIgnoreCase) ? RegistryHive.LocalMachine : RegistryHive.CurrentUser;
            Enum.TryParse<RegistryView>(viewStr, true, out var view);

            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var key = baseKey.OpenSubKey(subKey, writable: true);
            if (key is null)
                return OperationResult.Fail($"Registry anahtarı açılamadı: {hiveStr}\\{subKey}");

            string actionDesc;
            if (item.Metadata.GetValueOrDefault("ProxyAction") == "DisableProxy")
            {
                key.SetValue("ProxyEnable", 0, RegistryValueKind.DWord);
                actionDesc = "ProxyEnable = 0 olarak devre dışı bırakıldı";
            }
            else
            {
                if (key.GetValue(valName) is null)
                    return OperationResult.Fail("Registry değeri zaten mevcut değil.");
                key.DeleteValue(valName, throwOnMissingValue: false);
                actionDesc = $"Registry değeri silindi ({hiveStr}\\{subKey} :: {valName})";
            }

            var record = BuildRecord(item, actionDesc, backupFile: null);
            AppendRecord(record);
            return OperationResult.Ok($"Temizlendi ve karantinaya yedeklendi: {item.Name}", record);
        }
        catch (UnauthorizedAccessException)
        {
            return OperationResult.Fail("Erişim engellendi. Yönetici yetkisi gerekiyor.", needsAdmin: true);
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Registry temizleme hatası: {ex.Message}");
        }
    }

    private static OperationResult RestoreRegistry(QuarantineRecord rec)
    {
        try
        {
            var hiveStr = rec.Metadata.GetValueOrDefault("RegistryHive", "HKCU");
            var viewStr = rec.Metadata.GetValueOrDefault("RegistryView", "Default");
            var subKey = rec.Metadata.GetValueOrDefault("RegistrySubKey", "");
            var valName = rec.Metadata.GetValueOrDefault("RegistryValueName", "");
            var kindStr = rec.Metadata.GetValueOrDefault("RegistryValueKind", "String");
            var rawVal = rec.Metadata.GetValueOrDefault("RegistryRawValue", rec.Command);

            var hive = hiveStr.Equals("HKLM", StringComparison.OrdinalIgnoreCase) ? RegistryHive.LocalMachine : RegistryHive.CurrentUser;
            if (hive == RegistryHive.LocalMachine && !PrivilegeHelper.IsElevated())
                return OperationResult.Fail("HKLM geri yüklemesi için Yönetici yetkisi gerekiyor.", needsAdmin: true);

            Enum.TryParse<RegistryView>(viewStr, true, out var view);
            Enum.TryParse<RegistryValueKind>(kindStr, true, out var kind);

            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var key = baseKey.CreateSubKey(subKey, writable: true);
            if (key is null)
                return OperationResult.Fail("Registry anahtarı oluşturulamadı.");

            object valObj = kind == RegistryValueKind.DWord && int.TryParse(rawVal, out var dw)
                ? dw
                : rawVal;

            key.SetValue(valName, valObj, kind == RegistryValueKind.Unknown ? RegistryValueKind.String : kind);
            return OperationResult.Ok($"Kayıt Defteri girdisi geri yüklendi: {hiveStr}\\{subKey} :: {valName}");
        }
        catch (UnauthorizedAccessException)
        {
            return OperationResult.Fail("Erişim engellendi. Yönetici yetkisi gerekiyor.", needsAdmin: true);
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Geri yükleme hatası: {ex.Message}");
        }
    }

    private OperationResult QuarantineScheduledTask(PersistenceItem item)
    {
        var fullPath = item.Metadata.GetValueOrDefault("TaskFullPath", item.Location);
        var folder = item.Metadata.GetValueOrDefault("TaskFolder", @"\");
        var name = item.Metadata.GetValueOrDefault("TaskName", item.Name);
        var xml = item.Metadata.GetValueOrDefault("TaskXml", "");

        var qId = Guid.NewGuid().ToString("N")[..12];
        string? backupXmlPath = null;

        try
        {
            if (!string.IsNullOrWhiteSpace(xml))
            {
                backupXmlPath = Path.Combine(PayloadsDir, $"task_{qId}.xml");
                File.WriteAllText(backupXmlPath, xml);
            }

            // 1. Try direct schtasks /delete (bypasses CIM 0x80070005 quirk on Win11!)
            var (exitCode, stdErr) = RunProcess("schtasks.exe", $"/delete /tn \"{fullPath}\" /f");
            if (exitCode != 0)
            {
                // 2. Fallback: COM Schedule.Service DeleteTask
                bool comDeleted = TryDeleteTaskViaCom(folder, name, out var comErr);
                if (!comDeleted)
                {
                    bool accessDenied = stdErr.Contains("Access is denied", StringComparison.OrdinalIgnoreCase)
                        || stdErr.Contains("Erişim engellendi", StringComparison.OrdinalIgnoreCase)
                        || comErr.Contains("0x80070005", StringComparison.OrdinalIgnoreCase);
                    return OperationResult.Fail($"Görev silinemedi ({fullPath}): {stdErr} {comErr}".Trim(), needsAdmin: accessDenied);
                }
            }

            var record = BuildRecord(item, $"Zamanlanmış görev silindi ({fullPath})", backupXmlPath, qId);
            AppendRecord(record);
            return OperationResult.Ok($"Zamanlanmış görev temizlendi ve XML yedeklendi: {fullPath}", record);
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Görev temizleme hatası: {ex.Message}");
        }
    }

    private static OperationResult RestoreScheduledTask(QuarantineRecord rec)
    {
        if (!PrivilegeHelper.IsElevated())
            return OperationResult.Fail("Zamanlanmış görevi geri yüklemek için Yönetici yetkisi gerekiyor.", needsAdmin: true);

        if (string.IsNullOrWhiteSpace(rec.BackupFilePath) || !File.Exists(rec.BackupFilePath))
            return OperationResult.Fail("Yedek XML dosyası bulunamadı.");

        var fullPath = rec.Metadata.GetValueOrDefault("TaskFullPath", rec.Location);
        var (exitCode, stdErr) = RunProcess("schtasks.exe", $"/create /tn \"{fullPath}\" /xml \"{rec.BackupFilePath}\" /f");
        return exitCode == 0
            ? OperationResult.Ok($"Zamanlanmış görev geri yüklendi: {fullPath}")
            : OperationResult.Fail($"Görev geri yüklenemedi: {stdErr}");
    }

    private OperationResult QuarantineShortcutOrStartup(PersistenceItem item)
    {
        var cleanMode = item.Metadata.GetValueOrDefault("ShortcutCleanMode", "QuarantineFile");
        var lnkPath = item.Metadata.GetValueOrDefault("LnkPath", item.Metadata.GetValueOrDefault("FilePath", item.TargetPath));

        if (string.IsNullOrWhiteSpace(lnkPath) || !File.Exists(lnkPath))
            return OperationResult.Fail("Hedef dosya/kısayol diskte bulunamadı.");

        var qId = Guid.NewGuid().ToString("N")[..12];
        var backupPath = Path.Combine(PayloadsDir, $"file_{qId}.quarantined");

        try
        {
            if (cleanMode == "StripArgs" && lnkPath.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase))
            {
                File.Copy(lnkPath, backupPath, overwrite: true);
                if (!StartupShortcutScanner.RewriteShortcutArguments(lnkPath, string.Empty))
                    return OperationResult.Fail("Kısayol argümanları temizlenemedi (yazma izni yok).");

                var rec = BuildRecord(item, $"Tarayıcı kısayolundan zararlı argümanlar temizlendi ({Path.GetFileName(lnkPath)})", backupPath, qId);
                rec.Metadata["RestoreMode"] = "CopyBackLnk";
                AppendRecord(rec);
                return OperationResult.Ok($"Kısayol temizlendi ve orijinali yedeklendi: {Path.GetFileName(lnkPath)}", rec);
            }
            else
            {
                File.Move(lnkPath, backupPath, overwrite: true);
                var rec = BuildRecord(item, $"Dosya karantinaya taşındı ({lnkPath})", backupPath, qId);
                rec.Metadata["RestoreMode"] = "MoveBackFile";
                rec.Metadata["OriginalFilePath"] = lnkPath;
                AppendRecord(rec);
                return OperationResult.Ok($"Karantinaya alındı: {Path.GetFileName(lnkPath)}", rec);
            }
        }
        catch (UnauthorizedAccessException)
        {
            return OperationResult.Fail("Dosya erişimi engellendi. Yönetici yetkisi gerekebilir.", needsAdmin: true);
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Dosya karantina hatası: {ex.Message}");
        }
    }

    private static OperationResult RestoreShortcutOrStartup(QuarantineRecord rec)
    {
        var origPath = rec.Metadata.GetValueOrDefault("OriginalFilePath", rec.Metadata.GetValueOrDefault("LnkPath", ""));
        if (string.IsNullOrWhiteSpace(origPath) || string.IsNullOrWhiteSpace(rec.BackupFilePath) || !File.Exists(rec.BackupFilePath))
            return OperationResult.Fail("Yedek dosya veya orijinal konum bulunamadı.");

        try
        {
            var dir = Path.GetDirectoryName(origPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.Copy(rec.BackupFilePath, origPath, overwrite: true);
            if (rec.Metadata.GetValueOrDefault("RestoreMode") == "MoveBackFile")
                File.Delete(rec.BackupFilePath);
            return OperationResult.Ok($"Dosya/Kısayol geri yüklendi: {origPath}");
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Geri yükleme hatası: {ex.Message}");
        }
    }

    private OperationResult QuarantineFile(PersistenceItem item)
    {
        var filePath = item.Metadata.GetValueOrDefault("FilePath", item.TargetPath);
        if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
            return OperationResult.Fail("Hedef dosya bulunamadı.");

        var qId = Guid.NewGuid().ToString("N")[..12];
        var backupPath = Path.Combine(PayloadsDir, $"file_{qId}.quarantined");

        try
        {
            File.Move(filePath, backupPath, overwrite: true);
            var rec = BuildRecord(item, $"Dosya pasif karantinaya taşındı ({filePath})", backupPath, qId);
            rec.Metadata["OriginalFilePath"] = filePath;
            AppendRecord(rec);
            return OperationResult.Ok($"Dosya karantinaya alındı: {Path.GetFileName(filePath)}", rec);
        }
        catch (UnauthorizedAccessException)
        {
            return OperationResult.Fail("Dosya erişimi engellendi.", needsAdmin: true);
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Dosya taşıma hatası: {ex.Message}");
        }
    }

    private static OperationResult RestoreFile(QuarantineRecord rec)
    {
        var origPath = rec.Metadata.GetValueOrDefault("OriginalFilePath", "");
        if (string.IsNullOrWhiteSpace(origPath) || string.IsNullOrWhiteSpace(rec.BackupFilePath) || !File.Exists(rec.BackupFilePath))
            return OperationResult.Fail("Yedek dosya bulunamadı.");

        try
        {
            var dir = Path.GetDirectoryName(origPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.Move(rec.BackupFilePath, origPath, overwrite: true);
            return OperationResult.Ok($"Dosya geri yüklendi: {origPath}");
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"Dosya geri yükleme hatası: {ex.Message}");
        }
    }

    private OperationResult QuarantineWmi(PersistenceItem item)
    {
        var wmiClass = item.Metadata.GetValueOrDefault("WmiClass", "");
        var wmiName = item.Metadata.GetValueOrDefault("WmiName", "");
        if (string.IsNullOrWhiteSpace(wmiClass) || string.IsNullOrWhiteSpace(wmiName))
            return OperationResult.Fail("WMI sınıf/ad bilgisi eksik.");

        try
        {
            var scope = new ManagementScope(@"\\.\root\subscription");
            scope.Connect();
            var escaped = wmiName.Replace("\\", "\\\\").Replace("'", "\\'");
            using var searcher = new ManagementObjectSearcher(scope, new ObjectQuery($"SELECT * FROM {wmiClass} WHERE Name = '{escaped}'"));
            using var results = searcher.Get();
            int deleted = 0;
            foreach (ManagementObject obj in results)
            {
                using (obj)
                {
                    obj.Delete();
                    deleted++;
                }
            }

            if (deleted == 0)
                return OperationResult.Fail("WMI nesnesi bulunamadı.");

            var rec = BuildRecord(item, $"WMI kalıcılık nesnesi silindi ({wmiClass}: {wmiName})", null);
            AppendRecord(rec);
            return OperationResult.Ok($"WMI kalıcılığı temizlendi: {wmiName}", rec);
        }
        catch (Exception ex)
        {
            return OperationResult.Fail($"WMI silme hatası: {ex.Message}", needsAdmin: true);
        }
    }

    private OperationResult QuarantineService(PersistenceItem item)
    {
        var svcName = item.Metadata.GetValueOrDefault("ServiceName", "");
        if (string.IsNullOrWhiteSpace(svcName))
            return OperationResult.Fail("Servis adı bulunamadı.");

        // Safer than deleting: stop and disable the service so rollback is trivial!
        RunProcess("sc.exe", $"stop \"{svcName}\"");
        var (code, err) = RunProcess("sc.exe", $"config \"{svcName}\" start= disabled");
        if (code != 0)
            return OperationResult.Fail($"Servis devre dışı bırakılamadı: {err}", needsAdmin: true);

        var rec = BuildRecord(item, $"Servis durduruldu ve devre dışı bırakıldı ({svcName})", null);
        AppendRecord(rec);
        return OperationResult.Ok($"Servis devre dışı bırakıldı: {svcName}", rec);
    }

    private static OperationResult RestoreService(QuarantineRecord rec)
    {
        var svcName = rec.Metadata.GetValueOrDefault("ServiceName", "");
        var origStart = rec.Metadata.GetValueOrDefault("ServiceStartMode", "Manual").ToLowerInvariant() switch
        {
            "auto" => "auto",
            _ => "demand"
        };
        var (code, err) = RunProcess("sc.exe", $"config \"{svcName}\" start= {origStart}");
        return code == 0
            ? OperationResult.Ok($"Servis başlangıç türü geri yüklendi ({svcName} → {origStart})")
            : OperationResult.Fail($"Servis geri yüklenemedi: {err}", needsAdmin: true);
    }

    private static bool TryDeleteTaskViaCom(string folderPath, string taskName, out string error)
    {
        error = string.Empty;
        object? svcObj = null;
        try
        {
            var t = Type.GetTypeFromProgID("Schedule.Service");
            if (t is null) return false;
            svcObj = Activator.CreateInstance(t);
            if (svcObj is null) return false;
            dynamic svc = svcObj;
            svc.Connect();
            dynamic folder = svc.GetFolder(string.IsNullOrWhiteSpace(folderPath) ? @"\" : folderPath);
            folder.DeleteTask(taskName, 0);
            return true;
        }
        catch (Exception ex)
        {
            error = ex.Message;
            return false;
        }
        finally
        {
            if (svcObj is not null && Marshal.IsComObject(svcObj))
                Marshal.FinalReleaseComObject(svcObj);
        }
    }

    private static (int ExitCode, string StdErr) RunProcess(string exe, string args)
    {
        var psi = new ProcessStartInfo
        {
            FileName = exe,
            Arguments = args,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        using var proc = Process.Start(psi)!;
        var outStr = proc.StandardOutput.ReadToEnd();
        var errStr = proc.StandardError.ReadToEnd();
        proc.WaitForExit(15000);
        return (proc.ExitCode, string.IsNullOrWhiteSpace(errStr) ? outStr.Trim() : errStr.Trim());
    }

    private static QuarantineRecord BuildRecord(PersistenceItem item, string action, string? backupFile, string? qId = null) => new()
    {
        QuarantineId = qId ?? Guid.NewGuid().ToString("N")[..12],
        QuarantinedAtUtc = DateTime.UtcNow,
        ItemId = item.Id,
        Category = item.Category,
        SubCategory = item.SubCategory,
        Name = item.Name,
        Location = item.Location,
        Command = item.Command,
        RiskScore = item.RiskScore,
        ActionTaken = action,
        BackupFilePath = backupFile,
        Metadata = new Dictionary<string, string>(item.Metadata, StringComparer.OrdinalIgnoreCase)
    };

    private void AppendRecord(QuarantineRecord record)
    {
        var records = LoadRecords();
        records.Insert(0, record);
        SaveRecords(records);
    }
}
