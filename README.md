# StreamDownloader

> 🤖 *Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*

Windows 10/11 için çoklu bağlantılı (parçalı), açık kaynaklı, modern indirme yöneticisi ve **Chrome / Edge / Brave / Firefox** tarayıcı uzantısı.

*A modern, open-source, multi-connection download manager for Windows 10/11 built with Rust + Tauri v2 + React, paired with Chrome/Chromium and Firefox browser extensions.*

---

## Özellikler / Features

- **Çoklu Bağlantılı Parçalı İndirme (Multi-Part Engine):** `HEAD` / `Range: bytes=0-0` kontrolü ile dosyayı 1–16 (varsayılan 8) parçaya bölerek `tokio` task'larıyla paralel indirir; `Accept-Ranges` yoksa tek bağlantıya otomatik geçer.
- **Magnet & Torrent Desteği (`aria2c`):** `magnet:?` bağlantıları ve `.torrent` dosyaları (yerel dosya seçici, sürükle-bırak, pano algılama ve tarayıcı uzantısı) tam desteklenir; ilk kullanımda resmi taşınabilir `aria2c.exe` otomatik indirilir.
- **Kompakt İndirme Penceresi:** Tarayıcıdan indirme geldiğinde ana pencereyi açmadan ekran ortasında ayrı, kompakt Monochrome Editorial pencere açılır (kayıt konumu seçici, bağlantı tablosu, anlık hız limiti ve tamamlanma seçenekleri).
- **fuckingfast.co Desteği:** Cloudflare korumalı dosya sayfaları, arka planda çalışan gizli WebView2 penceresiyle doğrudan CDN bağlantısına çevrilir. Toplu indirmede linkler sırayla işlenir; başarısız olanlar tekrar denemek için listede kalır.
- **Anlık Onay Penceresi (Download File Info Popup):** Tarayıcıdan yakalanan indirmelerde (MediaFire, Workupload, Gofile, doğrudan linkler vb.) pencere öne çıkar; dosya boyutu, kayıt klasörü, parça sayısı ve **İndirmeyi Başlat / Sonra İndir / İptal** seçeneklerini sunar.
- **Kırık Link Yenileme (Refresh Download Address):** Süresi dolan geçici indirme bağlantılarında (MediaFire, Workupload vb.) **🔗 Linki Yenile** butonuna basın — orijinal sayfa tarayıcıda açılır, **İndir**'e bastığınızda yeni link + çerezler otomatik senkronize edilir ve indirme **kaldığı byte'tan** devam eder!
- **YouTube & Video Kalite Menüsü (4K / 2K / 1080p / 720p / 480p / 360p / MP3):** Video oynatıcının sağ üstünde yüzen **"⬇ Bu videoyu indir"** butonu çıkar. İlk kullanımda `yt-dlp.exe` ve `ffmpeg.exe` otomatik indirilir; 1080p/4K ses+görüntü otomatik birleştirilir. *(DRM korumalı platformları atlar.)*
- **Canlı Çoklu Parça Çubuğu (Live Segment Bar):** Her parçanın ayrı ilerleme çubuğu, toplam hız (MB/s), yüzde ve tahmini kalan süre (ETA).
- **Duraklat / Devam Et (Pause & Resume):** Her parçanın byte ilerlemesi diske kaydedilir; uygulama kapanıp açılsa bile kaldığı yerden devam eder.
- **Hız Sınırlayıcı (Speed Limiter):** Global ve indirme bazlı dinamik hız limiti.
- **Otomatik Kategorileme:** `Programlar`, `Videolar`, `Arşivler`, `Belgeler`, `Müzik`, `Diğer` alt klasörlerine otomatik ayırır.
- **Sistem Tepsisi (System Tray)** & **TR / EN** dil desteği.

---

## Kurulum / Installation

### 1. Masaüstü Uygulaması (Windows 10/11)
[Releases](https://github.com/Jung1330/StreamSuite/releases) sayfasından birini indirin:
- **Kurulum Sihirbazı:** `StreamDownloader_1.1.0_x64-setup.exe` veya `.msi`
- **Taşınabilir (Portable):** `StreamDownloader.exe` (kurulum gerektirmez)

> `yt-dlp.exe` ve `ffmpeg.exe` ilk video indirmesinde otomatik olarak `%APPDATA%\StreamDownloader\bin\` içine indirilir — manuel kurulum gerekmez.

### 2. Tarayıcı Uzantısı / Browser Extension
- **Chrome / Vivaldi / Edge / Brave:**
  1. `StreamDownloader-Extension-Chrome.zip` arşivini bir klasöre çıkarın (veya repodaki `extension/` klasörünü kullanın).
  2. `chrome://extensions` (veya `edge://extensions` / `brave://extensions`) sayfasında **Geliştirici modu (Developer mode)** açın.
  3. **Paketlenmemiş öğe yükle (Load unpacked)** ile klasörü seçin.
- **Firefox / Floorp / Zen / LibreWolf:**
  - `about:debugging#/runtime/this-firefox` → **Geçici Eklenti Yükle** ile `StreamDownloader-Extension-Firefox.zip` seçin; veya `about:config` içinde `xpinstall.signatures.required = false` yapıp `about:addons` → **Dosyadan Eklenti Yükle** ile `StreamDownloader-Extension-Firefox.xpi` kurun.

---

## Geliştirme / Development

```bash
cd app
npm install
npm run tauri dev      # Geliştirme modu
npm run tauri build    # Release .exe / .msi / NSIS derlemesi
```

---

## Yerel API (`127.0.0.1:45990`)

| Method | Endpoint | Açıklama |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Bağlantı durumu, aktif indirme sayısı ve toplam hız |
| `POST` | `/api/add` | İndirme ekleme, onay penceresi tetikleme veya kırık link senkronizasyonu |
| `GET` | `/api/downloads` | İndirme listesi |
| `GET` | `/api/media-formats?url=...` | Video kalite seçeneklerini sorgulama |
| `GET` | `/ws` | Canlı ilerleme WebSocket akışı |
