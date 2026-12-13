# StreamAmp

> **Şeffaflık Notu / Transparency Note:** Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.

Windows 10/11 için açık kaynaklı **sistem geneli ses güçlendirici** (*Letasoft Sound Booster / FxSound* alternatifi) ve **sıfır kurulumlu tarayıcı ses yükseltici uzantısı** (Chrome / Edge / Firefox).

An open-source **system-wide Windows 10/11 sound booster** (*Letasoft Sound Booster / FxSound* alternative) paired with a **zero-install browser audio booster extension** (Chrome / Edge / Firefox).

---

## Özellikler (TR)

### Masaüstü Uygulaması (`app/` — Rust + Tauri v2 + TypeScript)
- **%100 → %500 (+24 dB) Sistem Geneli Boost:** Sürücü sertifikası gerektirmeden ücretsiz açık kaynak **Equalizer APO** ile entegre olur; `config.txt` içine kullanıcının mevcut kurallarını bozmadan tekil `Include: streamamp.txt` ekler ve tüm DSP ayarlarını `<10 ms` içinde uygular.
- **Tek Tık Bypass & Global Kısayol:** Herhangi bir oyundan veya tam ekran uygulamadan `Ctrl+Alt+B` ile anında `%100 Normal` moda geçin.
- **Bass Boost (0 → +12 dB):** 80 Hz Low-Shelf filtre ile derin ve temiz alt frekans güçlendirme.
- **Ses Netleştirme (Voice Clarity):** Diyalog, film ve Discord konuşmaları için 2–4 kHz vurgu.
- **10-Band Grafik Ekolayzer + Canlı Frekans Eğrisi:** `31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz` kaydırıcıları (sıfırlamak için çift tık) ve 20 Hz–20 kHz canlı frekans tepkisi grafiği.
- **6 Hazır Profil + Özel Profil Kaydetme:** *Düz (Flat)*, *FPS Oyun (Ayak Sesi)*, *Sinema / Dizi*, *Derin Bass*, *Gece Modu*, *Müzik* ve sınırsız özel profil.
- **Canlı WASAPI Pik Ölçer & Cızırtı Koruması (Clipping Guard):** Gerçek zamanlı L/R stereo pik barı, kırmızı klip uyarısı ve ayarlanabilir güvenli tavan (`+12 / +15 / +18 dB`).
- **Cihaz Bazlı Profil Hafızası:** Aktif Windows ses çıkış cihazına (Kulaklık vs. Laptop Hoparlörü) göre ayrı boost/EQ profilini otomatik hatırlar.
- **Sistem Tepsisi & TR/EN Dil Desteği:** Kapatıldığında sistem tepsisinde sessiz çalışır; sağ tık menüsünden anında Boost Aç/Kapa ve profil değiştirme imkânı sunar.

### Tarayıcı Uzantısı (`extension/` — Chrome / Edge / Firefox MV3)
- **%100 → %600 Sekme Bazlı Yükseltme:** Equalizer APO kurulumu olmadan herhangi bir sekmede (YouTube, Netflix, Twitch, Kick vb.) Web Audio API `GainNode` ile anında ses yükseltme.
- **Yerleşik Soft Limiter (`DynamicsCompressorNode`):** Yüksek kazançta cızırtı ve dijital patlamayı yumuşatır.
- **Bass Boost & Mono Modu:** Tek tık 80 Hz Low-Shelf Bass Boost ve Stereo → Mono birleştirme.
- **Sekme Hafızası & Canlı `%` Rozeti:** Uzantı ikonunda anlık `%` seviye göstergesi ve yükseltilen sekmeler listesi.

---

## Features (EN)

