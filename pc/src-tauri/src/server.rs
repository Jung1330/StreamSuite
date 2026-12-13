use crate::protocol::{
    ClipboardPayload, DeviceInfoResponse, PairRequest, PairResponse, SendFileResponse,
    TransferOfferRequest, TransferOfferResponse, TransferProgressEvent, APP_VERSION, PROTOCOL_ID,
};
use crate::state::{AppState, ApprovedTransfer, PendingDecision};
use crate::webdrop::render_webdrop_html;
use axum::body::Body;
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::fs::File;
use tokio::io::AsyncWriteExt;
use tokio::sync::oneshot;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

#[derive(Deserialize, Default)]
struct PinQuery {
    pin: Option<String>,
    name: Option<String>,
}

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .route("/", get(webdrop_page))
        .route("/webdrop", get(webdrop_page))
        .route("/info", get(get_info))
        .route("/pair", post(pair_device))
        .route("/send/request", post(request_transfer))
        .route("/send", post(receive_file_stream))
        .route("/clipboard", post(receive_clipboard))
        .route("/webdrop/files", get(list_webdrop_files))
        .route("/webdrop/download/:id", get(download_webdrop_file))
        .route("/webdrop/upload", post(webdrop_upload))
        .with_state(state)
}

fn extract_auth<'a>(headers: &'a HeaderMap, query: &'a PinQuery) -> (Option<&'a str>, Option<&'a str>) {
    let pin = headers
        .get("X-StreamShare-Pin")
        .and_then(|v| v.to_str().ok())
        .or(query.pin.as_deref());
    let token = headers
        .get("X-StreamShare-Token")
        .and_then(|v| v.to_str().ok());
    (pin, token)
}

async fn webdrop_page(State(state): State<AppState>) -> Html<String> {
    let name = state.inner.read().await.name.clone();
    Html(render_webdrop_html(&name))
}

async fn get_info(State(state): State<AppState>) -> Json<DeviceInfoResponse> {
    let s = state.inner.read().await;
    Json(DeviceInfoResponse {
        protocol: PROTOCOL_ID.to_string(),
        device_id: s.device_id.clone(),
        name: s.name.clone(),
        os: "windows".to_string(),
        port: s.port,
        pin_required: true,
        webdrop: true,
        version: APP_VERSION.to_string(),
    })
}

async fn pair_device(
    State(state): State<AppState>,
    Json(req): Json<PairRequest>,
) -> (StatusCode, Json<PairResponse>) {
    let mut s = state.inner.write().await;
    if req.pin != s.pin {
        return (
            StatusCode::UNAUTHORIZED,
            Json(PairResponse {
                ok: false,
                session_token: None,
                device_id: None,
                name: None,
                os: None,
                trusted: false,
                error: Some("invalid_pin".to_string()),
            }),
        );
    }

    let token = Uuid::new_v4().simple().to_string();
    s.session_tokens.insert(token.clone(), req.device_id.clone());
    let trusted = s.trusted_devices.contains(&req.device_id);

    (
        StatusCode::OK,
        Json(PairResponse {
            ok: true,
            session_token: Some(token),
            device_id: Some(s.device_id.clone()),
            name: Some(s.name.clone()),
            os: Some("windows".to_string()),
            trusted,
            error: None,
        }),
    )
}

async fn request_transfer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PinQuery>,
    Json(req): Json<TransferOfferRequest>,
) -> (StatusCode, Json<TransferOfferResponse>) {
    let (pin, token) = extract_auth(&headers, &query);
    if !state.verify_auth(pin, token).await {
        return (
            StatusCode::UNAUTHORIZED,
            Json(TransferOfferResponse {
                accepted: false,
                transfer_id: None,
                reason: Some("unauthorized".to_string()),
            }),
        );
    }

    // Check auto-accept for trusted devices
    {
        let mut s = state.inner.write().await;
        if s.auto_accept_trusted && s.trusted_devices.contains(&req.sender_id) {
            s.approved_transfers.insert(
                req.transfer_id.clone(),
                ApprovedTransfer {
                    sender_name: req.sender_name.clone(),
                },
            );
            return (
                StatusCode::OK,
                Json(TransferOfferResponse {
                    accepted: true,
                    transfer_id: Some(req.transfer_id),
                    reason: None,
                }),
            );
        }
    }

    let (tx, rx) = oneshot::channel::<bool>();
    {
        let mut s = state.inner.write().await;
        s.pending_decisions.insert(
            req.transfer_id.clone(),
            PendingDecision {
                sender_id: req.sender_id.clone(),
                responder: tx,
            },
        );
    }

    let _ = state.app_handle.emit("incoming-transfer-request", &req);

    match tokio::time::timeout(Duration::from_secs(60), rx).await {
        Ok(Ok(true)) => {
            let mut s = state.inner.write().await;
            s.approved_transfers.insert(
                req.transfer_id.clone(),
                ApprovedTransfer {
                    sender_name: req.sender_name.clone(),
                },
            );
            (
                StatusCode::OK,
                Json(TransferOfferResponse {
                    accepted: true,
                    transfer_id: Some(req.transfer_id),
                    reason: None,
                }),
            )
        }
        Ok(Ok(false)) | Ok(Err(_)) => {
            state.inner.write().await.pending_decisions.remove(&req.transfer_id);
            (
                StatusCode::FORBIDDEN,
                Json(TransferOfferResponse {
                    accepted: false,
                    transfer_id: Some(req.transfer_id),
                    reason: Some("rejected".to_string()),
                }),
            )
        }
        Err(_) => {
            state.inner.write().await.pending_decisions.remove(&req.transfer_id);
            (
                StatusCode::REQUEST_TIMEOUT,
                Json(TransferOfferResponse {
                    accepted: false,
                    transfer_id: Some(req.transfer_id),
                    reason: Some("timeout".to_string()),
                }),
            )
        }
    }
}

