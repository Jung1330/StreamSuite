using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Input;
using StreamGuard.Core.Models;
using StreamGuard.Core.Security;
using StreamGuard.Core.Services;

namespace StreamGuard.App.ViewModels;

public sealed class RelayCommand(Action<object?> execute, Func<object?, bool>? canExecute = null) : ICommand
{
    public bool CanExecute(object? parameter) => canExecute?.Invoke(parameter) ?? true;
    public void Execute(object? parameter) => execute(parameter);
    public event EventHandler? CanExecuteChanged
    {
        add => CommandManager.RequerySuggested += value;
        remove => CommandManager.RequerySuggested -= value;
    }
}

public sealed class MainViewModel : INotifyPropertyChanged, IDisposable
{
    private readonly ScanOrchestrator _orchestrator = new();
    private readonly QuarantineManager _quarantine = new();
    private readonly BaselineManager _baselines = new();
    private readonly VirusTotalService _vt = new();
    private readonly WatchdogService _watchdog = new();

    private ScanReport? _lastReport;
    private string _activeTab = "Scan";
    private bool _isScanning;
    private int _scanProgressValue;
    private int _scanProgressMax = 9;
    private string _statusMessage = "Sistem taramaya hazır.";
    private string _searchQuery = string.Empty;
    private string _riskFilter = "All";
    private string _categoryFilter = "Tümü";
    private PersistenceItem? _selectedItem;
    private VirusTotalResult? _selectedVtResult;
    private bool _isQueryingVt;
    private string _newBaselineLabel = string.Empty;
    private BaselineSnapshot? _selectedBaseline;
    private BaselineDiffResult? _lastDiff;
    private bool _isWatchdogRunning;
    private bool _minimizeToTrayOnClose = true;
    private string _watchdogStatus = "Canlı Bekçi pasif (Run, RunOnce, Tasks ve Startup izlenebilir).";
    private bool _hasVtApiKey;
    private string _vtKeyStatusText = string.Empty;

    public event PropertyChangedEventHandler? PropertyChanged;
    public event Action<WatchdogEvent>? WatchdogBalloonRequested;

    public ObservableCollection<PersistenceItem> FilteredItems { get; } = [];
    public ObservableCollection<ThreatChain> ThreatChains { get; } = [];
    public ObservableCollection<QuarantineRecord> QuarantineRecords { get; } = [];
    public ObservableCollection<BaselineSnapshot> SavedBaselines { get; } = [];
    public ObservableCollection<BaselineDiffEntry> DiffEntries { get; } = [];
    public ObservableCollection<WatchdogEvent> WatchdogEvents { get; } = [];
    public ObservableCollection<string> ScanWarnings { get; } = [];

    public List<string> CategoryFilterOptions { get; } =
    [
        "Tümü",
        "Kayıt Defteri",
        "Görev Zamanlayıcı",
        "Başlangıç & Kısayol",
        "WMI Kalıcılığı",
        "Süreç / Servis / Ağ",
        "Tarayıcı Bütünlüğü",
        "Sistem Bütünlüğü"
    ];

    public bool IsElevated => PrivilegeHelper.IsElevated();
    public string ElevationBadgeText => IsElevated ? "YÖNETİCİ YETKİLİ" : "STANDART YETKİ (UAC Gerekebilir)";

    public string ActiveTab
    {
        get => _activeTab;
        set { if (Set(ref _activeTab, value)) OnPropertyChanged(nameof(ActiveTab)); }
    }

    public bool IsScanning
    {
        get => _isScanning;
        set => Set(ref _isScanning, value);
    }

    public int ScanProgressValue
    {
        get => _scanProgressValue;
        set => Set(ref _scanProgressValue, value);
    }

    public int ScanProgressMax
    {
        get => _scanProgressMax;
        set => Set(ref _scanProgressMax, value);
    }

    public string StatusMessage
    {
        get => _statusMessage;
        set => Set(ref _statusMessage, value);
    }

    public string SearchQuery
    {
        get => _searchQuery;
        set { if (Set(ref _searchQuery, value)) ApplyFilters(); }
    }

