using System.Diagnostics;
using StreamGuard.Core.Analysis;
using StreamGuard.Core.Models;
using StreamGuard.Core.Scanners;
using StreamGuard.Core.Security;

namespace StreamGuard.Core.Services;

public sealed record ScanProgress(string Stage, int CompletedSteps, int TotalSteps);

public sealed class ScanOrchestrator
{
    private readonly List<IPersistenceScanner> _scanners;
    private readonly AuthenticodeVerifier _verifier;
    private readonly RiskScoringEngine _scorer;
    private readonly ChainCorrelator _correlator;

    public ScanOrchestrator(
        AuthenticodeVerifier? verifier = null,
        RiskScoringEngine? scorer = null,
        ChainCorrelator? correlator = null)
    {
        _verifier = verifier ?? new AuthenticodeVerifier();
        _scorer = scorer ?? new RiskScoringEngine();
        _correlator = correlator ?? new ChainCorrelator();
        _scanners =
        [
            new RegistryScanner(),
            new ScheduledTaskScanner(),
            new StartupShortcutScanner(),
            new WmiPersistenceScanner(),
            new ProcessServiceNetworkScanner(),
            new BrowserIntegrityScanner(),
            new SystemIntegrityScanner()
        ];
    }

    public async Task<ScanReport> RunFullScanAsync(IProgress<ScanProgress>? progress = null, CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var report = new ScanReport
        {
            ScannedAtUtc = DateTime.UtcNow,
            MachineName = Environment.MachineName,
            UserName = Environment.UserName,
            IsElevated = PrivilegeHelper.IsElevated()
        };

        int totalSteps = _scanners.Count + 2; // 7 scanners + signature/scoring + chain correlation
        int completed = 0;

        progress?.Report(new ScanProgress("7 kalıcılık noktası paralel taranıyor...", 0, totalSteps));

        var scanTasks = _scanners.Select(async scanner =>
        {
            var res = await scanner.ScanAsync(ct).ConfigureAwait(false);
            var done = Interlocked.Increment(ref completed);
            progress?.Report(new ScanProgress($"Tamamlandı: {scanner.DisplayName}", done, totalSteps));
            return res;
        }).ToList();

        var outputs = await Task.WhenAll(scanTasks).ConfigureAwait(false);

        foreach (var o in outputs)
        {
            report.Items.AddRange(o.Items);
            report.Warnings.AddRange(o.Warnings);
        }

        // Verify signatures & compute SHA-256 hashes in parallel, then score
        progress?.Report(new ScanProgress("Dijital imzalar (Authenticode) ve risk skorları hesaplanıyor...", completed, totalSteps));
        await Task.Run(() =>
        {
            Parallel.ForEach(report.Items, new ParallelOptions { MaxDegreeOfParallelism = 6, CancellationToken = ct }, item =>
            {
                if (!string.IsNullOrWhiteSpace(item.TargetPath) &&
                    item.Category != PersistenceCategory.BrowserIntegrity)
                {
                    item.Signature = _verifier.Verify(item.TargetPath, computeHash: true);
                }
                _scorer.ScoreItem(item);
            });
        }, ct).ConfigureAwait(false);

        completed++;
        progress?.Report(new ScanProgress("Tehdit zincirleri çapraz ilişkilendiriliyor...", completed, totalSteps));

        report.Chains = _correlator.Correlate(report.Items);

        // Sort: Critical -> Suspicious -> Info -> Safe, highest score first
        report.Items = report.Items
            .OrderByDescending(i => i.RiskScore)
            .ThenByDescending(i => !string.IsNullOrEmpty(i.ChainId))
            .ThenBy(i => i.Category)
            .ThenBy(i => i.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        sw.Stop();
        report.DurationMs = sw.ElapsedMilliseconds;
        progress?.Report(new ScanProgress($"Tarama tamamlandı ({report.TotalCount} kayıt, {sw.ElapsedMilliseconds} ms)", totalSteps, totalSteps));

        return report;
    }
}