fn sanitize_relative_path(raw: &str) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in Path::new(raw).components() {
        if let Component::Normal(seg) = comp {
            out.push(seg);
        }
    }
    if out.as_os_str().is_empty() {
        out.push("file.bin");
    }
    out
}

fn unique_dest_path(base_dir: &Path, rel: &Path) -> PathBuf {
    let candidate = base_dir.join(rel);
    if !candidate.exists() {
        return candidate;
    }
    let parent = candidate.parent().unwrap_or(base_dir);
    let stem = candidate
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = candidate.extension().and_then(|s| s.to_str());
    for i in 1..10000 {
        let name = match ext {
            Some(e) => format!("{stem} ({i}).{e}"),
            None => format!("{stem} ({i})"),
        };
        let next = parent.join(name);
        if !next.exists() {
            return next;
        }
    }
    parent.join(format!("{stem}-{}", Uuid::new_v4().simple()))
}

async fn stream_body_to_disk(
    state: &AppState,
    transfer_id: String,
    file_id: String,
    peer_name: String,
    file_name: String,
    relative_path: Option<String>,
    total_size: u64,
    expected_sha256: Option<String>,
    body: Body,
) -> Result<SendFileResponse, (StatusCode, String)> {
    let save_dir = state.inner.read().await.save_dir.clone();
    let rel_str = relative_path.unwrap_or_else(|| file_name.clone());
    let safe_rel = sanitize_relative_path(&rel_str);
    let final_path = unique_dest_path(&save_dir, &safe_rel);
    if let Some(parent) = final_path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    }

    let tmp_path = final_path.with_extension("streamshare.part");
    let mut file = File::create(&tmp_path)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    let mut hasher = Sha256::new();
    let mut stream = body.into_data_stream();
    let mut written: u64 = 0;
    let started = Instant::now();
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        hasher.update(&chunk);
        written += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(120) {
            last_emit = Instant::now();
            emit_progress(
                state,
                &transfer_id,
                &file_id,
                &file_name,
                "receive",
                &peer_name,
                written,
                total_size.max(written),
                started.elapsed().as_secs_f64(),
                "transferring",
                None,
                None,
                None,
            );
        }
    }

    file.flush()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    drop(file);

    let computed_sha = hex::encode(hasher.finalize());
    let verified = match expected_sha256.as_deref() {
        Some(exp) if !exp.is_empty() => exp.eq_ignore_ascii_case(&computed_sha),
        _ => true,
    };

    if !verified {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        emit_progress(
            state,
            &transfer_id,
            &file_id,
            &file_name,
            "receive",
            &peer_name,
            written,
            total_size.max(written),
            started.elapsed().as_secs_f64(),
            "failed",
            Some(computed_sha),
            Some(false),
            Some("SHA-256 mismatch".to_string()),
        );
        return Err((
            StatusCode::UNPROCESSABLE_ENTITY,
            "SHA-256 integrity mismatch".to_string(),
        ));
    }

    tokio::fs::rename(&tmp_path, &final_path)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    emit_progress(
        state,
        &transfer_id,
        &file_id,
        &file_name,
        "receive",
        &peer_name,
        written,
        total_size.max(written),
        started.elapsed().as_secs_f64(),
        "completed",
        Some(computed_sha.clone()),
        Some(true),
        None,
    );

    Ok(SendFileResponse {
        ok: true,
        file_id,
        bytes_written: written,
        sha256: computed_sha,
        verified: true,
        saved_path: final_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&file_name)
            .to_string(),
    })
}

