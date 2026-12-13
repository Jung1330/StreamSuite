using System.ComponentModel;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using StreamGuard.App.ViewModels;
using StreamGuard.Core.Models;
using Forms = System.Windows.Forms;

namespace StreamGuard.App;

public partial class MainWindow : Window
{
    private readonly MainViewModel _vm;
    private Forms.NotifyIcon? _trayIcon;
    private bool _reallyClosing;

    public MainWindow()
    {
        InitializeComponent();
        _vm = new MainViewModel();
        DataContext = _vm;

        _vm.WatchdogBalloonRequested += OnWatchdogBalloonRequested;
        SourceInitialized += (_, _) => EnableDarkTitleBar();
        Loaded += async (_, _) =>
        {
            InitializeTrayIcon();
            await _vm.RunScanAsync();
        };
        Closing += MainWindow_Closing;
        Closed += (_, _) =>
        {
            _vm.Dispose();
            if (_trayIcon is not null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
        };
    }

    private void InitializeTrayIcon()
    {
        _trayIcon = new Forms.NotifyIcon
        {
            Text = "StreamGuard — Canlı Kalıcılık Bekçisi",
            Icon = SystemIcons.Shield,
            Visible = true
        };

        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add("StreamGuard'ı Aç", null, (_, _) => ShowFromTray());
        menu.Items.Add("Çıkış", null, (_, _) =>
        {
            _reallyClosing = true;
            Close();
        });
        _trayIcon.ContextMenuStrip = menu;
        _trayIcon.DoubleClick += (_, _) => ShowFromTray();
    }

    private void ShowFromTray()
    {
        Dispatcher.Invoke(() =>
        {
            Show();
            WindowState = WindowState.Normal;
            Activate();
        });
    }

    private void OnWatchdogBalloonRequested(WatchdogEvent ev)
    {
        if (_trayIcon is null) return;
        var tipIcon = ev.RiskLevel == RiskLevel.Critical ? Forms.ToolTipIcon.Error : Forms.ToolTipIcon.Warning;
        _trayIcon.ShowBalloonTip(
            5000,
            $"StreamGuard Uyarısı ({ev.RiskScore}/100)",
            $"{ev.Source}: {ev.Name} ({ev.ChangeKind})\n{ev.Command}",
            tipIcon);
    }

    private void MainWindow_Closing(object? sender, CancelEventArgs e)
    {
        if (!_reallyClosing && _vm.IsWatchdogRunning && _vm.MinimizeToTrayOnClose)
        {
            e.Cancel = true;
            Hide();
            _trayIcon?.ShowBalloonTip(
                3000,
                "StreamGuard Arka Planda Çalışıyor",
                "Canlı Kalıcılık Bekçisi sistem tepsisinde izlemeye devam ediyor.",
                Forms.ToolTipIcon.Info);
        }
    }

    private void SaveVtKey_Click(object sender, RoutedEventArgs e)
    {
        _vm.SaveVirusTotalApiKey(VtKeyBox.Password);
        VtKeyBox.Clear();
    }

    private void ClearVtKey_Click(object sender, RoutedEventArgs e)
    {
        _vm.SaveVirusTotalApiKey(string.Empty);
        VtKeyBox.Clear();
    }

    private void EnableDarkTitleBar()
    {
        try
        {
            var hwnd = new WindowInteropHelper(this).Handle;
            int useDark = 1;
            _ = DwmSetWindowAttribute(hwnd, 20, ref useDark, sizeof(int));
        }
        catch { }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
}
