use crate::ytdlp::MediaFormatOption;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DownloadStatus {
    Queued,
    Downloading,
    Paused,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    Programs,
    Videos,
    Archives,
    Documents,
    Music,
    Other,
}

impl Category {
    pub fn folder_name(&self) -> &'static str {
        match self {
            Category::Programs => "Programlar",
            Category::Videos => "Videolar",
            Category::Archives => "Arşivler",
            Category::Documents => "Belgeler",
            Category::Music => "Müzik",
            Category::Other => "Diğer",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SegmentState {
    pub index: usize,
    pub start: u64,
    /// Inclusive end byte. If total_size is unknown (single-stream), end is 0.
    pub end: u64,
    pub downloaded: u64,
    pub completed: bool,
}

impl SegmentState {
    pub fn total_bytes(&self) -> u64 {
        if self.end == 0 && self.start == 0 {
            0
        } else if self.end >= self.start {
            self.end - self.start + 1
        } else {
            0
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CustomHeaders {
    #[serde(default)]
    pub cookie: Option<String>,
    #[serde(default)]
    pub referer: Option<String>,
    #[serde(default)]
    pub user_agent: Option<String>,
    #[serde(default)]
    pub extra: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadItem {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub save_path: String,
    pub part_path: String,
    pub category: Category,
    pub status: DownloadStatus,
    pub total_size: u64,
    pub downloaded_size: u64,
    pub speed_bps: u64,
    pub eta_seconds: Option<u64>,
    pub accept_ranges: bool,
    pub segment_count: usize,
    pub segments: Vec<SegmentState>,
    /// Per-download speed limit in bytes/sec (0 = unlimited)
    pub speed_limit_bps: u64,
    pub headers: CustomHeaders,
    pub error_message: Option<String>,
    pub created_at: DateTime<Utc>,
    pub completed_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub format_id: Option<String>,
    #[serde(default)]
    pub is_audio_only: bool,
}

fn default_true() -> bool {
    true
}

fn default_retry_count() -> u8 {
    4
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PostAction {
    None,
    Sleep,
    Shutdown,
}

impl Default for PostAction {
    fn default() -> Self {
        PostAction::None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub download_dir: String,
    pub default_segments: usize,
    /// Global speed limit in bytes/sec (0 = unlimited)
    pub global_speed_limit_bps: u64,
    pub auto_categorize: bool,
    pub max_concurrent_downloads: usize,
    pub language: String,
    pub minimize_to_tray: bool,
    pub api_port: u16,
    #[serde(default = "default_true")]
    pub confirm_browser_downloads: bool,
    #[serde(default)]
    pub start_with_windows: bool,
    #[serde(default = "default_true")]
    pub start_minimized: bool,
    #[serde(default)]
    pub auto_resume_on_startup: bool,
    #[serde(default)]
    pub clipboard_monitor: bool,
    #[serde(default = "default_true")]
    pub play_sound_on_complete: bool,
    #[serde(default = "default_retry_count")]
    pub max_retries: u8,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default)]
    pub post_action: PostAction,
}

impl Default for AppSettings {
    fn default() -> Self {
        let default_dir = dirs::download_dir()
            .unwrap_or_else(|| std::env::current_dir().unwrap_or_default())
            .join("StreamDownloader");

        Self {
            download_dir: default_dir.to_string_lossy().to_string(),
            default_segments: 8,
            global_speed_limit_bps: 0,
            auto_categorize: true,
            max_concurrent_downloads: 3,
            language: "tr".to_string(),
            minimize_to_tray: true,
            api_port: 45990,
            confirm_browser_downloads: true,
            start_with_windows: false,
            start_minimized: true,
            auto_resume_on_startup: false,
            clipboard_monitor: false,
            play_sound_on_complete: true,
            max_retries: 4,
            proxy_url: String::new(),
            post_action: PostAction::None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchLinkItem {
    pub url: String,
    pub filename: Option<String>,
    pub referer: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadPromptPayload {
    pub url: String,
    pub filename: String,
    pub total_size: u64,
    pub accept_ranges: bool,
    pub category: Category,
    pub save_dir: String,
    pub cookie: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    #[serde(default)]
    pub formats: Vec<MediaFormatOption>,
    #[serde(default)]
    pub format_id: Option<String>,
    #[serde(default)]
    pub is_audio_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddDownloadRequest {
    pub url: String,
    pub filename: Option<String>,
    pub save_dir: Option<String>,
    pub segments: Option<usize>,
    pub speed_limit_bps: Option<u64>,
    pub cookie: Option<String>,
    pub referer: Option<String>,
    pub user_agent: Option<String>,
    pub auto_start: Option<bool>,
    #[serde(default)]
    pub format_id: Option<String>,
    #[serde(default)]
    pub is_audio_only: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProbeResult {
    pub url: String,
    pub filename: String,
    pub total_size: u64,
    pub accept_ranges: bool,
    pub content_type: Option<String>,
    pub category: Category,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadProgressEvent {
    pub id: String,
    pub status: DownloadStatus,
    pub downloaded_size: u64,
    pub total_size: u64,
    pub speed_bps: u64,
    pub eta_seconds: Option<u64>,
    pub segments: Vec<SegmentState>,
    pub error_message: Option<String>,
}