    public string RiskFilter
    {
        get => _riskFilter;
        set { if (Set(ref _riskFilter, value)) ApplyFilters(); }
    }

    public string CategoryFilter
    {
        get => _categoryFilter;
        set { if (Set(ref _categoryFilter, value)) ApplyFilters(); }
    }

    public PersistenceItem? SelectedItem
    {
        get => _selectedItem;
        set
        {
            if (Set(ref _selectedItem, value))
            {
                SelectedVtResult = null;
                OnPropertyChanged(nameof(HasSelectedItem));
                OnPropertyChanged(nameof(HasSelectedSha256));
            }
        }
    }

    public bool HasSelectedItem => SelectedItem is not null;
    public bool HasSelectedSha256 => !string.IsNullOrWhiteSpace(SelectedItem?.Signature.Sha256);

    public VirusTotalResult? SelectedVtResult
    {
        get => _selectedVtResult;
        set => Set(ref _selectedVtResult, value);
    }

    public bool IsQueryingVt
    {
        get => _isQueryingVt;
        set => Set(ref _isQueryingVt, value);
    }

    public string NewBaselineLabel
    {
        get => _newBaselineLabel;
        set => Set(ref _newBaselineLabel, value);
    }

    public BaselineSnapshot? SelectedBaseline
    {
        get => _selectedBaseline;
        set => Set(ref _selectedBaseline, value);
    }

    public BaselineDiffResult? LastDiff
    {
        get => _lastDiff;
        set
        {
            if (Set(ref _lastDiff, value))
            {
                OnPropertyChanged(nameof(DiffSummaryText));
            }
        }
    }

    public string DiffSummaryText => LastDiff is null
        ? "Henüz karşılaştırma yapılmadı."
        : $"'{LastDiff.BaselineLabel}' ile fark: +{LastDiff.AddedCount} Yeni • ~{LastDiff.ModifiedCount} Değişen • -{LastDiff.RemovedCount} Kaldırılan";

    public bool IsWatchdogRunning
    {
        get => _isWatchdogRunning;
        set
        {
            if (Set(ref _isWatchdogRunning, value))
                OnPropertyChanged(nameof(WatchdogButtonText));
        }
    }

    public string WatchdogButtonText => IsWatchdogRunning ? "Canlı Bekçiyi Durdur" : "Canlı Bekçiyi Başlat";

    public bool MinimizeToTrayOnClose
    {
        get => _minimizeToTrayOnClose;
        set => Set(ref _minimizeToTrayOnClose, value);
    }

    public string WatchdogStatus
    {
        get => _watchdogStatus;
        set => Set(ref _watchdogStatus, value);
    }

    public bool HasVtApiKey
    {
        get => _hasVtApiKey;
        set => Set(ref _hasVtApiKey, value);
    }

    public string VtKeyStatusText
    {
        get => _vtKeyStatusText;
        set => Set(ref _vtKeyStatusText, value);
    }

    public int TotalCount => _lastReport?.TotalCount ?? 0;
    public int CriticalCount => _lastReport?.CriticalCount ?? 0;
    public int SuspiciousCount => _lastReport?.SuspiciousCount ?? 0;
    public int ChainCount => ThreatChains.Count;
    public bool HasNoChains => ThreatChains.Count == 0;
    public string LastScanMeta => _lastReport is null
        ? "Henüz tarama yapılmadı"
        : $"Son tarama: {_lastReport.ScannedAtUtc.ToLocalTime():HH:mm:ss} • {_lastReport.DurationMs} ms • {_lastReport.TotalCount} kayıt";

    public ICommand RunScanCommand { get; }
    public ICommand SetTabCommand { get; }
    public ICommand SetRiskFilterCommand { get; }
    public ICommand QuarantineSelectedCommand { get; }
    public ICommand QuarantineChainCommand { get; }
    public ICommand RestoreQuarantineCommand { get; }
    public ICommand QueryVirusTotalCommand { get; }
    public ICommand OpenVirusTotalWebCommand { get; }
    public ICommand OpenTargetLocationCommand { get; }
    public ICommand CopyCommandTextCommand { get; }
    public ICommand CopySha256Command { get; }
    public ICommand SaveBaselineCommand { get; }
    public ICommand CompareBaselineCommand { get; }
    public ICommand DeleteBaselineCommand { get; }
    public ICommand ToggleWatchdogCommand { get; }
    public ICommand ClearWatchdogEventsCommand { get; }
    public ICommand RestartElevatedCommand { get; }
    public ICommand OpenAppDataFolderCommand { get; }
    public ICommand ExportReportJsonCommand { get; }

