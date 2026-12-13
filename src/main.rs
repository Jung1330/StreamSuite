#![cfg_attr(not(test), deny(clippy::unwrap_used))]

mod adapters;
mod error;
mod models;
mod parser;
mod routes;

use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use axum::{routing::get, Router};
use moka::future::Cache;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

use crate::adapters::{default_adapters, MarketFetcher};
use crate::models::CachedSearchEntry;

pub const CACHE_TTL_SECS: u64 = 15 * 60;
const CACHE_MAX_CAPACITY: u64 = 10_000;
const DEFAULT_ADAPTER_TIMEOUT_SECS: u64 = 4;
const DEFAULT_BIND_ADDR: &str = "127.0.0.1:8795";

/// Shared application state injected into Axum handlers.
#[derive(Clone)]
pub struct AppState {
    pub http_client: reqwest::Client,
    pub cache: Cache<String, CachedSearchEntry>,
    pub adapters: Arc<Vec<Arc<dyn MarketFetcher>>>,
    pub adapter_timeout: Duration,
    pub live_adapters: bool,
}

impl AppState {
    pub fn new(
        http_client: reqwest::Client,
        adapters: Vec<Arc<dyn MarketFetcher>>,
        adapter_timeout: Duration,
        live_adapters: bool,
    ) -> Self {
        let cache = Cache::builder()
            .max_capacity(CACHE_MAX_CAPACITY)
            .time_to_live(Duration::from_secs(CACHE_TTL_SECS))
            .build();

        Self {
            http_client,
            cache,
            adapters: Arc::new(adapters),
            adapter_timeout,
            live_adapters,
        }
    }
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/", get(routes::ui::index))
        .route("/api/v1/health", get(routes::search::health))
        .route("/health", get(routes::search::health))
        .route("/api/v1/search", get(routes::search::unified_search))
        .with_state(state)
}

fn build_http_client() -> anyhow::Result<reqwest::Client> {
    reqwest::Client::builder()
        .cookie_store(true)
        .gzip(true)
        .timeout(Duration::from_secs(DEFAULT_ADAPTER_TIMEOUT_SECS))
        .user_agent(concat!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) StreamShop/",
            env!("CARGO_PKG_VERSION")
        ))
        .build()
        .context("failed to initialize reqwest HTTP client")
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("streamshop=info,axum=info"));

    tracing_subscriber::registry()
        .with(env_filter)
        .with(tracing_subscriber::fmt::layer())
        .init();

    let use_live_adapters = !env_flag("STREAMSHOP_MOCK_MODE")
        && std::env::var("STREAMSHOP_LIVE_ADAPTERS")
            .map(|v| !matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "false" | "no"))
            .unwrap_or(true);
    let open_browser = !env_flag("STREAMSHOP_NO_BROWSER")
        && std::env::var("STREAMSHOP_OPEN_BROWSER")
            .map(|v| !matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "false" | "no"))
            .unwrap_or(true);

    let bind_addr =
        std::env::var("STREAMSHOP_ADDR").unwrap_or_else(|_| DEFAULT_BIND_ADDR.to_string());

    let http_client = build_http_client()?;
    let adapters = default_adapters(use_live_adapters);
    let state = AppState::new(
        http_client,
        adapters,
        Duration::from_secs(DEFAULT_ADAPTER_TIMEOUT_SECS),
        use_live_adapters,
    );
    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .with_context(|| format!("failed to bind TCP listener on {bind_addr}"))?;

    let browser_url = browser_url_for_bind(&bind_addr);

    tracing::info!(
        addr = %bind_addr,
        ui = %browser_url,
        health = %format!("{browser_url}api/v1/health"),
        live_adapters = use_live_adapters,
        open_browser = open_browser,
        "StreamShop API Aggregator listening"
    );

    if open_browser {
        let url_to_open = browser_url.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(200)).await;
            if let Err(err) = open_in_default_browser(&url_to_open) {
                tracing::warn!(url = %url_to_open, error = %err, "Could not open browser automatically");
            }
        });
    }

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("Axum server exited with error")?;

    Ok(())
}

