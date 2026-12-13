# StreamLimitPC

**StreamLimitPC**, Windows 10/11 üzerinde yalnızca seçtiğin uygulama(lar)ın internete erişmesine izin veren, geri kalan tüm programların gelen ve giden ağ trafiğini çekirdek düzeyinde (**Windows Filtering Platform — WFP**) anında kesen modern bir **Tauri v2 + Rust Arka Plan Servisi** uygulamasıdır.

---

## Öne Çıkan Özellikler

- **Saf Whitelist / Çekirdek Düzeyinde İzolasyon (WFP):** IPv4 ve IPv6 için hem giden (`ALE_AUTH_CONNECT_V4/V6`) hem gelen (`ALE_AUTH_RECV_ACCEPT_V4/V6`) tüm bağlantıları kendi özel WFP alt katmanında filtreler. Windows Güvenlik Duvarı kurallarına dokunmaz.
- **İnternetsiz Kalma Riski Sıfır (`FWPM_SESSION_FLAG_DYNAMIC`):** Tüm kurallar dinamik WFP oturumunda çalışır. Servis kapatıldığında, çöktüğünde veya bilgisayar yeniden başladığında Windows çekirdeği tüm engelleme kurallarını otomatik siler.
- **Mevcut Bağlantıları Anında Kesme:** İzolasyon açıldığında Steam, tarayıcı, Windows Update gibi arka planda halihazırda devam eden indirmelerin aktif TCP bağlantılarını anında sonlandırır (`SetTcpEntry`).
- **Sistem Kritik Süreç Koruması:** İzinli uygulamaların sorunsuz çalışması için DNS (`svchost.exe` port 53), DHCP (`67/68`, `546/547`), ICMP/IPv6 NDP ve Loopback trafiğini otomatik korur (Windows Update ve telemetri yine engellenir). İsteğe bağlı LAN (NDI/NAS) desteği içerir.
- **Çoklu Uygulama & Profil Sistemi:** OBS + Oyun gibi birden fazla uygulamayı aynı anda izinli seçebilir, profiller arasında anlık geçiş yapabilir, `.exe` sürükle-bırak yapabilir ve `+ Klasör` ile yardımcı `.exe` dosyalarını (örn. `obs-browser-page.exe`) tek tıkla ekleyebilirsin.
- **Canlı Engellenen Trafik Akışı (WFP NetEvents):** İzolasyon sırasında hangi uygulamanın hangi IP:Port'a bağlanmaya çalışıp engellendiğini anlık gör ve gerekirse tek tıkla izin ver.
- **VPN / WARP Algılama:** Cloudflare WARP veya aktif VPN servisi çalışıyorsa seni uyarır ve tünelin kopmaması için tek tıkla izin vermeni sağlar.
- **Arka Plan Windows Servisi + Sistem Tepsisi:** Tek tıkla Windows Servisi olarak kurulabilir (UAC istemeden otomatik başlar) veya tek seferlik yönetici modunda çalıştırılabilir.

---

## Mimari

```text
StreamLimitPC/
├── crates/
│   ├── streamlimit-core/     # WFP motoru, TCP sonlandırıcı, süreç/soket/ikon/hız tarayıcı, yapılandırma
│   └── streamlimit-service/  # Yönetici yetkili arka plan servisi (Windows Service + Standalone + Named Pipe IPC)
├── src-tauri/                # Tauri v2 masaüstü kabuğu, Sistem Tepsisi, IPC istemcisi
├── ui/                       # Modern koyu tema Web UI (HTML/CSS/JS — sıfır Node.js bağımlılığı)
└── scripts/                  # Release derleme, servis kurulum ve canlı izolasyon testi betikleri
```

---

## Derleme ve Çalıştırma

### Gereksinimler
- Windows 10 / 11 (64-bit)
- Rust (`rustc` & `cargo`) + MSVC Build Tools
- Microsoft Edge WebView2 (Windows 11'de yerleşik gelir)

### Release Derleme
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```
Derleme sonrası `dist\streamlimit-ui.exe` ve `dist\streamlimit-service.exe` dosyaları oluşur.

### Kullanım
1. `dist\streamlimit-ui.exe` dosyasını çalıştır.
2. **Çalışan Uygulamalar** sekmesinden, **+ .exe Dosyası Ekle** ile veya `.exe` dosyasını pencereye sürükleyip bırakarak izinli uygulamalarını ekle.
3. **İzolasyonu Başlat** butonuna bas (servis kurulu değilse tek seferlik yönetici izni ister; istersen **Sistem & Servis** sekmesinden Windows Servisi olarak kurabilirsin).
4. Acil durum kapatma kısayolu: `Ctrl + Shift + U` veya Sistem Tepsisi sağ tık → **Acil Durum: Tüm İnterneti Aç**.

### Otomatik Canlı İzolasyon Testi
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\test-isolation.ps1
```

### Komut Satırı (Servis)
```powershell
# Windows Servisi olarak kur ve başlat (Yönetici PowerShell)
.\dist\streamlimit-service.exe --install

# Servisi kaldır
.\dist\streamlimit-service.exe --uninstall

# Acil durum tüm engelleri kaldır
.\dist\streamlimit-service.exe --emergency-unlock
```

---

## Lisans

[MIT](LICENSE)
