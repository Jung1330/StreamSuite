pub mod a101;
pub mod carrefoursa;
pub mod market_fiyati;
pub mod migros;
pub mod sok;

use std::sync::Arc;

use async_trait::async_trait;

use crate::error::MarketError;
use crate::models::ProductResult;
use crate::parser::campaign::turkish_lowercase;

/// Common asynchronous interface implemented by every market adapter.
#[async_trait]
pub trait MarketFetcher: Send + Sync {
    /// Display name of the market (e.g. `"Migros"`, `"CarrefourSA"`, `"ŞOK"`).
    fn market_name(&self) -> &'static str;

    /// Fetches matching products for `query` from the market source.
    async fn search(
        &self,
        client: &reqwest::Client,
        query: &str,
    ) -> Result<Vec<ProductResult>, MarketError>;
}

/// Instantiates the market adapter list.
///
/// - When `use_live_api` is `true`, uses live publicly reachable endpoints:
///   - `MigrosAdapter`: live Migros Sanal Market prices & Money CRM campaigns
///   - `MarketFiyatiAdapter`: official TÜBİTAK Market Fiyatı API covering live CarrefourSA, ŞOK,
///     A101, BİM, Tarım Kredi, and Hakmar shelf prices
/// - When `use_live_api` is `false`, uses all 5 isolated offline mock adapters for deterministic testing.
pub fn default_adapters(use_live_api: bool) -> Vec<Arc<dyn MarketFetcher>> {
    if use_live_api {
        vec![
            Arc::new(migros::MigrosAdapter::new(true)),
            Arc::new(market_fiyati::MarketFiyatiAdapter::new(true)),
        ]
    } else {
        vec![
            Arc::new(migros::MigrosAdapter::new(false)),
            Arc::new(carrefoursa::CarrefourSaAdapter::new(false)),
            Arc::new(sok::SokAdapter::new(false)),
            Arc::new(a101::A101Adapter::new(false)),
            Arc::new(market_fiyati::MarketFiyatiAdapter::new(false)),
        ]
    }
}

/// Folds Turkish diacritics to ASCII equivalents so queries like `"sut"` match `"Süt"` and `"cay"` matches `"Çay"`.
fn fold_turkish_ascii(input: &str) -> String {
    turkish_lowercase(input)
        .chars()
        .map(|ch| match ch {
            'ç' => 'c',
            'ğ' => 'g',
            'ı' => 'i',
            'ö' => 'o',
            'ş' => 's',
            'ü' => 'u',
            other => other,
        })
        .collect()
}

/// Checks whether every whitespace-separated token in `query` matches `name` or `brand`.
pub(crate) fn matches_query(query: &str, name: &str, brand: Option<&str>) -> bool {
    let folded_query = fold_turkish_ascii(query);
    let tokens: Vec<&str> = folded_query.split_whitespace().collect();
    if tokens.is_empty() {
        return false;
    }

    let haystack = match brand {
        Some(b) => fold_turkish_ascii(&format!("{b} {name}")),
        None => fold_turkish_ascii(name),
    };

    tokens.iter().all(|token| haystack.contains(token))
}
