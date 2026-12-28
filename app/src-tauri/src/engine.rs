use crate::categorizer::{categorize_filename, sanitize_filename};
use crate::limiter::SpeedLimiter;
use crate::models::{
    AddDownloadRequest, AppSettings, BatchLinkItem, Category, CustomHeaders, DownloadItem,
    DownloadProgressEvent, DownloadPromptPayload, DownloadStatus, PostAction, ProbeResult,
    SegmentState,
};
use crate::resolver;
use crate::storage::Storage;
use crate::system;
use crate::torrent;
use crate::ytdlp;
use chrono::Utc;
use futures_util::StreamExt;
use reqwest::header::{
    HeaderMap, HeaderName, HeaderValue, ACCEPT_RANGES, CONTENT_DISPOSITION, CONTENT_LENGTH,
    CONTENT_RANGE, COOKIE, RANGE, REFERER, USER_AGENT,
};
use reqwest::Client;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::{broadcast, RwLock};
use tokio_util::sync::CancellationToken;
use url::Url;
use uuid::Uuid;

const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

struct ActiveTask {
    cancel: CancellationToken,
    limiter: Arc<SpeedLimiter>,
}

pub struct DownloadManager {
    pub storage: Arc<Storage>,
    pub settings: RwLock<AppSettings>,
    pub downloads: RwLock<Vec<DownloadItem>>,
    pub global_limiter: Arc<SpeedLimiter>,
    active_tasks: RwLock<HashMap<String, ActiveTask>>,
    client: RwLock<Client>,
    app_handle: RwLock<Option<AppHandle>>,
    pub ws_tx: broadcast::Sender<String>,
    pending_refresh_id: RwLock<Option<String>>,
    pending_prompts: RwLock<Vec<DownloadPromptPayload>>,
    prompt_sessions: RwLock<HashMap<String, DownloadPromptPayload>>,
    frontend_ready: AtomicBool,
}

impl DownloadManager {
    fn build_http_client(proxy_url: &str) -> Client {
        let mut builder = Client::builder()
            .connect_timeout(Duration::from_secs(20))
            .pool_max_idle_per_host(16)
            .redirect(reqwest::redirect::Policy::limited(10));

        let trimmed = proxy_url.trim();
        if !trimmed.is_empty() {
            if let Ok(proxy) = reqwest::Proxy::all(trimmed) {
                builder = builder.proxy(proxy);
            }
        }

        builder.build().expect("Failed to build reqwest client")
    }

    pub fn new() -> Arc<Self> {
        let storage = Arc::new(Storage::new());
        let settings = storage.load_settings();
        let downloads = storage.load_downloads();
        let global_limiter = Arc::new(SpeedLimiter::new(settings.global_speed_limit_bps));
        let (ws_tx, _) = broadcast::channel(128);
        let client = Self::build_http_client(&settings.proxy_url);

        Arc::new(Self {
            storage,
            settings: RwLock::new(settings),
            downloads: RwLock::new(downloads),
            global_limiter,
            active_tasks: RwLock::new(HashMap::new()),
            client: RwLock::new(client),
            app_handle: RwLock::new(None),
            ws_tx,
            pending_refresh_id: RwLock::new(None),
            pending_prompts: RwLock::new(Vec::new()),
            prompt_sessions: RwLock::new(HashMap::new()),
            frontend_ready: AtomicBool::new(false),
        })
    }

    async fn http_client(&self) -> Client {
        self.client.read().await.clone()
    }

    pub async fn take_pending_prompts(&self) -> Vec<DownloadPromptPayload> {
        self.frontend_ready.store(true, Ordering::SeqCst);
        let mut guard = self.pending_prompts.write().await;
        std::mem::take(&mut *guard)
    }

    pub async fn take_prompt_session(&self, key: &str) -> Option<DownloadPromptPayload> {
        let mut guard = self.prompt_sessions.write().await;
        guard.remove(key)
    }

