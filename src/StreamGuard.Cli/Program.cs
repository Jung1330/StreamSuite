using System.Text;
using Microsoft.Win32;
using StreamGuard.Core.Analysis;
using StreamGuard.Core.Models;
using StreamGuard.Core.Scanners;
using StreamGuard.Core.Security;
using StreamGuard.Core.Services;

Console.OutputEncoding = Encoding.UTF8;

var mode = args.FirstOrDefault()?.ToLowerInvariant() ?? "--all";

if (mode is "--self-test" or "--all")
{
    int failures = await RunSelfTestsAsync();
    if (failures > 0)
    {
        Console.WriteLine($"\n[FAIL] {failures} regression test failed!");
        return 1;
    }
    Console.WriteLine("\n[PASS] All 7 headless regression tests passed!");
}

if (mode is "--scan" or "--all")
{
    await RunLiveScanAsync();
}

return 0;

static async Task RunLiveScanAsync()
{
    Console.WriteLine("\n================ STREAMGUARD LIVE HEADLESS SCAN ================");
    var orchestrator = new ScanOrchestrator();
    var progress = new Progress<ScanProgress>(p =>
        Console.WriteLine($"  [{p.CompletedSteps}/{p.TotalSteps}] {p.Stage}"));

    var report = await orchestrator.RunFullScanAsync(progress);

    Console.WriteLine($"\nMachine: {report.MachineName} | User: {report.UserName} | Elevated: {report.IsElevated}");
    Console.WriteLine($"Duration: {report.DurationMs} ms | Total: {report.TotalCount} | Critical: {report.CriticalCount} | Suspicious: {report.SuspiciousCount} | Info: {report.InfoCount} | Safe: {report.SafeCount} | Chains: {report.Chains.Count}");

    Console.WriteLine("\n--- Breakdown by Category ---");
    foreach (var grp in report.Items.GroupBy(i => i.CategoryDisplay))
    {
        Console.WriteLine($"  {grp.Key,-24}: {grp.Count(),3} items (Crit={grp.Count(x => x.RiskLevel == RiskLevel.Critical)}, Susp={grp.Count(x => x.RiskLevel == RiskLevel.Suspicious)}, Info={grp.Count(x => x.RiskLevel == RiskLevel.Info)})");
    }

    var notable = report.Items.Where(i => i.RiskScore >= 20).Take(15).ToList();
    Console.WriteLine($"\n--- Notable Items (RiskScore >= 20, showing {notable.Count}) ---");
    foreach (var item in notable)
    {
        Console.WriteLine($"  [{item.RiskScore,3} {item.RiskLevelDisplay,-8}] {item.SubCategory} | {item.Name}");
        Console.WriteLine($"       Loc: {item.Location}");
        Console.WriteLine($"       Cmd: {(item.Command.Length > 130 ? item.Command[..130] + "..." : item.Command)}");
        Console.WriteLine($"       Sig: {item.Signature.DisplayText} | Why: {item.ReasonsSummary}");
    }

    if (report.Chains.Count > 0)
    {
        Console.WriteLine("\n--- Threat Chains ---");
        foreach (var ch in report.Chains)
        {
            Console.WriteLine($"  {ch.ChainId}: {ch.Title} ({ch.Members.Count} members)");
            Console.WriteLine($"     {ch.LinkReason}");
        }
    }

    if (report.Warnings.Count > 0)
    {
        Console.WriteLine("\n--- Warnings ---");
        foreach (var w in report.Warnings) Console.WriteLine($"  ! {w}");
    }
}

