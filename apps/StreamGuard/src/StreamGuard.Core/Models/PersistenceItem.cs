namespace StreamGuard.Core.Models;

public enum PersistenceCategory
{
    Registry,
    ScheduledTask,
    StartupShortcut,
    WmiPersistence,
    ProcessServiceNetwork,
    BrowserIntegrity,
    SystemIntegrity
}

public enum RiskLevel
{
    Safe = 0,
    Info = 1,
    Suspicious = 2,
    Critical = 3
}

public enum SignatureStatus
{
    NotApplicable,
    SignedMicrosoft,
    SignedValid,
    Unsigned,
    InvalidSignature,
    FileMissing
}

public sealed class SignatureInfo
{
    public SignatureStatus Status { get; set; } = SignatureStatus.NotApplicable;
    public string SignerName { get; set; } = string.Empty;
    public string Sha256 { get; set; } = string.Empty;
    public bool IsMicrosoft => Status == SignatureStatus.SignedMicrosoft;
    public bool IsTrusted => Status is SignatureStatus.SignedMicrosoft or SignatureStatus.SignedValid;

    public string DisplayText => Status switch
    {
        SignatureStatus.SignedMicrosoft => string.IsNullOrWhiteSpace(SignerName) ? "Microsoft İmzalı" : $"Microsoft ({SignerName})",
        SignatureStatus.SignedValid => string.IsNullOrWhiteSpace(SignerName) ? "Geçerli İmza" : $"İmzalı: {SignerName}",
        SignatureStatus.Unsigned => "İmzasız",
        SignatureStatus.InvalidSignature => "Geçersiz / Bozuk İmza",
        SignatureStatus.FileMissing => "Hedef Dosya Yok",
        _ => "-"
    };
}

public sealed class PersistenceItem
{
    public string Id { get; set; } = string.Empty;
    public PersistenceCategory Category { get; set; }
    public string SubCategory { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Location { get; set; } = string.Empty;
    public string Command { get; set; } = string.Empty;
    public string TargetPath { get; set; } = string.Empty;
    public string Arguments { get; set; } = string.Empty;

    public int RiskScore { get; set; }
    public RiskLevel RiskLevel { get; set; } = RiskLevel.Safe;
    public List<string> RiskReasons { get; set; } = [];

    public SignatureInfo Signature { get; set; } = new();

    public DateTime? CreatedUtc { get; set; }
    public DateTime? ModifiedUtc { get; set; }
    public DateTime? DeclaredDateUtc { get; set; }

    public bool CanQuarantine { get; set; }
    public bool RequiresAdminToClean { get; set; }
    public string? ChainId { get; set; }

    public Dictionary<string, string> Metadata { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public string CategoryDisplay => Category switch
    {
        PersistenceCategory.Registry => "Kayıt Defteri",
        PersistenceCategory.ScheduledTask => "Görev Zamanlayıcı",
        PersistenceCategory.StartupShortcut => "Başlangıç & Kısayol",
        PersistenceCategory.WmiPersistence => "WMI Kalıcılığı",
        PersistenceCategory.ProcessServiceNetwork => "Süreç / Servis / Ağ",
        PersistenceCategory.BrowserIntegrity => "Tarayıcı Bütünlüğü",
        PersistenceCategory.SystemIntegrity => "Sistem Bütünlüğü",
        _ => Category.ToString()
    };

    public string RiskLevelDisplay => RiskLevel switch
    {
        RiskLevel.Critical => "KRİTİK",
        RiskLevel.Suspicious => "ŞÜPHELİ",
        RiskLevel.Info => "BİLGİ",
        _ => "GÜVENLİ"
    };

    public string ReasonsSummary => RiskReasons.Count == 0
        ? "Anomali tespit edilmedi."
        : string.Join(" • ", RiskReasons);
}
