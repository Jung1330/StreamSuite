# StreamSuite

> **Şeffaflık Notu:** Bu depodaki projeler yapay zekâ (AI) desteğiyle geliştirilmiştir. / *The projects in this repository were built with AI assistance.*

**StreamSuite**, 18 açık kaynaklı `Stream*` uygulamasını tek bir GitHub deposu altında **her uygulama kendi branch'inde** olacak şekilde toplar.

## Uygulama Branch'leri

| Uygulama | Branch | Açıklama | Stack |
|---|---|---|---|
| **StreamSuite** | [`StreamSuite`](https://github.com/Jung1330/StreamSuite/tree/StreamSuite) | Windows 11 Fluent portable ana uygulama merkezi & başlatıcı | Rust · Tauri v2 · TS |
| **StreamLimitPC** | [`StreamLimitPC`](https://github.com/Jung1330/StreamSuite/tree/StreamLimitPC) | Windows WFP çekirdek düzeyinde uygulama bazlı ağ izolasyonu | Rust · Tauri v2 |
| **StreamLimitMobile** | [`StreamLimitMobile`](https://github.com/Jung1330/StreamSuite/tree/StreamLimitMobile) | Root gerektirmeyen Android VpnService whitelist & hotspot kalkanı | Kotlin · Android |
| **StreamAudio** | [`StreamAudio`](https://github.com/Jung1330/StreamSuite/tree/StreamAudio) | Sürücüsüz WASAPI uygulama bazlı canlı ses mikseri & cihaz geçişi | Rust · Tauri v2 |
| **StreamAmp** | [`StreamAmp`](https://github.com/Jung1330/StreamSuite/tree/StreamAmp) | Sistem geneli ses yükseltici (%100–%500), 10-band EQ + tarayıcı uzantısı | Rust · Tauri v2 · MV3 |
| **StreamBoost** | [`StreamBoost`](https://github.com/Jung1330/StreamSuite/tree/StreamBoost) | Oyun algılayınca CPU önceliği, çekirdek ataması & EcoQoS otomasyonu | Rust · Tauri v2 |
| **StreamClean** | [`StreamClean`](https://github.com/Jung1330/StreamSuite/tree/StreamClean) | Oyuncu GPU shader cache, launcher log & güvenli whitelist temizleyici | Rust · Tauri v2 |
| **StreamClose** | [`StreamClose`](https://github.com/Jung1330/StreamSuite/tree/StreamClose) | Oturum boyunca gereksiz uygulamaları kapalı tutan batarya koruyucu | Rust · Tauri v2 |
| **StreamDisk** | [`StreamDisk`](https://github.com/Jung1330/StreamSuite/tree/StreamDisk) | Paralel taramalı interaktif Treemap görsel disk & kopya analizörü | Rust · Tauri v2 |
| **StreamDownloader** | [`StreamDownloader`](https://github.com/Jung1330/StreamSuite/tree/StreamDownloader) | Çoklu bağlantılı parçalı indirme yöneticisi + Chrome/Firefox uzantısı | Rust · Tauri v2 · MV3 |
| **StreamGuard** | [`StreamGuard`](https://github.com/Jung1330/StreamSuite/tree/StreamGuard) | Sistem ve gizlilik koruma yardımcısı | Rust · Tauri v2 |
| **StreamPDF** | [`StreamPDF`](https://github.com/Jung1330/StreamSuite/tree/StreamPDF) | %100 offline PDF birleştir, böl, sıkıştır, döndür, filigran & görsel çevirici | Rust · Tauri v2 |
| **StreamShare** | [`StreamShare`](https://github.com/Jung1330/StreamSuite/tree/StreamShare) | İnternetsiz yerel Wi-Fi/Hotspot PC ↔ Android dosya & pano transferi + WebDrop | Rust · Tauri v2 · Kotlin |
| **StreamShop** | [`StreamShop`](https://github.com/Jung1330/StreamSuite/tree/StreamShop) | Türkiye zincir marketleri için sadakat kartı & sepet kampanyalı fiyat API Gateway | Rust · Axum |
| **StreamSub** | [`StreamSub`](https://github.com/Jung1330/StreamSuite/tree/StreamSub) | WASAPI loopback canlı ses yakalama, yerel AI altyazı & anlık çeviri overlay | Rust · Tauri v2 |
| **StreamTranslate** | [`StreamTranslate`](https://github.com/Jung1330/StreamSuite/tree/StreamTranslate) | Herhangi bir uygulamada kısayolla imleç yanında anlık çeviri & offline OCR | Rust · Tauri v2 |
| **StreamUninstall** | [`StreamUninstall`](https://github.com/Jung1330/StreamSuite/tree/StreamUninstall) | Program kaldırıcı, sahipsiz kalıntı tarayıcı & kurulum izleyici | Rust · Tauri v2 |
| **StreamWall** | [`StreamWall`](https://github.com/Jung1330/StreamSuite/tree/StreamWall) | Tam ekran oyun/video algılayınca %0 CPU/GPU duran canlı duvar kağıdı motoru | Rust · Tauri v2 |

## İndirme
Hazır portable derlemeler için **[Releases](https://github.com/Jung1330/StreamSuite/releases)** sayfasına göz atabilirsiniz.

## Lisans
[MIT License](./LICENSE)
