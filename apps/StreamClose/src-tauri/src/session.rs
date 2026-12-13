use std::collections::{HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter};

use crate::config::{load_config, sanitize_config, save_config};
use crate::ecoqos::{restore_eco_qos_by_pid, set_eco_qos};
use crate::models::{SessionConfig, SessionEvent, SessionStatus, SessionSummary};
use crate::power::{
    get_active_power_scheme, get_battery_status, set_power_scheme, POWER_SAVER_GUID,
};
use crate::process::{close_app_gracefully_then_force, collect_matching_pids};
use crate::safety::is_protected_name;

const MAX_EVENTS: usize = 30;

pub struct SessionInner {
    pub config: SessionConfig,
    pub active: bool,
    pub started_at: Option<Instant>,
    pub started_at_unix: Option<u64>,
    pub initial_closed_count: u32,
    pub relaunch_blocked_count: u32,
    pub throttled_pids: HashSet<u32>,
    pub throttled_apps: HashSet<String>,
    pub previous_power_scheme: Option<String>,
    pub power_plan_switched: bool,
    pub events: VecDeque<SessionEvent>,
    pub last_on_ac: Option<bool>,
}

#[derive(Clone)]
pub struct AppState {
    pub inner: Arc<Mutex<SessionInner>>,
}

impl AppState {
    pub fn new() -> Self {
        let config = load_config();
        let initial_battery = get_battery_status();
        Self {
            inner: Arc::new(Mutex::new(SessionInner {
                config,
                active: false,
                started_at: None,
                started_at_unix: None,
                initial_closed_count: 0,
                relaunch_blocked_count: 0,
                throttled_pids: HashSet::new(),
                throttled_apps: HashSet::new(),
                previous_power_scheme: None,
                power_plan_switched: false,
                events: VecDeque::with_capacity(MAX_EVENTS),
                last_on_ac: if initial_battery.has_battery {
                    Some(initial_battery.on_ac_power)
                } else {
                    None
                },
            })),
        }
    }

    pub fn get_config(&self) -> SessionConfig {
        self.inner.lock().unwrap().config.clone()
    }

    pub fn update_config(&self, new_cfg: SessionConfig) -> Result<SessionConfig, String> {
        let sanitized = sanitize_config(new_cfg);
        save_config(&sanitized)?;
        let mut guard = self.inner.lock().unwrap();
        guard.config = sanitized.clone();
        Ok(sanitized)
    }

    pub fn get_status(&self) -> SessionStatus {
        let guard = self.inner.lock().unwrap();
        let elapsed_secs = guard
            .started_at
            .map(|t| t.elapsed().as_secs())
            .unwrap_or(0);
        let mut eco_apps: Vec<String> = guard.throttled_apps.iter().cloned().collect();
        eco_apps.sort();
        SessionStatus {
            active: guard.active,
            started_at_unix: guard.started_at_unix,
            elapsed_secs,
            initial_closed_count: guard.initial_closed_count,
            relaunch_blocked_count: guard.relaunch_blocked_count,
            eco_throttled_pids: guard.throttled_pids.len() as u32,
            eco_throttled_apps: eco_apps,
            power_plan_switched: guard.power_plan_switched,
            events: guard.events.iter().cloned().collect(),
        }
    }

    pub fn get_throttled_pids(&self) -> HashSet<u32> {
        self.inner.lock().unwrap().throttled_pids.clone()
    }

