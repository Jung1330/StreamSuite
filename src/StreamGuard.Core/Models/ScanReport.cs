namespace StreamGuard.Core.Models;

public sealed class ThreatChain
{
    public string ChainId { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Summary { get; set; } = string.Empty;
    public string LinkReason { get; set; } = string.Empty;
    public RiskLevel Severity { get; set; } = RiskLevel.Suspicious;
    public int MaxRiskScore { get; set; }
    public string PrimaryItemId { get; set; } = string.Empty;
    public List<string> LinkedItemIds { get; set; } = [];
    public List<PersistenceItem> Members { get; set; } = [];
}

public sealed class ScanReport
{
    public DateTime ScannedAtUtc { get; set; } = DateTime.UtcNow;
    public string MachineName { get; set; } = Environment.MachineName;
    public string UserName { get; set; } = Environment.UserName;
    public bool IsElevated { get; set; }
    public long DurationMs { get; set; }
    public List<PersistenceItem> Items { get; set; } = [];
    public List<ThreatChain> Chains { get; set; } = [];
    public List<string> Warnings { get; set; } = [];

    public int TotalCount => Items.Count;
    public int CriticalCount => Items.Count(i => i.RiskLevel == RiskLevel.Critical);
    public int SuspiciousCount => Items.Count(i => i.RiskLevel == RiskLevel.Suspicious);
    public int InfoCount => Items.Count(i => i.RiskLevel == RiskLevel.Info);
    public int SafeCount => Items.Count(i => i.RiskLevel == RiskLevel.Safe);
}
