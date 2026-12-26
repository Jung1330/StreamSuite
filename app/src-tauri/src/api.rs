use crate::engine::DownloadManager;
use crate::models::{AddDownloadRequest, BatchLinkItem};
use crate::native_host;
use crate::ytdlp;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use std::net::SocketAddr;
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};

#[derive(Debug, Deserialize)]
struct BatchPayload {
    links: Vec<BatchLinkItem>,
}

#[derive(Debug, Deserialize)]
struct RegisterExtPayload {
    extension_id: String,
}

#[derive(Debug, Deserialize)]
struct MediaQuery {
    url: String,
}

#[derive(Debug, Deserialize)]
struct ApiAddPayload {
    url: String,
    filename: Option<String>,
    referrer: Option<String>,
    referer: Option<String>,
    cookies: Option<String>,
    cookie: Option<String>,
    user_agent: Option<String>,
    segments: Option<usize>,
    auto_start: Option<bool>,
    prompt: Option<bool>,
    format_id: Option<String>,
    is_audio_only: Option<bool>,
}

pub async fn start_local_api(manager: Arc<DownloadManager>, port: u16) {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/add", post(add_download_handler))
        .route("/api/batch", post(batch_links_handler))
        .route("/api/downloads", get(list_downloads_handler))
        .route("/api/media-formats", get(media_formats_handler))
        .route("/api/register-extension", post(register_extension_handler))
        .route("/api/focus", post(focus_handler))
        .route("/ws", get(ws_handler))
        .layer(cors)
        .with_state(manager);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    match tokio::net::TcpListener::bind(addr).await {
        Ok(listener) => {
            tracing::info!("StreamDownloader local API listening on http://{}", addr);
            if let Err(e) = axum::serve(listener, app).await {
                tracing::error!("Local API server error: {}", e);
            }
        }
        Err(e) => {
            tracing::error!("Failed to bind local API on {}: {}", addr, e);
        }
    }
}

async fn health_handler(State(manager): State<Arc<DownloadManager>>) -> impl IntoResponse {
    let (active_downloads, total_speed_bps) = manager.summary_stats().await;
    Json(serde_json::json!({
        "status": "ok",
        "app": "StreamDownloader",
        "version": env!("CARGO_PKG_VERSION"),
        "active_downloads": active_downloads,
        "total_speed_bps": total_speed_bps
    }))
}

async fn list_downloads_handler(State(manager): State<Arc<DownloadManager>>) -> impl IntoResponse {
    let items = manager.get_downloads().await;
    Json(items)
}

async fn batch_links_handler(
    State(manager): State<Arc<DownloadManager>>,
    Json(payload): Json<BatchPayload>,
) -> impl IntoResponse {
    let count = payload.links.len();
    manager.dispatch_batch_links(payload.links).await;
    (StatusCode::OK, Json(serde_json::json!({ "ok": true, "count": count })))
}

async fn focus_handler(State(manager): State<Arc<DownloadManager>>) -> impl IntoResponse {
    manager.bring_to_front().await;
    (StatusCode::OK, Json(serde_json::json!({ "ok": true })))
}

async fn register_extension_handler(Json(payload): Json<RegisterExtPayload>) -> impl IntoResponse {
    let ext_id = payload.extension_id;
    tokio::task::spawn_blocking(move || {
        native_host::register_native_hosts(Some(&ext_id));
    });
    (StatusCode::OK, Json(serde_json::json!({ "ok": true })))
}

async fn media_formats_handler(Query(q): Query<MediaQuery>) -> impl IntoResponse {
    match ytdlp::fetch_media_info(&q.url).await {
        Ok(info) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "ok": true,
                "title": info.title,
                "url": info.url,
                "formats": info.formats
            })),
        ),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({
                "ok": false,
                "error": err
            })),
        ),
    }
}

async fn add_download_handler(
    State(manager): State<Arc<DownloadManager>>,
    Json(payload): Json<ApiAddPayload>,
) -> impl IntoResponse {
    // Refresh Link synchronization: if waiting for a refreshed link, update & resume existing download!
    if let Some(refresh_id) = manager.take_pending_refresh_id().await {
        match manager
            .apply_refreshed_link(
                &refresh_id,
                payload.url,
                payload.cookies.or(payload.cookie),
                payload.referrer.or(payload.referer),
                payload.user_agent,
            )
            .await
        {
            Ok(item) => {
                return (
                    StatusCode::OK,
                    Json(serde_json::json!({
                        "ok": true,
                        "refreshed": true,
                        "id": item.id,
                        "filename": item.filename
                    })),
                );
            }
            Err(err) => {
                return (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({
                        "ok": false,
                        "error": err
                    })),
                );
            }
        }
    }

    let settings = manager.get_settings().await;
    let should_prompt = payload.prompt.unwrap_or(settings.confirm_browser_downloads);

    let req = AddDownloadRequest {
        url: payload.url,
        filename: payload.filename,
        save_dir: None,
        segments: payload.segments,
        speed_limit_bps: None,
        cookie: payload.cookies.or(payload.cookie),
        referer: payload.referrer.or(payload.referer),
        user_agent: payload.user_agent,
        auto_start: payload.auto_start.or(Some(true)),
        format_id: payload.format_id,
        is_audio_only: payload.is_audio_only,
    };

    if should_prompt {
        match manager.prompt_download(req).await {
            Ok(prompt) => (
                StatusCode::OK,
                Json(serde_json::json!({
                    "ok": true,
                    "prompted": true,
                    "filename": prompt.filename
                })),
            ),
            Err(err) => (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "ok": false,
                    "error": err
                })),
            ),
        }
    } else {
        match manager.add_download(req).await {
            Ok(item) => (
                StatusCode::OK,
                Json(serde_json::json!({
                    "ok": true,
                    "prompted": false,
                    "id": item.id,
                    "filename": item.filename
                })),
            ),
            Err(err) => (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "ok": false,
                    "error": err
                })),
            ),
        }
    }
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(manager): State<Arc<DownloadManager>>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws(socket, manager))
}

async fn handle_ws(mut socket: WebSocket, manager: Arc<DownloadManager>) {
    let mut rx = manager.ws_tx.subscribe();
    while let Ok(msg) = rx.recv().await {
        if socket.send(Message::Text(msg)).await.is_err() {
            break;
        }
    }
}