    pub fn start_session(&self, app_handle: Option<&AppHandle>, reason: Option<&str>) -> SessionStatus {
        let (close_list, eco_list, switch_power_plan) = {
            let mut guard = self.inner.lock().unwrap();
            if guard.active {
                drop(guard);
                return self.get_status();
            }
            guard.active = true;
            guard.started_at = Some(Instant::now());
            guard.started_at_unix = Some(unix_now());
            guard.initial_closed_count = 0;
            guard.relaunch_blocked_count = 0;
            guard.throttled_pids.clear();
            guard.throttled_apps.clear();
            guard.previous_power_scheme = None;
            guard.power_plan_switched = false;
            guard.events.clear();

            if let Some(r) = reason {
                push_event(&mut guard.events, r.to_string(), "auto_start");
            }

            (
                guard.config.close_list.clone(),
                guard.config.eco_list.clone(),
                guard.config.switch_power_plan,
            )
        };

        // 1. Switch power plan if configured
        let mut prev_scheme = None;
        let mut switched_plan = false;
        if switch_power_plan {
            if let Some(current) = get_active_power_scheme() {
                if current != POWER_SAVER_GUID {
                    if set_power_scheme(POWER_SAVER_GUID).is_ok() {
                        prev_scheme = Some(current);
                        switched_plan = true;
                    }
                }
            }
        }

        // 2. Initial pass: close apps in close_list and apply EcoQoS to apps in eco_list
        let mut sys = System::new();
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let mut initial_closed: Vec<String> = Vec::new();
        for exe in &close_list {
            if is_protected_name(exe) {
                continue;
            }
            if close_app_gracefully_then_force(&mut sys, exe) {
                initial_closed.push(exe.clone());
            }
        }

        // Refresh once before EcoQoS pass
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let mut eco_pids: HashSet<u32> = HashSet::new();
        let mut eco_apps: HashSet<String> = HashSet::new();
        for exe in &eco_list {
            if is_protected_name(exe) {
                continue;
            }
            let pids = collect_matching_pids(&sys, exe);
            for pid in pids {
                if set_eco_qos(pid, exe, true) {
                    eco_pids.insert(pid);
                    eco_apps.insert(exe.clone());
                }
            }
        }

        // Record results
        {
            let mut guard = self.inner.lock().unwrap();
            guard.previous_power_scheme = prev_scheme;
            guard.power_plan_switched = switched_plan;
            if switched_plan {
                push_event(&mut guard.events, "Power Saver".into(), "power_plan");
            }
            guard.initial_closed_count = initial_closed.len() as u32;
            for app_name in initial_closed {
                push_event(&mut guard.events, app_name, "closed");
            }
            for app_name in &eco_apps {
                push_event(&mut guard.events, app_name.clone(), "eco_on");
            }
            guard.throttled_pids = eco_pids;
            guard.throttled_apps = eco_apps;
        }

        let status = self.get_status();
        if let Some(handle) = app_handle {
            let _ = handle.emit("session-updated", &status);
        }
        status
    }

    pub fn stop_session(&self, app_handle: Option<&AppHandle>) -> SessionSummary {
        let (
            duration_secs,
            initial_closed_count,
            relaunch_blocked_count,
            throttled_pids,
            eco_apps_count,
            prev_scheme,
        ) = {
            let mut guard = self.inner.lock().unwrap();
            if !guard.active {
                return SessionSummary {
                    duration_secs: 0,
                    initial_closed_count: 0,
                    relaunch_blocked_count: 0,
                    eco_restored_pids: 0,
                    eco_apps_count: 0,
                    power_plan_restored: false,
                };
            }

            let dur = guard
                .started_at
                .map(|t| t.elapsed().as_secs())
                .unwrap_or(0);
            let init_closed = guard.initial_closed_count;
            let blocked = guard.relaunch_blocked_count;
            let pids: Vec<u32> = guard.throttled_pids.drain().collect();
            let apps_cnt = guard.throttled_apps.len() as u32;
            guard.throttled_apps.clear();
            let prev = guard.previous_power_scheme.take();

            guard.active = false;
            guard.started_at = None;
            guard.started_at_unix = None;
            guard.power_plan_switched = false;

            (dur, init_closed, blocked, pids, apps_cnt, prev)
        };

        // Restore EcoQoS for all throttled PIDs
        let mut restored_pids = 0u32;
        for pid in throttled_pids {
            if restore_eco_qos_by_pid(pid) {
                restored_pids += 1;
            }
        }

        // Restore previous power plan if we switched it
        let mut power_plan_restored = false;
        if let Some(guid) = prev_scheme {
            if set_power_scheme(&guid).is_ok() {
                power_plan_restored = true;
            }
        }

        let summary = SessionSummary {
            duration_secs,
            initial_closed_count,
            relaunch_blocked_count,
            eco_restored_pids: restored_pids,
            eco_apps_count,
            power_plan_restored,
        };

        if let Some(handle) = app_handle {
            let status = self.get_status();
            let _ = handle.emit("session-updated", &status);
            let _ = handle.emit("session-stopped", &summary);
        }

        summary
    }
}

