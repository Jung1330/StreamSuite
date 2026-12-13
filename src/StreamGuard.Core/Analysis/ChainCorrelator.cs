using System.Text.RegularExpressions;
using StreamGuard.Core.Models;

namespace StreamGuard.Core.Analysis;

/// <summary>
/// Detects cross-vector persistence chains such as:
///   Scheduled Task running `REG ADD HKCU\...\Run /v Name /d "payload"` -> linked to matching Registry Run/AutorunsDisabled entries.
///   Persistence item -> matching loose script/executable or active process / network connection.
/// </summary>
public sealed partial class ChainCorrelator
{
    public List<ThreatChain> Correlate(List<PersistenceItem> items)
    {
        var chains = new List<ThreatChain>();
        int chainSeq = 1;

        var regItems = items.Where(i => i.Category == PersistenceCategory.Registry).ToList();
        var procNetItems = items.Where(i => i.Category == PersistenceCategory.ProcessServiceNetwork).ToList();
        var sysFileItems = items.Where(i => i.Category == PersistenceCategory.SystemIntegrity && !string.IsNullOrWhiteSpace(i.TargetPath)).ToList();

        // 1. Task / WMI / Startup -> REG ADD ...\Run self-healing persistence chain
        var dropperCandidates = items.Where(i =>
            i.Category is PersistenceCategory.ScheduledTask or PersistenceCategory.WmiPersistence or PersistenceCategory.StartupShortcut &&
            RegAddExtractRegex().IsMatch(i.Command)).ToList();

        foreach (var primary in dropperCandidates)
        {
            var match = RegAddExtractRegex().Match(primary.Command);
            var regValueName = match.Groups["valname"].Value.Trim('"');
            var regPayload = match.Groups["payload"].Value.Trim('"');
            var domainMatch = DomainExtractRegex().Match(primary.Command);
            var domain = domainMatch.Success ? domainMatch.Value : string.Empty;

            var linked = new List<PersistenceItem>();
            foreach (var r in regItems)
            {
                bool sameName = !string.IsNullOrWhiteSpace(regValueName) &&
                    r.Name.Equals(regValueName, StringComparison.OrdinalIgnoreCase) &&
                    r.Location.Contains(@"\CurrentVersion\Run", StringComparison.OrdinalIgnoreCase);

                bool samePayload = !string.IsNullOrWhiteSpace(regPayload) &&
                    r.Command.Contains(regPayload, StringComparison.OrdinalIgnoreCase);

                bool sameDomain = !string.IsNullOrWhiteSpace(domain) &&
                    r.Command.Contains(domain, StringComparison.OrdinalIgnoreCase);

                if (sameName || samePayload || sameDomain)
                    linked.Add(r);
            }

            var chainId = $"CHAIN-{chainSeq++:000}";
            primary.ChainId = chainId;
            foreach (var l in linked)
            {
                l.ChainId = chainId;
                // Elevate linked Run entry if it wasn't already critical
                if (l.RiskScore < 75)
                {
                    l.RiskScore = Math.Max(l.RiskScore, 80);
                    l.RiskLevel = RiskLevel.Critical;
                }
                if (!l.RiskReasons.Any(r => r.Contains("Zincir", StringComparison.OrdinalIgnoreCase)))
                {
                    l.RiskReasons.Add($"[Zincir] '{primary.Name}' görevi bu Kayıt Defteri girdisini otomatik olarak yeniden oluşturuyor");
                }
            }

            var members = new List<PersistenceItem> { primary };
            members.AddRange(linked);

            var linkDesc = linked.Count > 0
                ? $"'{primary.Location}' görevi, {linked.Count} Kayıt Defteri Run girdisini ('{regValueName}') her açılışta yeniden yazıyor. Run kaydını tek başına silmek yeterli olmaz; tüm zincir birlikte temizlenmelidir."
                : $"'{primary.Location}' görevi Kayıt Defteri Run altına '{regValueName}' kaydını yeniden yazacak şekilde kurulmuş (hedef Run kaydı şu an silinmiş olsa bile bu görev bir sonraki tetiklemede geri getirecektir).";

            chains.Add(new ThreatChain
            {
                ChainId = chainId,
                Title = string.IsNullOrWhiteSpace(domain)
                    ? $"Kendini Yenileyen Kalıcılık Zinciri ({primary.Name})"
                    : $"Kendini Yenileyen Adware Zinciri ({primary.Name} → {domain})",
                Summary = $"{members.Count} bağlı bileşen • Önce '{primary.Name}' görevi, ardından Run kayıtları silinmeli.",
                LinkReason = linkDesc,
                Severity = RiskLevel.Critical,
                MaxRiskScore = members.Max(m => m.RiskScore),
                PrimaryItemId = primary.Id,
                LinkedItemIds = linked.Select(l => l.Id).ToList(),
                Members = members
            });
        }

        // 2. Suspicious Persistence -> Matching Active Process / External Network / Loose File
        var highRiskPersistence = items.Where(i =>
            i.RiskScore >= 40 &&
            string.IsNullOrEmpty(i.ChainId) &&
            !string.IsNullOrWhiteSpace(i.TargetPath) &&
            !IsCommonSystemBinary(i.TargetPath) &&
            i.Category is PersistenceCategory.Registry or PersistenceCategory.ScheduledTask or PersistenceCategory.StartupShortcut or PersistenceCategory.WmiPersistence).ToList();

        foreach (var p in highRiskPersistence)
        {
            var matched = new List<PersistenceItem>();
            matched.AddRange(procNetItems.Where(x =>
                !string.IsNullOrWhiteSpace(x.TargetPath) &&
                x.TargetPath.Equals(p.TargetPath, StringComparison.OrdinalIgnoreCase)));

            matched.AddRange(sysFileItems.Where(x =>
                x.TargetPath.Equals(p.TargetPath, StringComparison.OrdinalIgnoreCase)));

            if (matched.Count == 0) continue;

            var chainId = $"CHAIN-{chainSeq++:000}";
            p.ChainId = chainId;
            foreach (var m in matched) m.ChainId = chainId;

            var members = new List<PersistenceItem> { p };
            members.AddRange(matched);

            chains.Add(new ThreatChain
            {
                ChainId = chainId,
                Title = $"Aktif Kalıcılık + Süreç/Dosya Zinciri ({p.Name})",
                Summary = $"{members.Count} bileşen aynı ikili dosyayı ({Path.GetFileName(p.TargetPath)}) kullanıyor.",
                LinkReason = $"'{p.Location}' kalıcılık noktası ile aktif çalışan süreç/dosya aynı hedefe işaret ediyor: {p.TargetPath}",
                Severity = members.Max(m => m.RiskLevel),
                MaxRiskScore = members.Max(m => m.RiskScore),
                PrimaryItemId = p.Id,
                LinkedItemIds = matched.Select(m => m.Id).ToList(),
                Members = members
            });
        }

        return chains;
    }