static async Task<int> RunSelfTestsAsync()
{
    Console.WriteLine("================ STREAMGUARD HEADLESS SELF-TEST SUITE ================");
    int failures = 0;

    void Assert(bool cond, string name, string detail = "")
    {
        if (cond)
        {
            Console.WriteLine($"  [OK]   {name}{(string.IsNullOrEmpty(detail) ? "" : $" ({detail})")}");
        }
        else
        {
            failures++;
            Console.WriteLine($"  [FAIL] {name}{(string.IsNullOrEmpty(detail) ? "" : $" ({detail})")}");
        }
    }

    var scorer = new RiskScoringEngine();
    var correlator = new ChainCorrelator();
    var verifier = new AuthenticodeVerifier();

    // TEST 1: Synthetic vengvenger.org 10-day BootTrigger + REG ADD chain
    const string malwareTaskXml = """
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Date>2015-10-10T00:00:00.0000000</Date>
    <Author>WIN-TEST\Administrator</Author>
    <URI>\Administrator</URI>
  </RegistrationInfo>
  <Triggers>
    <BootTrigger>
      <StartBoundary>2026-11-29T00:00:00</StartBoundary>
      <Delay>PT15M</Delay>
    </BootTrigger>
  </Triggers>
  <Actions Context="Author">
    <Exec>
      <Command>cmd.exe</Command>
      <Arguments>/c REG ADD HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run /f /v Administrator /t REG_SZ /d "cmd.exe /c start www.vengvenger.org"</Arguments>
    </Exec>
  </Actions>
</Task>
""";
    var synthTask = ScheduledTaskScanner.ParseTaskXml(
        @"\Administrator",
        "Administrator",
        true,
        3,
        malwareTaskXml,
        fileCreatedUtcOverride: new DateTime(2026, 11, 19, 16, 33, 50, DateTimeKind.Utc),
        fileModifiedUtcOverride: new DateTime(2026, 11, 19, 16, 33, 50, DateTimeKind.Utc))!;
    synthTask.Signature = verifier.Verify(synthTask.TargetPath, computeHash: false);
    scorer.ScoreItem(synthTask);

    var synthRun = new PersistenceItem
    {
        Id = @"REG|HKCU\Software\Microsoft\Windows\CurrentVersion\Run|Administrator",
        Category = PersistenceCategory.Registry,
        SubCategory = "HKCU Run",
        Name = "Administrator",
        Location = @"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
        Command = "cmd.exe /c start www.vengvenger.org",
        TargetPath = PrivilegeHelper.ResolveExecutablePath("cmd.exe"),
        Arguments = "/c start www.vengvenger.org",
        CanQuarantine = true
    };
    synthRun.Signature = verifier.Verify(synthRun.TargetPath, computeHash: false);
    scorer.ScoreItem(synthRun);

    var chains = correlator.Correlate([synthTask, synthRun]);
    Assert(synthTask.RiskLevel == RiskLevel.Critical && synthTask.RiskScore >= 90,
        "Test 1a: Synthetic vengvenger Task scores Critical", $"Score={synthTask.RiskScore}, Reasons={synthTask.RiskReasons.Count}");
    Assert(synthTask.RiskReasons.Any(r => r.Contains("Zaman anomalisi")),
        "Test 1b: Spoofed XML Date (2015 vs 2026) detected");
    Assert(synthTask.RiskReasons.Any(r => r.Contains("ertelenmiş")),
        "Test 1c: 10-day delayed StartBoundary trick detected");
    Assert(synthRun.RiskLevel == RiskLevel.Critical && synthRun.RiskScore >= 75,
        "Test 1d: Linked HKCU Run entry scores Critical", $"Score={synthRun.RiskScore}");
    Assert(chains.Count == 1 && chains[0].PrimaryItemId == synthTask.Id && chains[0].LinkedItemIds.Contains(synthRun.Id),
        "Test 1e: ChainCorrelator links Task -> Run into single ThreatChain", chains.FirstOrDefault()?.Title ?? "none");

    // TEST 2: Hijacked Browser Shortcut detection
    var badLnk = new PersistenceItem
    {
        Id = "LNK|TestBrowser",
        Category = PersistenceCategory.StartupShortcut,
        SubCategory = "Masaüstü Kısayol (Tarayıcı)",
        Name = "Vivaldi.lnk",
        Location = @"C:\Users\Test\Desktop",
        Command = "\"vivaldi.exe\" https://evil-hijack.xyz",
        TargetPath = @"C:\Windows\System32\cmd.exe",
        Arguments = "https://evil-hijack.xyz",
        Metadata = new Dictionary<string, string> { ["IsBrowserShortcut"] = "True" }
    };
    scorer.ScoreItem(badLnk);
    Assert(badLnk.RiskLevel == RiskLevel.Critical && badLnk.RiskScore >= 70,
        "Test 2: Browser shortcut URL hijack scores Critical", $"Score={badLnk.RiskScore}");

    // TEST 3: Authenticode Catalog Verification & Safe Defaults
    var cmdPath = Path.Combine(Environment.SystemDirectory, "cmd.exe");
    var cmdSig = verifier.Verify(cmdPath, computeHash: true);
    Assert(cmdSig.Status == SignatureStatus.SignedMicrosoft && cmdSig.Sha256.Length == 64,
        "Test 3a: Windows cmd.exe catalog signature verified as SignedMicrosoft + SHA-256",
        $"Status={cmdSig.Status}, Signer={cmdSig.SignerName}, SHA={cmdSig.Sha256[..12]}...");

    var safeWinlogon = new PersistenceItem
    {
        Id = "REG|Winlogon|Shell",
        Category = PersistenceCategory.Registry,
        SubCategory = "HKLM Winlogon",
        Name = "Shell",
        Command = "explorer.exe",
        Metadata = new Dictionary<string, string> { ["IsWinlogonDefault"] = "True" }
    };
    scorer.ScoreItem(safeWinlogon);
    Assert(safeWinlogon.RiskScore == 0 && safeWinlogon.RiskLevel == RiskLevel.Safe,
        "Test 3b: Standard Winlogon Shell scores 0 (Safe)");

    // TEST 4: Quarantine & Rollback Round-Trip (Temp Registry + Temp File)
    var testRoot = Path.Combine(Path.GetTempPath(), $"StreamGuard_Test_{Guid.NewGuid():N}");
    const string testRegSubKey = @"Software\StreamGuard_SelfTest_Temp";
    try
    {
        var qm = new QuarantineManager(Path.Combine(testRoot, "Quarantine"));

        // 4a. Registry Quarantine + Rollback
        using (var k = Registry.CurrentUser.CreateSubKey(testRegSubKey, true))
        {
            k.SetValue("FakeAdware", "cmd.exe /c start www.test-example.invalid", RegistryValueKind.String);
        }

        var testRegItem = new PersistenceItem
        {
            Id = $"REG|HKCU\\{testRegSubKey}|FakeAdware",
            Category = PersistenceCategory.Registry,
            SubCategory = "Test Run",
            Name = "FakeAdware",
            Location = $"HKCU\\{testRegSubKey}",
            Command = "cmd.exe /c start www.test-example.invalid",
            CanQuarantine = true,
            RequiresAdminToClean = false,
            Metadata = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["RegistryHive"] = "HKCU",
                ["RegistryView"] = "Default",
                ["RegistrySubKey"] = testRegSubKey,
                ["RegistryValueName"] = "FakeAdware",
                ["RegistryValueKind"] = "String",
                ["RegistryRawValue"] = "cmd.exe /c start www.test-example.invalid"
            }
        };

        var qRes = qm.QuarantineItem(testRegItem);
        using (var kCheck = Registry.CurrentUser.OpenSubKey(testRegSubKey, false))
        {
            Assert(qRes.Success && kCheck?.GetValue("FakeAdware") is null,
                "Test 4a: Registry item quarantined and removed");
        }

        var rRes = qm.RestoreRecord(qRes.Record!.QuarantineId);
        using (var kCheck2 = Registry.CurrentUser.OpenSubKey(testRegSubKey, false))
        {
            var restoredVal = kCheck2?.GetValue("FakeAdware")?.ToString();
            Assert(rRes.Success && restoredVal == "cmd.exe /c start www.test-example.invalid",
                "Test 4b: Registry item restored identically from Quarantine");
        }

        // 4b. File Quarantine + Rollback
        var fakeScript = Path.Combine(testRoot, "dropper_test.bat");
        Directory.CreateDirectory(testRoot);
        File.WriteAllText(fakeScript, "@echo off\r\necho test");

        var testFileItem = new PersistenceItem
        {
            Id = $"FILE|{fakeScript}",
            Category = PersistenceCategory.SystemIntegrity,
            SubCategory = "Test Script",
            Name = "dropper_test.bat",
            Location = testRoot,
            Command = "@echo off",
            TargetPath = fakeScript,
            CanQuarantine = true,
            Metadata = new Dictionary<string, string> { ["FilePath"] = fakeScript }
        };

        var fqRes = qm.QuarantineItem(testFileItem);
        Assert(fqRes.Success && !File.Exists(fakeScript) && File.Exists(fqRes.Record!.BackupFilePath),
            "Test 4c: Script file moved safely into .quarantined backup");

        var frRes = qm.RestoreRecord(fqRes.Record!.QuarantineId);
        Assert(frRes.Success && File.Exists(fakeScript) && File.ReadAllText(fakeScript).Contains("echo test"),
            "Test 4d: Script file restored identically from Quarantine");

        // TEST 5: Baseline Diff Engine
        var bm = new BaselineManager(Path.Combine(testRoot, "Baselines"));
        var baseReport = new ScanReport
        {
            Items =
            [
                new PersistenceItem { Id = "REG|Keep", Name = "Keep", Command = "app1.exe" },
                new PersistenceItem { Id = "REG|Mod", Name = "Mod", Command = "old.exe" },
                new PersistenceItem { Id = "REG|Del", Name = "Del", Command = "gone.exe" }
            ]
        };
        var snap = bm.SaveBaseline("CleanTest", baseReport);
        var nextReport = new ScanReport
        {
            Items =
            [
                new PersistenceItem { Id = "REG|Keep", Name = "Keep", Command = "app1.exe" },
                new PersistenceItem { Id = "REG|Mod", Name = "Mod", Command = "hijacked.exe" },
                new PersistenceItem { Id = "REG|New", Name = "New", Command = "cmd.exe /c start www.evil.org", RiskScore = 90 }
            ]
        };
        var diff = bm.Compare(snap, nextReport);
        Assert(diff.AddedCount == 1 && diff.ModifiedCount == 1 && diff.RemovedCount == 1,
            "Test 5: Baseline Diff detects Added/Modified/Removed accurately",
            $"+{diff.AddedCount} ~{diff.ModifiedCount} -{diff.RemovedCount}");

        // TEST 6: Real-time Watchdog (RegNotifyChangeKeyValue + FileSystemWatcher)
        const string watchRegSubKey = @"Software\StreamGuard_WatchdogTest";
        var watchDir = Path.Combine(testRoot, "WatchDir");
        Directory.CreateDirectory(watchDir);
        using (var wk = Registry.CurrentUser.CreateSubKey(watchRegSubKey, true)) { }

        var detectedEvents = new List<WatchdogEvent>();
        using (var wd = new WatchdogService())
        {
            wd.EventDetected += ev => { lock (detectedEvents) detectedEvents.Add(ev); };
            wd.Start(extraTestRegistrySubKey: watchRegSubKey, extraTestWatchDir: watchDir);
            await Task.Delay(350);

            using (var wk = Registry.CurrentUser.OpenSubKey(watchRegSubKey, true)!)
            {
                wk.SetValue("MalwareTest", "cmd.exe /c start www.vengvenger.org", RegistryValueKind.String);
            }
            File.WriteAllText(Path.Combine(watchDir, "suspect.bat"), "cmd.exe /c start www.vengvenger.org");

            for (int i = 0; i < 20; i++)
            {
                await Task.Delay(150);
                lock (detectedEvents)
                {
                    if (detectedEvents.Any(e => e.Name == "MalwareTest") && detectedEvents.Any(e => e.Name == "suspect.bat"))
                        break;
                }
            }
            wd.Stop();
        }
        Registry.CurrentUser.DeleteSubKeyTree(watchRegSubKey, throwOnMissingSubKey: false);

        var regEv = detectedEvents.FirstOrDefault(e => e.Name == "MalwareTest");
        var fileEv = detectedEvents.FirstOrDefault(e => e.Name == "suspect.bat");
        Assert(regEv is not null && regEv.RiskLevel is RiskLevel.Critical or RiskLevel.Suspicious,
            "Test 6a: Watchdog RegNotifyChangeKeyValue caught live Run write",
            regEv is null ? "no event" : $"Score={regEv.RiskScore}, Kind={regEv.ChangeKind}");
        Assert(fileEv is not null,
            "Test 6b: Watchdog FileSystemWatcher caught live script drop",
            fileEv is null ? "no event" : $"Score={fileEv.RiskScore}, Kind={fileEv.ChangeKind}");

        // TEST 7: VirusTotal graceful no-key fallback
        var vt = new VirusTotalService();
        var vtRes = await vt.QueryHashAsync(cmdSig.Sha256);
        Assert(!string.IsNullOrWhiteSpace(vtRes.Permalink) && vtRes.Sha256 == cmdSig.Sha256,
            "Test 7: VirusTotal service returns valid permalink and graceful response", vtRes.Summary);
    }
    finally
    {
        try { Registry.CurrentUser.DeleteSubKeyTree(testRegSubKey, throwOnMissingSubKey: false); } catch { }
        try { if (Directory.Exists(testRoot)) Directory.Delete(testRoot, recursive: true); } catch { }
    }

    return failures;
}