### Desktop App (`app/` — Rust + Tauri v2 + TypeScript)
- **100% → 500% (+24 dB) System-Wide Boost:** Integrates seamlessly with free, open-source **Equalizer APO** without unsigned drivers. Safely appends a single `Include: streamamp.txt` into `config.txt` without touching existing rules and applies changes in `<10 ms`.
- **One-Click Bypass & Global Shortcut:** Press `Ctrl+Alt+B` anywhere (including full-screen games) to toggle Bypass (`100% Normal`).
- **Bass Boost (0 → +12 dB):** 80 Hz Low-Shelf filter for clean sub-bass punch.
- **Voice Clarity Toggle:** 2–4 kHz presence boost for dialogue, movies, and Discord.
- **10-Band Graphic EQ + Live Curve Visualizer:** `31 Hz – 16 kHz` vertical faders (double-click to reset) with real-time 20 Hz–20 kHz acoustic response plotting.
- **6 Built-in Presets + Custom Profiles:** *Flat*, *FPS Gaming (Footsteps)*, *Cinema / Series*, *Deep Bass*, *Night Mode*, *Music*, plus unlimited user-saved presets.
- **Live WASAPI Stereo Peak Meter & Clipping Guard:** Real-time L/R metering, visual red clipping alerts, and selectable Safe Ceiling (`+12 / +15 / +18 dB`) headroom compensation.
- **Per-Device Profiles:** Automatically remembers separate boost & EQ profiles per Windows audio output device.
- **System Tray & Dark Windows 11 Fluent / Mica UI:** Minimizes silently to system tray on close with quick right-click profile switching and TR/EN language switcher.

### Browser Extension (`extension/` — Chrome / Edge / Firefox MV3)
- **100% → 600% Per-Tab Boost:** Zero-install Web Audio API `GainNode` amplification on Chrome, Edge, and Firefox (`tabCapture` + Offscreen DSP on Chromium; universal media-element hook on Firefox).
- **Built-in Soft Limiter (`DynamicsCompressorNode`):** Tames peaks to reduce harsh distortion.
- **One-Click Bass Boost & Mono Toggle:** 80 Hz Low-Shelf filter and stereo-to-mono downmix.
- **Per-Tab Memory & Live `%` Badge:** Displays active boost percentage right on the toolbar icon.

---

## Kurulum / Installation

### 1. Masaüstü Uygulaması (Windows 10/11)
1. Sistem geneli boost için ücretsiz açık kaynak **[Equalizer APO](https://sourceforge.net/projects/equalizerapo/)** uygulamasını kurun ve Configurator ekranında hoparlör/kulaklık çıkışınızı işaretleyin.
2. `StreamAmp.exe` dosyasını çalıştırın — `C:\Program Files\EqualizerAPO\config\config.txt` otomatik algılanır ve `Include: streamamp.txt` güvenle eklenir.

### 2. Tarayıcı Uzantısı (Zero-Install)
- **Chrome / Edge / Brave:** `chrome://extensions` (veya `edge://extensions`) adresini açın → **Geliştirici Modu / Developer Mode**'u etkinleştirin → **Paketlenmemiş öğe yükle / Load unpacked** diyerek `extension/` klasörünü seçin.
- **Firefox:** `extension/manifest.firefox.json` dosyasını `manifest.json` olarak kullanarak paketleyin (veya `StreamAmp-Extension-Firefox.zip` paketini `about:debugging` → *This Firefox* → *Load Temporary Add-on* ile yükleyin).

---

## Kaynaktan Derleme / Build from Source

### Gereksinimler / Prerequisites
- **Node.js** 20+
- **Rust** 1.80+ & MSVC Build Tools
- **Windows 10/11** (WebView2 Runtime)

```bash
# 1. Frontend bağımlılıklarını kur / Install frontend dependencies
cd app
npm install

# 2. Frontend derle & Rust birim testlerini çalıştır / Build frontend & run Rust tests
npm run build
cd src-tauri
cargo test

# 3. Release .exe derle / Build standalone release binary
cd ..
npx tauri build --no-bundle
```

Derlenen dosya konumu / Output binary:
`app/src-tauri/target/release/StreamAmp.exe`

---

## Proje Yapısı / Project Structure

```text
StreamAmp/
├── app/                     # Rust + Tauri v2 + TypeScript + Vite desktop app
│   ├── src/                 # Fluent UI frontend, i18n (TR/EN), SVG icons, live EQ curve
│   └── src-tauri/           # Equalizer APO engine, WASAPI peak meter, tray, global shortcut
└── extension/               # Chrome / Edge / Firefox MV3 Web Audio booster extension
```

---

## Lisans / License

MIT License — *Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*
