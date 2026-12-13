# ⚡ StreamShare

> **100% İnternetsiz • Sıfır Bulut • Yerel Wi-Fi / Hotspot Tam Hız Veri Aktarımı**  
> **100% Offline • Zero Cloud • Full-Speed Local Wi-Fi / Hotspot Data Transfer**

StreamShare, Windows 10/11 PC ve Android cihazlar arasında **internet bağlantısı olmadan** (aynı yerel Wi-Fi veya mobil verisi kapalı telefon Hotspot'u üzerinden) yüksek hızda dosya, klasör ve anlık pano (metin/link) aktarımı sağlayan açık kaynaklı bir monorepo sistemidir.

---

## ⬇️ İndir / Download (Hazır Sürümler)

En son çalışan **Windows (`StreamShare.exe`)** ve **Android (`StreamShare.apk`)** sürümlerini **[GitHub Releases](../../releases/latest)** sayfasından indirebilirsiniz.

- **Windows 10/11:** `StreamShare.exe` (kurulum gerektirmez, tek dosya)
- **Android 8.0+:** `StreamShare.apk`

---

## 🏗️ Mimari / Architecture

```mermaid
flowchart LR
    subgraph LAN["Yerel Ağ / Local Wi-Fi or Offline Hotspot (No Internet)"]
        PC["💻 Windows PC<br/>Tauri v2 + Rust (Axum)<br/>UDP :45890 | HTTP :45891"]
        AND["📱 Android<br/>Kotlin + Jetpack Compose<br/>UDP :45890 | HTTP :45891"]
        WEB["🌐 Herhangi Bir Tarayıcı<br/>WebDrop (Uygulama Gerektirmez)"]
    end

    PC <-->|"UDP + Subnet Broadcast Keşif (:45890)"| AND
    PC <-->|"Chunked Stream + SHA-256 (:45891)"| AND
    WEB <-->|"QR + 4 Haneli PIN → WebDrop (/)"| PC
    WEB <-->|"QR + 4 Haneli PIN → WebDrop (/)"| AND
```

---

## 📦 Monorepo Yapısı / Repository Layout

```text
StreamShare/
├── docs/
│   └── PROTOCOL.md          # Ortak keşif (UDP 45890) & streaming HTTP (45891) protokolü
├── pc/                      # Windows 10/11 masaüstü istemcisi (Rust + Tauri v2 + React + Tailwind)
│   ├── src/                 # Koyu Stream* arayüzü, TR/EN dil desteği, otomatik PIN modalı, QR & WebDrop
│   └── src-tauri/           # Axum streaming sunucu, UDP/Subnet keşif, SHA-256 doğrulama, ZIP klasör desteği
└── android/                 # Android istemcisi (Kotlin + Jetpack Compose + Material 3)
    └── app/                 # Yerel streaming HTTP sunucu, UDP/Subnet keşif, WebDrop, Paylaş Menüsü (ACTION_SEND)
```

---

## ✨ Özellikler / Features

| Özellik / Feature | Windows (`pc/`) | Android (`android/`) | WebDrop (Tarayıcı) |
|---|:---:|:---:|:---:|
| **%100 İnternetsiz Çalışma** (Wi-Fi / Mobil Verisiz Hotspot) | ✅ | ✅ | ✅ |
| **Otomatik UDP + Alt Ağ Broadcast Keşfi** (`:45890`) | ✅ | ✅ | — |
| **QR Kod & Otomatik 4 Haneli PIN Penceresi** | ✅ | ✅ | ✅ |
| **Chunked Streaming Aktarım** (128 KiB, RAM şişmeden büyük video) | ✅ | ✅ | ✅ |
| **Çoklu Dosya & Klasör (Relative Path / ZIP)** | ✅ | ✅ | ✅ |
| **Anlık Metin / Link (Pano) Gönderimi** | ✅ | ✅ | ✅ |
| **Canlı Hız (MB/s), Yüzde & Kalan Süre (ETA)** | ✅ | ✅ | ✅ |
| **SHA-256 Bütünlük Doğrulaması** | ✅ | ✅ | ✅ |
| **Alıcı Onay Penceresi (Kabul Et / Reddet + Güvenilir Cihaz)** | ✅ | ✅ | — |
| **Android Paylaş Menüsü (`ACTION_SEND` / `SEND_MULTIPLE`)** | — | ✅ | — |
| **Koyu `Stream*` Tasarım + Ortak İkon + TR / EN Dil Desteği** | ✅ | ✅ | ✅ |

---

## 📖 Kullanım / Quick Start

1. **Aynı Ağa Bağlanın:** PC ve telefonu aynı Wi-Fi ağına bağlayın **veya** telefonda mobil veriyi kapatıp Hotspot açarak PC'yi bağlayın (0 KB internet).
2. **Cihazı Seçin:** Yakındaki cihazlar otomatik listelenir (görünmezse üst bardaki `IP:Port` + 4 haneli PIN ile manuel bağlanabilirsiniz).
3. **Gönderin:** Dosya/klasör seçin (veya Android'de WhatsApp/Galeri'den **Paylaş → StreamShare ile Gönder** yapın). İlk gönderimde açılan pencerede karşı cihazın **4 haneli PIN** kodunu girin; alıcı **Kabul Et** dediğinde aktarım tam hızda başlar.
4. **WebDrop:** Karşı cihazda uygulama yoksa sağ üstteki **QR / WebDrop** kodunu kamerayla okutup tarayıcıdan dosya atıp indirebilirsiniz.

> **Windows Güvenlik Duvarı Notu:** Hotspot/Ortak Ağ üzerinde telefon PC'ye ulaşamazsa Yönetici PowerShell ile portlara izin verin:
> ```powershell
> netsh advfirewall firewall add rule name="StreamShare" dir=in action=allow protocol=TCP localport=45891 profile=any
> netsh advfirewall firewall add rule name="StreamShare UDP" dir=in action=allow protocol=UDP localport=45890 profile=any
> ```

---

## 🛠️ Kaynak Koddan Derleme / Build from Source

### 1. Windows Masaüstü (`pc/`)
Gereksinimler / Prerequisites: **Node.js 20+**, **Rust (stable)**

```bash
cd pc
npm install
npm run tauri build -- --no-bundle
```
Oluşan EXE: `pc/src-tauri/target/release/streamshare-pc.exe`

### 2. Android (`android/`)
Gereksinimler / Prerequisites: **JDK 17 veya 21**, **Android SDK (API 35)**

```bash
cd android
./gradlew assembleDebug
```
Oluşan APK: `android/app/build/outputs/apk/debug/app-debug.apk`

---

## 🔌 Protokol Özeti / Protocol Summary

Detaylı teknik şartname için [`docs/PROTOCOL.md`](docs/PROTOCOL.md) dosyasına bakın.

- **UDP `45890`**: Her 2 saniyede bir JSON cihaz anonsu (`streamshare/1`) + alt ağ yayını.
- **HTTP `45891`**:
  - `GET /info` — Cihaz kimliği ve yetenekleri
  - `POST /pair` — 4 haneli PIN doğrulama ve oturum anahtarı
  - `POST /send/request` — Alıcı onay penceresi (veya güvenilir cihazlarda otomatik kabul)
  - `POST /send` — 128 KiB parçalarla diske streaming aktarım + SHA-256 doğrulama
  - `POST /clipboard` — Anlık metin/link aktarımı
  - `GET /` & `/webdrop` — Tamamen çevrimdışı çalışan tarayıcı arayüzü

---

## 📄 Lisans / License

MIT License — Açık kaynaklıdır / Open-source.
