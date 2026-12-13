# StreamShop (`streamshop`)

![AI-Assisted](https://img.shields.io/badge/Developed%20with-AI%20Assistance-6366f1?style=flat-square)
![Rust](https://img.shields.io/badge/Rust-2021-orange?style=flat-square&logo=rust)
![Axum](https://img.shields.io/badge/Axum-0.8-0078d4?style=flat-square)
![TLS](https://img.shields.io/badge/TLS-rustls-10b981?style=flat-square)

> **Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.**

---

## Türkçe (TR)

**StreamShop**, Türkiye'deki zincir marketlerin (**Migros**, **CarrefourSA**, **ŞOK**, **A101**, **Market Fiyatı**) ürün fiyatlarını, sepet limitli fırsatlarını ve sadakat kartı indirimlerini (**Migros Money**, **CarrefourSA Kart**, **A101 Plus**) tek çatı altında toplayarak en düşük **efektif fiyatı**, **potansiyel en iyi fiyatı** ve normalize **birim fiyatı (`100g / 1L / adet`)** hesaplayan modüler bir Rust **API Aggregator (Gateway)** projesidir.

### Temel Özellikler

- **Sadakat Kartı & Kampanya Motoru:** `MigrosMoney`, `CarrefourSaKart`, `A101Plus`, `Other(String)` kartları ve `DirectDiscount`, `LoyaltyPrice`, `MinBasket`, `MultiBuy`, `SecondItemDiscount`, `PointsBack`, `Other` kampanya tipleri.
- **Türkçe Regex Kampanya & Birim Fiyat Ayrıştırıcıları:** Türkçe `İ`/`I` uyumlu kampanya metni ayrıştırma (`src/parser/campaign.rs`) ve gramaj/hacim/adet normalizasyonu (`280g`, `1.5 L`, `750 ml`, `10'lu`, `6x1,5 L` -> `100g / 1L / 1 adet`).
- **Dinamik Önbellekleme (`moka` 15 dk TTL):** Önbellek anahtarı yalnızca normalize edilmiş `q` değeridir; `basket` ve `cards` hesaplamaları cache'ten gelen ham ürün sonuçları üzerinde her istekte dinamik uygulanır.
- **Paralel & Dayanıklı Toplama:** Tüm market adapter'ları `futures::future::join_all` ile eşzamanlı ve market başına **4 saniye** `tokio::time::timeout` korumasıyla çalıştırılır. Hata veya zaman aşımı yaşayan marketler `failed_markets` listesinde raporlanır, diğer marketlerin sonuçları bozulmaz.
- **Gömülü Koyu Windows 11 Fluent Test Arayüzü (`GET /`):** Sıfır harici bağımlılıkla tek binary içinde sunulur (`http://127.0.0.1:8795/`).

### Klasör Yapısı

```text
StreamShop/
├── Cargo.toml
├── README.md
└── src/
    ├── main.rs                    # Axum sunucusu (127.0.0.1:8795), AppState, routing
    ├── error.rs                   # MarketError & ApiError (thiserror + IntoResponse)
    ├── models.rs                  # LoyaltyCard, Campaign, PriceBreakdown, ProductResult, UnifiedSearchResponse
    ├── parser/
    │   ├── mod.rs
    │   ├── campaign.rs            # Türkçe kampanya regex ayrıştırıcısı + birim testler
    │   └── unit.rs                # Gramaj/hacim/adet normalizasyonu + birim testler
    ├── adapters/
    │   ├── mod.rs                 # MarketFetcher trait tanımı
    │   ├── migros.rs              # Migros Sanal Market adapter (live TODO + mock)
    │   ├── carrefoursa.rs         # CarrefourSA adapter (live TODO + mock)
    │   ├── sok.rs                 # ŞOK / Cepte ŞOK adapter (live TODO + mock)
    │   ├── a101.rs                # A101 / A101 Plus adapter (live TODO + mock)
    │   └── market_fiyati.rs       # Market Fiyatı API adapter (live TODO + mock)
    └── routes/
        ├── mod.rs
        ├── search.rs              # GET /api/v1/search & GET /api/v1/health
        └── ui.rs                  # GET / gömülü koyu Windows 11 Fluent mini arayüzü
```

### Çalıştırma & Ortam Değişkenleri

```bash
# Geliştirme sunucusu (varsayılan: http://127.0.0.1:8795/)
cargo run

# Release derleme ve çalıştırma
cargo build --release
./target/release/streamshop
```

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `STREAMSHOP_ADDR` | `127.0.0.1:8795` | Sunucu dinleme adresi |
| `STREAMSHOP_LIVE_ADAPTERS` | `true` | Canlı fiyat modu (Migros Sanal Market + Market Fiyatı 7 zincir); `false` ile offline mock moda geçer |
| `STREAMSHOP_MOCK_MODE` | `false` | `1` / `true` yapıldığında offline mock katalog kullanılır |
| `STREAMSHOP_LAT` / `STREAMSHOP_LNG` | `41.0082` / `28.9784` | Market Fiyatı yakın şube koordinatları (varsayılan İstanbul) |
| `STREAMSHOP_NO_BROWSER` | `false` | `true` / `1` yapıldığında açılışta tarayıcı otomatik açılmaz (headless mod) |
| `RUST_LOG` | `streamshop=info,axum=info` | `tracing` log seviyesi |

### `curl` Test Örnekleri

```bash
# 1. Sağlık kontrolü (aktif marketler, mod, cache TTL ve timeout)
curl -s "http://127.0.0.1:8795/api/v1/health"

# 2. Birleşik arama — 1. çağrı (cache miss, sepet 50 TL, Money + CarrefourSA Kart)
curl -s "http://127.0.0.1:8795/api/v1/search?q=probis&basket=50&cards=migros_money,carrefoursa_kart"

# 3. Aynı sorguyu kartsız ve 0 TL sepetle tekrarlama (cache_hit: true + dinamik fiyatlama)
curl -s "http://127.0.0.1:8795/api/v1/search?q=probis&basket=0"

# 4. Web arayüzü (tarayıcıdan açın)
# http://127.0.0.1:8795/
```

---

## English (EN)

**StreamShop** is a modular Rust **API Aggregator (Gateway)** that unifies product prices, minimum-basket deals, and loyalty card discounts (**Migros Money**, **CarrefourSA Kart**, **A101 Plus**) across Turkish supermarket chains (**Migros**, **CarrefourSA**, **ŞOK**, **A101**, **Market Fiyatı**), computing each item's **effective price**, **potential best price**, and normalized **unit price (`100g / 1L / piece`)**.

### Highlights

- **Tech Stack:** Rust 2021, `axum`, `tokio` (`full`), `reqwest` (`rustls-tls`, `json`, `gzip`, `cookies`), `moka` (15-min TTL cache), `serde`, `thiserror`, `anyhow`, `async-trait`, `futures`, `regex`, `tracing`.
- **Cache-Key Isolation:** Cached strictly by normalized `q`; basket total and active loyalty cards are evaluated dynamically per request on top of cached raw results.
- **Fault-Tolerant Fan-Out:** All `MarketFetcher` adapters run concurrently via `futures::future::join_all` with a **4s** per-market `tokio::time::timeout`. Failed or timed-out markets are isolated in `failed_markets`.
- **Embedded Dark Windows 11 Fluent UI:** Served directly at `GET /` (`http://127.0.0.1:8795/`) with zero external assets.
- **Production Safety:** `#![cfg_attr(not(test), deny(clippy::unwrap_used))]` enforced across all production code paths.

### Verification Commands

```bash
cargo check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --release
```

---

*Bu proje yapay zekâ (AI) desteğiyle geliştirilmiştir. / Built with AI assistance.*
