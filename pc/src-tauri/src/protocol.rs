use serde::{Deserialize, Serialize};

pub const PROTOCOL_ID: &str = "streamshare/1";
pub const APP_VERSION: &str = "1.0.0";
pub const UDP_DISCOVERY_PORT: u16 = 45890;
pub const DEFAULT_HTTP_PORT: u16 = 45891;
pub const STREAM_CHUNK_SIZE: usize = 128 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveryPacket {
    pub protocol: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub device_id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub os: String,
    #[serde(default)]
    pub ip: String,
    #[serde(default)]
    pub port: u16,
    #[serde(default = "default_true")]
    pub pin_required: bool,
    #[serde(default = "default_true")]
    pub webdrop: bool,
    #[serde(default)]
    pub version: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceInfoResponse {
    pub protocol: String,
    pub device_id: String,
    pub name: String,
    pub os: String,
    pub port: u16,
    pub pin_required: bool,
    pub webdrop: bool,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairRequest {
    pub device_id: String,
    pub name: String,
    pub os: String,
    pub pin: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os: Option<String>,
    #[serde(default)]
    pub trusted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferFileMeta {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub relative_path: Option<String>,
    pub size: u64,
    #[serde(default)]
    pub mime: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub is_archive: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferOfferRequest {
    pub transfer_id: String,
    pub sender_id: String,
    pub sender_name: String,
    pub sender_os: String,
    pub files: Vec<TransferFileMeta>,
    pub total_size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferOfferResponse {
    pub accepted: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transfer_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendFileResponse {
    pub ok: bool,
    pub file_id: String,
    pub bytes_written: u64,
    pub sha256: String,
    pub verified: bool,
    pub saved_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipboardPayload {
    pub sender_id: String,
    pub sender_name: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransferProgressEvent {
    pub transfer_id: String,
    pub file_id: String,
    pub file_name: String,
    pub direction: String,
    pub peer_name: String,
    pub bytes_transferred: u64,
    pub total_bytes: u64,
    pub speed_mbps: f64,
    pub percent: f64,
    pub eta_seconds: f64,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verified: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
