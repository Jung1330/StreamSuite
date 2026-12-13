# StreamSub

> **Not / Note:** Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.

**StreamSub**, Windows 10/11 için geliştirilmiş açık kaynaklı, canlı ses yakalama, yerel AI altyazı (Whisper) ve anlık çeviri katmanı (overlay) masaüstü uygulamasıdır. Bilgisayardan çıkan herhangi bir sesi (yabancı yayınlar, altyazısız video/anime, oyun diyalogları, Discord sohbeti) veya mikrofonunuzu **Windows WASAPI Loopback** ile gerçek zamanlı yakalar, yerel **`whisper.cpp`** motoru ile metne çevirir, isteğe bağlı anında **Türkçeye** (veya seçilen hedef dile) çevirir ve ekranın üzerinde şeffaf, tıklama geçiren (**click-through**) bir katmanda gösterir.

---

## Özellikler / Features

### Türkçe
- **Windows WASAPI Loopback & Mikrofon Yakalama + VAD:** Hoparlör/kulaklık çıkış sesini veya seçili mikrofonu 16 kHz mono PCM olarak canlı yakalar. Ayarlanabilir VAD (Voice Activity Detection) eşiği sayesinde sessizlikte işlem yapmaz; konuşma duraklamalarında veya 2–4 saniyelik kayan pencerelerde metne dönüştürür.
- **Yerel AI Altyazı Motoru (`whisper.cpp`):** Derleme derdi olmadan, uygulama içindeki **Model Yöneticisi** üzerinden önceden derlenmiş `whisper-cli.exe` motorunu ve GGML (`tiny`, `base`, `small`) modellerini tek tıkla `%LOCALAPPDATA%\StreamSub` altına indirir.
- **Anlık Çeviri (Opsiyonel):** Yakalanan altyazıları anında Türkçe (veya EN, DE, ES, FR, JA, KO, RU) diline çevirir. Overlay üzerinde **Çift Satır (Orijinal + Çeviri)**, **Sadece Çeviri** veya **Sadece Orijinal** görünüm modları sunar.
- **Şeffaf & Click-Through Altyazı Overlay Penceresi:** Çerçevesiz, şeffaf, her zaman üstte (`alwaysOnTop`) ayrı bir pencere.
  - **Kilitli Mod (`set_ignore_cursor_events`):** Oyun veya video izlerken fare tıklamalarını tamamen alta geçirir.
  - **Konumlandırma Modu:** Kilidi açarak overlay penceresini ekranın istediğiniz yerine sürükleyip boyutlandırabilirsiniz.
  - **Özelleştirme & Kısayol:** Yazı boyutu, arka plan saydamlığı, metin renkleri, maksimum satır sayısı (1–3) ve global kısayol (`Ctrl+Alt+C`) ile anında aç/kapa.
- **Canlı Transkript Geçmişi & Dışa Aktarma:** Ana pencerede zaman damgalı konuşma akışı; tek tıkla `.txt` veya `.srt` altyazı dosyası olarak kaydetme.
- **TR / EN Arayüz:** Tek tıkla Türkçe / İngilizce arayüz geçişi.

### English
- **Windows WASAPI Loopback & Microphone Capture + VAD:** Captures system output audio (speakers/headphones loopback) or any microphone as live 16 kHz mono PCM with adjustable Voice Activity Detection (VAD) and 2–4 s sliding windows.
- **Local AI Transcription (`whisper.cpp`):** Built-in **Model Manager** downloads precompiled Windows `whisper-cli.exe` binaries and GGML models (`tiny`, `base`, `small`) to `%LOCALAPPDATA%\StreamSub` with one click.
- **Instant Translation (Optional):** Real-time translation to Turkish or other target languages with **Dual Line**, **Translation Only**, or **Original Only** overlay modes.
- **Transparent Click-Through Overlay:** Frameless, transparent, always-on-top window with **Locked (Click-Through)** and **Positioning (Drag & Resize)** modes, full style customization, and `Ctrl+Alt+C` global toggle shortcut.
- **Live Transcript History & Export:** Timestamped live feed with one-click copy and `.txt` / `.srt` export.

---

## Teknoloji Yığını / Tech Stack

- **Backend:** Rust + Tauri v2 (`windows` WASAPI, `tokio`, `reqwest`, `serde`, `tauri-plugin-global-shortcut`, `rfd`)
- **Frontend:** React + TypeScript + Vite + Tailwind CSS + Lucide Icons
- **Local STT:** `whisper.cpp` (`whisper-cli.exe` + GGML `tiny` / `base` / `small`)

---

## Geliştirme & Derleme / Development & Build

```bash
# 1. Bağımlılıkları kur / Install frontend dependencies
npm install

# 2. Geliştirme modunda çalıştır / Run in dev mode
npm run tauri dev

# 3. Release derlemesi al / Build production executable
npm run tauri build
```

---

## Lisans / License

MIT License — Açık kaynaklıdır.

> *Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*
