use async_trait::async_trait;
use serde::Deserialize;

use crate::adapters::{matches_query, MarketFetcher};
use crate::error::MarketError;
use crate::models::{Campaign, ProductResult};
use crate::parser::campaign::{parse_campaign, parse_campaigns, turkish_lowercase};

const MIGROS_SEARCH_ENDPOINT: &str = "https://www.migros.com.tr/rest/search/screens/products";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosApiResponse {
    #[allow(dead_code)]
    successful: bool,
    data: Option<MigrosSearchData>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosSearchData {
    search_info: Option<MigrosSearchInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosSearchInfo {
    #[serde(default)]
    store_product_infos: Vec<MigrosStoreProductInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosStoreProductInfo {
    id: u64,
    name: String,
    brand: Option<MigrosBrand>,
    regular_price: Option<u64>, // kuruş (e.g. 9995 => 99.95 TL)
    shown_price: Option<u64>,
    #[serde(default)]
    crm_discount_tags: Vec<MigrosCrmTag>,
    pretty_name: Option<String>,
    #[serde(default)]
    images: Vec<MigrosImage>,
    status: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosBrand {
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosCrmTag {
    #[serde(rename = "type")]
    tag_type: Option<String>,
    tag: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosImage {
    urls: Option<MigrosImageUrls>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MigrosImageUrls {
    #[serde(rename = "PRODUCT_LIST")]
    product_list: Option<String>,
}

/// Adapter for Migros Sanal Market (live REST API + offline mock fallback).
pub struct MigrosAdapter {
    use_live_api: bool,
}

impl MigrosAdapter {
    pub fn new(use_live_api: bool) -> Self {
        Self { use_live_api }
    }

    async fn fetch_live(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError> {
        let response = client
            .get(MIGROS_SEARCH_ENDPOINT)
            .query(&[("q", query), ("sayfa", "1")])
            .header("X-PWA", "true")
            .header("Accept", "application/json")
            .header("Referer", "https://www.migros.com.tr/")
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
                message: "Migros search endpoint returned non-success status".to_string(),
            });
        }

        let payload: MigrosApiResponse =
            response.json().await.map_err(|err| MarketError::Parse {
                market: self.market_name().to_string(),
                message: err.to_string(),
            })?;

        let items = payload
            .data
            .and_then(|d| d.search_info)
            .map(|s| s.store_product_infos)
            .unwrap_or_default();

        let results = items
            .into_iter()
            .filter_map(|item| {
                let regular_kurus = item.regular_price.or(item.shown_price)?;
                let regular_price = regular_kurus as f64 / 100.0;
                let mut raw_campaign_texts = Vec::new();
                let mut campaigns = Vec::new();

                if let (Some(reg), Some(shown)) = (item.regular_price, item.shown_price) {
                    if shown < reg {
                        let promo = shown as f64 / 100.0;
                        raw_campaign_texts.push(format!("Migros İndirimli {promo:.2} TL"));
                        campaigns.push(Campaign::DirectDiscount { promo_price: promo });
                    }
                }

                for crm in item.crm_discount_tags {
                    let trimmed = crm.tag.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let is_crm = crm.tag_type.as_deref() == Some("CRM_DISCOUNT");
                    let normalized = if is_crm && !turkish_lowercase(trimmed).contains("money") {
                        format!("Money ile {trimmed}")
                    } else {
                        trimmed.to_string()
                    };
                    campaigns.push(parse_campaign(&normalized));
                    raw_campaign_texts.push(normalized);
                }

                let url = item
                    .pretty_name
                    .map(|slug| format!("https://www.migros.com.tr/{slug}"));
                let image_url = item
                    .images
                    .into_iter()
                    .find_map(|img| img.urls.and_then(|u| u.product_list));

                Some(ProductResult {
                    id: format!("migros-{}", item.id),
                    market: self.market_name().to_string(),
                    name: item.name,
                    brand: item.brand.map(|b| b.name),
                    regular_price,
                    campaigns,
                    raw_campaign_texts,
                    url,
                    image_url,
                    in_stock: item.status.as_deref() != Some("OUT_OF_STOCK"),
                    branch: Some("Sanal Market".to_string()),
                    updated_at: Some("Canlı".to_string()),
                })
            })
            .collect();

        Ok(results)
    }

    fn mock_catalog(&self) -> Vec<ProductResult> {
        let rows = vec![
            (
                "migros-07011280",
                "Ülker Probis Kremalı Bisküvi 10'lu 280g",
                "Ülker",
                34.90,
                vec![
                    "Money ile 24,90 TL".to_string(),
                    "Money ile 25 TL ve üzeri alışverişte 19,90 TL".to_string(),
                ],
                "https://www.migros.com.tr/ulker-probis-10lu-280-g-p-07011280",
            ),
            (
                "migros-07011281",
                "Ülker Probis Tekli Paket 75g",
                "Ülker",
                14.50,
                vec!["Money ile 11,90 TL".to_string()],
                "https://www.migros.com.tr/ulker-probis-75-g-p-07011281",
            ),
            (
                "migros-11010010",
                "Sütaş Tam Yağlı Süt 1 L",
                "Sütaş",
                41.95,
                vec![
                    "Money ile 34,95 TL".to_string(),
                    "Money ile 5 TL Money Puan".to_string(),
                ],
                "https://www.migros.com.tr/sutas-tam-yagli-sut-1-l-p-11010010",
            ),
            (
                "migros-03110500",
                "Çaykur Rize Turist Çayı 1 kg",
                "Çaykur",
                229.90,
                vec!["Money ile 199,90 TL".to_string()],
                "https://www.migros.com.tr/caykur-rize-turist-cayi-1-kg-p-03110500",
            ),
            (
                "migros-08010150",
                "Coca-Cola Orijinal Tat 1.5 L",
                "Coca-Cola",
                52.00,
                vec!["Money ile 2. ürüne %50 indirim".to_string()],
                "https://www.migros.com.tr/coca-cola-1-5-l-p-08010150",
            ),
            (
                "migros-10100500",
                "Pınar Süzme Peynir 500g",
                "Pınar",
                114.90,
                vec!["Money ile 89,90 TL".to_string()],
                "https://www.migros.com.tr/pinar-suzme-peynir-500-g-p-10100500",
            ),
            (
                "migros-05030500",
                "Barilla Spaghetti Makarna 500g",
                "Barilla",
                44.90,
                vec!["2 Al 1 Öde".to_string()],
                "https://www.migros.com.tr/barilla-spaghetti-500-g-p-05030500",
            ),
        ];

        rows.into_iter()
            .map(|(id, name, brand, regular_price, raw_campaign_texts, url)| {
                let campaigns = parse_campaigns(&raw_campaign_texts);
                ProductResult {
                    id: id.to_string(),
                    market: self.market_name().to_string(),
                    name: name.to_string(),
                    brand: Some(brand.to_string()),
                    regular_price,
                    campaigns,
                    raw_campaign_texts,
                    url: Some(url.to_string()),
                    image_url: None,
                    in_stock: true,
                    branch: None,
                    updated_at: None,
                }
            })
            .collect()
    }
}

#[async_trait]
impl MarketFetcher for MigrosAdapter {
    fn market_name(&self) -> &'static str {
        "Migros"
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
