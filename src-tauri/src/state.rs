use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::AtomicBool,
    Arc, Mutex,
};
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub kind: String, // "loopback" | "microphone"
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureConfig {
    pub source_kind: String, // "loopback" | "microphone"
    pub device_id: Option<String>,
    pub source_lang: String, // "auto", "en", "ja", "tr", etc.
    pub translate_enabled: bool,
    pub target_lang: String, // "tr", "en", etc.
    pub vad_threshold: f32,  // 0.002 .. 0.15
    pub window_seconds: f32, // 2.0 .. 4.0
    pub model_id: String,    // "tiny" | "base" | "small"
}

impl Default for CaptureConfig {
    fn default() -> Self {
        Self {
            source_kind: "loopback".to_string(),
            device_id: None,
            source_lang: "auto".to_string(),
            translate_enabled: true,
            target_lang: "tr".to_string(),
            vad_threshold: 0.015,
            window_seconds: 3.0,
            model_id: "base".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverlayConfig {
    pub display_mode: String, // "dual" | "translated" | "original"
    pub font_size: u32,
    pub bg_opacity: f32,
    pub text_color: String,
    pub translation_color: String,
    pub max_lines: u8,
    pub visible: bool,
    pub locked: bool,
}

impl Default for OverlayConfig {
    fn default() -> Self {
        Self {
            display_mode: "dual".to_string(),
            font_size: 24,
            bg_opacity: 0.72,
            text_color: "#f8fafc".to_string(),
            translation_color: "#38bdf8".to_string(),
            max_lines: 2,
            visible: true,
            locked: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptEntry {
    pub id: String,
    pub timestamp_ms: i64,
    pub start_ms: u64,
    pub end_ms: u64,
    pub time_label: String,
    pub original: String,
    pub translated: Option<String>,
    pub source_lang: String,
    pub target_lang: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub filename: String,
    pub size_mb: u32,
    pub installed: bool,
    pub file_size_bytes: u64,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub engine_installed: bool,
    pub engine_path: String,
    pub models_dir: String,
    pub models: Vec<ModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub id: String,
    pub downloaded: u64,
    pub total: u64,
    pub percent: f32,
    pub status: String, // "downloading" | "extracting" | "done" | "error"
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioLevelPayload {
    pub rms: f32,
    pub speaking: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureStatusPayload {
    pub running: bool,
    pub message: String,
}

pub struct AppState {
    pub capture_config: Arc<RwLock<CaptureConfig>>,
    pub overlay_config: Arc<RwLock<OverlayConfig>>,
    pub transcripts: Arc<Mutex<Vec<TranscriptEntry>>>,
    pub is_capturing: Arc<AtomicBool>,
    pub stop_signal: Arc<AtomicBool>,
    pub http_client: reqwest::Client,
}

impl AppState {
    pub fn new() -> Self {
        let http_client = reqwest::Client::builder()
            .user_agent("StreamSub/1.0 (Windows; Tauri)")
            .build()
            .unwrap_or_default();

        Self {
            capture_config: Arc::new(RwLock::new(CaptureConfig::default())),
            overlay_config: Arc::new(RwLock::new(OverlayConfig::default())),
            transcripts: Arc::new(Mutex::new(Vec::new())),
            is_capturing: Arc::new(AtomicBool::new(false)),
            stop_signal: Arc::new(AtomicBool::new(false)),
            http_client,
        }
    }
}
