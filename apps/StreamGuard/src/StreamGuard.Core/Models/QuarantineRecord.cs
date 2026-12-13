namespace StreamGuard.Core.Models;

public sealed class QuarantineRecord
{
    public string QuarantineId { get; set; } = Guid.NewGuid().ToString("N")[..12];
    public DateTime QuarantinedAtUtc { get; set; } = DateTime.UtcNow;
    public string ItemId { get; set; } = string.Empty;
    public PersistenceCategory Category { get; set; }
    public string SubCategory { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Command { get; set; } = string.Empty;
    public int RiskScore { get; set; }
    public string ActionTaken { get; set; } = string.Empty;
    public string? BackupFilePath { get; set; }
    public Dictionary<string, string> Metadata { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public bool IsRestored { get; set; }
    public DateTime? RestoredAtUtc { get; set; }

    public string StatusDisplay => IsRestored ? "Geri Yüklendi" : "Karantinada";
}

public sealed class OperationResult
{
    public bool Success { get; set; }
    public string Message { get; set; } = string.Empty;
    public bool NeedsAdminElevation { get; set; }
    public QuarantineRecord? Record { get; set; }

    public static OperationResult Ok(string msg, QuarantineRecord? record = null) =>
        new() { Success = true, Message = msg, Record = record };

    public static OperationResult Fail(string msg, bool needsAdmin = false) =>
        new() { Success = false, Message = msg, NeedsAdminElevation = needsAdmin };
}