fn env_flag(name: &str) -> bool {
    std::env::var(name)
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false)
}

fn browser_url_for_bind(bind_addr: &str) -> String {
    let host_port = bind_addr
        .strip_prefix("0.0.0.0:")
        .map(|port| format!("127.0.0.1:{port}"))
        .unwrap_or_else(|| bind_addr.to_string());
    format!("http://{host_port}/")
}

fn open_in_default_browser(url: &str) -> std::io::Result<()> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open").arg(url).spawn()?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open").arg(url).spawn()?;
        Ok(())
    }
}

async fn shutdown_signal() {
    if let Err(err) = tokio::signal::ctrl_c().await {
        tracing::error!(error = %err, "Failed to install Ctrl+C shutdown handler");
    } else {
        tracing::info!("Shutdown signal received; stopping StreamShop gracefully");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use async_trait::async_trait;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    use crate::error::MarketError;
    use crate::models::{LoyaltyCard, ProductResult, UnifiedSearchResponse};
    use crate::routes::search::HealthResponse;

    struct FailingAdapter;

    #[async_trait]
    impl MarketFetcher for FailingAdapter {
        fn market_name(&self) -> &'static str {
            "BozukMarket"
        }

        async fn search(
            &self,
            _client: &reqwest::Client,
            _query: &str,
        ) -> Result<Vec<ProductResult>, MarketError> {
            Err(MarketError::UpstreamStatus {
                market: self.market_name().to_string(),
                status: 503,
                message: "service unavailable".to_string(),
            })
        }
    }

    struct SlowAdapter;

    #[async_trait]
    impl MarketFetcher for SlowAdapter {
        fn market_name(&self) -> &'static str {
            "YavasMarket"
        }

        async fn search(
            &self,
            _client: &reqwest::Client,
            _query: &str,
        ) -> Result<Vec<ProductResult>, MarketError> {
            tokio::time::sleep(Duration::from_millis(400)).await;
            Ok(Vec::new())
        }
    }

    async fn send_get(app: &Router, uri: &str) -> (StatusCode, String) {
        let request = Request::builder()
            .uri(uri)
            .body(Body::empty())
            .expect("valid test request");

        let response = app
            .clone()
            .oneshot(request)
            .await
            .expect("router should respond");
        let status = response.status();
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body should collect")
            .to_bytes();
        let text = String::from_utf8(bytes.to_vec()).expect("UTF-8 body");
        (status, text)
    }

    #[tokio::test]
    async fn unified_search_caches_by_query_and_recomputes_cards_and_basket_dynamically() {
        let client = build_http_client().expect("http client");
        let state = AppState::new(
            client,
            default_adapters(false),
            Duration::from_secs(4),
            false,
        );
        let app = build_router(state);

        // 1st request: cache miss, basket=50, cards=migros_money,carrefoursa_kart
        let (status1, body1) = send_get(
            &app,
            "/api/v1/search?q=probis&basket=50&cards=migros_money,carrefoursa_kart",
        )
        .await;
        assert_eq!(status1, StatusCode::OK);

        let resp1: UnifiedSearchResponse = serde_json::from_str(&body1).expect("valid JSON");
        assert!(!resp1.cache_hit);
        assert!(resp1.failed_markets.is_empty());
        assert!(resp1.results.len() >= 5);

        // Verify sorted ascending by effective_price
        for pair in resp1.results.windows(2) {
            assert!(
                pair[0].price_breakdown.effective_price <= pair[1].price_breakdown.effective_price
            );
        }

        // Migros Probis 280g (19.90 TL MinBasket with Money)
        let migros_280 = resp1
            .results
            .iter()
            .find(|r| r.product.id == "migros-07011280")
            .expect("migros 280g probis present");
        assert_eq!(migros_280.price_breakdown.effective_price, 19.90);
        assert_eq!(
            migros_280
                .unit_price
                .as_ref()
                .map(|u| u.reference_unit.as_str()),
            Some("100g")
        );

        // 2nd request: SAME query (different case/spacing), NO cards, basket=0 -> cache hit
        let (status2, body2) = send_get(&app, "/api/v1/search?q=%20PROB%C4%B0S%20&basket=0").await;
        assert_eq!(status2, StatusCode::OK);

        let resp2: UnifiedSearchResponse = serde_json::from_str(&body2).expect("valid JSON");
        assert!(resp2.cache_hit);
        assert!(resp2.active_cards.is_empty());

        let migros_280_no_card = resp2
            .results
            .iter()
            .find(|r| r.product.id == "migros-07011280")
            .expect("migros 280g probis present");
        assert_eq!(migros_280_no_card.price_breakdown.effective_price, 34.90);
        assert_eq!(
            migros_280_no_card.price_breakdown.potential_best_price,
            19.90
        );
    }

    #[tokio::test]
    async fn isolates_failed_and_timed_out_markets_without_breaking_successful_results() {
        let client = build_http_client().expect("http client");
        let mut adapters = default_adapters(false);
        adapters.push(Arc::new(FailingAdapter));
        adapters.push(Arc::new(SlowAdapter));

        let state = AppState::new(client, adapters, Duration::from_millis(80), false);
        let app = build_router(state);

        let (status, body) = send_get(
            &app,
            "/api/v1/search?q=probis&basket=50&cards=migros_money",
        )
        .await;
        assert_eq!(status, StatusCode::OK);

        let resp: UnifiedSearchResponse = serde_json::from_str(&body).expect("valid JSON");
        assert!(!resp.results.is_empty());
        assert_eq!(resp.active_cards, vec![LoyaltyCard::MigrosMoney]);
        assert_eq!(resp.failed_markets.len(), 2);

        let failed_names: Vec<&str> = resp
            .failed_markets
            .iter()
            .map(|f| f.market.as_str())
            .collect();
        assert!(failed_names.contains(&"BozukMarket"));
        assert!(failed_names.contains(&"YavasMarket"));
    }

    #[tokio::test]
    async fn rejects_empty_query_and_negative_basket() {
        let client = build_http_client().expect("http client");
        let state = AppState::new(
            client,
            default_adapters(false),
            Duration::from_secs(4),
            false,
        );
        let app = build_router(state);

        let (status_empty, _) = send_get(&app, "/api/v1/search?q=%20%20").await;
        assert_eq!(status_empty, StatusCode::BAD_REQUEST);

        let (status_neg, _) = send_get(&app, "/api/v1/search?q=probis&basket=-10").await;
        assert_eq!(status_neg, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn health_endpoint_reports_active_markets_and_mode() {
        let client = build_http_client().expect("http client");
        let state = AppState::new(
            client,
            default_adapters(false),
            Duration::from_secs(4),
            false,
        );
        let app = build_router(state);

        let (status, body) = send_get(&app, "/api/v1/health").await;
        assert_eq!(status, StatusCode::OK);

        let health: HealthResponse = serde_json::from_str(&body).expect("valid health JSON");
        assert_eq!(health.status, "ok");
        assert_eq!(health.service, "streamshop");
        assert_eq!(health.mode, "mock");
        assert_eq!(health.cache_ttl_minutes, 15);
        assert_eq!(health.adapter_timeout_secs, 4);
        assert_eq!(health.markets.len(), 5);
    }

    #[test]
    fn builds_loopback_browser_url_for_wildcard_bind() {
        assert_eq!(browser_url_for_bind("127.0.0.1:8795"), "http://127.0.0.1:8795/");
        assert_eq!(browser_url_for_bind("0.0.0.0:8795"), "http://127.0.0.1:8795/");
    }

    #[tokio::test]
    async fn serves_embedded_fluent_ui_at_root() {
        let client = build_http_client().expect("http client");
        let state = AppState::new(
            client,
            default_adapters(false),
            Duration::from_secs(4),
            false,
        );
        let app = build_router(state);

        let (status, html) = send_get(&app, "/").await;
        assert_eq!(status, StatusCode::OK);
        assert!(html.contains("StreamShop"));
        assert!(html.contains("/api/v1/search"));
        assert!(html.contains("/api/v1/health"));
        assert!(!html.contains("value=\"probis\""));
    }
}
