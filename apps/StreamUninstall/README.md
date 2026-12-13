# StreamUninstall

> **Not / Note:** Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.

Windows 10/11 için geliştirilmiş, açık kaynaklı, modern ve güvenlik odaklı program kaldırıcı ve artık dosya temizleyici.  
An open-source, modern, safety-first program uninstaller and leftover cleaner for Windows 10/11.

---

## Özellikler (TR)

- **Kapsamlı Kurulu Program Listesi:** `HKLM\...\Uninstall`, `HKLM\...\WOW6432Node\...\Uninstall` ve `HKCU\...\Uninstall` anahtarlarından tüm programları ad, yayıncı, sürüm, kurulum tarihi, tahmini boyut ve kurulum dizini bilgileriyle listeler.
- **Hızlı Arama & Sıralama:** Program adı, yayıncı veya sürüme göre anlık filtreleme; ada, boyuta ve kurulum tarihine göre sıralama.
- **İki Aşamalı Temiz Kaldırma:**
  1. **Resmi Kaldırıcı:** Programın kendi `UninstallString` / `QuietUninstallString` komutunu çalıştırır (gerektiğinde UAC yükseltmesiyle) ve bitmesini bekler.
  2. **Disk & Regedit Artık Tarama:** Kaldırma sonrası (veya bağımsız olarak) `%APPDATA%`, `%LOCALAPPDATA%`, `C:\ProgramData`, kurulum klasörü, Başlat Menüsü kısayolları ve Kayıt Defteri (`HKCU\SOFTWARE`, `HKLM\SOFTWARE`, `WOW6432Node`, `Uninstall`) artıklarını tarar.
- **Silinmiş Programlar için Yetim & Regedit Tarayıcı:** Daha önce kaldırılmış veya klasörü elle silinmiş programların kırık `Uninstall` kayıtlarını, ilişkili Regedit anahtarlarını ve `Program Files` / `AppData` artıklarını otomatik veya program adına göre derin tarar; **"Regedit'te Aç"** ve **"Explorer'da İncele"** seçenekleriyle güvenle temizler.
- **Güvenlik Kırmızı Çizgileri:**
  - Hiçbir dosya/klasör kullanıcı onayı olmadan silinmez; her bulunan öğe tam yolu, boyutu, dosya sayısı ve **"Explorer'da İncele"** butonuyla listelenir.
  - `Windows`, `Microsoft`, `Common Files`, `System32`, `SysWOW64`, `Drivers` ve sistem kök dizinleri sabit korumalı kara listededir ve asla önerilmez/silinmez.
  - Varsayılan silme modu güvenli **Geri Dönüşüm Kutusu'na gönder** (`trash`) modudur; isteğe bağlı kalıcı silme seçeneği sunulur.
- **Anlık TR / EN Dil Desteği:** Tek tıkla Türkçe ve İngilizce arayüz arasında geçiş.

---

## Features (EN)

- **Complete Installed Programs Inventory:** Reads `HKLM\...\Uninstall`, `HKLM\...\WOW6432Node\...\Uninstall`, and `HKCU\...\Uninstall` with name, publisher, version, install date, estimated size, and install location.
- **Fast Search & Sorting:** Instant filtering by name, publisher, or version; sort by name, size, or install date.
- **Two-Stage Clean Uninstall:**
  1. **Official Uninstaller:** Launches the app's official `UninstallString` / `QuietUninstallString` (with seamless UAC elevation fallback) and waits for completion.
  2. **Disk & Registry Leftover Scanner:** Scans `%APPDATA%`, `%LOCALAPPDATA%`, `C:\ProgramData`, install directory, Start Menu shortcuts, and Windows Registry (`HKCU\SOFTWARE`, `HKLM\SOFTWARE`, `WOW6432Node`, `Uninstall`) for matching leftovers.
- **Deleted Program Orphan & Regedit Scanner:** Automatically detects orphaned/broken Uninstall entries for already-deleted programs (plus manual deep search by deleted program name across `Program Files`, `AppData`, `ProgramData`, and Regedit) with **"Open in Regedit"** and **"Inspect in Explorer"** actions.
- **Strict Safety Guardrails:**
  - Zero automatic deletion — every detected leftover is shown with its full path, size, file count, and an **"Inspect in Explorer"** button.
  - Critical OS paths (`Windows`, `Microsoft`, `Common Files`, `System32`, `SysWOW64`, `Drivers`, drive/profile roots) are hardcoded protected and can never be suggested or deleted.
  - Safe default deletion sends items to the **Recycle Bin** (`trash`), with an opt-in permanent delete mode.
- **Instant TR / EN Language Switcher.**

---

## Teknoloji Yığını / Tech Stack

- **Backend:** Rust + [Tauri v2](https://v2.tauri.app/) (`winreg`, `walkdir`, `trash`, `serde`, `tauri-plugin-opener`)
- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS + Lucide Icons

---

## Geliştirme & Derleme / Development & Build

```powershell
# Bağımlılıkları kur / Install dependencies
npm install

# Geliştirme modu / Run in dev mode
npm run tauri dev

# Release derleme / Build release binary
npm run tauri build
```

---

## Lisans / License

MIT License