    public MainViewModel()
    {
        RunScanCommand = new RelayCommand(_ => _ = RunScanAsync(), _ => !IsScanning);
        SetTabCommand = new RelayCommand(p => { if (p is string t) ActiveTab = t; });
        SetRiskFilterCommand = new RelayCommand(p => { if (p is string f) RiskFilter = f; });
        QuarantineSelectedCommand = new RelayCommand(_ => _ = QuarantineSelectedAsync(), _ => SelectedItem?.CanQuarantine == true);
        QuarantineChainCommand = new RelayCommand(p => { if (p is ThreatChain c) _ = QuarantineChainAsync(c); });
        RestoreQuarantineCommand = new RelayCommand(p => { if (p is QuarantineRecord r && !r.IsRestored) RestoreRecord(r); });
        QueryVirusTotalCommand = new RelayCommand(_ => _ = QuerySelectedVirusTotalAsync(), _ => HasSelectedSha256 && !IsQueryingVt);
        OpenVirusTotalWebCommand = new RelayCommand(_ => OpenVirusTotalInBrowser(), _ => HasSelectedSha256);
        OpenTargetLocationCommand = new RelayCommand(_ => OpenTargetInExplorer(), _ => !string.IsNullOrWhiteSpace(SelectedItem?.TargetPath));
        CopyCommandTextCommand = new RelayCommand(_ => CopyText(SelectedItem?.Command), _ => !string.IsNullOrWhiteSpace(SelectedItem?.Command));
        CopySha256Command = new RelayCommand(_ => CopyText(SelectedItem?.Signature.Sha256), _ => HasSelectedSha256);
        SaveBaselineCommand = new RelayCommand(_ => SaveCurrentBaseline(), _ => _lastReport is not null);
        CompareBaselineCommand = new RelayCommand(_ => RunBaselineDiff(), _ => _lastReport is not null && SelectedBaseline is not null);
        DeleteBaselineCommand = new RelayCommand(_ => DeleteSelectedBaseline(), _ => SelectedBaseline is not null);
        ToggleWatchdogCommand = new RelayCommand(_ => ToggleWatchdog());
        ClearWatchdogEventsCommand = new RelayCommand(_ => WatchdogEvents.Clear());
        RestartElevatedCommand = new RelayCommand(_ => RestartAsAdmin());
        OpenAppDataFolderCommand = new RelayCommand(_ => OpenFolder(PrivilegeHelper.AppDataRoot));
        ExportReportJsonCommand = new RelayCommand(_ => ExportReportJson(), _ => _lastReport is not null);

        _watchdog.EventDetected += OnWatchdogEvent;
        _watchdog.StatusChanged += s => RunOnUi(() => WatchdogStatus = s);

        RefreshQuarantineList();
        RefreshBaselines();
        RefreshVtKeyStatus();
    }

    public async Task RunScanAsync()
    {
        if (IsScanning) return;
        IsScanning = true;
        StatusMessage = "Sistemdeki tüm kalıcılık noktaları taranıyor...";

        try
        {
            var prog = new Progress<ScanProgress>(p =>
            {
                ScanProgressMax = p.TotalSteps;
                ScanProgressValue = p.CompletedSteps;
                StatusMessage = p.Stage;
            });

            _lastReport = await _orchestrator.RunFullScanAsync(prog);

            ThreatChains.Clear();
            foreach (var chain in _lastReport.Chains)
                ThreatChains.Add(chain);

            ScanWarnings.Clear();
            foreach (var w in _lastReport.Warnings)
                ScanWarnings.Add(w);

            ApplyFilters();
            NotifyScanStatsChanged();

            StatusMessage = _lastReport.CriticalCount > 0
                ? $"Tarama bitti: {_lastReport.CriticalCount} KRİTİK, {_lastReport.SuspiciousCount} şüpheli bulgu ({_lastReport.DurationMs} ms)."
                : $"Tarama tamamlandı: Kritik tehdit yok ({_lastReport.TotalCount} kayıt, {_lastReport.DurationMs} ms).";
        }
        catch (Exception ex)
        {
            StatusMessage = $"Tarama hatası: {ex.Message}";
        }
        finally
        {
            IsScanning = false;
            CommandManager.InvalidateRequerySuggested();
        }
    }

