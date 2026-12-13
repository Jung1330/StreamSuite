use chrono::Utc;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use streamlimit_core::bandwidth::BandwidthMonitor;
use streamlimit_core::process::{get_exe_display_name, list_running_apps};
use streamlimit_core::protocol::{
    exe_name_from_path, AppConfig, BlockedAppSummary, BlockedEvent, BlockedFeedSnapshot,
    EngineStatus, IpcRequest, IpcResponse,
};
use streamlimit_core::tcp_killer::terminate_non_whitelisted_tcp;
use streamlimit_core::wfp::WfpEngine;

const MAX_BLOCKED_EVENTS: usize = 250;

#[derive(Default)]
pub struct BlockedFeedStore {
    pub total_blocked: u64,
    pub events: VecDeque<BlockedEvent>,
    pub summaries: HashMap<String, BlockedAppSummary>,
}

impl BlockedFeedStore {
    pub fn record(&mut self, ev: BlockedEvent) {
        self.total_blocked = self.total_blocked.saturating_add(1);
        let key = ev.app_path.to_ascii_lowercase();
        let last_remote = if ev.remote_port > 0 {
            format!("{}:{} ({})", ev.remote_ip, ev.remote_port, ev.protocol)
        } else {
            format!("{} ({})", ev.remote_ip, ev.protocol)
        };

        self.summaries
            .entry(key)
            .and_modify(|s| {
                s.count = s.count.saturating_add(1);
                s.last_seen = ev.timestamp.clone();
                s.last_remote = last_remote.clone();
            })
            .or_insert_with(|| BlockedAppSummary {
                app_path: ev.app_path.clone(),
                exe_name: ev.exe_name.clone(),
                count: 1,
                last_seen: ev.timestamp.clone(),
                last_remote,
            });

        self.events.push_front(ev);
        while self.events.len() > MAX_BLOCKED_EVENTS {
            self.events.pop_back();
        }
    }

    pub fn clear(&mut self) {
        self.total_blocked = 0;
        self.events.clear();
        self.summaries.clear();
    }

    pub fn snapshot(&self) -> BlockedFeedSnapshot {
        let mut summaries: Vec<BlockedAppSummary> = self.summaries.values().cloned().collect();
        summaries.sort_by(|a, b| b.count.cmp(&a.count));
        BlockedFeedSnapshot {
            total_blocked: self.total_blocked,
            events: self.events.iter().cloned().collect(),
            summaries,
        }
    }
}

pub struct EngineState {
    config: AppConfig,
    wfp: Option<WfpEngine>,
    lockdown_active: bool,
    lockdown_since: Option<String>,
    last_killed_tcp_count: usize,
    service_mode: String,
    bandwidth: BandwidthMonitor,
    blocked_feed: Arc<Mutex<BlockedFeedStore>>,
    shutdown_flag: Arc<AtomicBool>,
}

impl EngineState {
    pub fn new(service_mode: String, shutdown_flag: Arc<AtomicBool>) -> Self {
        let config = AppConfig::load();
        Self {
            config,
            wfp: None,
            lockdown_active: false,
            lockdown_since: None,
            last_killed_tcp_count: 0,
            service_mode,
            bandwidth: BandwidthMonitor::new(),
            blocked_feed: Arc::new(Mutex::new(BlockedFeedStore::default())),
            shutdown_flag,
        }
    }

    pub fn shutdown_cleanup(&mut self) {
        self.lockdown_active = false;
        self.lockdown_since = None;
        if let Some(mut engine) = self.wfp.take() {
            let _ = engine.clear_all_filters();
            drop(engine);
        }
    }

