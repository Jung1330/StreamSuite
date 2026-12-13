# StreamSuite

> **Şeffaflık Notu:** Bu monorepo içindeki projeler yapay zekâ (AI) desteğiyle geliştirilmiştir. / *The projects in this monorepo were built with AI assistance.*

**StreamSuite**, Windows 10/11 ve Android için geliştirilmiş **18 açık kaynaklı, hafif ve reklam/telemetri içermeyen** aracın tek bir çatı altında toplandığı monorepo deposudur.

---

## Uygulama Kataloğu (`apps/`)

### Çatı & Başlatıcı
| Uygulama | Klasör | Açıklama | Stack |
|---|---|---|---|
| **StreamSuite** | [`apps/StreamSuite`](./apps/StreamSuite) | Windows 11 Fluent tasarımlı, tamamen portable ana uygulama merkezi & başlatıcı | Rust · Tauri v2 · TS |

### Ağ, Güvenlik & Sistem
| Uygulama | Klasör | Açıklama | Stack |
|---|---|---|---|
| **StreamLimitPC** | [`apps/StreamLimitPC`](./apps/StreamLimitPC) | Windows WFP çekirdek düzeyinde uygulama bazlı ağ izolasyonu & odak kalkanı | Rust · Tauri v2 |
| **StreamLimitMobile** | [`apps/StreamLimitMobile`](./apps/StreamLimitMobile) | Root gerektirmeyen Android `VpnService` whitelist & PC Hotspot bant genişliği kalkanı | Kotlin · Android |
| **StreamGuard** | [`apps/StreamGuard`](./apps/StreamGuard) | Sistem ve gizlilik koruma yardımcısı | Rust · Tauri v2 |
| **StreamBoost** | [`apps/StreamBoost`](./apps/StreamBoost) | Oyun algılayınca CPU önceliği, çekirdek ataması ve arka plan EcoQoS otomasyonu | Rust · Tauri v2 |
| **StreamClose** | [`apps/StreamClose`](./apps/StreamClose) | Oturum boyunca gereksiz uygulamaları kapalı tutan laptop batarya koruyucu | Rust · Tauri v2 |
| **StreamClean** | [`apps/StreamClean`](./apps/StreamClean) | Oyuncu GPU shader cache, launcher log ve güvenli whitelist disk temizleyici | Rust · Tauri v2 |
| **StreamUninstall** | [`apps/StreamUninstall`](./apps/StreamUninstall) | Program kaldırıcı, sahipsiz (portable) kalıntı tarayıcı ve kurulum izleyici | Rust · Tauri v2 |
| **StreamDisk** | [`apps/StreamDisk`](./apps/StreamDisk) | Paralel taramalı interaktif Treemap görsel disk, kopya dosya ve büyüme analizörü | Rust · Tauri v2 |

### Ses, Medya, Transfer & Üretkenlik
| Uygulama | Klasör | Açıklama | Stack |
|---|---|---|---|
| **StreamAudio** | [`apps/StreamAudio`](./apps/StreamAudio) | Sürücüsüz WASAPI uygulama bazlı canlı ses mikseri ve kısayolla cihaz geçişi | Rust · Tauri v2 |
| **StreamAmp** | [`apps/StreamAmp`](./apps/StreamAmp) | Sistem geneli ses yükseltici (%100–%500), 10-band EQ, Bass Boost + tarayıcı uzantısı | Rust · Tauri v2 · MV3 |
| **StreamSub** | [`apps/StreamSub`](./apps/StreamSub) | WASAPI loopback ile canlı ses yakalama, yerel AI altyazı ve anlık çeviri overlay | Rust · Tauri v2 |
| **StreamWall** | [`apps/StreamWall`](./apps/StreamWall) | Tam ekran oyun/video algılayınca %0 CPU/GPU duran canlı masaüstü duvar kağıdı motoru | Rust · Tauri v2 |
| **StreamDownloader** | [`apps/StreamDownloader`](./apps/StreamDownloader) | Çoklu bağlantılı parçalı indirme yöneticisi + Chrome/Firefox Manifest V3 uzantısı | Rust · Tauri v2 · MV3 |
| **StreamShare** | [`apps/StreamShare`](./apps/StreamShare) | İnternetsiz yerel Wi-Fi/Hotspot PC ↔ Android yüksek hızlı dosya & pano transferi + WebDrop | Rust · Tauri v2 · Kotlin |
| **StreamPDF** | [`apps/StreamPDF`](./apps/StreamPDF) | %100 offline PDF birleştir, böl, sıkıştır, döndür, filigran, şifre ve görsel çevirici | Rust · Tauri v2 |
| **StreamTranslate** | [`apps/StreamTranslate`](./apps/StreamTranslate) | Herhangi bir uygulamada kısayolla imleç yanında anlık çeviri popup & offline ekran OCR | Rust · Tauri v2 |
| **StreamShop** | [`apps/StreamShop`](./apps/StreamShop) | Türkiye zincir marketleri için sadakat kartı & sepet kampanyalı fiyat/birim fiyat API Gateway | Rust · Axum |

---

## İndirme
Hazır portable derlemeler için **[Releases](https://github.com/Jung1330/StreamSuite/releases)** sayfasına göz atabilirsiniz.

## Lisans
Bu depo [MIT Lisansı](./LICENSE) altında açık kaynak olarak sunulmaktadır.