    private void ApplyFilters()
    {
        FilteredItems.Clear();
        if (_lastReport is null) return;

        var q = SearchQuery.Trim();
        foreach (var item in _lastReport.Items)
        {
            bool riskMatch = RiskFilter switch
            {
                "Threats" => item.RiskLevel is RiskLevel.Critical or RiskLevel.Suspicious,
                "Critical" => item.RiskLevel == RiskLevel.Critical,
                "Suspicious" => item.RiskLevel == RiskLevel.Suspicious,
                "Info" => item.RiskLevel == RiskLevel.Info,
                "Safe" => item.RiskLevel == RiskLevel.Safe,
                _ => true
            };
            if (!riskMatch) continue;

            if (CategoryFilter != "Tümü" && !item.CategoryDisplay.Equals(CategoryFilter, StringComparison.OrdinalIgnoreCase))
                continue;

            if (!string.IsNullOrEmpty(q))
            {
                bool textMatch = item.Name.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || item.Location.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || item.Command.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || item.SubCategory.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || item.Signature.SignerName.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || item.Signature.Sha256.Contains(q, StringComparison.OrdinalIgnoreCase)
                    || item.ReasonsSummary.Contains(q, StringComparison.OrdinalIgnoreCase);
                if (!textMatch) continue;
            }

            FilteredItems.Add(item);
        }

        if (SelectedItem is not null && !FilteredItems.Contains(SelectedItem))
            SelectedItem = FilteredItems.FirstOrDefault();
    }

