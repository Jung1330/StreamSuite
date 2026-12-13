# 🛡 StreamGuard

![AI Assisted](https://img.shields.io/badge/Built%20with-AI%20Assistance-6366F1?style=flat-square)
![.NET 10](https://img.shields.io/badge/.NET-10%20Windows%20WPF-38BDF8?style=flat-square)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0EA5E9?style=flat-square)

**StreamGuard**, Windows üzerindeki gizli kalıcılık noktalarını, kendini yenileyen adware/hijacker zincirlerini (`Task Scheduler → REG ADD → HKCU\Run`), tarayıcı kısayolu enjeksiyonlarını, WMI aboneliklerini ve şüpheli sistem değişikliklerini **tek tıkla tarayan, risk puanlayan ve güvenli karantina (Rollback) ile temizleyen** modern koyu temalı bir masaüstü güvenlik aracıdır.

> **Şeffaflık Notu:** Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / *Built with AI assistance.*

---

## ✨ Özellikler

* **7 Noktalı Paralel Kalıcılık Tarayıcısı**
  1. **Kayıt Defteri (Registry):** `HKCU`/`HKLM`/`WOW6432Node` altındaki `Run`, `RunOnce`, `AutorunsDisabled`, `Policies\Explorer\Run`, `Winlogon (Shell/Userinit/Taskman)`, `Command Processor\AutoRun`, `IFEO (Debugger)`, `AppInit_DLLs`, `UserInitMprLogonScript` ve Proxy yönlendirmeleri.
  2. **Görev Zamanlayıcı (Derin XML Analizi):** Tüm gizli ve görünür görevleri COM API ile tarar; XML `<Date>` vs gerçek NTFS `CreationTime` zaman anomalilerini, 10 gün gecikmeli `StartBoundary` / `BootTrigger + Delay` hilelerini ve `REG ADD` / LOLBin komutlarını yakalar.
  3. **Başlangıç & Tarayıcı Kısayolları (`.lnk`):** Kullanıcı/Genel Startup klasörleri + Masaüstü, Görev Çubuğu ve Başlat Menüsü tarayıcı kısayollarındaki gizli URL / `--load-extension` / `--proxy-server` enjeksiyonları.
  4. **WMI Kalıcılığı (`root\subscription`):** Dosyasız `CommandLineEventConsumer`, `ActiveScriptEventConsumer` ve özel `__EventFilter` kayıtları.
  5. **Süreçler, Servisler & Aktif Dış Ağ:** Sahte `svchost.exe`, `%Temp%`/`%AppData%`/`Public` altından çalışan imzasız süreç/servisler ve `GetExtendedTcpTable` ile PID eşlemeli aktif dış TCP bağlantıları.
  6. **Tarayıcı Bütünlüğü:** Chrome, Edge, Vivaldi, Brave, Opera, Firefox ve Floorp politikaları (`ExtensionInstallForcelist`, `HomepageLocation`), başlangıç URL'leri ve paketlenmemiş (unpacked/sideloaded) eklentiler.
  7. **Sistem Bütünlüğü:** `hosts` yönlendirmeleri, Windows Defender dışlamaları ve gerçek zamanlı koruma durumu, PowerShell `$PROFILE` kalıcılığı ve kök `Temp`/`AppData`/`Public` scriptleri.
* **Akıllı Risk Skorlama (0–100) + Authenticode Dijital İmza Doğrulama**
  * Yerel `WinVerifyTrust` + Windows Katalog (`.cat`) doğrulaması (ağ beklemesi olmadan anlık sonuç) ve SHA-256 özeti.
  * Her bulgu için anlaşılır Türkçe risk açıklamaları.
* **Tehdit Zinciri Çapraz İlişkilendirme (Cross-Link Graph)**
  * Bir `Scheduled Task` içinde `REG ADD ...\Run` geçiyorsa ilgili `Run` / `AutorunsDisabled` girdisiyle otomatik bağlar ve **"Tüm Zinciri Birlikte Temizle"** ile önce görevi, ardından Registry kaydını doğru sırayla temizler.
* **Güvenli Karantina & Tek Tık Geri Alma (Rollback)**
  * Registry değerlerini, Görev XML'lerini, kısayolları ve dosyaları (`.quarantined` uzantısıyla pasifleştirerek) `%LocalAppData%\StreamGuard\Quarantine` altında yedekler; tek tıkla geri yüklenebilir.
* **Baseline Diff (Anlık Görüntü Karşılaştırma)**
  * Sistem temizken anlık görüntü alıp sonradan eklenen (`+`), değiştirilen (`~`) veya kaldırılan (`-`) tüm kalıcılık girdilerini tek tıkla görün.
* **Canlı Bekçi (Watchdog) + Sistem Tepsisi (Tray)**
  * Native `RegNotifyChangeKeyValue` (`Run`/`RunOnce`) + `FileSystemWatcher` (`System32\Tasks` ve `Startup`) ile gerçek zamanlı izleme ve şüpheli değişiklikte anında Windows tepsi bildirimi.
* **VirusTotal SHA-256 Entegrasyonu**
  * Opsiyonel VirusTotal API v3 anahtarını **Windows DPAPI** (`ProtectedData`) ile yalnızca aktif kullanıcı oturumuna özel şifreleyerek saklar; anahtar olmadan da tek tıkla VirusTotal web raporunu açar.

---

## 🛠 Derleme ve Çalıştırma

### Gereksinimler
* Windows 10 / 11 (x64)
* [.NET 10 SDK](https://dotnet.microsoft.com/) (veya kurulu .NET 10 Desktop Runtime)

### Derleme
```powershell
dotnet build StreamGuard.slnx -c Release
```

### Headless Doğrulama & Regresyon Testleri (GUI Açmadan)
```powershell
dotnet run --project src\StreamGuard.Cli\StreamGuard.Cli.csproj -- --self-test
dotnet run --project src\StreamGuard.Cli\StreamGuard.Cli.csproj -- --scan
```

### Tek Dosya Release Yayını
```powershell
dotnet publish src\StreamGuard.App\StreamGuard.App.csproj -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o publish
```

---

## 📂 Proje Yapısı

```text
StreamGuard/
├── StreamGuard.slnx
├── README.md
└── src/
    ├── StreamGuard.Core/   # 7 tarayıcı, Authenticode, risk motoru, zincir korelatörü, karantina, baseline, watchdog, VT
    ├── StreamGuard.App/    # Modern koyu WPF arayüzü + Sistem Tepsisi (Tray) + tek tık UAC yükseltme
    └── StreamGuard.Cli/    # Headless konsol tarayıcısı ve otomatik regresyon test paketi
```

---

*Built with AI assistance / Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir.*
