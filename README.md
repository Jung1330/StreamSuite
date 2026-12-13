# StreamTranslate

[![AI Assisted](https://img.shields.io/badge/Built%20with-AI%20Assistance-38BDF8?style=flat-square)](https://github.com/Jung1330/StreamTranslate)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-6366F1?style=flat-square)](https://v2.tauri.app/)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-0EA5E9?style=flat-square)](https://github.com/Jung1330/StreamTranslate)

> **Not / Note:** Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.

---

## 🇹🇷 Türkçe

**StreamTranslate**, Windows 10/11 için geliştirilmiş, DeepL Desktop mantığında çalışan hafif ve hızlı bir masaüstü çeviri uygulamasıdır. Oyun, Discord, PDF, tarayıcı veya kod editörü fark etmeksizin herhangi bir uygulamada metin seçip kısayola bastığınızda, fare imlecinizin hemen yanında şık bir mini pencerede anında çeviri gösterir.

### Özellikler
- **Anında Kısayolla Çeviri (`Ctrl+Alt+T`):** Özelleştirilebilir global kısayol ve isteğe bağlı hızlı **çift `Ctrl+C`** tetikleyicisi.
- **Ekran Bölgesinden Çeviri — Offline WinRT OCR (`Ctrl+Alt+O`):** Ekranı hafif karartıp dikdörtgen alan seçerek Windows yerleşik çevrimdışı WinRT OCR motoruyla oyun içi menü, video veya kopyalanamayan yazıları anında okuyup çevirir.
- **Yerinde Değiştir — Write-Back Mode (`Ctrl+Alt+W`):** Discord, tarayıcı veya editördeki seçili metni çevirip doğrudan aktif metin kutusuna geri yapıştırır.
- **Sözlük & Çoklu Anlam Modu:** Tek kelime çevirilerinde kelime türünü (*isim / fiil / sıfat / zarf*) ve alternatif anlamları kompakt çipler hâlinde gösterir.
- **Favori Kelime Defteri & Anki CSV Dışa Aktarma:** Yıldız (⭐) butonuyla kelimeleri yerel kelime defterine kaydedin, arayın ve tek tıkla Anki uyumlu `.csv` (`Desktop\StreamTranslate_Anki.csv`) olarak dışa aktarın.
- **Çift Yönlü Akıllı Dil Algılama (`TR ↔ EN`):** Kaynak dili otomatik algılar; metin Türkçeyse İngilizceye, başka bir dildeyse Türkçeye çevirir.
- **Ücretsiz Motor + Özel API Desteği + Cache:** API anahtarı gerektirmeden hemen çalışır; isteğe bağlı **DeepL API (Free/Pro)** veya **OpenAI / Özel Uyumlu API** (Ollama/LM Studio dâhil) destekler, tekrar çevirilerde yerel bellek önbelleğinden anında yanıt verir.
- **Mini & Ana Pencere Araçları:** Tek tıkla *Çeviriyi Kopyala*, *Sabitle (Pin)*, *Dilleri Değiştir (Swap)*, sistem tepsisinde sessiz çalışma, TR/EN arayüz dili ve son 50 çeviri geçmişi.

### Geliştirme & Derleme
```bash
npm install
npm run build
npx tauri build
```

---

## 🇬🇧 English

**StreamTranslate** is a lightweight, fast Windows 10/11 desktop translator inspired by DeepL Desktop. Select text in any application (games, Discord, PDF viewers, browsers, or code editors), press your global shortcut, and get an instant translation in a sleek frameless popup right next to your mouse cursor.

### Features
- **Instant Shortcut Translation (`Ctrl+Alt+T`):** Customizable global shortcut plus an optional rapid **double `Ctrl+C`** trigger.
- **Screen Region Translation — Offline WinRT OCR (`Ctrl+Alt+O`):** Dims the screen so you can drag a rectangle over non-selectable text (games, videos, images), recognizes it offline via Windows built-in WinRT OCR, and translates it immediately in the mini popup.
- **Write-Back Mode (`Ctrl+Alt+W`):** Copies highlighted text, translates it into the target language, and pastes it directly back into your active input box (ideal for Discord/browser chat).
- **Dictionary & Multi-Meaning Mode:** Single-word lookups display part-of-speech badges (*noun / verb / adj / adv*) and clickable alternative meanings.
- **Favorite Wordbook & Anki CSV Export:** Star (⭐) words to save them to your local Wordbook, search anytime, and export to an Anki-ready UTF-8 `.csv` (`Desktop\StreamTranslate_Anki.csv`) in one click.
- **Smart Bidirectional Detection (`TR ↔ EN`):** Automatically detects source language; translates Turkish → English and any other language → Turkish by default, with manual target override anytime.
- **Zero-Config Free Engine + Custom APIs + Cache:** Works out of the box with no API key, plus optional **DeepL API (Free/Pro)** and **OpenAI / Custom Compatible API** (including Ollama/LM Studio) support with instant in-memory caching.
- **Compact Controls & Tray Mode:** One-click *Copy Translation*, *Pin Window*, *Swap Languages*, silent system tray operation, TR/EN interface switcher, and local history for the last 50 translations.

### Build from Source
```bash
npm install
npm run build
npx tauri build
```
