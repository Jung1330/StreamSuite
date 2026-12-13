using System.Text.Json;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Services;

public sealed class BaselineManager
{
    private static readonly JsonSerializerOptions JsonOpts = new() { WriteIndented = true };

    public string BaselinesDir { get; }

    public BaselineManager(string? customDir = null)
    {
        BaselinesDir = customDir ?? Path.Combine(PrivilegeHelper.AppDataRoot, "Baselines");
        Directory.CreateDirectory(BaselinesDir);
    }

    public BaselineSnapshot SaveBaseline(string label, ScanReport report)
    {
        // Persist durable persistence items (exclude ephemeral PID-only network/process churn)
        var durableItems = report.Items
            .Where(i => !(i.Category == PersistenceCategory.ProcessServiceNetwork &&
                          (i.Id.StartsWith("NET|", StringComparison.OrdinalIgnoreCase) ||
                           i.Id.StartsWith("PROC|", StringComparison.OrdinalIgnoreCase))))
            .ToList();

        var snap = new BaselineSnapshot
        {
            Id = Guid.NewGuid().ToString("N")[..10],
            Label = string.IsNullOrWhiteSpace(label) ? $"Temiz Görüntü {DateTime.Now:dd.MM HH:mm}" : label.Trim(),
            CreatedAtUtc = DateTime.UtcNow,
            ItemCount = durableItems.Count,
            Items = durableItems
        };

        var file = Path.Combine(BaselinesDir, $"baseline_{snap.Id}.json");
        File.WriteAllText(file, JsonSerializer.Serialize(snap, JsonOpts));
        return snap;
    }

    public List<BaselineSnapshot> ListBaselines()
    {
        var list = new List<BaselineSnapshot>();
        if (!Directory.Exists(BaselinesDir)) return list;

        foreach (var file in Directory.EnumerateFiles(BaselinesDir, "baseline_*.json"))
        {
            try
            {
                var snap = JsonSerializer.Deserialize<BaselineSnapshot>(File.ReadAllText(file), JsonOpts);
                if (snap is not null) list.Add(snap);
            }
            catch { /* ignore corrupted snapshot */ }
        }

        return list.OrderByDescending(s => s.CreatedAtUtc).ToList();
    }

    public bool DeleteBaseline(string baselineId)
    {
        var file = Path.Combine(BaselinesDir, $"baseline_{baselineId}.json");
        if (!File.Exists(file)) return false;
        File.Delete(file);
        return true;
    }

    public BaselineDiffResult Compare(BaselineSnapshot baseline, ScanReport currentReport)
    {
        var currentDurable = currentReport.Items
            .Where(i => !(i.Category == PersistenceCategory.ProcessServiceNetwork &&
                          (i.Id.StartsWith("NET|", StringComparison.OrdinalIgnoreCase) ||
                           i.Id.StartsWith("PROC|", StringComparison.OrdinalIgnoreCase))))
            .ToList();

        var baseMap = baseline.Items.GroupBy(i => i.Id, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var currMap = currentDurable.GroupBy(i => i.Id, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        var entries = new List<BaselineDiffEntry>();

        // Added & Modified
        foreach (var (id, curr) in currMap)
        {
            if (!baseMap.TryGetValue(id, out var prev))
            {
                entries.Add(new BaselineDiffEntry
                {
                    ChangeType = DiffChangeType.Added,
                    CurrentItem = curr,
                    ChangeSummary = $"Baseline sonrası yeni eklendi: {curr.Location} → {curr.Command}"
                });
            }
            else if (!string.Equals(prev.Command, curr.Command, StringComparison.Ordinal) ||
                     !string.Equals(prev.Signature.Sha256, curr.Signature.Sha256, StringComparison.OrdinalIgnoreCase))
            {
                var reason = !string.Equals(prev.Command, curr.Command, StringComparison.Ordinal)
                    ? $"Komut değişti: '{prev.Command}' → '{curr.Command}'"
                    : $"Dosya SHA-256 değişti: {prev.Signature.Sha256[..Math.Min(12, prev.Signature.Sha256.Length)]} → {curr.Signature.Sha256[..Math.Min(12, curr.Signature.Sha256.Length)]}";

                entries.Add(new BaselineDiffEntry
                {
                    ChangeType = DiffChangeType.Modified,
                    CurrentItem = curr,
                    BaselineItem = prev,
                    ChangeSummary = reason
                });
            }
        }

        // Removed
        foreach (var (id, prev) in baseMap)
        {
            if (!currMap.ContainsKey(id))
            {
                entries.Add(new BaselineDiffEntry
                {
                    ChangeType = DiffChangeType.Removed,
                    BaselineItem = prev,
                    ChangeSummary = $"Baseline'da mevcuttu, artık sistemde yok: {prev.Location}"
                });
            }
        }

        return new BaselineDiffResult
        {
            BaselineId = baseline.Id,
            BaselineLabel = baseline.Label,
            BaselineCreatedAtUtc = baseline.CreatedAtUtc,
            ComparedAtUtc = DateTime.UtcNow,
            Entries = entries
                .OrderBy(e => e.ChangeType)
                .ThenByDescending(e => e.DisplayItem.RiskScore)
                .ToList()
        };
    }
}
