using StreamGuard.Core.Models;

namespace StreamGuard.Core.Scanners;

public interface IPersistenceScanner
{
    string DisplayName { get; }
    PersistenceCategory Category { get; }
    Task<ScannerOutput> ScanAsync(CancellationToken ct = default);
}

public sealed class ScannerOutput
{
    public List<PersistenceItem> Items { get; set; } = [];
    public List<string> Warnings { get; set; } = [];
}