    private async Task QuarantineSelectedAsync()
    {
        var item = SelectedItem;
        if (item is null) return;

        var confirm = System.Windows.MessageBox.Show(
            $"Şu kalıcılık kaydı güvenli şekilde yedeklenerek temizlenecek:\n\n" +
            $"Ad: {item.Name}\nKonum: {item.Location}\nKomut: {item.Command}\n\n" +
            $"İsterseniz 'Karantina & Geri Al' sekmesinden tek tıkla geri yükleyebilirsiniz. Devam edilsin mi?",
            "StreamGuard — Güvenli Karantina",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (confirm != MessageBoxResult.Yes) return;

        var res = await _quarantine.QuarantineItemAsync(item);
        StatusMessage = res.Message;

        if (res.Success)
        {
            RefreshQuarantineList();
            await RunScanAsync();
        }
        else if (res.NeedsAdminElevation)
        {
            PromptElevation(res.Message);
        }
        else
        {
            System.Windows.MessageBox.Show(res.Message, "StreamGuard", MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private async Task QuarantineChainAsync(ThreatChain chain)
    {
        var confirm = System.Windows.MessageBox.Show(
            $"'{chain.Title}' zincirindeki {chain.Members.Count} bağlı bileşen doğru sırayla (önce Görev/WMI, sonra Registry Run) yedeklenerek temizlenecek.\n\nDevam edilsin mi?",
            "StreamGuard — Tehdit Zinciri Temizliği",
            MessageBoxButton.YesNo,
            MessageBoxImage.Warning);

        if (confirm != MessageBoxResult.Yes) return;

        var results = await _quarantine.QuarantineChainAsync(chain);
        var okCount = results.Count(r => r.Success);
        var needsAdmin = results.Any(r => r.NeedsAdminElevation);

        RefreshQuarantineList();

        if (needsAdmin)
        {
            var errMsg = string.Join("\n", results.Where(r => !r.Success).Select(r => "• " + r.Message));
            PromptElevation($"Bazı adımlar Yönetici yetkisi gerektiriyor ({okCount}/{results.Count} temizlendi):\n{errMsg}");
        }
        else
        {
            StatusMessage = $"Zincir temizliği tamamlandı: {okCount}/{results.Count} bileşen karantinaya alındı.";
        }

        await RunScanAsync();
    }

    private void RestoreRecord(QuarantineRecord rec)
    {
        var confirm = System.Windows.MessageBox.Show(
            $"'{rec.Name}' kaydı orijinal konumuna geri yüklenecek:\n{rec.Location}\n\nOnaylıyor musunuz?",
            "StreamGuard — Karantinadan Geri Yükle",
            MessageBoxButton.YesNo,
            MessageBoxImage.Question);

        if (confirm != MessageBoxResult.Yes) return;

        var res = _quarantine.RestoreRecord(rec.QuarantineId);
        StatusMessage = res.Message;
        RefreshQuarantineList();

        if (!res.Success)
        {
            if (res.NeedsAdminElevation) PromptElevation(res.Message);
            else System.Windows.MessageBox.Show(res.Message, "StreamGuard", MessageBoxButton.OK, MessageBoxImage.Error);
        }
        else
        {
            _ = RunScanAsync();
        }
    }

    private async Task QuerySelectedVirusTotalAsync()
    {
        var sha = SelectedItem?.Signature.Sha256;
        if (string.IsNullOrWhiteSpace(sha)) return;

        IsQueryingVt = true;
        StatusMessage = $"VirusTotal sorgulanıyor ({sha[..12]}...)";
        try
        {
            SelectedVtResult = await _vt.QueryHashAsync(sha);
            StatusMessage = $"VirusTotal: {SelectedVtResult.Summary}";
        }
        finally
        {
            IsQueryingVt = false;
            CommandManager.InvalidateRequerySuggested();
        }
    }

    private void OpenVirusTotalInBrowser()
    {
        var sha = SelectedItem?.Signature.Sha256;
        if (string.IsNullOrWhiteSpace(sha)) return;
        try
        {
            Process.Start(new ProcessStartInfo($"https://www.virustotal.com/gui/file/{sha}") { UseShellExecute = true });
        }
        catch { }
    }

    private void OpenTargetInExplorer()
    {
        var path = SelectedItem?.TargetPath;
        if (string.IsNullOrWhiteSpace(path)) return;
        try
        {
            if (File.Exists(path))
                Process.Start("explorer.exe", $"/select,\"{path}\"");
            else if (Directory.Exists(path))
                Process.Start("explorer.exe", $"\"{path}\"");
        }
        catch { }
    }

    private void SaveCurrentBaseline()
    {
        if (_lastReport is null) return;
        var snap = _baselines.SaveBaseline(NewBaselineLabel, _lastReport);
        NewBaselineLabel = string.Empty;
        RefreshBaselines();
        SelectedBaseline = SavedBaselines.FirstOrDefault(b => b.Id == snap.Id);
        StatusMessage = $"Temiz anlık görüntü kaydedildi: '{snap.Label}' ({snap.ItemCount} kalıcı kayıt).";
    }

    private void RunBaselineDiff()
    {
        if (_lastReport is null || SelectedBaseline is null) return;
        LastDiff = _baselines.Compare(SelectedBaseline, _lastReport);
        DiffEntries.Clear();
        foreach (var e in LastDiff.Entries)
            DiffEntries.Add(e);

        StatusMessage = DiffSummaryText;
    }

    private void DeleteSelectedBaseline()
    {
        if (SelectedBaseline is null) return;
        _baselines.DeleteBaseline(SelectedBaseline.Id);
        RefreshBaselines();
        DiffEntries.Clear();
        LastDiff = null;
        StatusMessage = "Seçili Baseline silindi.";
    }

    private void ToggleWatchdog()
    {
        if (IsWatchdogRunning)
        {
            _watchdog.Stop();
            IsWatchdogRunning = false;
        }
        else
        {
            _watchdog.Start();
            IsWatchdogRunning = true;
        }
    }

    private void OnWatchdogEvent(WatchdogEvent ev)
    {
        RunOnUi(() =>
        {
            WatchdogEvents.Insert(0, ev);
            while (WatchdogEvents.Count > 250) WatchdogEvents.RemoveAt(WatchdogEvents.Count - 1);

            if (ev.RiskLevel is RiskLevel.Critical or RiskLevel.Suspicious)
            {
                StatusMessage = $"[CANLI BEKÇİ UYARISI] {ev.Source}: {ev.Name} ({ev.RiskScore}/100)";
                WatchdogBalloonRequested?.Invoke(ev);
            }
        });
    }

    public void SaveVirusTotalApiKey(string apiKey)
    {
        SecretStore.SaveVirusTotalApiKey(apiKey);
        RefreshVtKeyStatus();
        StatusMessage = HasVtApiKey
            ? "VirusTotal API anahtarı Windows DPAPI ile şifrelenerek kaydedildi."
            : "VirusTotal API anahtarı kaldırıldı.";
    }

    private void RefreshVtKeyStatus()
    {
        HasVtApiKey = SecretStore.HasVirusTotalApiKey();
        VtKeyStatusText = HasVtApiKey
            ? "Durum: API anahtarı DPAPI ile şifreli olarak kayıtlı."
            : "Durum: API anahtarı kayıtlı değil (yalnızca tarayıcı linki kullanılabilir).";
    }

    private void RefreshQuarantineList()
    {
        QuarantineRecords.Clear();
        foreach (var r in _quarantine.LoadRecords())
            QuarantineRecords.Add(r);
    }

    private void RefreshBaselines()
    {
        SavedBaselines.Clear();
        foreach (var b in _baselines.ListBaselines())
            SavedBaselines.Add(b);
        if (SelectedBaseline is null)
            SelectedBaseline = SavedBaselines.FirstOrDefault();
    }

    private void ExportReportJson()
    {
        if (_lastReport is null) return;
        var dlg = new Microsoft.Win32.SaveFileDialog
        {
            Filter = "JSON Rapor (*.json)|*.json",
            FileName = $"StreamGuard_Report_{DateTime.Now:yyyyMMdd_HHmmss}.json"
        };
        if (dlg.ShowDialog() == true)
        {
            var json = JsonSerializer.Serialize(_lastReport, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(dlg.FileName, json);
            StatusMessage = $"Rapor dışa aktarıldı: {dlg.FileName}";
        }
    }

    private void PromptElevation(string reason)
    {
        var ask = System.Windows.MessageBox.Show(
            $"{reason}\n\nStreamGuard şimdi Yönetici yetkisiyle yeniden başlatılsın mı?",
            "Yönetici Yetkisi (UAC) Gerekli",
            MessageBoxButton.YesNo,
            MessageBoxImage.Information);

        if (ask == MessageBoxResult.Yes) RestartAsAdmin();
    }

    private void RestartAsAdmin()
    {
        if (PrivilegeHelper.TryRestartElevated())
        {
            _watchdog.Stop();
            System.Windows.Application.Current.Shutdown();
        }
    }

    private static void OpenFolder(string path)
    {
        try
        {
            Directory.CreateDirectory(path);
            Process.Start("explorer.exe", $"\"{path}\"");
        }
        catch { }
    }

    private void CopyText(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        try
        {
            System.Windows.Clipboard.SetText(text);
            StatusMessage = "Panoya kopyalandı.";
        }
        catch { }
    }

    private void NotifyScanStatsChanged()
    {
        OnPropertyChanged(nameof(TotalCount));
        OnPropertyChanged(nameof(CriticalCount));
        OnPropertyChanged(nameof(SuspiciousCount));
        OnPropertyChanged(nameof(ChainCount));
        OnPropertyChanged(nameof(HasNoChains));
        OnPropertyChanged(nameof(LastScanMeta));
    }

    private static void RunOnUi(Action action)
    {
        var disp = System.Windows.Application.Current?.Dispatcher;
        if (disp is null || disp.CheckAccess()) action();
        else disp.BeginInvoke(action);
    }

    private bool Set<T>(ref T field, T value, [CallerMemberName] string? prop = null)
    {
        if (EqualityComparer<T>.Default.Equals(field, value)) return false;
        field = value;
        OnPropertyChanged(prop);
        return true;
    }

    private void OnPropertyChanged([CallerMemberName] string? prop = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(prop));

    public void Dispose() => _watchdog.Dispose();
}
