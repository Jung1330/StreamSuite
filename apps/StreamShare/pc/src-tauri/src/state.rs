use rand::Rng;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tauri::AppHandle;
use tokio::sync::{oneshot, RwLock};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalDeviceInfo {
    pub device_id: String,
    pub name: String,
    pub os: String,
    pub ip: String,
    pub port: u16,
    pub pin: String,
    pub qr_url: String,
    pub save_dir: String,
    pub auto_accept_trusted: bool,
    pub trusted_device_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PeerDevice {
    pub device_id: String,
    pub name: String,
    pub os: String,
    pub ip: String,
    pub port: u16,
    pub pin_required: bool,
    pub webdrop: bool,
    pub version: String,
    pub trusted: bool,
    pub manual: bool,
    pub pin: Option<String>,
    pub session_token: Option<String>,
    #[serde(skip)]
    pub last_seen: Option<Instant>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WebDropFile {
    pub id: String,
    pub name: String,
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone)]
pub struct ApprovedTransfer {
    pub sender_name: String,
}

pub struct PendingDecision {
    pub sender_id: String,
    pub responder: oneshot::Sender<bool>,
}

pub struct InnerState {
    pub device_id: String,
    pub name: String,
    pub ip: String,
    pub port: u16,
    pub pin: String,
    pub save_dir: PathBuf,
    pub auto_accept_trusted: bool,
    pub trusted_devices: HashSet<String>,
    pub session_tokens: HashMap<String, String>, // token -> device_id
    pub peers: HashMap<String, PeerDevice>,
    pub pending_decisions: HashMap<String, PendingDecision>,
    pub approved_transfers: HashMap<String, ApprovedTransfer>,
    pub webdrop_files: Vec<WebDropFile>,
}

#[derive(Clone)]
pub struct AppState {
    pub inner: Arc<RwLock<InnerState>>,
    pub app_handle: AppHandle,
}

impl AppState {
    pub fn new(app_handle: AppHandle, port: u16) -> Self {
        let name = hostname::get()
            .ok()
            .and_then(|h| h.into_string().ok())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "StreamShare-PC".to_string());

        let ip = detect_best_local_ip();

        let save_dir = dirs::download_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("StreamShare");
        let _ = std::fs::create_dir_all(&save_dir);

        let inner = InnerState {
            device_id: Uuid::new_v4().to_string(),
            name,
            ip,
            port,
            pin: generate_pin(),
            save_dir,
            auto_accept_trusted: true,
            trusted_devices: HashSet::new(),
            session_tokens: HashMap::new(),
            peers: HashMap::new(),
            pending_decisions: HashMap::new(),
            approved_transfers: HashMap::new(),
            webdrop_files: Vec::new(),
        };

        Self {
            inner: Arc::new(RwLock::new(inner)),
            app_handle,
        }
    }

    pub async fn local_info(&self) -> LocalDeviceInfo {
        let fresh_ip = detect_best_local_ip();
        let mut s = self.inner.write().await;
        s.ip = fresh_ip;
        LocalDeviceInfo {
            device_id: s.device_id.clone(),
            name: s.name.clone(),
            os: "windows".to_string(),
            ip: s.ip.clone(),
            port: s.port,
            pin: s.pin.clone(),
            qr_url: format!("http://{}:{}/?pin={}", s.ip, s.port, s.pin),
            save_dir: s.save_dir.to_string_lossy().to_string(),
            auto_accept_trusted: s.auto_accept_trusted,
            trusted_device_ids: s.trusted_devices.iter().cloned().collect(),
        }
    }

    pub async fn verify_auth(&self, pin: Option<&str>, token: Option<&str>) -> bool {
        let s = self.inner.read().await;
        if let Some(p) = pin {
            if p == s.pin {
                return true;
            }
        }
        if let Some(t) = token {
            if s.session_tokens.contains_key(t) {
                return true;
            }
        }
        false
    }
}

pub fn generate_pin() -> String {
    let mut rng = rand::thread_rng();
    format!("{:04}", rng.gen_range(0..10000))
}

fn is_virtual_iface(name: &str) -> bool {
    let n = name.to_lowercase();
    n.contains("vethernet")
        || n.contains("wsl")
        || n.contains("hyper-v")
        || n.contains("virtualbox")
        || n.contains("vmware")
        || n.contains("docker")
        || n.contains("tailscale")
        || n.contains("zerotier")
        || n.contains("loopback")
        || n.contains("bluetooth")
}

pub fn list_lan_ipv4s() -> Vec<std::net::Ipv4Addr> {
    let mut scored: Vec<(i32, std::net::Ipv4Addr)> = Vec::new();
    if let Ok(ifaces) = local_ip_address::list_afinet_netifas() {
        for (name, ip) in ifaces {
            if let std::net::IpAddr::V4(v4) = ip {
                if v4.is_loopback() || v4.is_link_local() || v4.is_unspecified() {
                    continue;
                }
                if is_virtual_iface(&name) {
                    continue;
                }
                let oct = v4.octets();
                let mut score = 0;
                let n = name.to_lowercase();
                if n.contains("wi-fi") || n.contains("wifi") || n.contains("wlan") || n.contains("wireless") {
                    score += 50;
                }
                if oct[0] == 192 && oct[1] == 168 {
                    score += 30;
                } else if oct[0] == 10 {
                    score += 20;
                } else if oct[0] == 172 && (16..=31).contains(&oct[1]) {
                    score += 15;
                }
                scored.push((score, v4));
            }
        }
    }
    scored.sort_by(|a, b| b.0.cmp(&a.0));
    scored.into_iter().map(|(_, ip)| ip).collect()
}

pub fn detect_best_local_ip() -> String {
    if let Some(ip) = list_lan_ipv4s().first() {
        return ip.to_string();
    }
    local_ip_address::local_ip()
        .map(|ip| ip.to_string())
        .unwrap_or_else(|_| "127.0.0.1".to_string())
}