    pub async fn open_download_dialog_window(
        &self,
        prompt_key: Option<String>,
        download_id: Option<String>,
        title: &str,
    ) -> Result<(), String> {
        let handle = {
            let guard = self.app_handle.read().await;
            guard.clone()
        };
        let Some(handle) = handle else {
            return Err("App handle not initialized".to_string());
        };

        let label = format!("dl-{}", &Uuid::new_v4().to_string()[..8]);
        let url_str = if let Some(key) = prompt_key {
            format!("index.html?dialog=prompt&key={}", key)
        } else if let Some(id) = download_id {
            format!("index.html?dialog=progress&id={}", id)
        } else {
            return Err("Missing dialog target".to_string());
        };

        let height = if url_str.contains("dialog=prompt") {
            470.0
        } else {
            510.0
        };

        let win = tauri::WebviewWindowBuilder::new(
            &handle,
            label,
            tauri::WebviewUrl::App(url_str.into()),
        )
        .title(title)
        .inner_size(540.0, height)
        .min_inner_size(460.0, 320.0)
        .center()
        .resizable(true)
        .focused(true)
        .build()
        .map_err(|e| e.to_string())?;

        let _ = win.set_always_on_top(true);
        let _ = win.set_focus();
        let win_clone = win.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(250)).await;
            let _ = win_clone.set_always_on_top(false);
        });

        Ok(())
    }

    async fn dispatch_prompt(&self, payload: &DownloadPromptPayload) {
        let key = Uuid::new_v4().to_string();
        {
            let mut guard = self.prompt_sessions.write().await;
            guard.insert(key.clone(), payload.clone());
        }
        let title = format!("{} — StreamDownloader", payload.filename);
        if self
            .open_download_dialog_window(Some(key.clone()), None, &title)
            .await
            .is_err()
        {
            // Fallback to main window modal if standalone window creation fails
            self.bring_to_front().await;
            if self.frontend_ready.load(Ordering::SeqCst) {
                self.emit_event("download-prompt", payload).await;
            } else {
                let mut guard = self.pending_prompts.write().await;
                guard.push(payload.clone());
            }
        }
    }

    pub async fn set_app_handle(&self, handle: AppHandle) {
        let mut guard = self.app_handle.write().await;
        *guard = Some(handle);
    }

    async fn emit_event<T: serde::Serialize>(&self, event_name: &str, payload: &T) {
        if let Some(handle) = self.app_handle.read().await.as_ref() {
            let _ = handle.emit(event_name, payload);
        }
        if let Ok(json) = serde_json::to_string(&serde_json::json!({
            "event": event_name,
            "data": payload
        })) {
            let _ = self.ws_tx.send(json);
        }
    }

    fn build_headers(custom: &CustomHeaders) -> HeaderMap {
        let mut map = HeaderMap::new();
        let ua = custom
            .user_agent
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(DEFAULT_USER_AGENT);
        if let Ok(val) = HeaderValue::from_str(ua) {
            map.insert(USER_AGENT, val);
        }
        if let Some(cookie) = custom.cookie.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(val) = HeaderValue::from_str(cookie) {
                map.insert(COOKIE, val);
            }
        }
        if let Some(referer) = custom.referer.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(val) = HeaderValue::from_str(referer) {
                map.insert(REFERER, val);
            }
        }
        for (k, v) in &custom.extra {
            if let (Ok(name), Ok(val)) = (
                HeaderName::from_bytes(k.as_bytes()),
                HeaderValue::from_str(v),
            ) {
                map.insert(name, val);
            }
        }
        map
    }

    pub async fn probe_url(
        &self,
        url: &str,
        custom: &CustomHeaders,
    ) -> Result<ProbeResult, String> {
        if torrent::is_torrent_source(url) {
            let fname = sanitize_filename(&torrent::extract_torrent_display_name(url));
            let cat = categorize_filename(&fname);
            return Ok(ProbeResult {
                url: url.trim().to_string(),
                filename: fname,
                total_size: 0,
                accept_ranges: true,
                content_type: Some("application/x-bittorrent".to_string()),
                category: cat,
            });
        }
        let headers = Self::build_headers(custom);

        let mut total_size: u64 = 0;
        let mut accept_ranges = false;
        let mut content_disposition: Option<String> = None;
        let mut content_type: Option<String> = None;
        let mut final_url = url.to_string();

        // 1) Try HEAD request
        let client = self.http_client().await;
        if let Ok(resp) = client.head(url).headers(headers.clone()).send().await {
            if resp.status().is_success() {
                final_url = resp.url().to_string();
                if let Some(cl) = resp
                    .headers()
                    .get(CONTENT_LENGTH)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok())
                {
                    total_size = cl;
                }
                if let Some(ar) = resp
                    .headers()
                    .get(ACCEPT_RANGES)
                    .and_then(|v| v.to_str().ok())
                {
                    if ar.to_ascii_lowercase().contains("bytes") {
                        accept_ranges = true;
                    }
                }
                content_disposition = resp
                    .headers()
                    .get(CONTENT_DISPOSITION)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
                content_type = resp
                    .headers()
                    .get(reqwest::header::CONTENT_TYPE)
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.to_string());
            }
        }

        // 2) Fallback / verification with GET Range: bytes=0-0 if size or range support unknown
        if total_size == 0 || !accept_ranges {
            let mut range_headers = headers.clone();
            range_headers.insert(RANGE, HeaderValue::from_static("bytes=0-0"));
            if let Ok(resp) = client
                .get(url)
                .headers(range_headers)
                .send()
                .await
            {
                if resp.status().is_success() || resp.status().as_u16() == 206 {
                    final_url = resp.url().to_string();
                    if resp.status().as_u16() == 206 {
                        accept_ranges = true;
                        if let Some(cr) = resp
                            .headers()
                            .get(CONTENT_RANGE)
                            .and_then(|v| v.to_str().ok())
                        {
                            // Format: "bytes 0-0/12345"
                            if let Some(total_str) = cr.split('/').nth(1) {
                                if let Ok(sz) = total_str.trim().parse::<u64>() {
                                    total_size = sz;
                                }
                            }
                        }
                    } else if total_size == 0 {
                        if let Some(cl) = resp
                            .headers()
                            .get(CONTENT_LENGTH)
                            .and_then(|v| v.to_str().ok())
                            .and_then(|s| s.parse::<u64>().ok())
                        {
                            total_size = cl;
                        }
                    }

                    if content_disposition.is_none() {
                        content_disposition = resp
                            .headers()
                            .get(CONTENT_DISPOSITION)
                            .and_then(|v| v.to_str().ok())
                            .map(|s| s.to_string());
                    }
                    if content_type.is_none() {
                        content_type = resp
                            .headers()
                            .get(reqwest::header::CONTENT_TYPE)
                            .and_then(|v| v.to_str().ok())
                            .map(|s| s.to_string());
                    }
                }
            }
        }

        let filename = extract_filename(content_disposition.as_deref(), &final_url);
        let category = categorize_filename(&filename);

        Ok(ProbeResult {
            url: final_url,
            filename,
            total_size,
            accept_ranges,
            content_type,
            category,
        })
    }

    pub async fn get_downloads(&self) -> Vec<DownloadItem> {
        self.downloads.read().await.clone()
    }

    pub async fn get_settings(&self) -> AppSettings {
        self.settings.read().await.clone()
    }

    pub async fn update_settings(&self, mut new_settings: AppSettings) -> Result<AppSettings, String> {
        new_settings.default_segments = new_settings.default_segments.clamp(1, 16);
        new_settings.max_concurrent_downloads = new_settings.max_concurrent_downloads.clamp(1, 16);
        if new_settings.api_port == 0 {
            new_settings.api_port = 45990;
        }
        self.global_limiter
            .set_limit(new_settings.global_speed_limit_bps);

        // Apply Windows startup registry setting and rebuild HTTP client if proxy changed
        system::set_windows_autostart(
            new_settings.start_with_windows,
            new_settings.start_minimized,
        );
        let new_client = Self::build_http_client(&new_settings.proxy_url);
        {
            let mut c = self.client.write().await;
            *c = new_client;
        }

        self.storage.save_settings(&new_settings)?;
        {
            let mut guard = self.settings.write().await;
            *guard = new_settings.clone();
        }
        self.emit_event("settings-updated", &new_settings).await;
        Ok(new_settings)
    }

    pub async fn bring_to_front(&self) {
        if let Some(handle) = self.app_handle.read().await.as_ref() {
            if let Some(win) = handle.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_always_on_top(true);
                let _ = win.set_focus();
                let win_clone = win.clone();
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    let _ = win_clone.set_always_on_top(false);
                });
            }
        }
    }

    pub async fn prompt_download(
        self: &Arc<Self>,
        req: AddDownloadRequest,
    ) -> Result<DownloadPromptPayload, String> {
        let url_trimmed = req.url.trim().to_string();
        let is_torrent = torrent::is_torrent_source(&url_trimmed);
        if !is_torrent
            && !url_trimmed.starts_with("http://")
            && !url_trimmed.starts_with("https://")
        {
            return Err("Only http://, https://, magnet:, and .torrent sources are supported".to_string());
        }

        let settings = self.settings.read().await.clone();

        if is_torrent {
            let raw_name = req
                .filename
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .map(|s| s.to_string())
                .unwrap_or_else(|| torrent::extract_torrent_display_name(&url_trimmed));
            let filename = sanitize_filename(&raw_name);
            let category = categorize_filename(&filename);
            let payload = DownloadPromptPayload {
                url: url_trimmed,
                filename,
                total_size: 0,
                accept_ranges: true,
                category,
                save_dir: settings.download_dir.clone(),
                cookie: None,
                referer: req.referer,
                user_agent: None,
                formats: Vec::new(),
                format_id: None,
                is_audio_only: false,
            };
            self.dispatch_prompt(&payload).await;
            return Ok(payload);
        }

        // If a specific format_id was already chosen (e.g. from the floating video menu),
        // pop up the confirmation dialog immediately without waiting for yt-dlp -J!
        if req.format_id.is_some() {
            let is_audio = req.is_audio_only.unwrap_or(false);
            let raw_name = req
                .filename
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(if is_audio { "audio.mp3" } else { "video.mp4" });
            let filename = sanitize_filename(raw_name);
            let payload = DownloadPromptPayload {
                url: url_trimmed,
                filename,
                total_size: 0,
                accept_ranges: true,
                category: if is_audio {
                    Category::Music
                } else {
                    Category::Videos
                },
                save_dir: settings.download_dir.clone(),
                cookie: req.cookie,
                referer: req.referer,
                user_agent: req.user_agent,
                formats: Vec::new(),
                format_id: req.format_id,
                is_audio_only: is_audio,
            };
            self.dispatch_prompt(&payload).await;
            return Ok(payload);
        }

        // If this is a YouTube / supported video page without pre-selected format, fetch all real quality options
        if ytdlp::is_video_page_url(&url_trimmed) {
            if let Ok(info) = ytdlp::fetch_media_info(&url_trimmed).await {
                let first_size = info.formats.first().map(|f| f.filesize).unwrap_or(0);
                let clean_title = sanitize_filename(&info.title);
                let filename = if clean_title.to_ascii_lowercase().ends_with(".mp4") {
                    clean_title
                } else {
                    format!("{}.mp4", clean_title)
                };
                let payload = DownloadPromptPayload {
                    url: url_trimmed,
                    filename,
                    total_size: first_size,
                    accept_ranges: true,
                    category: Category::Videos,
                    save_dir: settings.download_dir.clone(),
                    cookie: req.cookie,
                    referer: req.referer,
                    user_agent: req.user_agent,
                    formats: info.formats,
                    format_id: None,
                    is_audio_only: false,
                };
                self.dispatch_prompt(&payload).await;
                return Ok(payload);
            }
        }

        let headers = CustomHeaders {
            cookie: req.cookie.clone(),
            referer: req.referer.clone(),
            user_agent: req.user_agent.clone(),
            extra: HashMap::new(),
        };

        let is_ytdlp = req.format_id.is_some();
        let is_audio_only = req.is_audio_only.unwrap_or(false);

        let probe = if is_torrent {
            let fname = req
                .filename
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| torrent::extract_torrent_display_name(&url_trimmed));
            let cat = categorize_filename(&fname);
            ProbeResult {
                url: url_trimmed.clone(),
                filename: fname,
                total_size: 0,
                accept_ranges: true,
                content_type: Some("application/x-bittorrent".to_string()),
                category: cat,
            }
        } else if is_ytdlp {
            let fname = req
                .filename
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| {
                    if is_audio_only {
                        "audio.mp3".to_string()
                    } else {
                        "video.mp4".to_string()
                    }
                });
            let cat = if is_audio_only {
                Category::Music
            } else {
                Category::Videos
            };
            ProbeResult {
                url: url_trimmed.clone(),
                filename: fname,
                total_size: 0,
                accept_ranges: false,
                content_type: None,
                category: cat,
            }
        } else {
            self.probe_url(&url_trimmed, &headers)
                .await
                .unwrap_or_else(|_| {
                    let fname = extract_filename(None, &url_trimmed);
                    let cat = categorize_filename(&fname);
                    ProbeResult {
                        url: url_trimmed.clone(),
                        filename: fname,
                        total_size: 0,
                        accept_ranges: false,
                        content_type: None,
                        category: cat,
                    }
                })
        };

        let raw_filename = req
            .filename
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&probe.filename);
        let filename = sanitize_filename(raw_filename);
        let category = categorize_filename(&filename);

        let payload = DownloadPromptPayload {
            url: probe.url,
            filename,
            total_size: probe.total_size,
            accept_ranges: probe.accept_ranges,
            category,
            save_dir: settings.download_dir.clone(),
            cookie: req.cookie,
            referer: req.referer,
            user_agent: req.user_agent,
            formats: Vec::new(),
            format_id: req.format_id,
            is_audio_only: req.is_audio_only.unwrap_or(false),
        };

        self.dispatch_prompt(&payload).await;
        Ok(payload)
    }

    pub async fn add_download(
        self: &Arc<Self>,
        mut req: AddDownloadRequest,
    ) -> Result<DownloadItem, String> {
        let mut url_trimmed = req.url.trim().to_string();
        let is_torrent = torrent::is_torrent_source(&url_trimmed);
        if !is_torrent
            && !url_trimmed.starts_with("http://")
            && !url_trimmed.starts_with("https://")
        {
            return Err("Only http://, https://, magnet:, and .torrent sources are supported".to_string());
        }

        // Resolve well-known public hosters (skip for magnet / .torrent and yt-dlp)
        if !is_torrent && req.format_id.is_none() {
            let fuckingfast_id = resolver::fuckingfast_file_id(&url_trimmed);
            let resolved = if fuckingfast_id.is_some() {
                // Cloudflare + HTMX flow: needs a real browser engine (hidden WebView2).
                let app_handle = self.app_handle.read().await.clone().ok_or_else(|| {
                    "fuckingfast.co resolution requires the application window".to_string()
                })?;
                resolver::resolve_fuckingfast(&app_handle, &url_trimmed).await?
            } else {
                let client = self.http_client().await;
                resolver::resolve_direct_url(&client, &url_trimmed).await
            };
            if resolved.url != url_trimmed {
                // A probe of the file page produces the bare file id as a filename;
                // prefer the real name from the CDN's Content-Disposition instead.
                if let Some(id) = fuckingfast_id.as_deref() {
                    if req.filename.as_deref() == Some(id) {
                        req.filename = None;
                    }
                }
                if fuckingfast_id.is_some() {
                    // Keep the real file page, not an outer repack page, so
                    // "Refresh Link" can re-open the right page later.
                    req.referer = resolved.referer.clone();
                } else if req.referer.is_none() {
                    req.referer = resolved.referer.or_else(|| Some(url_trimmed.clone()));
                }
                if req.cookie.is_none() {
                    req.cookie = resolved.cookie;
                }
                if req.filename.is_none() {
                    req.filename = resolved.filename;
                }
                url_trimmed = resolved.url;
            }
        }

        let headers = CustomHeaders {
            cookie: req.cookie.clone(),
            referer: req.referer.clone(),
            user_agent: req.user_agent.clone(),
            extra: HashMap::new(),
        };

        let is_ytdlp = req.format_id.is_some();
        let is_audio_only = req.is_audio_only.unwrap_or(false);

        let probe = if is_torrent {
            let fname = req
                .filename
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| torrent::extract_torrent_display_name(&url_trimmed));
            let cat = categorize_filename(&fname);
            ProbeResult {
                url: url_trimmed.clone(),
                filename: fname,
                total_size: 0,
                accept_ranges: true,
                content_type: Some("application/x-bittorrent".to_string()),
                category: cat,
            }
        } else if is_ytdlp {
            let fname = req
                .filename
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| {
                    if is_audio_only {
                        "audio.mp3".to_string()
                    } else {
                        "video.mp4".to_string()
                    }
                });
            let cat = if is_audio_only {
                Category::Music
            } else {
                Category::Videos
            };
            ProbeResult {
                url: url_trimmed.clone(),
                filename: fname,
                total_size: 0,
                accept_ranges: false,
                content_type: None,
                category: cat,
            }
        } else {
            self.probe_url(&url_trimmed, &headers)
                .await
                .unwrap_or_else(|_| {
                    let fname = extract_filename(None, &url_trimmed);
                    let cat = categorize_filename(&fname);
                    ProbeResult {
                        url: url_trimmed.clone(),
                        filename: fname,
                        total_size: 0,
                        accept_ranges: false,
                        content_type: None,
                        category: cat,
                    }
                })
        };

        let settings = self.settings.read().await.clone();

        let raw_filename = req
            .filename
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&probe.filename);
        let filename = sanitize_filename(raw_filename);
        let category = categorize_filename(&filename);

        let base_dir = req
            .save_dir
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(&settings.download_dir));

        let target_dir = if settings.auto_categorize {
            base_dir.join(category.folder_name())
        } else {
            base_dir
        };

        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Failed to create download folder: {}", e))?;

        let unique_path = resolve_unique_path(&target_dir, &filename);
        let final_filename = unique_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&filename)
            .to_string();
        let part_path = PathBuf::from(format!("{}.sdpart", unique_path.to_string_lossy()));

        let requested_segments = req
            .segments
            .unwrap_or(settings.default_segments)
            .clamp(1, 16);

        // Only split into multiple segments if server supports ranges and file >= 256 KB
        let effective_segments = if probe.accept_ranges && probe.total_size >= 262_144 {
            requested_segments
        } else {
            1
        };

        let segments = build_segments(probe.total_size, effective_segments);

        let auto_start = req.auto_start.unwrap_or(true);

        let item = DownloadItem {
            id: Uuid::new_v4().to_string(),
            url: probe.url,
            filename: final_filename,
            save_path: unique_path.to_string_lossy().to_string(),
            part_path: part_path.to_string_lossy().to_string(),
            category,
            status: if auto_start {
                DownloadStatus::Queued
            } else {
                DownloadStatus::Paused
            },
            total_size: probe.total_size,
            downloaded_size: 0,
            speed_bps: 0,
            eta_seconds: None,
            accept_ranges: probe.accept_ranges,
            segment_count: effective_segments,
            segments,
            speed_limit_bps: req.speed_limit_bps.unwrap_or(0),
            headers,
            error_message: None,
            created_at: Utc::now(),
            completed_at: None,
            format_id: req.format_id,
            is_audio_only,
        };

        {
            let mut list = self.downloads.write().await;
            list.insert(0, item.clone());
            let _ = self.storage.save_downloads(&list);
        }

        self.emit_event("download-added", &item).await;

        if auto_start {
            let _ = self.start_download(&item.id).await;
        }

        Ok(item)
    }

    pub async fn start_download(self: &Arc<Self>, id: &str) -> Result<(), String> {
        // Prevent double start
        if self.active_tasks.read().await.contains_key(id) {
            return Ok(());
        }

        // Respect max_concurrent_downloads queue limit
        let max_concurrent = self.settings.read().await.max_concurrent_downloads.max(1);
        let active_count = self.active_tasks.read().await.len();
        if active_count >= max_concurrent {
            let updated = {
                let mut list = self.downloads.write().await;
                let mut out = None;
                if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                    if d.status != DownloadStatus::Completed && d.status != DownloadStatus::Queued {
                        d.status = DownloadStatus::Queued;
                        d.error_message = None;
                        out = Some(d.clone());
                    }
                }
                let _ = self.storage.save_downloads(&list);
                out
            };
            if let Some(d) = updated {
                self.emit_event("download-updated", &d).await;
            }
            return Ok(());
        }

        let item = {
            let mut list = self.downloads.write().await;
            let found = list
                .iter_mut()
                .find(|d| d.id == id)
                .ok_or_else(|| "Download not found".to_string())?;
            if found.status == DownloadStatus::Completed {
                return Ok(());
            }
            found.status = DownloadStatus::Downloading;
            found.error_message = None;
            found.speed_bps = 0;
            let cloned = found.clone();
            let _ = self.storage.save_downloads(&list);
            cloned
        };

        self.emit_event("download-updated", &item).await;

        let cancel = CancellationToken::new();
        let per_limiter = Arc::new(SpeedLimiter::new(item.speed_limit_bps));
        {
            let mut active = self.active_tasks.write().await;
            active.insert(
                id.to_string(),
                ActiveTask {
                    cancel: cancel.clone(),
                    limiter: per_limiter.clone(),
                },
            );
        }

        let manager = Arc::clone(self);
        let download_id = id.to_string();

        tokio::spawn(async move {
            manager
                .run_download_task(download_id, item, cancel, per_limiter)
                .await;
        });

        Ok(())
    }

    fn process_queue(
        self: &Arc<Self>,
        a_download_completed: bool,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            let max_concurrent = self.settings.read().await.max_concurrent_downloads.max(1);
            let active_count = self.active_tasks.read().await.len();

            if active_count < max_concurrent {
                let slots = max_concurrent - active_count;
                let queued_ids: Vec<String> = self
                    .downloads
                    .read()
                    .await
                    .iter()
                    .rev()
                    .filter(|d| d.status == DownloadStatus::Queued)
                    .take(slots)
                    .map(|d| d.id.clone())
                    .collect();

                for qid in queued_ids {
                    let mgr = Arc::clone(self);
                    tokio::spawn(async move {
                        let _ = mgr.start_download(&qid).await;
                    });
                }
            }

            // If all downloads finished and post_action is Sleep or Shutdown, execute it!
            if a_download_completed {
                let remaining_active = self.active_tasks.read().await.len();
                let remaining_queued = self
                    .downloads
                    .read()
                    .await
                    .iter()
                    .filter(|d| {
                        d.status == DownloadStatus::Queued
                            || d.status == DownloadStatus::Downloading
                    })
                    .count();
                if remaining_active == 0 && remaining_queued == 0 {
                    let post_action = self.settings.read().await.post_action.clone();
                    if post_action != PostAction::None {
                        self.emit_event("post-action-triggered", &post_action).await;
                        system::execute_post_action(&post_action);
                    }
                }
            }
        })
    }

    pub async fn dispatch_batch_links(&self, links: Vec<BatchLinkItem>) {
        if links.is_empty() {
            return;
        }
        self.bring_to_front().await;
        self.emit_event("batch-links", &links).await;
    }

    async fn run_download_task(
        self: Arc<Self>,
        id: String,
        item: DownloadItem,
        cancel: CancellationToken,
        per_limiter: Arc<SpeedLimiter>,
    ) {
        // BitTorrent / Magnet download branch (powered by portable aria2c.exe)
        if torrent::is_torrent_source(&item.url) {
            let save_path = PathBuf::from(&item.save_path);
            let save_dir = save_path
                .parent()
                .map(|p| p.to_path_buf())
                .unwrap_or_else(|| PathBuf::from(&item.save_path));
            let _ = std::fs::create_dir_all(&save_dir);

            let (prog_tx, mut prog_rx) =
                tokio::sync::mpsc::unbounded_channel::<(u64, u64, u64, Option<u64>)>();
            let mgr_prog = Arc::clone(&self);
            let id_prog = id.clone();

            let prog_task = tokio::spawn(async move {
                while let Some((dl, total, speed, eta)) = prog_rx.recv().await {
                    let seg = SegmentState {
                        index: 0,
                        start: 0,
                        end: total.saturating_sub(1),
                        downloaded: dl,
                        completed: false,
                    };
                    {
                        let mut list = mgr_prog.downloads.write().await;
                        if let Some(d) = list.iter_mut().find(|d| d.id == id_prog) {
                            d.downloaded_size = dl;
                            if total > 0 {
                                d.total_size = total;
                            }
                            d.speed_bps = speed;
                            d.eta_seconds = eta;
                            d.segments = vec![seg.clone()];
                        }
                    }
                    let evt = DownloadProgressEvent {
                        id: id_prog.clone(),
                        status: DownloadStatus::Downloading,
                        downloaded_size: dl,
                        total_size: total,
                        speed_bps: speed,
                        eta_seconds: eta,
                        segments: vec![seg],
                        error_message: None,
                    };
                    mgr_prog.emit_event("download-progress", &evt).await;
                }
            });

            let settings = self.settings.read().await.clone();
            let effective_limit = if item.speed_limit_bps > 0 {
                item.speed_limit_bps
            } else {
                settings.global_speed_limit_bps
            };

            let res = torrent::run_torrent_download(
                &item.url,
                &save_dir,
                effective_limit,
                &settings.proxy_url,
                cancel.clone(),
                move |dl, total, speed, eta| {
                    let _ = prog_tx.send((dl, total, speed, eta));
                },
            )
            .await;

            let _ = prog_task.await;
            self.active_tasks.write().await.remove(&id);

            match res {
                Ok(_) if cancel.is_cancelled() => {
                    let updated = {
                        let mut list = self.downloads.write().await;
                        let mut out = None;
                        if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                            d.status = DownloadStatus::Paused;
                            d.speed_bps = 0;
                            d.eta_seconds = None;
                            out = Some(d.clone());
                        }
                        let _ = self.storage.save_downloads(&list);
                        out
                    };
                    if let Some(d) = updated {
                        self.emit_event("download-updated", &d).await;
                    }
                }
                Ok(completed_path) => {
                    let resolved_path = completed_path.unwrap_or_else(|| save_dir.to_string_lossy().to_string());
                    let updated = {
                        let mut list = self.downloads.write().await;
                        let mut out = None;
                        if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                            let final_size = std::fs::metadata(&resolved_path)
                                .map(|m| m.len())
                                .unwrap_or(d.total_size.max(d.downloaded_size));
                            d.save_path = resolved_path.clone();
                            d.total_size = final_size;
                            d.downloaded_size = final_size;
                            d.speed_bps = 0;
                            d.eta_seconds = Some(0);
                            d.status = DownloadStatus::Completed;
                            d.completed_at = Some(Utc::now());
                            d.segments = vec![SegmentState {
                                index: 0,
                                start: 0,
                                end: final_size.saturating_sub(1),
                                downloaded: final_size,
                                completed: true,
                            }];
                            out = Some(d.clone());
                        }
                        let _ = self.storage.save_downloads(&list);
                        out
                    };
                    if let Some(d) = updated {
                        self.emit_event("download-updated", &d).await;
                    }
                    self.process_queue(true).await;
                }
                Err(err) => {
                    self.finish_with_error(&id, err).await;
                    self.process_queue(false).await;
                }
            }
            return;
        }

        // yt-dlp + ffmpeg muxed download branch (e.g. YouTube 4K/1080p/720p/MP3)
        if let Some(ref fmt_id) = item.format_id {
            let save_path = PathBuf::from(&item.save_path);
            if let Some(parent) = save_path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }

            let (prog_tx, mut prog_rx) = tokio::sync::mpsc::unbounded_channel::<(u64, u64, u64, Option<u64>)>();
            let mgr_prog = Arc::clone(&self);
            let id_prog = id.clone();

            let prog_task = tokio::spawn(async move {
                while let Some((dl, total, speed, eta)) = prog_rx.recv().await {
                    let seg = SegmentState {
                        index: 0,
                        start: 0,
                        end: total.saturating_sub(1),
                        downloaded: dl,
                        completed: false,
                    };
                    {
                        let mut list = mgr_prog.downloads.write().await;
                        if let Some(d) = list.iter_mut().find(|d| d.id == id_prog) {
                            d.downloaded_size = dl;
                            if total > 0 {
                                d.total_size = total;
                            }
                            d.speed_bps = speed;
                            d.eta_seconds = eta;
                            d.segments = vec![seg.clone()];
                        }
                    }
                    let evt = DownloadProgressEvent {
                        id: id_prog.clone(),
                        status: DownloadStatus::Downloading,
                        downloaded_size: dl,
                        total_size: total,
                        speed_bps: speed,
                        eta_seconds: eta,
                        segments: vec![seg],
                        error_message: None,
                    };
                    mgr_prog.emit_event("download-progress", &evt).await;
                }
            });

            let res = ytdlp::run_ytdlp_download(
                &item.url,
                fmt_id,
                item.is_audio_only,
                &save_path,
                cancel.clone(),
                move |dl, total, speed, eta| {
                    let _ = prog_tx.send((dl, total, speed, eta));
                },
            )
            .await;

            let _ = prog_task.await;
            self.active_tasks.write().await.remove(&id);

            match res {
                Ok(()) if cancel.is_cancelled() => {
                    let updated = {
                        let mut list = self.downloads.write().await;
                        let mut out = None;
                        if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                            d.status = DownloadStatus::Paused;
                            d.speed_bps = 0;
                            d.eta_seconds = None;
                            out = Some(d.clone());
                        }
                        let _ = self.storage.save_downloads(&list);
                        out
                    };
                    if let Some(d) = updated {
                        self.emit_event("download-updated", &d).await;
                    }
                }
                Ok(()) => {
                    let final_size = std::fs::metadata(&save_path)
                        .map(|m| m.len())
                        .unwrap_or(item.total_size);
                    let updated = {
                        let mut list = self.downloads.write().await;
                        let mut out = None;
                        if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                            d.total_size = final_size;
                            d.downloaded_size = final_size;
                            d.speed_bps = 0;
                            d.eta_seconds = Some(0);
                            d.status = DownloadStatus::Completed;
                            d.completed_at = Some(Utc::now());
                            d.segments = vec![SegmentState {
                                index: 0,
                                start: 0,
                                end: final_size.saturating_sub(1),
                                downloaded: final_size,
                                completed: true,
                            }];
                            out = Some(d.clone());
                        }
                        let _ = self.storage.save_downloads(&list);
                        out
                    };
                    if let Some(d) = updated {
                        self.emit_event("download-updated", &d).await;
                    }
                    self.process_queue(true).await;
                }
                Err(err) => {
                    self.finish_with_error(&id, err).await;
                    self.process_queue(false).await;
                }
            }
            return;
        }

        let part_path = PathBuf::from(&item.part_path);
        if let Some(parent) = part_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }

        // Create or open part file and pre-allocate if total_size is known
        let prep_res = async {
            let file = tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .read(true)
                .open(&part_path)
                .await
                .map_err(|e| format!("Failed to open part file: {}", e))?;

            if item.total_size > 0 {
                let meta = file.metadata().await.map_err(|e| e.to_string())?;
                if meta.len() != item.total_size {
                    file.set_len(item.total_size)
                        .await
                        .map_err(|e| format!("Failed to allocate file space: {}", e))?;
                }
            }
            Ok::<(), String>(())
        }
        .await;

        if let Err(err) = prep_res {
            self.finish_with_error(&id, err).await;
            return;
        }

        let seg_count = item.segments.len();
        let seg_starts: Arc<Vec<u64>> = Arc::new(item.segments.iter().map(|s| s.start).collect());
        let seg_ends: Arc<Vec<AtomicU64>> = Arc::new(
            item.segments
                .iter()
                .map(|s| AtomicU64::new(s.end))
                .collect(),
        );
        let seg_progress: Arc<Vec<AtomicU64>> = Arc::new(
            item.segments
                .iter()
                .map(|s| AtomicU64::new(s.downloaded))
                .collect(),
        );
        let seg_completed: Arc<Vec<AtomicU64>> = Arc::new(
            item.segments
                .iter()
                .map(|s| AtomicU64::new(if s.completed { 1 } else { 0 }))
                .collect(),
        );
        let stolen_bytes = Arc::new(AtomicU64::new(0));
        let steal_lock = Arc::new(tokio::sync::Mutex::new(()));

        // Spawn live progress reporter task
        let reporter_cancel = CancellationToken::new();
        let reporter_stop = reporter_cancel.clone();
        let mgr_rep = Arc::clone(&self);
        let id_rep = id.clone();
        let segs_template = item.segments.clone();
        let prog_rep = Arc::clone(&seg_progress);
        let ends_rep = Arc::clone(&seg_ends);
        let comp_rep = Arc::clone(&seg_completed);
        let stolen_rep = Arc::clone(&stolen_bytes);
        let total_size = item.total_size;

        let reporter_handle = tokio::spawn(async move {
            let mut last_bytes: u64 = prog_rep
                .iter()
                .map(|a| a.load(Ordering::Relaxed))
                .sum();
            let mut last_time = Instant::now();
            let mut ema_speed: f64 = 0.0;
            let mut ticks: u32 = 0;

            loop {
                tokio::select! {
                    _ = reporter_stop.cancelled() => break,
                    _ = tokio::time::sleep(Duration::from_millis(160)) => {}
                }

                let now = Instant::now();
                let dt = now.duration_since(last_time).as_secs_f64().max(0.05);
                let mut current_segments = segs_template.clone();
                let mut current_total: u64 = stolen_rep.load(Ordering::Relaxed);

                for (i, seg) in current_segments.iter_mut().enumerate() {
                    let dl = prog_rep[i].load(Ordering::Relaxed);
                    seg.downloaded = dl;
                    seg.end = ends_rep[i].load(Ordering::Relaxed);
                    seg.completed = comp_rep[i].load(Ordering::Relaxed) == 1;
                    current_total += dl;
                }

                let delta = current_total.saturating_sub(last_bytes);
                let instant_speed = delta as f64 / dt;
                ema_speed = if ema_speed == 0.0 {
                    instant_speed
                } else {
                    ema_speed * 0.65 + instant_speed * 0.35
                };
                let speed_bps = ema_speed.max(0.0) as u64;

                let eta_seconds = if total_size > 0 && speed_bps > 0 && current_total < total_size {
                    Some((total_size - current_total) / speed_bps)
                } else {
                    None
                };

                last_bytes = current_total;
                last_time = now;
                ticks += 1;

                // Update in-memory state
                {
                    let mut list = mgr_rep.downloads.write().await;
                    if let Some(d) = list.iter_mut().find(|d| d.id == id_rep) {
                        d.downloaded_size = current_total;
                        d.speed_bps = speed_bps;
                        d.eta_seconds = eta_seconds;
                        d.segments = current_segments.clone();
                        // Persist every ~2 seconds
                        if ticks % 12 == 0 {
                            let _ = mgr_rep.storage.save_downloads(&list);
                        }
                    }
                }

                let evt = DownloadProgressEvent {
                    id: id_rep.clone(),
                    status: DownloadStatus::Downloading,
                    downloaded_size: current_total,
                    total_size,
                    speed_bps,
                    eta_seconds,
                    segments: current_segments,
                    error_message: None,
                };
                mgr_rep.emit_event("download-progress", &evt).await;
            }
        });

        // Spawn segment worker tasks (with Auto-Retry + Dynamic Segmentation work-stealing!)
        let headers = Self::build_headers(&item.headers);
        let client_snapshot = self.http_client().await;
        let max_retries = self.settings.read().await.max_retries;
        let mut handles = Vec::with_capacity(seg_count);

        for seg in item.segments.clone() {
            if seg.completed {
                continue;
            }
            let client = client_snapshot.clone();
            let url = item.url.clone();
            let part_path = part_path.clone();
            let headers = headers.clone();
            let cancel = cancel.clone();
            let per_limiter = Arc::clone(&per_limiter);
            let global_limiter = Arc::clone(&self.global_limiter);
            let starts = Arc::clone(&seg_starts);
            let ends = Arc::clone(&seg_ends);
            let prog = Arc::clone(&seg_progress);
            let comp = Arc::clone(&seg_completed);
            let stolen = Arc::clone(&stolen_bytes);
            let s_lock = Arc::clone(&steal_lock);
            let accept_ranges = item.accept_ranges && item.total_size > 0;

            let handle = tokio::spawn(async move {
                download_segment_with_stealing(
                    client,
                    url,
                    part_path,
                    headers,
                    seg,
                    accept_ranges,
                    max_retries,
                    cancel,
                    per_limiter,
                    global_limiter,
                    starts,
                    ends,
                    prog,
                    comp,
                    stolen,
                    s_lock,
                )
                .await
            });
            handles.push(handle);
        }

        let mut first_error: Option<String> = None;
        for h in handles {
            match h.await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => {
                    if first_error.is_none() && !cancel.is_cancelled() {
                        first_error = Some(e);
                        cancel.cancel();
                    }
                }
                Err(join_err) => {
                    if first_error.is_none() && !cancel.is_cancelled() {
                        first_error = Some(format!("Task panicked: {}", join_err));
                        cancel.cancel();
                    }
                }
            }
        }

        // Stop reporter
        reporter_cancel.cancel();
        let _ = reporter_handle.await;

        // Snapshot final segment progress
        let mut final_segments = item.segments.clone();
        let mut total_downloaded: u64 = 0;
        let mut all_done = true;
        for (i, seg) in final_segments.iter_mut().enumerate() {
            seg.downloaded = seg_progress[i].load(Ordering::Relaxed);
            seg.completed = seg_completed[i].load(Ordering::Relaxed) == 1;
            total_downloaded += seg.downloaded;
            if !seg.completed {
                all_done = false;
            }
        }

        // Remove from active tasks
        self.active_tasks.write().await.remove(&id);

        if let Some(err) = first_error {
            let updated = {
                let mut list = self.downloads.write().await;
                let mut out = None;
                if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                    d.downloaded_size = total_downloaded;
                    d.segments = final_segments;
                    d.speed_bps = 0;
                    d.eta_seconds = None;
                    d.status = DownloadStatus::Failed;
                    d.error_message = Some(err);
                    out = Some(d.clone());
                }
                let _ = self.storage.save_downloads(&list);
                out
            };
            if let Some(d) = updated {
                self.emit_event("download-updated", &d).await;
            }
            return;
        }

        if cancel.is_cancelled() && !all_done {
            // Paused by user
            let updated = {
                let mut list = self.downloads.write().await;
                let mut out = None;
                if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                    d.downloaded_size = total_downloaded;
                    d.segments = final_segments;
                    d.speed_bps = 0;
                    d.eta_seconds = None;
                    d.status = DownloadStatus::Paused;
                    out = Some(d.clone());
                }
                let _ = self.storage.save_downloads(&list);
                out
            };
            if let Some(d) = updated {
                self.emit_event("download-updated", &d).await;
            }
            return;
        }

        // Completed: rename .sdpart -> final save_path
        let save_path = PathBuf::from(&item.save_path);
        if save_path.exists() {
            let _ = std::fs::remove_file(&save_path);
        }
        if let Err(e) = std::fs::rename(&part_path, &save_path) {
            // Fallback copy + remove across volumes if needed
            if let Err(copy_err) = std::fs::copy(&part_path, &save_path) {
                self.finish_with_error(
                    &id,
                    format!("Failed to finalize file: {} / {}", e, copy_err),
                )
                .await;
                return;
            }
            let _ = std::fs::remove_file(&part_path);
        }

        let final_total = if item.total_size > 0 {
            item.total_size
        } else {
            total_downloaded
        };

        let updated = {
            let mut list = self.downloads.write().await;
            let mut out = None;
            if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                d.total_size = final_total;
                d.downloaded_size = final_total;
                d.segments = final_segments;
                d.speed_bps = 0;
                d.eta_seconds = Some(0);
                d.status = DownloadStatus::Completed;
                d.completed_at = Some(Utc::now());
                d.error_message = None;
                out = Some(d.clone());
            }
            let _ = self.storage.save_downloads(&list);
            out
        };

        if let Some(d) = updated {
            self.emit_event("download-updated", &d).await;
        }
        self.process_queue(true).await;
    }

    async fn finish_with_error(&self, id: &str, err: String) {
        self.active_tasks.write().await.remove(id);
        let updated = {
            let mut list = self.downloads.write().await;
            let mut out = None;
            if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                d.status = DownloadStatus::Failed;
                d.speed_bps = 0;
                d.eta_seconds = None;
                d.error_message = Some(err);
                out = Some(d.clone());
            }
            let _ = self.storage.save_downloads(&list);
            out
        };
        if let Some(d) = updated {
            self.emit_event("download-updated", &d).await;
        }
    }

    pub async fn pause_download(&self, id: &str) -> Result<(), String> {
        if let Some(task) = self.active_tasks.read().await.get(id) {
            task.cancel.cancel();
        } else {
            let updated = {
                let mut list = self.downloads.write().await;
                let mut out = None;
                if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                    if d.status == DownloadStatus::Queued || d.status == DownloadStatus::Downloading
                    {
                        d.status = DownloadStatus::Paused;
                        d.speed_bps = 0;
                        d.eta_seconds = None;
                        out = Some(d.clone());
                    }
                }
                let _ = self.storage.save_downloads(&list);
                out
            };
            if let Some(d) = updated {
                self.emit_event("download-updated", &d).await;
            }
        }
        Ok(())
    }

    pub async fn resume_download(self: &Arc<Self>, id: &str) -> Result<(), String> {
        self.start_download(id).await
    }

    pub async fn retry_download(self: &Arc<Self>, id: &str) -> Result<(), String> {
        self.pause_download(id).await?;
        tokio::time::sleep(Duration::from_millis(120)).await;
        {
            let mut list = self.downloads.write().await;
            if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                d.error_message = None;
                // If non-resumable, reset segments
                if !d.accept_ranges {
                    d.downloaded_size = 0;
                    d.segments = build_segments(d.total_size, 1);
                }
            }
            let _ = self.storage.save_downloads(&list);
        }
        self.start_download(id).await
    }

    pub async fn pause_all(&self) -> Result<(), String> {
        let ids: Vec<String> = self.active_tasks.read().await.keys().cloned().collect();
        for id in ids {
            let _ = self.pause_download(&id).await;
        }
        Ok(())
    }

    pub async fn resume_all(self: &Arc<Self>) -> Result<(), String> {
        let ids: Vec<String> = self
            .downloads
            .read()
            .await
            .iter()
            .filter(|d| d.status == DownloadStatus::Paused || d.status == DownloadStatus::Queued)
            .map(|d| d.id.clone())
            .collect();
        for id in ids {
            let _ = self.start_download(&id).await;
        }
        Ok(())
    }

    pub async fn set_download_speed_limit(&self, id: &str, limit_bps: u64) -> Result<(), String> {
        if let Some(task) = self.active_tasks.read().await.get(id) {
            task.limiter.set_limit(limit_bps);
        }
        let updated = {
            let mut list = self.downloads.write().await;
            let mut out = None;
            if let Some(d) = list.iter_mut().find(|d| d.id == id) {
                d.speed_limit_bps = limit_bps;
                out = Some(d.clone());
            }
            let _ = self.storage.save_downloads(&list);
            out
        };
        if let Some(d) = updated {
            self.emit_event("download-updated", &d).await;
        }
        Ok(())
    }

    pub async fn remove_download(&self, id: &str, delete_file: bool) -> Result<(), String> {
        self.pause_download(id).await?;
        tokio::time::sleep(Duration::from_millis(120)).await;

        let removed = {
            let mut list = self.downloads.write().await;
            if let Some(pos) = list.iter().position(|d| d.id == id) {
                let item = list.remove(pos);
                let _ = self.storage.save_downloads(&list);
                Some(item)
            } else {
                None
            }
        };

        if let Some(item) = removed {
            let _ = std::fs::remove_file(&item.part_path);
            if delete_file {
                let _ = std::fs::remove_file(&item.save_path);
            }
            self.emit_event("download-removed", &serde_json::json!({ "id": id }))
                .await;
        }
        Ok(())
    }

    pub async fn start_link_refresh(&self, id: &str) -> Result<String, String> {
        let _ = self.pause_download(id).await;

        let (filename, page_url) = {
            let list = self.downloads.read().await;
            let item = list
                .iter()
                .find(|d| d.id == id)
                .ok_or_else(|| "Download not found".to_string())?;
            let page = item
                .headers
                .referer
                .as_deref()
                .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
                .unwrap_or(&item.url)
                .to_string();
            (item.filename.clone(), page)
        };

        {
            let mut guard = self.pending_refresh_id.write().await;
            *guard = Some(id.to_string());
        }

        // Open source page in default browser so user can click Download again
        #[cfg(target_os = "windows")]
        {
            let _ = std::process::Command::new("cmd")
                .args(["/C", "start", "", &page_url])
                .spawn();
        }
        #[cfg(target_os = "macos")]
        {
            let _ = std::process::Command::new("open").arg(&page_url).spawn();
        }
        #[cfg(target_os = "linux")]
        {
            let _ = std::process::Command::new("xdg-open").arg(&page_url).spawn();
        }

        self.emit_event(
            "refresh-waiting",
            &serde_json::json!({
                "id": id,
                "filename": filename,
                "page_url": page_url
            }),
        )
        .await;

        Ok(page_url)
    }

    pub async fn cancel_link_refresh(&self) {
        let mut guard = self.pending_refresh_id.write().await;
        *guard = None;
        drop(guard);
        self.emit_event("refresh-cancelled", &serde_json::json!({}))
            .await;
    }

    pub async fn take_pending_refresh_id(&self) -> Option<String> {
        let mut guard = self.pending_refresh_id.write().await;
        guard.take()
    }

    pub async fn apply_refreshed_link(
        self: &Arc<Self>,
        id: &str,
        new_url: String,
        new_cookie: Option<String>,
        new_referer: Option<String>,
        new_user_agent: Option<String>,
    ) -> Result<DownloadItem, String> {
        let _ = self.pause_download(id).await;
        tokio::time::sleep(Duration::from_millis(100)).await;

        let updated = {
            let mut list = self.downloads.write().await;
            let item = list
                .iter_mut()
                .find(|d| d.id == id)
                .ok_or_else(|| "Download not found".to_string())?;
            item.url = new_url;
            if new_cookie.is_some() {
                item.headers.cookie = new_cookie;
            }
            if new_referer.is_some() {
                item.headers.referer = new_referer;
            }
            if new_user_agent.is_some() {
                item.headers.user_agent = new_user_agent;
            }
            item.error_message = None;
            let cloned = item.clone();
            let _ = self.storage.save_downloads(&list);
            cloned
        };

        self.emit_event("refresh-completed", &updated).await;
        self.emit_event("download-updated", &updated).await;
        self.bring_to_front().await;

        // Automatically resume from the exact saved byte offset!
        let _ = self.start_download(id).await;
        Ok(updated)
    }

    pub async fn summary_stats(&self) -> (usize, u64) {
        let list = self.downloads.read().await;
        let active = list
            .iter()
            .filter(|d| d.status == DownloadStatus::Downloading)
            .count();
        let speed: u64 = list
            .iter()
            .filter(|d| d.status == DownloadStatus::Downloading)
            .map(|d| d.speed_bps)
            .sum();
        (active, speed)
    }
}

