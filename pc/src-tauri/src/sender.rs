use crate::protocol::{
    ClipboardPayload, DeviceInfoResponse, PairRequest, PairResponse, SendFileResponse,
    TransferFileMeta, TransferOfferRequest, TransferOfferResponse, STREAM_CHUNK_SIZE,
};
use crate::server::emit_progress;
use crate::state::{AppState, PeerDevice};
use bytes::Bytes;
use futures_util::StreamExt;
use reqwest::Body;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::fs::File;
use tokio::io::AsyncReadExt;
use tokio_util::io::ReaderStream;
use uuid::Uuid;
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

struct PreparedFile {
    meta: TransferFileMeta,
    disk_path: PathBuf,
    cleanup_temp: bool,
}

async fn compute_file_sha256(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).await.map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; STREAM_CHUNK_SIZE];
    loop {
        let n = file.read(&mut buf).await.map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn create_zip_archive(folder: &Path) -> Result<PathBuf, String> {
    let folder_name = folder
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("folder");
    let tmp_path = std::env::temp_dir().join(format!(
        "streamshare-{}-{}.zip",
        folder_name,
        Uuid::new_v4().simple()
    ));
    let zip_file = std::fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(zip_file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    let mut buf = vec![0u8; STREAM_CHUNK_SIZE];
    for entry in WalkDir::new(folder).into_iter().filter_map(|e| e.ok()) {
        let p = entry.path();
        if p.is_file() {
            let rel = p
                .strip_prefix(folder)
                .unwrap_or(p)
                .to_string_lossy()
                .replace('\\', "/");
            zip.start_file(rel, options).map_err(|e| e.to_string())?;
            let mut f = std::fs::File::open(p).map_err(|e| e.to_string())?;
            loop {
                let n = f.read(&mut buf).map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                zip.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            }
        }
    }
    zip.finish().map_err(|e| e.to_string())?;
    Ok(tmp_path)
}

pub async fn pair_manual_peer(
    state: &AppState,
    address: &str,
    pin: &str,
) -> Result<PeerDevice, String> {
    let clean = address
        .trim()
        .trim_start_matches("http://")
        .trim_start_matches("https://")
        .trim_end_matches('/');

    let (host, port) = if let Some((h, p)) = clean.rsplit_once(':') {
        let port_num = p.parse::<u16>().map_err(|_| "Invalid port".to_string())?;
        (h.to_string(), port_num)
    } else {
        (clean.to_string(), crate::protocol::DEFAULT_HTTP_PORT)
    };

    let base_url = format!("http://{host}:{port}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;

    let info: DeviceInfoResponse = client
        .get(format!("{base_url}/info"))
        .send()
        .await
        .map_err(|e| format!("Connection failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid /info response: {e}"))?;

    let (my_id, my_name) = {
        let s = state.inner.read().await;
        (s.device_id.clone(), s.name.clone())
    };

    let pair_resp: PairResponse = client
        .post(format!("{base_url}/pair"))
        .json(&PairRequest {
            device_id: my_id,
            name: my_name,
            os: "windows".to_string(),
            pin: pin.to_string(),
        })
        .send()
        .await
        .map_err(|e| format!("Pair request failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Invalid /pair response: {e}"))?;

    if !pair_resp.ok {
        return Err(pair_resp.error.unwrap_or_else(|| "Invalid PIN".to_string()));
    }

    let peer = PeerDevice {
        device_id: info.device_id.clone(),
        name: info.name,
        os: info.os,
        ip: host,
        port,
        pin_required: info.pin_required,
        webdrop: info.webdrop,
        version: info.version,
        trusted: pair_resp.trusted,
        manual: true,
        pin: Some(pin.to_string()),
        session_token: pair_resp.session_token,
        last_seen: Some(Instant::now()),
    };

    {
        let mut s = state.inner.write().await;
        s.peers.insert(peer.device_id.clone(), peer.clone());
    }
    crate::discovery::emit_peers(state).await;
    Ok(peer)
}

pub async fn send_clipboard(
    state: &AppState,
    peer_id: &str,
    text: String,
    pin: String,
) -> Result<(), String> {
    let (peer, my_id, my_name) = {
        let s = state.inner.read().await;
        let peer = s
            .peers
            .get(peer_id)
            .cloned()
            .ok_or_else(|| "Peer not found".to_string())?;
        (peer, s.device_id.clone(), s.name.clone())
    };

    let url = format!("http://{}:{}/clipboard", peer.ip, peer.port);
    let client = reqwest::Client::new();
    let mut req = client.post(&url).json(&ClipboardPayload {
        sender_id: my_id,
        sender_name: my_name,
        text,
    });

    if let Some(tok) = &peer.session_token {
        req = req.header("X-StreamShare-Token", tok);
    }
    let effective_pin = if !pin.is_empty() {
        Some(pin)
    } else {
        peer.pin.clone()
    };
    if let Some(p) = effective_pin {
        req = req.header("X-StreamShare-Pin", p);
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("Clipboard failed: HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn send_files(
    state: AppState,
    peer_id: String,
    paths: Vec<String>,
    pin: String,
    zip_folders: bool,
) -> Result<(), String> {
    let (peer, my_id, my_name) = {
        let s = state.inner.read().await;
        let peer = s
            .peers
            .get(&peer_id)
            .cloned()
            .ok_or_else(|| "Peer not found".to_string())?;
        (peer, s.device_id.clone(), s.name.clone())
    };

    let mut prepared: Vec<PreparedFile> = Vec::new();
    for raw_path in paths {
        let p = PathBuf::from(&raw_path);
        if p.is_file() {
            let meta = tokio::fs::metadata(&p).await.map_err(|e| e.to_string())?;
            let name = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("file.bin")
                .to_string();
            let sha = compute_file_sha256(&p).await?;
            let mime = mime_guess::from_path(&p)
                .first_or_octet_stream()
                .to_string();
            prepared.push(PreparedFile {
                meta: TransferFileMeta {
                    id: Uuid::new_v4().to_string(),
                    name,
                    relative_path: None,
                    size: meta.len(),
                    mime: Some(mime),
                    sha256: Some(sha),
                    is_archive: false,
                },
                disk_path: p,
                cleanup_temp: false,
            });
        } else if p.is_dir() {
            let root_name = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("folder")
                .to_string();
            if zip_folders {
                let folder_clone = p.clone();
                let zip_path = tokio::task::spawn_blocking(move || create_zip_archive(&folder_clone))
                    .await
                    .map_err(|e| e.to_string())??;
                let meta = tokio::fs::metadata(&zip_path)
                    .await
                    .map_err(|e| e.to_string())?;
                let sha = compute_file_sha256(&zip_path).await?;
                prepared.push(PreparedFile {
                    meta: TransferFileMeta {
                        id: Uuid::new_v4().to_string(),
                        name: format!("{root_name}.zip"),
                        relative_path: None,
                        size: meta.len(),
                        mime: Some("application/zip".to_string()),
                        sha256: Some(sha),
                        is_archive: true,
                    },
                    disk_path: zip_path,
                    cleanup_temp: true,
                });
            } else {
                for entry in WalkDir::new(&p).into_iter().filter_map(|e| e.ok()) {
                    let ep = entry.path().to_path_buf();
                    if ep.is_file() {
                        let meta = tokio::fs::metadata(&ep).await.map_err(|e| e.to_string())?;
                        let rel_inner = ep
                            .strip_prefix(&p)
                            .unwrap_or(&ep)
                            .to_string_lossy()
                            .replace('\\', "/");
                        let rel = format!("{root_name}/{rel_inner}");
                        let name = ep
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("file.bin")
                            .to_string();
                        let sha = compute_file_sha256(&ep).await?;
                        let mime = mime_guess::from_path(&ep)
                            .first_or_octet_stream()
                            .to_string();
                        prepared.push(PreparedFile {
                            meta: TransferFileMeta {
                                id: Uuid::new_v4().to_string(),
                                name,
                                relative_path: Some(rel),
                                size: meta.len(),
                                mime: Some(mime),
                                sha256: Some(sha),
                                is_archive: false,
                            },
                            disk_path: ep,
                            cleanup_temp: false,
                        });
                    }
                }
            }
        }
    }

    if prepared.is_empty() {
        return Err("No files to send".to_string());
    }

    let transfer_id = Uuid::new_v4().to_string();
    let total_size: u64 = prepared.iter().map(|f| f.meta.size).sum();
    let effective_pin = if !pin.is_empty() {
        Some(pin)
    } else {
        peer.pin.clone()
    };

    let base_url = format!("http://{}:{}", peer.ip, peer.port);
    let client = reqwest::Client::new();

    // 1. Request approval
    let mut offer_req = client
        .post(format!("{base_url}/send/request"))
        .header("X-StreamShare-Device-Id", &my_id)
        .json(&TransferOfferRequest {
            transfer_id: transfer_id.clone(),
            sender_id: my_id.clone(),
            sender_name: my_name,
            sender_os: "windows".to_string(),
            files: prepared.iter().map(|f| f.meta.clone()).collect(),
            total_size,
        });

    if let Some(tok) = &peer.session_token {
        offer_req = offer_req.header("X-StreamShare-Token", tok);
    }
    if let Some(p) = &effective_pin {
        offer_req = offer_req.header("X-StreamShare-Pin", p);
    }

    let offer_http = offer_req
        .send()
        .await
        .map_err(|e| format!("Could not reach peer: {e}"))?;

    if !offer_http.status().is_success() {
        let code = offer_http.status();
        cleanup_temps(&prepared).await;
        return Err(format!("Transfer not accepted (HTTP {code})"));
    }

    let offer_resp: TransferOfferResponse = offer_http
        .json()
        .await
        .map_err(|e| format!("Invalid offer response: {e}"))?;
    if !offer_resp.accepted {
        cleanup_temps(&prepared).await;
        return Err(offer_resp
            .reason
            .unwrap_or_else(|| "Transfer rejected".to_string()));
    }

    // 2. Stream each file without full RAM buffering
    tokio::spawn(async move {
        for item in &prepared {
            let file_id = item.meta.id.clone();
            let file_name = item.meta.name.clone();
            let total_bytes = item.meta.size;

            let file = match File::open(&item.disk_path).await {
                Ok(f) => f,
                Err(e) => {
                    emit_progress(
                        &state,
                        &transfer_id,
                        &file_id,
                        &file_name,
                        "send",
                        &peer.name,
                        0,
                        total_bytes,
                        0.0,
                        "failed",
                        None,
                        None,
                        Some(e.to_string()),
                    );
                    continue;
                }
            };

            let sent_counter = Arc::new(AtomicU64::new(0));
            let started = Instant::now();
            let last_emit = Arc::new(std::sync::Mutex::new(Instant::now()));

            let counter_clone = sent_counter.clone();
            let last_emit_clone = last_emit.clone();
            let state_clone = state.clone();
            let tid_clone = transfer_id.clone();
            let fid_clone = file_id.clone();
            let fname_clone = file_name.clone();
            let pname_clone = peer.name.clone();

            let reader_stream = ReaderStream::with_capacity(file, STREAM_CHUNK_SIZE).map(
                move |chunk_res: Result<Bytes, std::io::Error>| {
                    if let Ok(ref b) = chunk_res {
                        let now_sent =
                            counter_clone.fetch_add(b.len() as u64, Ordering::Relaxed) + b.len() as u64;
                        if let Ok(mut guard) = last_emit_clone.lock() {
                            if guard.elapsed() >= Duration::from_millis(120) {
                                *guard = Instant::now();
                                emit_progress(
                                    &state_clone,
                                    &tid_clone,
                                    &fid_clone,
                                    &fname_clone,
                                    "send",
                                    &pname_clone,
                                    now_sent,
                                    total_bytes,
                                    started.elapsed().as_secs_f64(),
                                    "transferring",
                                    None,
                                    None,
                                    None,
                                );
                            }
                        }
                    }
                    chunk_res
                },
            );

            let mut upload = client
                .post(format!("{base_url}/send"))
                .header("Content-Type", "application/octet-stream")
                .header("X-StreamShare-Transfer-Id", &transfer_id)
                .header("X-StreamShare-File-Id", &file_id)
                .header("X-StreamShare-File-Name", urlencoding::encode(&file_name).into_owned())
                .header("X-StreamShare-File-Size", total_bytes.to_string())
                .body(Body::wrap_stream(reader_stream));

            if let Some(rel) = &item.meta.relative_path {
                upload = upload.header(
                    "X-StreamShare-Relative-Path",
                    urlencoding::encode(rel).into_owned(),
                );
            }
            if let Some(sha) = &item.meta.sha256 {
                upload = upload.header("X-StreamShare-Sha256", sha);
            }
            if let Some(tok) = &peer.session_token {
                upload = upload.header("X-StreamShare-Token", tok);
            }
            if let Some(p) = &effective_pin {
                upload = upload.header("X-StreamShare-Pin", p);
            }

            match upload.send().await {
                Ok(resp) if resp.status().is_success() => {
                    let parsed = resp.json::<SendFileResponse>().await.ok();
                    emit_progress(
                        &state,
                        &transfer_id,
                        &file_id,
                        &file_name,
                        "send",
                        &peer.name,
                        total_bytes,
                        total_bytes,
                        started.elapsed().as_secs_f64(),
                        "completed",
                        parsed.as_ref().map(|r| r.sha256.clone()),
                        parsed.map(|r| r.verified),
                        None,
                    );
                }
                Ok(resp) => {
                    let status = resp.status();
                    let body = resp.text().await.unwrap_or_default();
                    emit_progress(
                        &state,
                        &transfer_id,
                        &file_id,
                        &file_name,
                        "send",
                        &peer.name,
                        sent_counter.load(Ordering::Relaxed),
                        total_bytes,
                        started.elapsed().as_secs_f64(),
                        "failed",
                        None,
                        Some(false),
                        Some(format!("HTTP {status}: {body}")),
                    );
                }
                Err(e) => {
                    emit_progress(
                        &state,
                        &transfer_id,
                        &file_id,
                        &file_name,
                        "send",
                        &peer.name,
                        sent_counter.load(Ordering::Relaxed),
                        total_bytes,
                        started.elapsed().as_secs_f64(),
                        "failed",
                        None,
                        Some(false),
                        Some(e.to_string()),
                    );
                }
            }
        }
        cleanup_temps(&prepared).await;
    });

    Ok(())
}

async fn cleanup_temps(items: &[PreparedFile]) {
    for item in items {
        if item.cleanup_temp {
            let _ = tokio::fs::remove_file(&item.disk_path).await;
        }
    }
}