    pub fn handle_request(&mut self, req: IpcRequest) -> IpcResponse {
        match req {
            IpcRequest::Ping => IpcResponse::ok(&serde_json::json!({
                "pong": true,
                "pid": std::process::id(),
                "mode": self.service_mode,
            })),

            IpcRequest::GetStatus => IpcResponse::ok(&self.build_status()),

            IpcRequest::GetConfig => IpcResponse::ok(&self.config),

            IpcRequest::EnableLockdown => match self.enable_lockdown() {
                Ok(()) => IpcResponse::ok(&self.build_status()),
                Err(err) => IpcResponse::err(err),
            },

            IpcRequest::DisableLockdown => match self.disable_lockdown() {
                Ok(()) => IpcResponse::ok(&self.build_status()),
                Err(err) => IpcResponse::err(err),
            },

            IpcRequest::SetActiveProfile { profile_id } => {
                if let Err(err) = self.config.set_active_profile(&profile_id) {
                    return IpcResponse::err(err);
                }
                let _ = self.config.save();
                if let Err(err) = self.reapply_if_active(true) {
                    return IpcResponse::err(err);
                }
                IpcResponse::ok(&serde_json::json!({
                    "config": self.config,
                    "status": self.build_status(),
                }))
            }

            IpcRequest::CreateProfile {
                name,
                description,
                accent,
            } => match self.config.create_profile(name, description, accent) {
                Ok(profile) => {
                    let _ = self.config.save();
                    if let Err(err) = self.reapply_if_active(true) {
                        return IpcResponse::err(err);
                    }
                    IpcResponse::ok(&serde_json::json!({
                        "profile": profile,
                        "config": self.config,
                        "status": self.build_status(),
                    }))
                }
                Err(err) => IpcResponse::err(err),
            },

            IpcRequest::DeleteProfile { profile_id } => {
                if let Err(err) = self.config.delete_profile(&profile_id) {
                    return IpcResponse::err(err);
                }
                let _ = self.config.save();
                if let Err(err) = self.reapply_if_active(true) {
                    return IpcResponse::err(err);
                }
                IpcResponse::ok(&serde_json::json!({
                    "config": self.config,
                    "status": self.build_status(),
                }))
            }

            IpcRequest::AddWhitelistApp { path, display_name } => {
                let resolved_name = display_name
                    .filter(|s| !s.trim().is_empty())
                    .or_else(|| Some(get_exe_display_name(&path)));
                match self.config.add_whitelist_app(&path, resolved_name) {
                    Ok(_) => {
                        let _ = self.config.save();
                        if let Err(err) = self.reapply_if_active(false) {
                            return IpcResponse::err(err);
                        }
                        IpcResponse::ok(&serde_json::json!({
                            "config": self.config,
                            "status": self.build_status(),
                        }))
                    }
                    Err(err) => IpcResponse::err(err),
                }
            }

            IpcRequest::AddWhitelistFolder { folder_or_exe_path } => {
                match self.config.add_whitelist_folder(&folder_or_exe_path) {
                    Ok(added_count) => {
                        // Resolve friendly names for newly added entries
                        for entry in &mut self.config.active_profile_mut().entries {
                            if entry.display_name.eq_ignore_ascii_case(&exe_name_from_path(&entry.path)) {
                                entry.display_name = get_exe_display_name(&entry.path);
                            }
                        }
                        let _ = self.config.save();
                        if let Err(err) = self.reapply_if_active(false) {
                            return IpcResponse::err(err);
                        }
                        IpcResponse::ok(&serde_json::json!({
                            "added_count": added_count,
                            "config": self.config,
                            "status": self.build_status(),
                        }))
                    }
                    Err(err) => IpcResponse::err(err),
                }
            }

            IpcRequest::RemoveWhitelistApp { path } => {
                self.config.remove_whitelist_app(&path);
                let _ = self.config.save();
                if let Err(err) = self.reapply_if_active(true) {
                    return IpcResponse::err(err);
                }
                IpcResponse::ok(&serde_json::json!({
                    "config": self.config,
                    "status": self.build_status(),
                }))
            }

            IpcRequest::ToggleWhitelistApp { path, enabled } => {
                self.config.toggle_whitelist_app(&path, enabled);
                let _ = self.config.save();
                if let Err(err) = self.reapply_if_active(!enabled) {
                    return IpcResponse::err(err);
                }
                IpcResponse::ok(&serde_json::json!({
                    "config": self.config,
                    "status": self.build_status(),
                }))
            }

            IpcRequest::UpdateSystemProtection { config } => {
                self.config.system_protection = config;
                let _ = self.config.save();
                if let Err(err) = self.reapply_if_active(false) {
                    return IpcResponse::err(err);
                }
                IpcResponse::ok(&serde_json::json!({
                    "config": self.config,
                    "status": self.build_status(),
                }))
            }

            IpcRequest::ListRunningApps { include_icons } => {
                let apps = list_running_apps(include_icons);
                IpcResponse::ok(&apps)
            }

            IpcRequest::GetBlockedFeed => {
                let snap = self
                    .blocked_feed
                    .lock()
                    .map(|g| g.snapshot())
                    .unwrap_or(BlockedFeedSnapshot {
                        total_blocked: 0,
                        events: Vec::new(),
                        summaries: Vec::new(),
                    });
                IpcResponse::ok(&snap)
            }

            IpcRequest::ClearBlockedFeed => {
                if let Ok(mut guard) = self.blocked_feed.lock() {
                    guard.clear();
                }
                IpcResponse::ok(&serde_json::json!({ "cleared": true }))
            }

            IpcRequest::GetBandwidth => {
                let snap = self.bandwidth.sample();
                IpcResponse::ok(&snap)
            }

            IpcRequest::ShutdownService => {
                self.shutdown_cleanup();
                self.shutdown_flag.store(true, Ordering::SeqCst);
                IpcResponse::ok(&serde_json::json!({ "shutting_down": true }))
            }
        }
    }

