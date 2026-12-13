use serde::{Deserialize, Serialize};

pub const PIPE_NAME: &str = r"\\.\pipe\StreamLimitPC";
pub const SERVICE_NAME: &str = "StreamLimitPCService";
pub const SERVICE_DISPLAY_NAME: &str = "StreamLimitPC Ağ İzolasyon Servisi";
pub const SERVICE_DESCRIPTION: &str =
    "Seçili uygulamalar dışındaki tüm ağ erişimini Windows Filtering Platform (WFP) ile güvenli biçimde engeller.";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WhitelistEntry {
    pub path: String,
    pub display_name: String,
    pub enabled: bool,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub description: String,
    pub accent: String,
    pub entries: Vec<WhitelistEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SystemProtectionConfig {
    /// Master switch for essential OS network protection (DNS, DHCP, ICMP)
    pub protect_system_critical: bool,
    /// Allow Windows DNS Client (svchost.exe -> port 53 TCP/UDP)
    pub allow_dns: bool,
    /// Allow DHCP lease renewal (UDP 67/68 IPv4, 546/547 IPv6)
    pub allow_dhcp: bool,
    /// Allow ICMP / IPv6 NDP (path MTU & neighbor discovery)
    pub allow_icmp: bool,
    /// Allow private LAN subnets (RFC1918 + link-local) e.g. for NDI / NAS / router UI
    pub allow_lan: bool,
    /// Immediately terminate active non-whitelisted IPv4 TCP connections on lockdown enable
    pub kill_existing_tcp: bool,
}

impl Default for SystemProtectionConfig {
    fn default() -> Self {
        Self {
            protect_system_critical: true,
            allow_dns: true,
            allow_dhcp: true,
            allow_icmp: true,
            allow_lan: false,
            kill_existing_tcp: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub active_profile_id: String,
    pub profiles: Vec<Profile>,
    pub system_protection: SystemProtectionConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunningAppInfo {
    pub path: String,
    pub exe_name: String,
    pub display_name: String,
    pub pids: Vec<u32>,
    pub tcp_connections: u32,
    pub udp_endpoints: u32,
    pub is_system: bool,
    pub is_vpn_helper: bool,
    pub icon_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockedEvent {
    pub id: u64,
    pub timestamp: String,
    pub app_path: String,
    pub exe_name: String,
    pub remote_ip: String,
    pub remote_port: u16,
    pub protocol: String,
    pub direction: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockedAppSummary {
    pub app_path: String,
    pub exe_name: String,
    pub count: u64,
    pub last_seen: String,
    pub last_remote: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockedFeedSnapshot {
    pub total_blocked: u64,
    pub events: Vec<BlockedEvent>,
    pub summaries: Vec<BlockedAppSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BandwidthSnapshot {
    pub download_bps: u64,
    pub upload_bps: u64,
    pub total_rx_bytes: u64,
    pub total_tx_bytes: u64,
    pub active_interface: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineStatus {
    pub lockdown_active: bool,
    pub lockdown_since: Option<String>,
    pub service_mode: String,
    pub service_pid: u32,
    pub active_filter_count: usize,
    pub allowed_app_count: usize,
    pub total_blocked_events: u64,
    pub wfp_session_active: bool,
    pub active_profile_id: String,
    pub active_profile_name: String,
    pub last_killed_tcp_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum IpcRequest {
    Ping,
    GetStatus,
    GetConfig,
    EnableLockdown,
    DisableLockdown,
    SetActiveProfile {
        profile_id: String,
    },
    CreateProfile {
        name: String,
        description: String,
        accent: String,
    },
    DeleteProfile {
        profile_id: String,
    },
    AddWhitelistApp {
        path: String,
        display_name: Option<String>,
    },
    AddWhitelistFolder {
        folder_or_exe_path: String,
    },
    RemoveWhitelistApp {
        path: String,
    },
    ToggleWhitelistApp {
        path: String,
        enabled: bool,
    },
    UpdateSystemProtection {
        config: SystemProtectionConfig,
    },
    ListRunningApps {
        include_icons: bool,
    },
    GetBlockedFeed,
    ClearBlockedFeed,
    GetBandwidth,
    ShutdownService,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum IpcResponse {
    Ok { data: serde_json::Value },
    Error { message: String },
}

impl IpcResponse {
    pub fn ok<T: Serialize>(value: &T) -> Self {
        match serde_json::to_value(value) {
            Ok(data) => Self::Ok { data },
            Err(err) => Self::Error {
                message: format!("JSON serileştirme hatası: {err}"),
            },
        }
    }

    pub fn err(msg: impl Into<String>) -> Self {
        Self::Error {
            message: msg.into(),
        }
    }
}

/// Normalize Windows paths consistently for deduplication/comparisons.
pub fn normalize_exe_path(path: &str) -> String {
    let trimmed = path.trim().trim_matches('"');
    let stripped = trimmed.strip_prefix(r"\\?\").unwrap_or(trimmed);
    stripped.replace('/', r"\")
}

pub fn path_eq_ci(a: &str, b: &str) -> bool {
    normalize_exe_path(a).eq_ignore_ascii_case(&normalize_exe_path(b))
}

pub fn exe_name_from_path(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}
