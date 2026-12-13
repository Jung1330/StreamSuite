use std::collections::HashMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::adapters::{matches_query, MarketFetcher};
use crate::error::MarketError;
use crate::models::{Campaign, ProductResult};
use crate::parser::campaign::{parse_campaign, parse_campaigns};
use crate::parser::unit::parse_quantity;

const MARKET_FIYATI_SEARCH_ENDPOINT: &str = "https://api.marketfiyati.org.tr/api/v2/search";
const DEFAULT_LATITUDE: f64 = 41.0082;
const DEFAULT_LONGITUDE: f64 = 28.9784;
const DEFAULT_DISTANCE_KM: u32 = 10;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MarketFiyatiRequest<'a> {
    keywords: &'a str,
    pages: u32,
    size: u32,
    latitude: f64,
    longitude: f64,
    distance: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarketFiyatiResponse {
    #[serde(default)]
    content: Vec<MarketFiyatiProduct>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarketFiyatiProduct {
    id: String,
    title: String,
    brand: Option<String>,
    image_url: Option<String>,
    refined_volume_or_weight: Option<String>,
    #[serde(default)]
    product_depot_info_list: Vec<MarketFiyatiDepotInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MarketFiyatiDepotInfo {
    depot_id: Option<String>,
    depot_name: Option<String>,
    market_adi: String,
    price: f64,
    discountless_price: Option<f64>,
    promotion_text: Option<String>,
    index_time: Option<String>,
}

fn format_market_name(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "migros" => "Migros".to_string(),
        "carrefour" | "carrefoursa" => "CarrefourSA".to_string(),
        "sok" | "şok" => "ŞOK".to_string(),
        "a101" => "A101".to_string(),
        "bim" => "BİM".to_string(),
        "tarim_kredi" | "tarimkredi" => "Tarım Kredi".to_string(),
        "hakmar" => "Hakmar".to_string(),
        other => {
            let mut chars = other.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => "Market Fiyatı".to_string(),
            }
        }
    }
}

fn env_f64(name: &str, default: f64) -> f64 {
    std::env::var(name)
        .ok()
        .and_then(|v| v.trim().parse::<f64>().ok())
        .filter(|v| v.is_finite())
        .unwrap_or(default)
}

/// Adapter for Market Fiyatı (official TÜBİTAK / Ticaret Bakanlığı live multi-chain price API).
pub struct MarketFiyatiAdapter {
    use_live_api: bool,
}

impl MarketFiyatiAdapter {
    pub fn new(use_live_api: bool) -> Self {
        Self { use_live_api }
    }