async fn receive_file_stream(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PinQuery>,
    body: Body,
) -> Response {
    let (pin, token) = extract_auth(&headers, &query);
    if !state.verify_auth(pin, token).await {
        return (StatusCode::UNAUTHORIZED, "unauthorized").into_response();
    }

    let transfer_id = headers
        .get("X-StreamShare-Transfer-Id")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();

    let peer_name = {
        let s = state.inner.read().await;
        match s.approved_transfers.get(&transfer_id) {
            Some(a) => a.sender_name.clone(),
            None => return (StatusCode::FORBIDDEN, "transfer_not_approved").into_response(),
        }
    };

    let file_id = headers
        .get("X-StreamShare-File-Id")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("file")
        .to_string();

    let file_name = headers
        .get("X-StreamShare-File-Name")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| urlencoding::decode(s).ok())
        .map(|s| s.into_owned())
        .unwrap_or_else(|| "file.bin".to_string());

    let relative_path = headers
        .get("X-StreamShare-Relative-Path")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| urlencoding::decode(s).ok())
        .map(|s| s.into_owned());

    let total_size = headers
        .get("X-StreamShare-File-Size")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    let expected_sha = headers
        .get("X-StreamShare-Sha256")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    match stream_body_to_disk(
        &state,
        transfer_id,
        file_id,
        peer_name,
        file_name,
        relative_path,
        total_size,
        expected_sha,
        body,
    )
    .await
    {
        Ok(resp) => (StatusCode::OK, Json(resp)).into_response(),
        Err((code, msg)) => (code, msg).into_response(),
    }
}

async fn webdrop_upload(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PinQuery>,
    body: Body,
) -> Response {
    let (pin, token) = extract_auth(&headers, &query);
    if !state.verify_auth(pin, token).await {
        return (StatusCode::UNAUTHORIZED, "invalid_pin").into_response();
    }

    let file_name = headers
        .get("X-StreamShare-File-Name")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| urlencoding::decode(s).ok())
        .map(|s| s.into_owned())
        .or_else(|| query.name.clone())
        .unwrap_or_else(|| "webdrop-upload.bin".to_string());

    let total_size = headers
        .get("X-StreamShare-File-Size")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);

    let transfer_id = Uuid::new_v4().to_string();
    let file_id = Uuid::new_v4().to_string();

    match stream_body_to_disk(
        &state,
        transfer_id,
        file_id,
        "WebDrop Browser".to_string(),
        file_name,
        None,
        total_size,
        None,
        body,
    )
    .await
    {
        Ok(resp) => (StatusCode::OK, Json(resp)).into_response(),
        Err((code, msg)) => (code, msg).into_response(),
    }
}

async fn receive_clipboard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PinQuery>,
    Json(payload): Json<ClipboardPayload>,
) -> StatusCode {
    let (pin, token) = extract_auth(&headers, &query);
    if !state.verify_auth(pin, token).await {
        return StatusCode::UNAUTHORIZED;
    }

    let _ = state.app_handle.emit("clipboard-received", &payload);
    StatusCode::OK
}

async fn list_webdrop_files(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<PinQuery>,
) -> Response {
    let (pin, token) = extract_auth(&headers, &query);
    if !state.verify_auth(pin, token).await {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let files = state.inner.read().await.webdrop_files.clone();
    Json(files).into_response()
}

async fn download_webdrop_file(
    State(state): State<AppState>,
    AxumPath(id): AxumPath<String>,
    headers: HeaderMap,
    Query(query): Query<PinQuery>,
) -> Response {
    let (pin, token) = extract_auth(&headers, &query);
    if !state.verify_auth(pin, token).await {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    let entry = {
        let s = state.inner.read().await;
        s.webdrop_files.iter().find(|f| f.id == id).cloned()
    };

    let Some(entry) = entry else {
        return StatusCode::NOT_FOUND.into_response();
    };

    let Ok(file) = File::open(&entry.path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };

    let stream = ReaderStream::with_capacity(file, crate::protocol::STREAM_CHUNK_SIZE);
    let body = Body::from_stream(stream);
    let disp = format!("attachment; filename=\"{}\"", entry.name.replace('"', "_"));

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/octet-stream")
        .header(header::CONTENT_DISPOSITION, disp)
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

#[allow(clippy::too_many_arguments)]
pub fn emit_progress(
    state: &AppState,
    transfer_id: &str,
    file_id: &str,
    file_name: &str,
    direction: &str,
    peer_name: &str,
    bytes: u64,
    total: u64,
    elapsed_secs: f64,
    status: &str,
    sha256: Option<String>,
    verified: Option<bool>,
    error: Option<String>,
) {
    let elapsed = elapsed_secs.max(0.001);
    let bytes_per_sec = bytes as f64 / elapsed;
    let speed_mbps = bytes_per_sec / (1024.0 * 1024.0);
    let percent = if total > 0 {
        (bytes as f64 / total as f64) * 100.0
    } else {
        100.0
    };
    let remaining = total.saturating_sub(bytes) as f64;
    let eta_seconds = if bytes_per_sec > 1.0 {
        remaining / bytes_per_sec
    } else {
        0.0
    };

    let ev = TransferProgressEvent {
        transfer_id: transfer_id.to_string(),
        file_id: file_id.to_string(),
        file_name: file_name.to_string(),
        direction: direction.to_string(),
        peer_name: peer_name.to_string(),
        bytes_transferred: bytes,
        total_bytes: total,
        speed_mbps,
        percent,
        eta_seconds,
        status: status.to_string(),
        sha256,
        verified,
        error,
    };
    let _ = state.app_handle.emit("transfer-progress", ev);
}
