use axum::{
    extract::{Query, State},
    Json,
};
use futures::future::join_all;
use serde::{Deserialize, Serialize};
use tokio::time::timeout;

use crate::error::ApiError;
use crate::models::{
    round_tl, CachedSearchEntry, EvaluatedProduct, FailedMarket, LoyaltyCard, ProductResult,
    UnifiedSearchResponse,
};
use crate::parser::campaign::normalize_query;
use crate::parser::unit::calculate_unit_price;
use crate::{AppState, CACHE_TTL_SECS};

/// Health response returned by `GET /api/v1/health`.
#[derive(Debug, Serialize, Deserialize)]
pub struct HealthResponse {
    pub status: String,
    pub service: String,
    pub version: String,
    pub mode: String,
    pub cache_ttl_minutes: u64,
    pub adapter_timeout_secs: u64,
    pub markets: Vec<String>,
}

/// Service health handler (`GET /api/v1/health`).
pub async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    let markets = state
        .adapters
        .iter()
        .map(|a| a.market_name().to_string())
        .collect();

    Json(HealthResponse {
        status: "ok".to_string(),
        service: "streamshop".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        mode: if state.live_adapters {
            "live".to_string()
        } else {
            "mock".to_string()
        },
        cache_ttl_minutes: CACHE_TTL_SECS / 60,
        adapter_timeout_secs: state.adapter_timeout.as_secs(),
        markets,
    })
}

/// Query parameters for `GET /api/v1/search`.
#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    /// Product search query (e.g. `"probis"`, `"sütaş süt"`).
    pub q: Option<String>,
    /// Current shopping basket total in TL (defaults to `0.0`).
    pub basket: Option<f64>,
    /// Comma-separated loyalty card list (e.g. `"migros_money,carrefoursa_kart"`).
    pub cards: Option<String>,
}

/// Unified product search handler (`GET /api/v1/search`).
///
/// 1. Checks `moka` TTL cache using only the normalized query string (`q`).
/// 2. On cache miss, executes all market adapters concurrently via `join_all` with a 4s timeout each.
/// 3. Isolates failing or timed-out markets into `failed_markets` without breaking successful results.
/// 4. Dynamically applies user's `basket` and `cards` to compute `effective_price`, `potential_best_price`,
///    and normalized unit pricing (`100g` / `1L` / `1 adet`), then sorts cheapest-first.
pub async fn unified_search(
    State(state): State<AppState>,
    Query(params): Query<SearchQuery>,
) -> Result<Json<UnifiedSearchResponse>, ApiError> {
    let raw_query = params
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            ApiError::InvalidQuery("Query parameter 'q' is required and cannot be empty.".into())
        })?
        .to_string();

    let basket_total = match params.basket {
        Some(value) if !value.is_finite() || value < 0.0 => {
            return Err(ApiError::InvalidQuery(
                "Query parameter 'basket' must be a non-negative finite number.".into(),
            ));
        }
        Some(value) => round_tl(value),
        None => 0.0,
    };

    let active_cards = LoyaltyCard::parse_query_list(params.cards.as_deref());
    let normalized_query = normalize_query(&raw_query);

    let (entry, cache_hit) = if let Some(cached) = state.cache.get(&normalized_query).await {
        tracing::debug!(query = %normalized_query, "Cache hit for unified search");
        (cached, true)
    } else {
        tracing::info!(
            query = %normalized_query,
            adapters = state.adapters.len(),
            "Cache miss; querying market adapters concurrently"
        );
        let fresh = fetch_all_markets(&state, &normalized_query).await;

        // Avoid sticky-caching complete outages when every adapter failed.
        let total_adapters = state.adapters.len();
        if total_adapters == 0 || fresh.failed_markets.len() < total_adapters {
            state
                .cache
                .insert(normalized_query.clone(), fresh.clone())
                .await;
        }

        (fresh, false)
    };

    let mut evaluated: Vec<EvaluatedProduct> = entry
        .products
        .into_iter()
        .map(|product| evaluate_product(product, basket_total, &active_cards))
        .collect();

    evaluated.sort_by(|a, b| {
        a.price_breakdown
            .effective_price
            .total_cmp(&b.price_breakdown.effective_price)
            .then_with(|| {
                a.price_breakdown
                    .potential_best_price
                    .total_cmp(&b.price_breakdown.potential_best_price)
            })
            .then_with(|| a.product.market.cmp(&b.product.market))
            .then_with(|| a.product.name.cmp(&b.product.name))
    });

    let total_results = evaluated.len();

    Ok(Json(UnifiedSearchResponse {
        query: raw_query,
        normalized_query,
        basket_total,
        active_cards,
        cache_hit,
        total_results,
        results: evaluated,
        failed_markets: entry.failed_markets,
    }))
}

async fn fetch_all_markets(state: &AppState, normalized_query: &str) -> CachedSearchEntry {
    let adapter_timeout = state.adapter_timeout;
    let timeout_secs = adapter_timeout.as_secs();

    let futures = state.adapters.iter().map(|adapter| {
        let adapter = adapter.clone();
        let client = state.http_client.clone();
        let query = normalized_query.to_string();

        async move {
            let market = adapter.market_name().to_string();
            match timeout(adapter_timeout, adapter.search(&client, &query)).await {
                Ok(Ok(items)) => Ok(items),
                Ok(Err(err)) => {
                    tracing::warn!(market = %market, error = %err, "Market adapter returned an error");
                    Err(FailedMarket {
                        market,
                        reason: err.to_string(),
                    })
                }
                Err(_) => {
                    tracing::warn!(
                        market = %market,
                        timeout_ms = adapter_timeout.as_millis() as u64,
                        "Market adapter timed out"
                    );
                    Err(FailedMarket {
                        market,
                        reason: if timeout_secs > 0 {
                            format!("request timed out after {timeout_secs}s")
                        } else {
                            format!("request timed out after {}ms", adapter_timeout.as_millis())
                        },
                    })
                }
            }
        }
    });

    let outcomes = join_all(futures).await;

    let mut products = Vec::new();
    let mut failed_markets = Vec::new();

    for outcome in outcomes {
        match outcome {
            Ok(items) => products.extend(items),
            Err(failed) => failed_markets.push(failed),
        }
    }

    CachedSearchEntry {
        products,
        failed_markets,
    }
}

fn evaluate_product(
    product: ProductResult,
    basket_total: f64,
    active_cards: &[LoyaltyCard],
) -> EvaluatedProduct {
    let price_breakdown = product.best_price_for_user(basket_total, active_cards);
    let unit_price = calculate_unit_price(&product.name, price_breakdown.effective_price);

    EvaluatedProduct {
        product,
        price_breakdown,
        unit_price,
    }
}
