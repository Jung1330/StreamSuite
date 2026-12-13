use async_trait::async_trait;
use serde::Deserialize;

use crate::adapters::{matches_query, MarketFetcher};
use crate::error::MarketError;
use crate::models::ProductResult;
use crate::parser::campaign::parse_campaigns;

// TODO(carrefoursa): Verify live CarrefourSA search API / OCC endpoint and required store headers.
const CARREFOURSA_SEARCH_ENDPOINT: &str = "https://www.carrefoursa.com/api/v2/search";

/// TODO(carrefoursa): Placeholder raw JSON structs matching CarrefourSA catalog responses.
#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CarrefourSearchResponse {
    #[serde(default)]
    products: Vec<CarrefourProductDto>,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CarrefourProductDto {
    code: String,
    name: String,
    brand_name: Option<String>,
    price: Option<CarrefourPriceDto>,
    #[serde(default)]
    promotion_badges: Vec<CarrefourBadgeDto>,
    url: Option<String>,
    image_url: Option<String>,
    #[serde(default = "default_true")]
    in_stock: bool,
}

#[allow(dead_code)]
fn default_true() -> bool {
    true
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CarrefourPriceDto {
    value: f64,
    discounted_value: Option<f64>,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CarrefourBadgeDto {
    text: String,
}

/// Adapter for CarrefourSA (supports CarrefourSA Kart & Üni Kart promotions).
pub struct CarrefourSaAdapter {
    use_live_api: bool,
}

impl CarrefourSaAdapter {
    pub fn new(use_live_api: bool) -> Self {
        Self { use_live_api }
    }

    async fn fetch_live(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError> {
        // TODO(carrefoursa): Replace query parameters & auth headers with live CarrefourSA API contract.
        let response = client
            .get(CARREFOURSA_SEARCH_ENDPOINT)
            .query(&[("q", query), ("pageSize", "24")])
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
                message: "CarrefourSA search endpoint returned non-success status".to_string(),
            });
        }

        let payload: CarrefourSearchResponse =
            response.json().await.map_err(|err| MarketError::Parse {
                market: self.market_name().to_string(),
                message: err.to_string(),
            })?;

        let results = payload
            .products
            .into_iter()
            .filter_map(|item| {
                let price = item.price?;
                let mut raw_campaign_texts: Vec<String> = item
                    .promotion_badges
                    .into_iter()
                    .map(|b| b.text)
                    .collect();

                if let Some(discounted) = price.discounted_value {
                    if discounted < price.value && raw_campaign_texts.is_empty() {
                        raw_campaign_texts.push(format!("CarrefourSA Kart ile {discounted:.2} TL"));
                    }
                }

                let campaigns = parse_campaigns(&raw_campaign_texts);
                let url = item
                    .url
                    .map(|path| format!("https://www.carrefoursa.com{path}"));

                Some(ProductResult {
                    id: format!("carrefoursa-{}", item.code),
                    market: self.market_name().to_string(),
                    name: item.name,
                    brand: item.brand_name,
                    regular_price: price.value,
                    campaigns,
                    raw_campaign_texts,
                    url,
                    image_url: item.image_url,
                    in_stock: item.in_stock,
                    branch: None,
                    updated_at: None,
                })
            })
            .collect();

        Ok(results)
    }

    fn mock_catalog(&self) -> Vec<ProductResult> {
        let rows = vec![
            (
                "carrefoursa-30128891",
                "Ülker Probis 10'lu Paket 280g",
                "Ülker",
                36.50,
                vec![
                    "CarrefourSA Kart ile 26,50 TL".to_string(),
                    "CarrefourSA Kart ile 2. ürüne %50 indirim".to_string(),
                ],
                "https://www.carrefoursa.com/ulker-probis-10lu-280-g-p-30128891",
            ),
            (
                "carrefoursa-30041200",
                "Sütaş Tam Yağlı Süt 1 L",
                "Sütaş",
                42.50,
                vec!["CarrefourSA Kart ile 33,90 TL".to_string()],
                "https://www.carrefoursa.com/sutas-tam-yagli-sut-1-l-p-30041200",
            ),
            (
                "carrefoursa-30091234",
                "Çaykur Rize Turist Çayı 1 kg",
                "Çaykur",
                234.90,
                vec!["CarrefourSA Kart ile 194,90 TL".to_string()],
                "https://www.carrefoursa.com/caykur-rize-turist-cayi-1-kg-p-30091234",
            ),
            (
                "carrefoursa-30015520",
                "Coca-Cola Orijinal Tat 1.5 L",
                "Coca-Cola",
                51.90,
                vec!["CarrefourSA Kart ile 2. ürüne %50 indirim".to_string()],
                "https://www.carrefoursa.com/coca-cola-1-5-l-p-30015520",
            ),
            (
                "carrefoursa-30077810",
                "Pınar Süzme Peynir 500g",
                "Pınar",
                119.00,
                vec!["CarrefourSA Kart ile 92,50 TL".to_string()],
                "https://www.carrefoursa.com/pinar-suzme-peynir-500-g-p-30077810",
            ),
            (
                "carrefoursa-30088100",
                "Barilla Spaghetti Makarna 500g",
                "Barilla",
                43.50,
                vec!["CarrefourSA Kart ile 31,90 TL".to_string()],
                "https://www.carrefoursa.com/barilla-spaghetti-500-g-p-30088100",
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
impl MarketFetcher for CarrefourSaAdapter {
    fn market_name(&self) -> &'static str {
        "CarrefourSA"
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
