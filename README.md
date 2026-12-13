# StreamPDF

> **Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.**

**StreamPDF**, Windows 10/11 için Rust + Tauri v2 ile geliştirilmiş, **%100 yerel ve çevrimdışı (offline)** çalışan, hızlı ve sade bir masaüstü PDF araç setidir. Dosyalarınız hiçbir zaman internete yüklenmez.

**StreamPDF** is a fast, clean, **100% local & offline** desktop PDF toolkit for Windows 10/11 built with Rust + Tauri v2 — an iLovePDF / Smallpdf alternative where your files never leave your device.

---

## Özellikler / Features

1. **PDF Birleştir (Merge PDF):** Birden fazla PDF dosyasını sürükle-bırak ile ekleyin, sırasını yukarı/aşağı değiştirin ve tek PDF olarak kaydedin.
2. **PDF Böl & Sayfa Çıkar (Split & Extract):** Sayfa aralığı (`1-3, 5, 8-10`) ile belirli sayfaları çıkarın veya her sayfayı ayrı PDF dosyasına bölün.
3. **Sayfa Düzenle — Önizleme & Sürükle-Bırak (Organize Pages):** Gerçek sayfa önizlemelerini (thumbnail) sürükle-bırak ile yeniden sıralayın, `90° / 180° / 270°` döndürün veya silin.
4. **PDF Sıkıştır (Compress PDF):** Gereksiz nesneleri temizleyip akışları yeniden sıkıştırarak dosya boyutunu küçültün; işlem sonunda *"Önceki Boyut → Yeni Boyut (%X tasarruf)"* özetini görün.
5. **Görsel → PDF (Image → PDF):** PNG, JPG ve WebP görsellerini sıralayıp **A4** veya **Görsel Boyutuna Uydur (Fit to Image)** seçeneğiyle tek PDF'e dönüştürün.
6. **PDF → Görsel (PDF → Image):** Tüm sayfaları veya seçili sayfa aralığını seçtiğiniz DPI (`72`–`300`) ve kalitede **PNG** veya **JPG** olarak dışa aktarın.
7. **Filigran & Sayfa Numarası (Watermark & Page Numbers):** Ayarlanabilir şeffaflık/açı/boyut/renkte metin filigranı ve otomatik `1 / N` sayfa numarası ekleyin.
8. **Şifrele & Şifre Kaldır (Protect & Unlock):** PDF'ye açılış şifresi ekleyin veya şifresi bilinen PDF'nin kilidini kalıcı olarak kaldırın.
9. **TR / EN Anlık Dil Desteği:** Tek tıkla Türkçe ve İngilizce arasında geçiş yapın.
10. **Tamamen Çevrimdışı:** İnternet bağlantısı gerektirmez, buluta dosya göndermez.

---

## Teknoloji Yığını / Tech Stack

- **Backend:** Rust, Tauri v2, `lopdf`, `image`, `flate2`, `serde`
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, `pdfjs-dist` (local offline worker), `lucide-react`

---

## Geliştirme & Derleme / Development & Build

```bash
# Bağımlılıkları yükle / Install dependencies
npm install

# Geliştirme modunda çalıştır / Run in development mode
npm run tauri dev

# Release .exe derle / Build release executable
npm run tauri build
```

Rust birim testlerini çalıştırmak için / To run Rust unit tests:

```bash
cd src-tauri
cargo test
```

---

*Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*
