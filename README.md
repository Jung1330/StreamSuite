# StreamDisk

![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows)
![Stack](https://img.shields.io/badge/Built%20With-Rust%20%2B%20Tauri%20v2%20%2B%20React-38bdf8?style=flat-square)
![AI Assisted](https://img.shields.io/badge/AI--Assisted-Built%20with%20AI-8b5cf6?style=flat-square)

> **Not / Note:** Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.

---

## 🇹🇷 Türkçe

**StreamDisk**, Windows 10/11 için Rust + Tauri v2 ile geliştirilmiş; disklerde veya seçilen klasörlerde hangi klasör ve dosyaların ne kadar yer kapladığını çok çekirdekli paralel tarama ile saniyeler içinde analiz edip **interaktif görsel blok haritası (Squarified Treemap)** ve en büyük dosyalar listesiyle gösteren ultra hızlı, açık kaynaklı bir disk analiz aracıdır.

### Özellikler
- **Sürücü & Klasör Seçici + Canlı Paralel Tarama:** Tüm bağlı diskleri (`C:\`, `D:\` vb.) toplam/kullanılan/boş alan barlarıyla listeler. `jwalk` + `rayon` ile çok çekirdekli tarama yapar; canlı dosya sayısı/GB ilerlemesi, anlık iptal ve erişim izni olmayan sistem klasörlerini sessizce atlama desteği sunar.
- **İnteraktif Görsel Treemap:** Klasör ve dosyaları boyutlarına orantılı bloklar halinde çizer. Hover tooltip, tek tıkla klasör içine girme (drill-down), üstte breadcrumb (`C:\ > Users > ...`) ve sağ tık bağlam menüsü içerir.
- **5 Görünüm Sekmesi:**
  1. **Klasör Ağacı & Treemap:** Solda boyuta göre sıralı açılır-kapanır ağaç, sağda canlı Treemap ve uzantı grubu vurgula/filtrele çubuğu (`.mp4/.mkv`, `.zip/.rar/.7z`, `.iso/.img`, `.exe/.msi`).
  2. **En Büyük 100 Dosya & Unutulan Dev Dosyalar:** Arama, kategori/uzantı filtresi ve tek tıkla *"Son 6 aydır dokunulmamış >500 MB dosyalar"* filtresi.
  3. **Tür Dağılımı:** Video, Oyun & İkili, Arşiv, Görsel, Belge, Ses, Kod & Geliştirme ve Diğer kategorilerinin yüzdelik dağılımı ve halka grafiği.
  4. **Kopya Dosya Bulucu (Duplicate Finder):** Önce hızlı 64 KB kısmi hash (baş+son), ardından tam SHA-256 doğrulaması ile birebir kopyaları gruplar; fazlalıkları tek tıkla Geri Dönüşüm Kutusu'na atar.
  5. **Disk Büyüme Karşılaştırması (Snapshot Diff):** Mevcut taramayı yerel JSON snapshot olarak kaydeder ve sonraki taramalarda hangi klasörlerin ne kadar büyüdüğünü (`+X.XX GB`) en üstte listeler.
- **Güvenli İşlemler:** Explorer'da Göster, Yolu Kopyala ve onaylı **Geri Dönüşüm Kutusu'na At** (`trash`). `C:\Windows`, `Program Files` kökleri gibi kritik Windows sistem yolları için silme işlemi kilitlidir.
- **TR / EN Dil Desteği:** Üst çubuktan anlık Türkçe / İngilizce geçişi.

---

## 🇬🇧 English

**StreamDisk** is an ultra-fast, open-source disk space analyzer for Windows 10/11 built with Rust + Tauri v2. It scans entire drives or custom folders in seconds using multi-core parallel traversal and visualizes storage usage with an **interactive Squarified Treemap**, folder tree, top 100 largest files, and file type distribution.

### Features
- **Drive & Folder Picker + Live Parallel Scan:** Lists all mounted drives with used/free/total bars. Powered by `jwalk` + `rayon` for multi-threaded scanning with live progress, instant cancellation, and silent skipping of access-denied system directories.
- **Interactive Squarified Treemap:** Proportional color-coded blocks with cursor-following tooltips, click-to-drill-down navigation, breadcrumb trail, and right-click context actions.
- **5 View Tabs:**
  1. **Folder Tree & Treemap:** Size-sorted expandable tree on the left, live Treemap on the right, plus extension preset highlight/filter bar (`.mp4/.mkv`, `.zip/.rar/.7z`, `.iso/.img`, `.exe/.msi`).
  2. **Top 100 Files & Forgotten Giant Files:** Searchable, category/extension-filterable list plus a one-click *"Untouched for 6+ months & >500 MB"* filter.
  3. **Type Distribution:** Interactive donut chart and category breakdown (Video, Games & Binaries, Archives, Images, Documents, Audio, Code & Dev, Other).
  4. **Duplicate Finder (SHA-256):** Fast 64 KB head/tail partial hash followed by full SHA-256 verification to group exact duplicates and trash extras in one click.
  5. **Disk Growth Comparison (Snapshot Diff):** Save local JSON snapshots of folder sizes and compare against future scans to highlight the fastest-growing folders (`+X.XX GB`) at the top.
- **Safe Actions:** Reveal in Explorer, Copy Path, and confirmed **Move to Recycle Bin** (`trash`). Critical Windows system paths (`C:\Windows`, `Program Files` roots, etc.) are locked against deletion.
- **Instant TR / EN Switcher:** Toggle between Turkish and English anytime from the header.

---

## 🛠️ Geliştirme / Development

```bash
npm install
npm run tauri dev
```

### Release Build

```bash
npm run build
npm run tauri build
```

---

*Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*