#[allow(clippy::too_many_arguments)]
async fn download_segment_with_stealing(
    client: Client,
    url: String,
    part_path: PathBuf,
    base_headers: HeaderMap,
    seg: SegmentState,
    accept_ranges: bool,
    max_retries: u8,
    cancel: CancellationToken,
    per_limiter: Arc<SpeedLimiter>,
    global_limiter: Arc<SpeedLimiter>,
    starts: Arc<Vec<u64>>,
    ends: Arc<Vec<AtomicU64>>,
    prog: Arc<Vec<AtomicU64>>,
    comp: Arc<Vec<AtomicU64>>,
    stolen_bytes: Arc<AtomicU64>,
    steal_lock: Arc<tokio::sync::Mutex<()>>,
) -> Result<(), String> {
    // 1) Download our assigned segment (respecting dynamic end shrinks + auto-retry)
    download_range_with_retry(
        &client,
        &url,
        &part_path,
        &base_headers,
        seg.start,
        Some(seg.index),
        seg.downloaded,
        ends[seg.index].load(Ordering::Relaxed),
        accept_ranges,
        max_retries,
        &cancel,
        &per_limiter,
        &global_limiter,
        &ends,
        &prog,
        &stolen_bytes,
    )
    .await?;

    if cancel.is_cancelled() {
        return Ok(());
    }
    comp[seg.index].store(1, Ordering::Relaxed);

    if !accept_ranges {
        return Ok(());
    }

    // 2) Dynamic Segmentation (Work-Stealing): help split any remaining active segment >= 1 MB!
    const MIN_STEAL_BYTES: u64 = 1_048_576; // 1 MB
    loop {
        if cancel.is_cancelled() {
            return Ok(());
        }

        let stolen_range = {
            let _guard = steal_lock.lock().await;
            let mut best: Option<(usize, u64, u64, u64)> = None; // (idx, remaining, cur_pos, cur_end)
            for i in 0..starts.len() {
                if comp[i].load(Ordering::Relaxed) == 1 {
                    continue;
                }
                let s = starts[i];
                let e = ends[i].load(Ordering::Relaxed);
                let dl = prog[i].load(Ordering::Relaxed);
                let cur_pos = s + dl;
                if e > cur_pos {
                    let remaining = e - cur_pos + 1;
                    if remaining >= MIN_STEAL_BYTES {
                        let better = match best {
                            None => true,
                            Some((_, prev_rem, _, _)) => remaining > prev_rem,
                        };
                        if better {
                            best = Some((i, remaining, cur_pos, e));
                        }
                    }
                }
            }

            if let Some((donor_idx, remaining, cur_pos, cur_end)) = best {
                let mid = cur_pos + (remaining / 2);
                ends[donor_idx].store(mid, Ordering::SeqCst);
                Some((mid + 1, cur_end))
            } else {
                None
            }
        };

        let Some((steal_start, steal_end)) = stolen_range else {
            return Ok(());
        };

        download_range_with_retry(
            &client,
            &url,
            &part_path,
            &base_headers,
            steal_start,
            None,
            0,
            steal_end,
            true,
            max_retries,
            &cancel,
            &per_limiter,
            &global_limiter,
            &ends,
            &prog,
            &stolen_bytes,
        )
        .await?;
    }
}