    async fn fetch_live(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError> {
        let body = MarketFiyatiRequest {
            keywords: query,
            pages: 0,
            size: 20,
            latitude: env_f64("STREAMSHOP_LAT", DEFAULT_LATITUDE),
            longitude: env_f64("STREAMSHOP_LNG", DEFAULT_LONGITUDE),
            distance: DEFAULT_DISTANCE_KM,
        };

        let response = client
            .post(MARKET_FIYATI_SEARCH_ENDPOINT)
            .header("Accept", "application/json")
            .json(&body)
            .send()
            .await
            .map_err(|source| MarketError::Http {
                market: self.market_name().to_string(),
                source,
            })?;

        if !response.status().is_success() {
            return Err(MarketError::UpstreamStatus {
                market: self.market_name().to_string(),
                status: response.status().as_u16(),
                message: "Market Fiyatı search endpoint returned non-success status".to_string(),
            });
        }

        let payload: MarketFiyatiResponse =
            response.json().await.map_err(|err| MarketError::Parse {
                market: self.market_name().to_string(),
                message: err.to_string(),
            })?;

        let mut results = Vec::new();

        for item in payload.content {
            // Keep the cheapest nearby branch per (product, market) to avoid duplicate rows.
            let mut cheapest_by_market: HashMap<String, MarketFiyatiDepotInfo> = HashMap::new();
            for depot in item.product_depot_info_list {
                let key = depot.market_adi.trim().to_ascii_lowercase();
                // Migros is fetched directly via MigrosAdapter with live Money CRM tags.
                if key == "migros" {
                    continue;
                }
                match cheapest_by_market.get(&key) {
                    Some(existing) if existing.price <= depot.price => {}
                    _ => {
                        cheapest_by_market.insert(key, depot);
                    }
                }
            }

            let display_name = match item.refined_volume_or_weight.as_deref().map(str::trim) {
                Some(vol) if !vol.is_empty() && parse_quantity(&item.title).is_none() => {
                    format!("{} {vol}", item.title)
                }
                _ => item.title.clone(),
            };

            for (market_key, depot) in cheapest_by_market {
                let market = format_market_name(&depot.market_adi);
                let mut raw_campaign_texts = Vec::new();
                let mut campaigns = Vec::new();

                let regular_price = match depot.discountless_price {
                    Some(orig) if orig.is_finite() && orig > depot.price => {
                        raw_campaign_texts.push(format!("İndirimli {:.2} TL", depot.price));
                        campaigns.push(Campaign::DirectDiscount {
                            promo_price: depot.price,
                        });
                        orig
                    }
                    _ => depot.price,
                };

                if let Some(promo) = depot.promotion_text.as_deref().map(str::trim) {
                    if !promo.is_empty() {
                        campaigns.push(parse_campaign(promo));
                        raw_campaign_texts.push(promo.to_string());
                    }
                }

                let depot_suffix = depot.depot_id.unwrap_or(market_key);

                results.push(ProductResult {
                    id: format!("mf-{}-{depot_suffix}", item.id),
                    market,
                    name: display_name.clone(),
                    brand: item.brand.clone(),
                    regular_price,
                    campaigns,
                    raw_campaign_texts,
                    url: Some("https://marketfiyati.org.tr/".to_string()),
                    image_url: item.image_url.clone(),
                    in_stock: true,
                    branch: depot.depot_name,
                    updated_at: depot.index_time,
                });
            }
        }

        Ok(results)
    }

    fn mock_catalog(&self) -> Vec<ProductResult> {
        let rows = vec![
            (
                "mf-bim-probis-280",
                "Market Fiyatı (BİM)",
                "Ülker Probis Kremalı Bisküvi 10'lu 280g",
                "Ülker",
                29.50,
                Vec::<String>::new(),
            ),
            (
                "mf-tarimkredi-probis-280",
                "Market Fiyatı (Tarım Kredi)",
                "Ülker Probis 10'lu 280g",
                "Ülker",
                30.90,
                vec!["İndirimli 27,90 TL".to_string()],
            ),
            (
                "mf-bim-sut-1l",
                "Market Fiyatı (BİM)",
                "Sütaş Tam Yağlı Süt 1 L",
                "Sütaş",
                36.50,
                Vec::<String>::new(),
            ),
            (
                "mf-tarimkredi-cay-1kg",
                "Market Fiyatı (Tarım Kredi)",
                "Çaykur Rize Turist Çayı 1 kg",
                "Çaykur",
                205.00,
                Vec::<String>::new(),
            ),
            (
                "mf-bim-cola-15l",
                "Market Fiyatı (BİM)",
                "Coca-Cola 1.5 L",
                "Coca-Cola",
                46.50,
                Vec::<String>::new(),
            ),
        ];

        rows.into_iter()
            .map(
                |(id, market, name, brand, regular_price, raw_campaign_texts)| {
                    let campaigns = parse_campaigns(&raw_campaign_texts);
                    ProductResult {
                        id: id.to_string(),
                        market: market.to_string(),
                        name: name.to_string(),
                        brand: Some(brand.to_string()),
                        regular_price,
                        campaigns,
                        raw_campaign_texts,
                        url: Some("https://marketfiyati.org.tr/".to_string()),
                        image_url: None,
                        in_stock: true,
                        branch: None,
                        updated_at: None,
                    }
                },
            )
            .collect()
    }
}

#[async_trait]
impl MarketFetcher for MarketFiyatiAdapter {
    fn market_name(&self) -> &'static str {
        "Market Fiyatı"
    }

    async fn search(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError> {
        if self.use_live_api {
            return self.fetch_live(client, query).await;
        }

        let results = self
            .mock_catalog()
            .into_iter()
            .filter(|item| matches_query(query, &item.name, item.brand.as_deref()))
            .collect();

        Ok(results)
    }
}
