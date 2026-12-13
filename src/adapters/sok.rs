use async_trait::async_trait;
use serde::Deserialize;

use crate::adapters::{matches_query, MarketFetcher};
use crate::error::MarketError;
use crate::models::ProductResult;
use crate::parser::campaign::parse_campaigns;

// TODO(sok): Verify live Cepte ŞOK search API endpoint and region/store headers.
const SOK_SEARCH_ENDPOINT: &str = "https://api.ceptesok.com/api/customlists/search";

/// TODO(sok): Placeholder raw JSON structs matching Cepte ŞOK search responses.
#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SokSearchResponse {
    #[serde(default)]
    payload: Vec<SokProductDto>,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SokProductDto {
    id: u64,
    product_name: String,
    brand_name: Option<String>,
    price: f64,
    discounted_price: Option<f64>,
    #[serde(default)]
    campaigns: Vec<SokPromotionDto>,
    slug: Option<String>,
    image_url: Option<String>,
    #[serde(default = "default_true")]
    available: bool,
}

#[allow(dead_code)]
fn default_true() -> bool {
    true
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SokPromotionDto {
    title: String,
}

/// Adapter for ŞOK Market / Cepte ŞOK (includes 25 TL+ Kasada Süper Fırsat campaigns).
pub struct SokAdapter {
    use_live_api: bool,
}

impl SokAdapter {
    pub fn new(use_live_api: bool) -> Self {
        Self { use_live_api }
    }

    async fn fetch_live(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError> {
        // TODO(sok): Wire storeId/location headers required by Cepte ŞOK live API.
        let response = client
            .get(SOK_SEARCH_ENDPOINT)
            .query(&[("q", query), ("page", "0"), ("size", "24")])
            .header("Accept", "application/json")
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
                message: "Cepte ŞOK search endpoint returned non-success status".to_string(),
            });
        }

        let payload: SokSearchResponse =
            response.json().await.map_err(|err| MarketError::Parse {
                market: self.market_name().to_string(),
                message: err.to_string(),
            })?;

        let results = payload
            .payload
            .into_iter()
            .map(|item| {
                let mut raw_campaign_texts: Vec<String> =
                    item.campaigns.into_iter().map(|c| c.title).collect();

                if let Some(discounted) = item.discounted_price {
                    if discounted < item.price && raw_campaign_texts.is_empty() {
                        raw_campaign_texts.push(format!("{discounted:.2} TL"));
                    }
                }

                let campaigns = parse_campaigns(&raw_campaign_texts);
                let url = item
                    .slug
                    .map(|slug| format!("https://www.sokmarket.com.tr/{slug}"));

                ProductResult {
                    id: format!("sok-{}", item.id),
                    market: self.market_name().to_string(),
                    name: item.product_name,
                    brand: item.brand_name,
                    regular_price: item.price,
                    campaigns,
                    raw_campaign_texts,
                    url,
                    image_url: item.image_url,
                    in_stock: item.available,
                    branch: None,
                    updated_at: None,
                }
            })
            .collect();

        Ok(results)
    }

    fn mock_catalog(&self) -> Vec<ProductResult> {
        let rows = vec![
            (
                "sok-104421",
                "Ülker Probis Kremalı Bisküvi 10'lu 280g",
                "Ülker",
                33.50,
                vec!["25 TL ve üzeri alışverişte 21,90 TL".to_string()],
                "https://www.sokmarket.com.tr/ulker-probis-10lu-280g-p-104421",
            ),
            (
                "sok-201180",
                "Sütaş Tam Yağlı Süt 1 L",
                "Sütaş",
                39.90,
                vec!["25 TL ve üzeri alışverişte 32,00 TL".to_string()],
                "https://www.sokmarket.com.tr/sutas-sut-1l-p-201180",
            ),
            (
                "sok-301190",
                "Çaykur Rize Turist Çayı 1 kg",
                "Çaykur",
                219.50,
                vec!["25 TL ve üzeri alışverişte 189,00 TL".to_string()],
                "https://www.sokmarket.com.tr/caykur-rize-turist-cayi-1kg-p-301190",
            ),
            (
                "sok-401205",
                "Coca-Cola Orijinal Tat 1.5 L",
                "Coca-Cola",
                49.50,
                vec!["2 Al 1 Öde".to_string()],
                "https://www.sokmarket.com.tr/coca-cola-1-5-l-p-401205",
            ),
            (
                "sok-502310",
                "Pınar Süzme Peynir 500g",
                "Pınar",
                109.90,
                vec!["25 TL ve üzeri alışverişte 84,90 TL".to_string()],
                "https://www.sokmarket.com.tr/pinar-suzme-peynir-500g-p-502310",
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
impl MarketFetcher for SokAdapter {
    fn market_name(&self) -> &'static str {
        "ŞOK"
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
