# StreamSuite

> Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.

Windows 10/11 için **Windows 11 Fluent (Dark Mica)** tasarım dilinde geliştirilmiş, tamamen **portable** (kurulumsuz) `Stream*` uygulama merkezi ve başlatıcısı.

## Özellikler
- **Tamamen Portable & Tek Klasör:** `StreamSuite.exe` hangi klasörde çalışıyorsa (ör. `StreamHUB\`), oradaki mevcut `.exe` dosyalarını otomatik **Kurulu** olarak algılar; indirilen yeni uygulamaları da aynı klasöre yerleştirir.
- **Canlı Süreç Algılama:** `sysinfo` ile hangi `Stream*` uygulamasının o an çalıştığını canlı gösterir; tek tıkla **Aç / Durdur**.
- **GitHub Releases Entegrasyonu:** Tüm `Stream*` repolarının son sürümlerini tek tıkla denetler, ilerleme çubuğuyla indirir/günceller (`.exe` / `.zip` / `.apk`).
- **Android QR İndirme:** `StreamLimitMobile` gibi mobil uygulamalar için doğrudan telefon kamerasıyla okutulabilir gerçek QR kod üretir.
- **Windows 11 Fluent Arayüz:** 5 canlı vurgu rengi, Kart ↔ Liste görünümü, TR / EN dil seçici ve detay paneli.

## Geliştirme & Derleme
```bash
npm install
npm run build
npx tauri build
```
