# StreamWall

> **Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.**

[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20(24H2%2B)-0ea5e9?style=flat-square)](#)
[![Framework](https://img.shields.io/badge/Built%20With-Rust%20%2B%20Tauri%20v2-f97316?style=flat-square)](#)
[![License](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](#)

---

## Türkçe (TR)

**StreamWall**, Windows 10 ve Windows 11 (24H2+ dahil) için Rust + Tauri v2 ile geliştirilmiş, açık kaynaklı ve hafif bir **canlı duvar kağıdı motorudur**. Duvar kağıdını doğrudan masaüstü simgelerinin arkasına yerleştirir; tam ekran oyun, video veya pil kullanımı algılandığında oynatmayı anında duraklatarak **%0 CPU/GPU** tüketir.

### Öne Çıkan Özellikler
- **Windows 10 & Windows 11 24H2+ Masaüstü Katmanı Gömme:**
  - `Progman` (`0x052C`) üzerinden hem klasik `WorkerW` yapısını hem de Windows 11 24H2+ `Progman` katmanlı (`WS_EX_LAYERED` / `SHELLDLL_DefView` arkası) mimarisini otomatik algılar.
  - Duvar kağıdı kapatıldığında veya uygulamadan çıkıldığında masaüstü penceresi temizce ayrılır ve orijinal Windows duvar kağıdı anında yenilenir (asla siyah veya donuk masaüstü bırakmaz).
- **Akıllı Performans & %0 CPU/GPU Otomatik Duraklatma:**
  - **Tam Ekran Oyun / Video Algılama:** Ön plandaki uygulama ekranı kapladığında (oyun, tam ekran YouTube/film) video/animasyon/GIF çözümlemeyi anında durdurur; masaüstüne dönünce yumuşakça devam eder.
  - **Büyütülmüş (Maximized) Pencere Koruması:** İsteğe bağlı olarak herhangi bir pencere büyütülmüşken duraklatma.
  - **Laptop Pil Koruması:** `GetSystemPowerStatus` ile bilgisayar pil moduna geçtiğinde otomatik duraklatma.
- **Zengin Duvar Kağıdı Desteği:**
  - **Video:** Donanım hızlandırmalı `.mp4`, `.webm`, `.mkv` (`0.5x–2.0x` hız, ses ayarı — varsayılan sessiz, `Cover/Contain/Fill`).
  - **GIF / Animasyonlu WebP / Statik Görsel:** Duraklatıldığında son kareyi canvas'a dondurup GIF/WebP çözücüsünü durdurur (**%0 CPU/GPU**).
  - **HTML & Dahili Canlı Şablonlar:** İlk açılışta hemen denenebilen 3 yerleşik hafif şablon (*Aurora Akışı*, *Yıldız Alanı*, *Minimal Dijital Saat*) + yerel `.html` ekleme desteği.
- **Kütüphane, Çoklu Monitör & Sistem Tepsisi:**
  - Sürükle-bırak veya dosya seçiciyle içe aktarma, kartlarda canlı önizleme, favoriler ve silme (`%APPDATA%\StreamWall\library.json`).
  - `EnumDisplayMonitors` ile her monitöre ayrı duvar kağıdı atama veya tüm monitörlere tek tıkla uygulama.
  - Kontrol paneli kapatıldığında sistem tepsisinde sessiz çalışma (*Paneli Aç / Duraklat-Devam Et / Duvar Kağıdını Kapat / Çıkış*).
  - Windows 11 Fluent / Mica koyu arayüz ve anlık **TR / EN** dil değiştirici.

### Geliştirme & Derleme
```bash
npm install
npm run build
cd src-tauri && cargo test
npx tauri build --no-bundle
```

---

## English (EN)

**StreamWall** is a modern, lightweight, open-source **live wallpaper engine** for Windows 10 and Windows 11 (including 24H2+) built with **Rust + Tauri v2**. It embeds live wallpapers directly behind desktop icons and automatically pauses playback when a fullscreen game, video, or battery mode is active—dropping usage to **0% CPU/GPU**.

### Key Features
- **Windows 10 & Windows 11 24H2+ Desktop Embedding:**
  - Uses `Progman` (`0x052C`) with automatic detection of both classic `WorkerW` and Windows 11 24H2+ layered `Progman` (`WS_EX_LAYERED` sandwiched right behind `SHELLDLL_DefView`).
  - Cleanly detaches renderer windows and refreshes Windows desktop wallpaper on stop or exit—never leaving a black or frozen background.
- **Smart Performance & Automatic 0% CPU/GPU Pause:**
  - **Fullscreen Game / Video Detection:** Instantly pauses video, WebGL/Canvas, and animated GIF/WebP decoding when a foreground app covers the display, resuming seamlessly upon returning to the desktop.
  - **Maximized Window Pause:** Optional toggle to pause whenever any application window is maximized.
  - **Laptop Battery Protection:** Automatically pauses playback on battery power via `GetSystemPowerStatus`.
- **Supported Wallpaper Formats:**
  - **Video:** Hardware-accelerated `.mp4`, `.webm`, `.mkv` with `0.5x–2.0x` playback speed, optional audio (muted by default), and `Cover/Contain/Fill` scaling.
  - **GIF / Animated WebP / Static Images:** Snapshots the active frame to a freeze canvas when paused to completely halt image animation decoding.
  - **HTML & Built-in Live Templates:** Includes 3 lightweight built-in shaders/canvases (*Aurora Flow*, *Starfield*, *Minimal Digital Clock*) plus local `.html` wallpaper support.
- **Library, Multi-Monitor & System Tray:**
  - Drag-and-drop or file picker import, live card previews, favorites, and persistent storage at `%APPDATA%\StreamWall\library.json`.
  - Per-monitor wallpaper assignment or one-click *Apply to All Monitors* via `EnumDisplayMonitors`.
  - Silent background operation in the Windows system tray (*Open Control Panel / Pause-Resume / Stop Wallpaper / Quit*).
  - Clean dark Windows 11 Fluent / Mica UI with instant **TR / EN** language switching.

### Development & Build
```bash
npm install
npm run build
cd src-tauri && cargo test
npx tauri build --no-bundle
```

---

> *Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*