/// Spawns the single low-overhead background monitor thread (sleeps 3-5s between ticks).
/// Uses a reused `sysinfo::System` with minimal `ProcessRefreshKind::nothing()` so CPU stays < 0.5%.
pub fn spawn_monitor_thread(state: AppState, app_handle: AppHandle) {
    thread::Builder::new()
        .name("streamclose-guard".into())
        .spawn(move || {
            let mut sys = System::new();

            loop {
                let poll_secs = {
                    let guard = state.inner.lock().unwrap();
                    guard.config.poll_interval_secs.clamp(3, 5)
                };
                thread::sleep(Duration::from_secs(poll_secs));

                // 1. Check AC -> Battery unplug transition for optional auto-start
                let battery = get_battery_status();
                let should_auto_start = {
                    let mut guard = state.inner.lock().unwrap();
                    let mut trigger = false;
                    if battery.has_battery {
                        if let Some(was_on_ac) = guard.last_on_ac {
                            if was_on_ac
                                && !battery.on_ac_power
                                && guard.config.auto_start_on_battery
                                && !guard.active
                            {
                                trigger = true;
                            }
                        }
                        guard.last_on_ac = Some(battery.on_ac_power);
                    }
                    trigger
                };

                if should_auto_start {
                    state.start_session(Some(&app_handle), Some("Battery Mode"));
                    continue;
                }

                // 2. If session is inactive, do nothing else (zero process scanning overhead!)
                let (is_active, close_list, eco_list, already_throttled) = {
                    let guard = state.inner.lock().unwrap();
                    if !guard.active {
                        continue;
                    }
                    (
                        guard.active,
                        guard.config.close_list.clone(),
                        guard.config.eco_list.clone(),
                        guard.throttled_pids.clone(),
                    )
                };

                if !is_active {
                    continue;
                }

                // 3. Lightweight process refresh (names & PIDs only, no disk/env/cpu/mem queries)
                sys.refresh_processes_specifics(
                    ProcessesToUpdate::All,
                    true,
                    ProcessRefreshKind::nothing(),
                );

                let mut changed = false;

                // 4. Enforce Close List (block relaunches)
                for exe in &close_list {
                    if is_protected_name(exe) {
                        continue;
                    }
                    let pids = collect_matching_pids(&sys, exe);
                    if !pids.is_empty() {
                        if close_app_gracefully_then_force(&mut sys, exe) {
                            let mut guard = state.inner.lock().unwrap();
                            if guard.active {
                                guard.relaunch_blocked_count += 1;
                                push_event(&mut guard.events, exe.clone(), "blocked");
                                changed = true;
                            }
                        }
                    }
                }

                // 5. Enforce EcoQoS List for newly spawned processes & prune dead PIDs
                let live_pids: HashSet<u32> = sys.processes().keys().map(|p| p.as_u32()).collect();
                let mut newly_throttled: Vec<(u32, String)> = Vec::new();

                for exe in &eco_list {
                    if is_protected_name(exe) {
                        continue;
                    }
                    let pids = collect_matching_pids(&sys, exe);
                    for pid in pids {
                        if !already_throttled.contains(&pid) && set_eco_qos(pid, exe, true) {
                            newly_throttled.push((pid, exe.clone()));
                        }
                    }
                }

                {
                    let mut guard = state.inner.lock().unwrap();
                    if guard.active {
                        let prev_len = guard.throttled_pids.len();
                        guard.throttled_pids.retain(|pid| live_pids.contains(pid));
                        if guard.throttled_pids.len() != prev_len {
                            changed = true;
                        }
                        for (pid, exe) in newly_throttled {
                            guard.throttled_pids.insert(pid);
                            if guard.throttled_apps.insert(exe.clone()) {
                                push_event(&mut guard.events, exe, "eco_on");
                            }
                            changed = true;
                        }
                    }
                }

                if changed {
                    let status = state.get_status();
                    let _ = app_handle.emit("session-updated", &status);
                }
            }
        })
        .expect("failed to spawn streamclose-guard thread");
}

fn push_event(events: &mut VecDeque<SessionEvent>, app_name: String, kind: &str) {
    if events.len() >= MAX_EVENTS {
        events.pop_back();
    }
    events.push_front(SessionEvent {
        timestamp_unix: unix_now(),
        app_name,
        kind: kind.to_string(),
    });
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}
