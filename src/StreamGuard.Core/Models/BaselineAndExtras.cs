namespace StreamGuard.Core.Models;

public enum DiffChangeType
{
    Added,
    Modified,
    Removed
}

public sealed class BaselineSnapshot
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];
    public string Label { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public int ItemCount { get; set; }
    public List<PersistenceItem> Items { get; set; } = [];

    public string DisplayTitle => $"{Label} ({CreatedAtUtc.ToLocalTime():dd.MM.yyyy HH:mm} • {ItemCount} kayıt)";
}

public sealed class BaselineDiffEntry
{
    public DiffChangeType ChangeType { get; set; }
    public PersistenceItem? CurrentItem { get; set; }
    public PersistenceItem? BaselineItem { get; set; }
    public string ChangeSummary { get; set; } = string.Empty;

    public PersistenceItem DisplayItem => CurrentItem ?? BaselineItem!;

    public string ChangeTypeDisplay => ChangeType switch
    {
        DiffChangeType.Added => "+ YENİ EKLENDİ",
        DiffChangeType.Modified => "~ DEĞİŞTİRİLDİ",
        DiffChangeType.Removed => "- KALDIRILDI",
        _ => ChangeType.ToString()
    };
}

public sealed class BaselineDiffResult
{
    public string BaselineId { get; set; } = string.Empty;
    public string BaselineLabel { get; set; } = string.Empty;
    public DateTime BaselineCreatedAtUtc { get; set; }
    public DateTime ComparedAtUtc { get; set; } = DateTime.UtcNow;
    public List<BaselineDiffEntry> Entries { get; set; } = [];

    public int AddedCount => Entries.Count(e => e.ChangeType == DiffChangeType.Added);
    public int ModifiedCount => Entries.Count(e => e.ChangeType == DiffChangeType.Modified);
    public int RemovedCount => Entries.Count(e => e.ChangeType == DiffChangeType.Removed);
}

public sealed class WatchdogEvent
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10];
    public DateTime TimestampUtc { get; set; } = DateTime.UtcNow;
    public string Source { get; set; } = string.Empty;
    public string ChangeKind { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Command { get; set; } = string.Empty;
    public int RiskScore { get; set; }
    public RiskLevel RiskLevel { get; set; } = RiskLevel.Info;
    public List<string> Reasons { get; set; } = [];

    public string LocalTimeDisplay => TimestampUtc.ToLocalTime().ToString("HH:mm:ss");
    public string ReasonsSummary => Reasons.Count == 0 ? "-" : string.Join(" • ", Reasons);
}

public sealed class VirusTotalResult
{
    public string Sha256 { get; set; } = string.Empty;
    public bool Found { get; set; }
    public int Malicious { get; set; }
    public int Suspicious { get; set; }
    public int Harmless { get; set; }
    public int Undetected { get; set; }
    public string MeaningfulName { get; set; } = string.Empty;
    public string Permalink => string.IsNullOrWhiteSpace(Sha256)
        ? string.Empty
        : $"https://www.virustotal.com/gui/file/{Sha256}";
    public string ErrorMessage { get; set; } = string.Empty;
    public DateTime QueriedAtUtc { get; set; } = DateTime.UtcNow;

    public int TotalEngines => Malicious + Suspicious + Harmless + Undetected;

    public string Summary => !string.IsNullOrWhiteSpace(ErrorMessage)
        ? ErrorMessage
        : !Found
            ? "VirusTotal veritabanında kayıt bulunamadı."
            : $"{Malicious}/{TotalEngines} motor zararlı, {Suspicious} şüpheli işaretledi.";
}
