using System.Text.RegularExpressions;
using StreamGuard.Core.Models;

namespace StreamGuard.Core.Analysis;

public sealed partial class RiskScoringEngine
{
    public void ScoreItem(PersistenceItem item)
    {
        item.RiskReasons.Clear();
        int score = 0;
        bool hasHighMaliciousSignal = false;

        // Fast-path: known Windows defaults
        if (item.Metadata.TryGetValue("IsWinlogonDefault", out var isWinDef) && isWinDef == "True")
        {
            item.RiskScore = 0;
            item.RiskLevel = RiskLevel.Safe;
            item.RiskReasons.Add("Standart Windows Winlogon yapılandırması.");
            return;
        }

        if (item.Metadata.TryGetValue("IsBuiltinWmi", out var isWmiBuiltin) && isWmiBuiltin == "True")
        {
            item.RiskScore = 0;
            item.RiskLevel = RiskLevel.Safe;
            item.RiskReasons.Add("Standart Windows SCM WMI filtresi.");
            return;
        }

        var cmd = item.Command ?? string.Empty;
        var target = item.TargetPath ?? string.Empty;
        var args = item.Arguments ?? string.Empty;
        bool isWindowsInboxTask = item.Category == PersistenceCategory.ScheduledTask &&
            (item.Location.StartsWith(@"\Microsoft\Windows\", StringComparison.OrdinalIgnoreCase) ||
             item.Location.StartsWith(@"\Microsoft\Office\", StringComparison.OrdinalIgnoreCase));

        // 1. Self-recreating Registry persistence via REG ADD (classic adware/trojan tactic!)
        if (RegAddRunRegex().IsMatch(cmd))
        {
            score += 60;
            hasHighMaliciousSignal = true;
            item.RiskReasons.Add("[+60] Komut içinde Kayıt Defteri başlangıç anahtarına kendi kendini ekleme (REG ADD ...\\Run) tespit edildi");
        }

        // 2. LOLBin launching external URL (e.g., cmd.exe /c start www.vengvenger.org or mshta http://...)
        if (LolBinUrlLaunchRegex().IsMatch(cmd))
        {
            score += 55;
            hasHighMaliciousSignal = true;
            item.RiskReasons.Add("[+55] Komut satırı aracı (LOLBin) harici web sitesi / URL başlatıyor");
        }

        // 3. Encoded / hidden / download-exec PowerShell or script cradles
        if (EncodedPowerShellRegex().IsMatch(cmd))
        {
            score += 55;
            hasHighMaliciousSignal = true;
            item.RiskReasons.Add("[+55] Gizli / şifreli PowerShell veya uzaktan kod indirme kalıbı tespit edildi");
        }

        // 4. Generic LOLBin usage in persistence (excluding benign inbox Windows tasks & VS/Node dev tools)
        bool isBenignInboxCmd = isWindowsInboxTask &&
            (cmd.Contains("hpatchmonTask.cmd", StringComparison.OrdinalIgnoreCase) ||
             cmd.Contains("sc.exe start", StringComparison.OrdinalIgnoreCase) ||
             cmd.Contains("MpCmdRun.exe", StringComparison.OrdinalIgnoreCase) ||
             cmd.Contains("OfficeC2RClient.exe", StringComparison.OrdinalIgnoreCase) ||
             cmd.Contains(@"%windir%\system32\rundll32.exe", StringComparison.OrdinalIgnoreCase));

        bool isDevCmd = cmd.Contains("wrangler dev", StringComparison.OrdinalIgnoreCase) ||
            cmd.Contains("agy-node.cmd", StringComparison.OrdinalIgnoreCase) ||
            cmd.Contains(@"Desktop\Projects\", StringComparison.OrdinalIgnoreCase);

        if (!isBenignInboxCmd && !isDevCmd && !hasHighMaliciousSignal &&
            item.Category is PersistenceCategory.Registry or PersistenceCategory.ScheduledTask or PersistenceCategory.StartupShortcut or PersistenceCategory.WmiPersistence &&
            GenericLolBinRegex().IsMatch(cmd))
        {
            score += 30;
            item.RiskReasons.Add("[+30] Kalıcılık noktasında sistem komut yorumlayıcısı (cmd/powershell/wscript/mshta/rundll32) kullanılıyor");
        }

        // 5. Category-specific high-risk vectors
        switch (item.Category)
        {
            case PersistenceCategory.Registry:
                ScoreRegistrySpecific(item, ref score, ref hasHighMaliciousSignal);
                break;
            case PersistenceCategory.ScheduledTask:
                ScoreTaskSpecific(item, isWindowsInboxTask, ref score, ref hasHighMaliciousSignal);
                break;
            case PersistenceCategory.StartupShortcut:
                ScoreShortcutSpecific(item, ref score, ref hasHighMaliciousSignal);
                break;
            case PersistenceCategory.WmiPersistence:
                ScoreWmiSpecific(item, ref score, ref hasHighMaliciousSignal);
                break;
            case PersistenceCategory.ProcessServiceNetwork:
                ScoreProcessServiceSpecific(item, isDevCmd, ref score, ref hasHighMaliciousSignal);
                break;
            case PersistenceCategory.BrowserIntegrity:
                ScoreBrowserSpecific(item, ref score, ref hasHighMaliciousSignal);
                break;
            case PersistenceCategory.SystemIntegrity:
                ScoreSystemSpecific(item, ref score, ref hasHighMaliciousSignal);
                break;
        }

        // 6. Username-matched persistence name (e.g., Run value or Task named "Administrator")
        if (item.Category is PersistenceCategory.Registry or PersistenceCategory.ScheduledTask &&
            item.Name.Equals(Environment.UserName, StringComparison.OrdinalIgnoreCase) &&
            (hasHighMaliciousSignal || GenericLolBinRegex().IsMatch(cmd)))
        {
            score += 20;
            hasHighMaliciousSignal = true;
            item.RiskReasons.Add($"[+20] Kayıt adı Windows kullanıcı adıyla birebir aynı ('{item.Name}') — bilinen adware kalıcılık deseni");
        }

        // 7. Suspicious execution directory (%Temp%, C:\Users\Public, Windows\Temp)
        if (!string.IsNullOrWhiteSpace(target) && HighRiskDirRegex().IsMatch(target) && !IsKnownTempBenign(target))
        {
            score += 25;
            item.RiskReasons.Add("[+25] Hedef dosya geçici veya genel klasörden (%Temp% / Public) çalışıyor");
        }

        // 8. Digital Signature Assessment
        switch (item.Signature.Status)
        {
            case SignatureStatus.InvalidSignature:
                score += 40;
                hasHighMaliciousSignal = true;
                item.RiskReasons.Add("[+40] Dosyanın dijital imzası geçersiz veya bozulmuş");
                break;
            case SignatureStatus.Unsigned:
                if (item.Category != PersistenceCategory.BrowserIntegrity && !isDevCmd)
                {
                    int unsignedWeight = (!string.IsNullOrWhiteSpace(target) &&
                        (target.Contains(@"\AppData\", StringComparison.OrdinalIgnoreCase) ||
                         target.Contains(@"\Temp\", StringComparison.OrdinalIgnoreCase) ||
                         target.Contains(@"\Public\", StringComparison.OrdinalIgnoreCase))) ? 20 : 12;
                    score += unsignedWeight;
                    item.RiskReasons.Add($"[+{unsignedWeight}] Hedef ikili dosya dijital olarak imzasız");
                }
                break;
            case SignatureStatus.FileMissing:
                if (item.Category is PersistenceCategory.Registry or PersistenceCategory.ScheduledTask or PersistenceCategory.StartupShortcut)
                {
                    score += 10;
                    item.RiskReasons.Add("[+10] Hedef dosya diskte bulunamıyor (yetim/kırık kalıcılık kaydı)");
                }
                break;
            case SignatureStatus.SignedMicrosoft:
                if (!hasHighMaliciousSignal)
                {
                    score = Math.Max(0, score - 20);
                }
                break;
            case SignatureStatus.SignedValid:
                if (!hasHighMaliciousSignal)
                {
                    score = Math.Max(0, score - 15);
                }
                break;
        }

        item.RiskScore = Math.Clamp(score, 0, 100);
        item.RiskLevel = item.RiskScore switch
        {
            >= 70 => RiskLevel.Critical,
            >= 40 => RiskLevel.Suspicious,
            >= 20 => RiskLevel.Info,
            _ => RiskLevel.Safe
        };
    }

    private static void ScoreRegistrySpecific(PersistenceItem item, ref int score, ref bool hasHighSignal)
    {
        if (item.SubCategory.Contains("Winlogon", StringComparison.OrdinalIgnoreCase))
        {
            score += 70;
            hasHighSignal = true;
            item.RiskReasons.Add("[+70] Varsayılan dışı Winlogon (Shell/Userinit/Taskman) değişikliği");
        }
        else if (item.SubCategory.Contains("CMD AutoRun", StringComparison.OrdinalIgnoreCase))
        {
            score += 55;
            hasHighSignal = true;
            item.RiskReasons.Add("[+55] Command Processor AutoRun tanımlı (her CMD açılışında gizli kod çalışır)");
        }
        else if (item.SubCategory.Contains("AppInit_DLLs", StringComparison.OrdinalIgnoreCase))
        {
            score += 55;
            hasHighSignal = true;
            item.RiskReasons.Add("[+55] AppInit_DLLs DLL enjeksiyon anahtarı dolu");
        }
        else if (item.SubCategory.Contains("Logon Script", StringComparison.OrdinalIgnoreCase))
        {
            score += 45;
            hasHighSignal = true;
            item.RiskReasons.Add("[+45] UserInitMprLogonScript oturum açma scripti tanımlı");
        }
        else if (item.SubCategory.Contains("IFEO Debugger", StringComparison.OrdinalIgnoreCase))
        {
            score += 28;
            item.RiskReasons.Add("[+28] IFEO Debugger yönlendirmesi (meşru mod yükleyici değilse süreç kaçırma riski)");
        }
        else if (item.SubCategory.Contains("Proxy", StringComparison.OrdinalIgnoreCase))
        {
            score += 40;
            item.RiskReasons.Add("[+40] Sistem Proxy / PAC yönlendirmesi aktif");
        }
    }

    private static void ScoreTaskSpecific(PersistenceItem item, bool isWindowsInboxTask, ref int score, ref bool hasHighSignal)
    {
        if (isWindowsInboxTask) return;

        // Spoofed XML Date vs real NTFS CreationTime (e.g., XML Date 2015-10-10 vs Disk 2026-11-19!)
        if (item.DeclaredDateUtc.HasValue && item.CreatedUtc.HasValue)
        {
            var yearGap = (item.CreatedUtc.Value - item.DeclaredDateUtc.Value).TotalDays / 365.25;
            if (yearGap >= 1.5)
            {
                score += 30;
                hasHighSignal = true;
                item.RiskReasons.Add(
                    $"[+30] Zaman anomalisi: XML tarihi ({item.DeclaredDateUtc.Value:yyyy-MM-dd}) dosya oluşturma tarihinden ({item.CreatedUtc.Value.ToLocalTime():yyyy-MM-dd}) {yearGap:F1} yıl eski");
            }
        }

        // Delayed Boot/Logon trigger or future-dated StartBoundary (10-day delay trick!)
        bool hasBootOrLogon = item.Metadata.TryGetValue("TaskHasBootOrLogon", out var bl) && bl == "True";
        bool hasDelay = item.Metadata.TryGetValue("TaskDelays", out var d) && !string.IsNullOrWhiteSpace(d);

        if (hasBootOrLogon && hasDelay)
        {
            score += 20;
            item.RiskReasons.Add($"[+20] Açılış/oturum tetikleyicisinde gecikme ({d}) tanımlı — tespit zorlaştırma tekniği");
        }

        if (item.CreatedUtc.HasValue && item.Metadata.TryGetValue("TaskStartBoundaries", out var sbs) && !string.IsNullOrWhiteSpace(sbs))
        {
            foreach (var part in sbs.Split(',', StringSplitOptions.RemoveEmptyEntries))
            {
                if (DateTime.TryParse(part, out var sbDt))
                {
                    var deltaDays = (sbDt.ToUniversalTime() - item.CreatedUtc.Value).TotalDays;
                    if (deltaDays >= 2 && deltaDays <= 60 && (hasBootOrLogon || !item.Signature.IsMicrosoft))
                    {
                        score += 20;
                        if (hasBootOrLogon) hasHighSignal = true;
                        item.RiskReasons.Add($"[+20] Görev oluşturulma tarihinden {deltaDays:F0} gün sonrasına ertelenmiş (gecikmeli aktivasyon hilesi)");
                        break;
                    }
                }
            }
        }
    }

    private static void ScoreShortcutSpecific(PersistenceItem item, ref int score, ref bool hasHighSignal)
    {
        bool isBrowser = item.Metadata.TryGetValue("IsBrowserShortcut", out var b) && b == "True";
        var args = item.Arguments ?? string.Empty;

        if (isBrowser && UrlOrExtArgRegex().IsMatch(args))
        {
            score += 70;
            hasHighSignal = true;
            item.RiskReasons.Add("[+70] Tarayıcı kısayoluna harici URL, proxy veya gizli eklenti argümanı enjekte edilmiş");
        }
        else if (item.Metadata.TryGetValue("ScriptPreview", out var preview) && !string.IsNullOrWhiteSpace(preview))
        {
            score += 25;
            item.RiskReasons.Add("[+25] Startup klasöründe çalıştırılabilir script dosyası mevcut");
            if (UrlOrExtArgRegex().IsMatch(preview) || RegAddRunRegex().IsMatch(preview))
            {
                score += 45;
                hasHighSignal = true;
                item.RiskReasons.Add("[+45] Startup script içeriğinde URL veya Registry kalıcılık komutu bulundu");
            }
        }
    }

    private static void ScoreWmiSpecific(PersistenceItem item, ref int score, ref bool hasHighSignal)
    {
        var cls = item.Metadata.GetValueOrDefault("WmiClass", string.Empty);
        if (cls is "CommandLineEventConsumer" or "ActiveScriptEventConsumer")
        {
            score += 75;
            hasHighSignal = true;
            item.RiskReasons.Add($"[+75] Dosyasız WMI kalıcılık tüketicisi ({cls}) tespit edildi — yüksek risk");
        }
        else if (cls == "__EventFilter")
        {
            score += 45;
            item.RiskReasons.Add("[+45] Standart dışı WMI __EventFilter aboneliği mevcut");
        }
    }

    private static void ScoreProcessServiceSpecific(PersistenceItem item, bool isDevCmd, ref int score, ref bool hasHighSignal)
    {
        if (item.Metadata.TryGetValue("IsFakeSvchost", out var fake) && fake == "True")
        {
            score += 85;
            hasHighSignal = true;
            item.RiskReasons.Add("[+85] System32 dışından çalışan sahte svchost.exe süreci!");
        }
        else if (item.SubCategory.StartsWith("Servis", StringComparison.OrdinalIgnoreCase))
        {
            if (GenericLolBinRegex().IsMatch(item.Command))
            {
                score += 55;
                hasHighSignal = true;
                item.RiskReasons.Add("[+55] Windows servisi doğrudan LOLBin/script çalıştırıyor");
            }
            else if (item.TargetPath.Contains(@"\Users\", StringComparison.OrdinalIgnoreCase))
            {
                score += 20;
                item.RiskReasons.Add("[+20] Windows servisi kullanıcı dizininden çalışıyor (kontrol edilmesi önerilir)");
            }
        }
        else if (item.SubCategory == "Çalışan Süreç" && !isDevCmd)
        {
            if (SuspiciousRuntimeCmdRegex().IsMatch(item.Command))
            {
                score += 35;
                item.RiskReasons.Add("[+35] Çalışan süreçte şüpheli komut satırı parametreleri var");
            }
        }
    }

    private static void ScoreBrowserSpecific(PersistenceItem item, ref int score, ref bool hasHighSignal)
    {
        var policyName = item.Metadata.GetValueOrDefault("PolicyName", string.Empty);
        if (policyName.Equals("ExtensionInstallForcelist", StringComparison.OrdinalIgnoreCase))
        {
            score += 60;
            hasHighSignal = true;
            item.RiskReasons.Add("[+60] Tarayıcıya Registry politikasıyla zorla eklenti yüklenmiş (ExtensionInstallForcelist)");
        }
        else if (policyName is "HomepageLocation" or "RestoreOnStartupURLs" or "DefaultSearchProviderSearchURL" or "ProxyServer" or "ProxyPacUrl")
        {
            score += 45;
            item.RiskReasons.Add($"[+45] Tarayıcı politikası ({policyName}) değiştirilmiş");
        }
        else if (item.Metadata.TryGetValue("ExtensionLocation", out var loc))
        {
            if (loc == "4")
            {
                score += 25;
                item.RiskReasons.Add("[+25] Paketlenmemiş (Unpacked) tarayıcı eklentisi yüklü");
            }
            else if (loc == "8")
            {
                score += 50;
                hasHighSignal = true;
                item.RiskReasons.Add("[+50] Politika üzerinden zorunlu yüklenmiş tarayıcı eklentisi");
            }
        }
    }

    private static void ScoreSystemSpecific(PersistenceItem item, ref int score, ref bool hasHighSignal)
    {
        if (item.Metadata.TryGetValue("DefenderAlert", out var defAlert))
        {
            if (defAlert == "RealtimeDisabled")
            {
                score += 75;
                hasHighSignal = true;
                item.RiskReasons.Add("[+75] Windows Defender Gerçek Zamanlı Koruma devre dışı bırakılmış!");
            }
            else
            {
                var exVal = item.Metadata.GetValueOrDefault("ExclusionValue", string.Empty);
                bool broad = exVal.Equals(@"C:\", StringComparison.OrdinalIgnoreCase) ||
                    exVal.Equals(@"C:", StringComparison.OrdinalIgnoreCase) ||
                    exVal.Contains("AppData", StringComparison.OrdinalIgnoreCase) ||
                    exVal.Contains("Temp", StringComparison.OrdinalIgnoreCase) ||
                    exVal.Equals(".exe", StringComparison.OrdinalIgnoreCase);
                score += broad ? 55 : 25;
                if (broad) hasHighSignal = true;
                item.RiskReasons.Add(broad
                    ? $"[+55] Geniş kapsamlı Windows Defender dışlaması ('{exVal}') — zararlı yazılımların sık kullandığı gizlenme yöntemi"
                    : $"[+25] Windows Defender dışlaması tanımlı ('{exVal}')");
            }
        }
        else if (item.SubCategory == "Hosts Yönlendirmesi")
        {
            bool blocksSecurity = SecurityDomainsRegex().IsMatch(item.Command);
            score += blocksSecurity ? 60 : 25;
            if (blocksSecurity) hasHighSignal = true;
            item.RiskReasons.Add(blocksSecurity
                ? "[+60] Hosts dosyası güvenlik/antivirüs alan adlarını engelliyor!"
                : "[+25] Hosts dosyasında özel alan adı yönlendirmesi mevcut");
        }
        else if (item.SubCategory == "PowerShell Profil Scripti")
        {
            score += 30;
            item.RiskReasons.Add("[+30] Her PowerShell açılışında otomatik çalışan profil scripti mevcut");
        }
        else if (item.Metadata.ContainsKey("LooseSuspiciousFile"))
        {
            score += 20;
            item.RiskReasons.Add("[+20] Temp / AppData / Public kök dizininde gevşek çalıştırılabilir dosya veya script");
        }
    }

    private static bool IsKnownTempBenign(string path) =>
        path.Contains("Autoruns.exe", StringComparison.OrdinalIgnoreCase);

    [GeneratedRegex(@"reg(\.exe)?\s+add\s+.*\\CurrentVersion\\Run", RegexOptions.IgnoreCase)]
    private static partial Regex RegAddRunRegex();

    [GeneratedRegex(@"(cmd(\.exe)?\s+/[ck]\s+.*start\s+.*(https?://|www\.)|mshta(\.exe)?\s+.*(https?://|www\.)|powershell(\.exe)?\s+.*Start-Process\s+.*(https?://|www\.))", RegexOptions.IgnoreCase)]
    private static partial Regex LolBinUrlLaunchRegex();

    [GeneratedRegex(@"(-enc\b|-encodedcommand\b|frombase64string|-w(indowstyle)?\s+hidden|downloadstring|invoke-expression|\biex\b|certutil\s+.*-urlcache|bitsadmin\s+.*transfer)", RegexOptions.IgnoreCase)]
    private static partial Regex EncodedPowerShellRegex();

    [GeneratedRegex(@"\b(cmd(\.exe)?\s+/[ck]|powershell(\.exe)?|pwsh(\.exe)?|wscript(\.exe)?|cscript(\.exe)?|mshta(\.exe)?|regsvr32(\.exe)?|certutil(\.exe)?|bitsadmin(\.exe)?)\b", RegexOptions.IgnoreCase)]
    private static partial Regex GenericLolBinRegex();

    [GeneratedRegex(@"https?://|www\.|--load-extension|--proxy-server", RegexOptions.IgnoreCase)]
    private static partial Regex UrlOrExtArgRegex();

    [GeneratedRegex(@"\\(Temp|Users\\Public)\\|Windows\\Temp\\", RegexOptions.IgnoreCase)]
    private static partial Regex HighRiskDirRegex();

    [GeneratedRegex(@"http://|https://|www\.|reg\s+add|-enc|hidden|bypass|downloadstring|start\s+", RegexOptions.IgnoreCase)]
    private static partial Regex SuspiciousRuntimeCmdRegex();

    [GeneratedRegex(@"virustotal|malwarebytes|kaspersky|eset|bitdefender|avast|avg\.com|windowsupdate|defender|microsoft\.com", RegexOptions.IgnoreCase)]
    private static partial Regex SecurityDomainsRegex();
}
