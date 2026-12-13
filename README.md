# StreamClose

Windows 10/11 laptop ve PC'ler için geliştirilmiş; aktif oturum boyunca seçilen gereksiz uygulamaları kapalı tutan, arka plan yükünü **EcoQoS (Verimlilik Modu)** ile azaltarak batarya süresini uzatmaya destek olan hafif ve açık kaynaklı masaüstü uygulaması.

---

## Özellikler

- **Oturum Modu (Session Guard):**
  - Seçili uygulamaları önce nazikçe (`WM_CLOSE`) kapatır, kapanmazsa güvenli şekilde sonlandırır.
  - 3–5 saniye aralıklı düşük maliyetli arka plan izleyici (<%0.5 CPU) sayesinde oturum boyunca tekrar açılan uygulamaları anında kapatır ve *"Oturum boyunca X kez yeniden açılma engellendi"* sayacını günceller.
- **EcoQoS (Verimlilik Modu — Yavaşlat Listesi):**
  - Tamamen kapatılmak istenmeyen uygulamaları Windows resmi `SetProcessInformation(ProcessPowerThrottling)` Win32 API'si ile düşük güç moduna (EcoQoS) geçirir; oturum bitince tüm süreçleri otomatik olarak eski haline döndürür.
- **Hazır Profiller:**
  - *Batarya Koruma*, *Odak / Ders* ve *Oyun Modu* profilleri ile tek tıkla yapılandırma veya açık uygulamalardan tek tıkla ekleme.
- **Batarya & Güç Planı Desteği:**
  - `GetSystemPowerStatus` üzerinden canlı batarya yüzdesi, AC/Pil durumu ve tahmini kalan süre.
  - Oturum başlayınca Windows Güç Tasarrufu planına geçiş ve bitince önceki güç planına dönüş (`powercfg`).
  - Cihaz fişten çekilince (pil moduna geçince) oturumu otomatik başlatma seçeneği.
- **Sistem Tepsisi (System Tray):**
  - Pencere kapatılınca sistem tepsisinde sessiz çalışır; sağ tık menüsünden tek tıkla oturum başlatılabilir veya durdurulabilir.
- **Kırmızı Çizgi Güvenlik Koruması:**
  - Kritik Windows süreçleri (`System`, `Registry`, `smss.exe`, `csrss.exe`, `wininit.exe`, `services.exe`, `lsass.exe`, `svchost.exe`, `dwm.exe`, `explorer.exe`, `sihost.exe`, `audiodg.exe`, `StreamClose.exe` vb.) sabit beyaz listededir; arayüzde listelenmez ve backend seviyesinde asla sonlandırılamaz veya yavaşlatılamaz.
- **TR / EN Dil Desteği:** Arayüzden anında Türkçe ve İngilizce arasında geçiş.

---

## Teknoloji Yığını

- **Backend:** Rust + Tauri v2 (`sysinfo`, `windows`, `serde`, `serde_json`, `tauri-plugin-autostart`)
- **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS v4 + Lucide Icons

---

## Geliştirme & Derleme

### Gereksinimler
- [Node.js](https://nodejs.org/) (v18+)
- [Rust & Cargo](https://rustup.rs/) (MSVC toolchain ile Windows 10/11)

### Kurulum ve Çalıştırma

```bash
# Bağımlılıkları yükle
npm install

# Geliştirme modunda çalıştır
npm run tauri dev

# Üretim (Release) derlemesi al
npm run tauri build
```

### Doğrulama Komutları

```bash
# Frontend TypeScript & Vite build kontrolü
npm run build

# Rust backend kontrolü
cargo check --manifest-path src-tauri/Cargo.toml
```

---

## Proje Yapısı

```text
StreamClose/
├── src/                        # React + TypeScript + Tailwind arayüzü
│   ├── components/             # Batarya/Oturum Kartı, Profiller, Listeler, Ayarlar, Özet
│   ├── data/profiles.ts        # Hazır profiller
│   ├── i18n/translations.ts    # TR / EN çeviriler
│   └── types/index.ts          # Paylaşılan TypeScript tipleri
└── src-tauri/                  # Rust + Tauri v2 backend
    └── src/
        ├── safety.rs           # Kırmızı çizgi korumalı süreç beyaz listesi
        ├── process.rs          # Süreç listeleme, WM_CLOSE + güvenli sonlandırma
        ├── ecoqos.rs           # Win32 SetProcessInformation (EcoQoS) uygulama/geri alma
        ├── power.rs            # GetSystemPowerStatus & powercfg güç planı geçişi
        ├── session.rs          # Oturum durumu & düşük maliyetli arka plan izleyici thread
        ├── config.rs           # Kalıcı ayar okuma/yazma
        └── tray.rs             # Sistem tepsisi menüsü ve olayları
```
