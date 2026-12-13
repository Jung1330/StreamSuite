use async_trait::async_trait;
use serde::Deserialize;

use crate::adapters::{matches_query, MarketFetcher};
use crate::error::MarketError;
use crate::models::ProductResult;
use crate::parser::campaign::parse_campaigns;

// TODO(a101): Verify live A101 Kapıda / Ekstra search endpoint (Rio or Algolia index + API key).
const A101_SEARCH_ENDPOINT: &str = "https://rio.a101.com.tr/dbmk89vnr/CALL/Store/searchProducts";

/// TODO(a101): Placeholder raw JSON structs matching A101 Kapıda search payloads.
#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct A101SearchResponse {
    #[serde(default)]
    products: Vec<A101ProductDto>,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct A101ProductDto {
    id: String,
    attributes: A101ProductAttributes,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct A101ProductAttributes {
    name: String,
    brand: Option<String>,
    normal_price: f64,
    discounted_price: Option<f64>,
    #[serde(default)]
    badges: Vec<String>,
    slug: Option<String>,
    image_url: Option<String>,
    #[serde(default = "default_true")]
    in_stock: bool,
}

#[allow(dead_code)]
fn default_true() -> bool {
    true
}

/// Adapter for A101 / A101 Kapıda (supports A101 Plus price & balance cashback campaigns).
pub struct A101Adapter {
    use_live_api: bool,
}

impl A101Adapter {
    pub fn new(use_live_api: bool) -> Self {
        Self { use_live_api }
    }

    async fn fetch_live(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError> {
        // TODO(a101): Attach valid A101 Rio session token and delivery store ID for live calls.
        let response = client
            .get(A101_SEARCH_ENDPOINT)
            .query(&[("keyword", query)])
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
                message: "A101 search endpoint returned non-success status".to_string(),
            });
        }

        let payload: A101SearchResponse =
            response.json().await.map_err(|err| MarketError::Parse {
                market: self.market_name().to_string(),
                message: err.to_string(),
            })?;

        let results = payload
            .products
            .into_iter()
            .map(|item| {
                let attrs = item.attributes;
                let mut raw_campaign_texts = attrs.badges;

                if let Some(discounted) = attrs.discounted_price {
                    if discounted < attrs.normal_price && raw_campaign_texts.is_empty() {
                        raw_campaign_texts.push(format!("A101 Plus ile {discounted:.2} TL"));
                    }
                }

                let campaigns = parse_campaigns(&raw_campaign_texts);
                let url = attrs
                    .slug
                    .map(|slug| format!("https://www.a101.com.tr/kapida/{slug}"));

                ProductResult {
                    id: format!("a101-{}", item.id),
                    market: self.market_name().to_string(),
                    name: attrs.name,
                    brand: attrs.brand,
                    regular_price: attrs.normal_price,
                    campaigns,
                    raw_campaign_texts,
                    url,
                    image_url: attrs.image_url,
                    in_stock: attrs.in_stock,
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
                "a101-27001122",
                "Ülker Probis 10'lu 280g",
                "Ülker",
                32.90,
                vec![
                    "A101 Plus ile 23,50 TL".to_string(),
                    "A101 Plus ile 5 TL bakiye".to_string(),
                ],
                "https://www.a101.com.tr/kapida/ulker-probis-10lu-280g",
            ),
            (
                "a101-12004510",
                "Sütaş Tam Yağlı Süt 1 L",
                "Sütaş",
                38.50,
                vec!["A101 Plus ile 33,00 TL".to_string()],
                "https://www.a101.com.tr/kapida/sutas-tam-yagli-sut-1l",
            ),
            (
                "a101-14008812",
                "Çaykur Rize Turist Çayı 1 kg",
                "Çaykur",
                215.00,
                vec!["A101 Plus ile 192,50 TL".to_string()],
                "https://www.a101.com.tr/kapida/caykur-rize-turist-cayi-1kg",
            ),
            (
                "a101-18002290",
                "Coca-Cola 1.5 L",
                "Coca-Cola",
                48.90,
                vec!["İndirimli 42,90 TL".to_string()],
                "https://www.a101.com.tr/kapida/coca-cola-1-5-l",
            ),
            (
                "a101-19005531",
                "Barilla Spaghetti Makarna 500g",
                "Barilla",
                39.90,
                vec!["A101 Plus ile 29,90 TL".to_string()],
                "https://www.a101.com.tr/kapida/barilla-spaghetti-500g",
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
impl MarketFetcher for A101Adapter {
    fn market_name(&self) -> &'static str {
        "A101"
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