    private static bool IsCommonSystemBinary(string path)
    {
        var file = Path.GetFileName(path);
        return file.Equals("cmd.exe", StringComparison.OrdinalIgnoreCase)
            || file.Equals("powershell.exe", StringComparison.OrdinalIgnoreCase)
            || file.Equals("rundll32.exe", StringComparison.OrdinalIgnoreCase)
            || file.Equals("wscript.exe", StringComparison.OrdinalIgnoreCase)
            || file.Equals("mshta.exe", StringComparison.OrdinalIgnoreCase)
            || file.Equals("svchost.exe", StringComparison.OrdinalIgnoreCase);
    }

    [GeneratedRegex(@"reg(\.exe)?\s+add\s+[^\s]+\\CurrentVersion\\Run[^\s]*.*?/v\s+(?<valname>""[^""]+""|\S+)(?:.*?/d\s+(?<payload>""[^""]+""|\S+))?", RegexOptions.IgnoreCase)]
    private static partial Regex RegAddExtractRegex();

    [GeneratedRegex(@"(?:https?://)?(?:www\.)?[a-z0-9\-]+\.(?:org|com|net|info|xyz|top|ru|cc|biz|club|site|online)", RegexOptions.IgnoreCase)]
    private static partial Regex DomainExtractRegex();
}