    fn enable_lockdown(&mut self) -> Result<(), String> {
        if self.wfp.is_none() {
            let mut engine = WfpEngine::open()?;
            let feed = Arc::clone(&self.blocked_feed);
            if let Err(err) = engine.subscribe_blocked_events(Arc::new(move |ev| {
                if let Ok(mut guard) = feed.lock() {
                    guard.record(ev);
                }
            })) {
                tracing::warn!("Canlı engelleme akışı başlatılamadı (filtreleme yine de aktif): {}", err);
            }
            self.wfp = Some(engine);
        }

        let allowed = self.config.active_allowed_paths();
        let sys_cfg = self.config.system_protection.clone();

        if let Some(ref mut engine) = self.wfp {
            engine.apply_lockdown_policy(&allowed, &sys_cfg)?;
        }

        self.last_killed_tcp_count = if sys_cfg.kill_existing_tcp {
            terminate_non_whitelisted_tcp(&allowed, &sys_cfg)
        } else {
            0
        };

        self.lockdown_active = true;
        if self.lockdown_since.is_none() {
            self.lockdown_since = Some(Utc::now().to_rfc3339());
        }
        tracing::info!(
            "Odak/İzolasyon modu AKTİF: {} izinli uygulama, {} mevcut TCP bağlantısı sonlandırıldı",
            allowed.len(),
            self.last_killed_tcp_count
        );
        Ok(())
    }

    fn disable_lockdown(&mut self) -> Result<(), String> {
        if let Some(ref mut engine) = self.wfp {
            engine.clear_all_filters()?;
        }
        // Dropping the WFP engine closes the dynamic session cleanly and restores system net-event option
        self.wfp = None;
        self.lockdown_active = false;
        self.lockdown_since = None;
        self.last_killed_tcp_count = 0;
        tracing::info!("Odak/İzolasyon modu KAPATILDI — tüm ağ erişimi normale döndü.");
        Ok(())
    }

    fn reapply_if_active(&mut self, kill_tcp_if_enabled: bool) -> Result<(), String> {
        if !self.lockdown_active {
            return Ok(());
        }
        let allowed = self.config.active_allowed_paths();
        let sys_cfg = self.config.system_protection.clone();
        if let Some(ref mut engine) = self.wfp {
            engine.apply_lockdown_policy(&allowed, &sys_cfg)?;
        }
        if kill_tcp_if_enabled && sys_cfg.kill_existing_tcp {
            self.last_killed_tcp_count = terminate_non_whitelisted_tcp(&allowed, &sys_cfg);
        }
        Ok(())
    }

    fn build_status(&self) -> EngineStatus {
        let profile = self.config.active_profile();
        let total_blocked = self
            .blocked_feed
            .lock()
            .map(|g| g.total_blocked)
            .unwrap_or(0);

        EngineStatus {
            lockdown_active: self.lockdown_active,
            lockdown_since: self.lockdown_since.clone(),
            service_mode: self.service_mode.clone(),
            service_pid: std::process::id(),
            active_filter_count: self
                .wfp
                .as_ref()
                .map(|w| w.active_filter_count())
                .unwrap_or(0),
            allowed_app_count: self.config.active_allowed_paths().len(),
            total_blocked_events: total_blocked,
            wfp_session_active: self.wfp.is_some(),
            active_profile_id: profile.id.clone(),
            active_profile_name: profile.name.clone(),
            last_killed_tcp_count: self.last_killed_tcp_count,
        }
    }
}