#[allow(clippy::too_many_arguments)]
async fn download_range_with_retry(
    client: &Client,
    url: &str,
    part_path: &PathBuf,
    base_headers: &HeaderMap,
    range_origin: u64,
    seg_index: Option<usize>,
    initial_downloaded: u64,
    fixed_end: u64,
    accept_ranges: bool,
    max_retries: u8,
    cancel: &CancellationToken,
    per_limiter: &Arc<SpeedLimiter>,
    global_limiter: &Arc<SpeedLimiter>,
    ends: &Arc<Vec<AtomicU64>>,
    prog: &Arc<Vec<AtomicU64>>,
    stolen_bytes: &Arc<AtomicU64>,
) -> Result<(), String> {
    let mut downloaded = initial_downloaded;
    let mut attempt: u8 = 0;

    loop {
        let current_end = match seg_index {
            Some(idx) => ends[idx].load(Ordering::SeqCst),
            None => fixed_end,
        };

        if accept_ranges && current_end >= range_origin {
            let target_len = current_end - range_origin + 1;
            if downloaded >= target_len {
                return Ok(());
            }
        }

        let res = download_range_once(
            client,
            url,
            part_path,
            base_headers,
            range_origin,
            seg_index,
            &mut downloaded,
            current_end,
            accept_ranges,
            cancel,
            per_limiter,
            global_limiter,
            ends,
            prog,
            stolen_bytes,
        )
        .await;

        match res {
            Ok(()) => return Ok(()),
            Err(err) => {
                if cancel.is_cancelled() {
                    return Ok(());
                }
                // Only auto-retry transient errors (network/stream/429/5xx)
                let retryable = err.starts_with("Network error:")
                    || err.starts_with("Stream error:")
                    || err.contains("429")
                    || err.contains("500")
                    || err.contains("502")
                    || err.contains("503")
                    || err.contains("504");

                if !retryable || attempt >= max_retries {
                    return Err(err);
                }

                let backoff_secs = 1u64 << attempt.min(4); // 1s, 2s, 4s, 8s, 16s
                attempt += 1;
                tokio::select! {
                    _ = cancel.cancelled() => return Ok(()),
                    _ = tokio::time::sleep(Duration::from_secs(backoff_secs)) => {}
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn download_range_once(
    client: &Client,
    url: &str,
    part_path: &PathBuf,
    base_headers: &HeaderMap,
    range_origin: u64,
    seg_index: Option<usize>,
    downloaded: &mut u64,
    initial_end: u64,
    accept_ranges: bool,
    cancel: &CancellationToken,
    per_limiter: &Arc<SpeedLimiter>,
    global_limiter: &Arc<SpeedLimiter>,
    ends: &Arc<Vec<AtomicU64>>,
    prog: &Arc<Vec<AtomicU64>>,
    stolen_bytes: &Arc<AtomicU64>,
) -> Result<(), String> {
    let mut req_headers = base_headers.clone();
    let write_offset = if accept_ranges {
        let range_start = range_origin + *downloaded;
        if range_start > initial_end {
            return Ok(());
        }
        let range_val = format!("bytes={}-{}", range_start, initial_end);
        req_headers.insert(
            RANGE,
            HeaderValue::from_str(&range_val).map_err(|e| e.to_string())?,
        );
        range_start
    } else {
        *downloaded = 0;
        if let Some(idx) = seg_index {
            prog[idx].store(0, Ordering::Relaxed);
        }
        0
    };

    let resp = tokio::select! {
        _ = cancel.cancelled() => return Ok(()),
        res = client.get(url).headers(req_headers).send() => {
            res.map_err(|e| format!("Network error: {}", e))?
        }
    };

    if !resp.status().is_success() && resp.status().as_u16() != 206 {
        return Err(format!("HTTP error {}", resp.status()));
    }

    // HTML Guard: prevent silently saving an HTML landing/error page as a binary archive/video
    let resp_ct = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok());
    let part_name = part_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .trim_end_matches(".sdpart");
    if resolver::is_unexpected_html(resp_ct, part_name) {
        return Err(
            "Sunucu dosya yerine HTML sayfası döndürdü (buton/doğrulama gerekiyor) — Linki Yenile ile tarayıcıda açın."
                .to_string(),
        );
    }

    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .open(part_path)
        .await
        .map_err(|e| format!("File open error: {}", e))?;

    file.seek(std::io::SeekFrom::Start(write_offset))
        .await
        .map_err(|e| format!("File seek error: {}", e))?;

    let mut stream = resp.bytes_stream();

    loop {
        let next_chunk = tokio::select! {
            _ = cancel.cancelled() => {
                let _ = file.flush().await;
                return Ok(());
            }
            item = stream.next() => item
        };

        match next_chunk {
            Some(Ok(bytes)) => {
                if bytes.is_empty() {
                    continue;
                }

                // Check if our end bound was shrunk by a work-stealing helper
                let write_slice: &[u8] = if accept_ranges {
                    let dyn_end = match seg_index {
                        Some(idx) => ends[idx].load(Ordering::SeqCst),
                        None => initial_end,
                    };
                    let cur_offset = range_origin + *downloaded;
                    if cur_offset > dyn_end {
                        let _ = file.flush().await;
                        return Ok(());
                    }
                    let max_allowed = (dyn_end - cur_offset + 1) as usize;
                    if bytes.len() > max_allowed {
                        &bytes[..max_allowed]
                    } else {
                        &bytes
                    }
                } else {
                    &bytes
                };

                let len = write_slice.len();
                per_limiter.acquire(len).await;
                global_limiter.acquire(len).await;

                if cancel.is_cancelled() {
                    let _ = file.flush().await;
                    return Ok(());
                }

                file.write_all(write_slice)
                    .await
                    .map_err(|e| format!("Disk write error: {}", e))?;

                *downloaded += len as u64;
                if let Some(idx) = seg_index {
                    prog[idx].store(*downloaded, Ordering::Relaxed);
                } else {
                    stolen_bytes.fetch_add(len as u64, Ordering::Relaxed);
                }

                // Stop cleanly if we reached our (possibly shrunk) dynamic end bound
                if accept_ranges {
                    let dyn_end = match seg_index {
                        Some(idx) => ends[idx].load(Ordering::SeqCst),
                        None => initial_end,
                    };
                    if range_origin + *downloaded > dyn_end {
                        file.flush()
                            .await
                            .map_err(|e| format!("Disk flush error: {}", e))?;
                        return Ok(());
                    }
                }
            }
            Some(Err(e)) => {
                let _ = file.flush().await;
                return Err(format!("Stream error: {}", e));
            }
            None => {
                file.flush()
                    .await
                    .map_err(|e| format!("Disk flush error: {}", e))?;
                return Ok(());
            }
        }
    }
}

fn build_segments(total_size: u64, count: usize) -> Vec<SegmentState> {
    if total_size == 0 || count <= 1 {
        return vec![SegmentState {
            index: 0,
            start: 0,
            end: total_size.saturating_sub(1),
            downloaded: 0,
            completed: false,
        }];
    }

    let chunk_size = total_size / count as u64;
    let mut segments = Vec::with_capacity(count);
    for i in 0..count {
        let start = i as u64 * chunk_size;
        let end = if i == count - 1 {
            total_size - 1
        } else {
            (i as u64 + 1) * chunk_size - 1
        };
        segments.push(SegmentState {
            index: i,
            start,
            end,
            downloaded: 0,
            completed: false,
        });
    }
    segments
}

fn extract_filename(content_disposition: Option<&str>, url_str: &str) -> String {
    if let Some(cd) = content_disposition {
        // Check filename*=UTF-8''...
        for part in cd.split(';') {
            let trimmed = part.trim();
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("filename*=") {
                let val = &trimmed[10..];
                let raw = val.split("''").nth(1).unwrap_or(val);
                let decoded = percent_decode(raw);
                if !decoded.trim().is_empty() {
                    return sanitize_filename(&decoded);
                }
            }
        }
        for part in cd.split(';') {
            let trimmed = part.trim();
            let lower = trimmed.to_ascii_lowercase();
            if lower.starts_with("filename=") {
                let val = &trimmed[9..];
                let decoded = percent_decode(val.trim_matches('"'));
                if !decoded.trim().is_empty() {
                    return sanitize_filename(&decoded);
                }
            }
        }
    }

    if let Ok(parsed) = Url::parse(url_str) {
        if let Some(segments) = parsed.path_segments() {
            if let Some(last) = segments.last().filter(|s| !s.is_empty()) {
                let decoded = percent_decode(last);
                if !decoded.trim().is_empty() {
                    return sanitize_filename(&decoded);
                }
            }
        }
    }

    "download.bin".to_string()
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h1), Some(h2)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((h1 << 4) | h2);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn resolve_unique_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() && !PathBuf::from(format!("{}.sdpart", candidate.to_string_lossy())).exists() {
        return candidate;
    }

    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("download");
    let ext = path.extension().and_then(|e| e.to_str());

    for n in 1..10_000 {
        let next_name = match ext {
            Some(e) => format!("{} ({}).{}", stem, n, e),
            None => format!("{} ({})", stem, n),
        };
        let next_path = dir.join(&next_name);
        if !next_path.exists()
            && !PathBuf::from(format!("{}.sdpart", next_path.to_string_lossy())).exists()
        {
            return next_path;
        }
    }
    candidate
}
