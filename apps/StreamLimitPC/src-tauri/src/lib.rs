mod ipc_client;

use ipc_client::{
    is_service_reachable, launch_service_elevated, query_windows_service_info, send_request,
    send_request_raw, wait_for_service_ready, WindowsServiceInfo,
};
use std::sync::Mutex;
use std::time::Duration;
use streamlimit_core::bandwidth::BandwidthMonitor;
use streamlimit_core::icon::get_exe_icon_data_url;
use streamlimit_core::process::{get_exe_display_name, list_running_apps as core_list_running_apps};
use streamlimit_core::protocol::{
    AppConfig, BandwidthSnapshot, BlockedFeedSnapshot, EngineStatus, IpcRequest, RunningAppInfo,
    SystemProtectionConfig,
};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{DragDropEvent, Emitter, Manager, State, WindowEvent};

struct LocalAppState {
    bandwidth: Mutex<BandwidthMonitor>,
}

#[derive(serde::Serialize)]
struct DashboardSnapshot {
    service_info: WindowsServiceInfo,
    status: EngineStatus,
    config: AppConfig,
    bandwidth: BandwidthSnapshot,
    blocked_feed: BlockedFeedSnapshot,
}

fn offline_status(cfg: &AppConfig) -> EngineStatus {
    let prof = cfg.active_profile();
    EngineStatus {
        lockdown_active: false,
        lockdown_since: None,
        service_mode: "Bağlı Değil (Önizleme)".to_string(),
        service_pid: 0,
        active_filter_count: 0,
        allowed_app_count: cfg.active_allowed_paths().len(),
        total_blocked_events: 0,
        wfp_session_active: false,
        active_profile_id: prof.id.clone(),
        active_profile_name: prof.name.clone(),
        last_killed_tcp_count: 0,
    }
}

#[tauri::command]
fn get_dashboard_snapshot(local: State<'_, LocalAppState>) -> Result<DashboardSnapshot, String> {
    let service_info = query_windows_service_info();
    if service_info.pipe_connected {
        let status: EngineStatus = send_request(&IpcRequest::GetStatus)?;
        let config: AppConfig = send_request(&IpcRequest::GetConfig)?;
        let bandwidth: BandwidthSnapshot = send_request(&IpcRequest::GetBandwidth)
            .unwrap_or_else(|_| {
                local
                    .bandwidth
                    .lock()
                    .map(|mut b| b.sample())
                    .unwrap_or_default()
            });
        let blocked_feed: BlockedFeedSnapshot =
            send_request(&IpcRequest::GetBlockedFeed).unwrap_or(BlockedFeedSnapshot {
                total_blocked: 0,
                events: Vec::new(),
                summaries: Vec::new(),
            });

        return Ok(DashboardSnapshot {
            service_info,
            status,
            config,
            bandwidth,
            blocked_feed,
        });
    }

    let config = AppConfig::load();
    let status = offline_status(&config);
    let bandwidth = local
        .bandwidth
        .lock()
        .map(|mut b| b.sample())
        .unwrap_or_default();

    Ok(DashboardSnapshot {
        service_info,
        status,
        config,
        bandwidth,
        blocked_feed: BlockedFeedSnapshot {
            total_blocked: 0,
            events: Vec::new(),
            summaries: Vec::new(),
        },
    })
}

#[tauri::command]
fn list_running_apps(include_icons: bool) -> Result<Vec<RunningAppInfo>, String> {
    if is_service_reachable() {
        if let Ok(apps) = send_request::<Vec<RunningAppInfo>>(&IpcRequest::ListRunningApps {
            include_icons,
        }) {
            return Ok(apps);
        }
    }
    Ok(core_list_running_apps(include_icons))
}

#[tauri::command]
fn get_exe_icon(path: String) -> Option<String> {
    get_exe_icon_data_url(&path)
}

#[tauri::command]
fn enable_lockdown() -> Result<EngineStatus, String> {
    if !is_service_reachable() {
        launch_service_elevated("--standalone")?;
        if !wait_for_service_ready(Duration::from_secs(7)) {
            return Err(
                "Arka plan servisi başlatıldı ancak bağlantı zaman aşımına uğradı. Lütfen tekrar deneyin."
                    .to_string(),
            );
        }
    }
    send_request(&IpcRequest::EnableLockdown)
}

#[tauri::command]
fn disable_lockdown() -> Result<EngineStatus, String> {
    if !is_service_reachable() {
        let cfg = AppConfig::load();
        return Ok(offline_status(&cfg));
    }
    send_request(&IpcRequest::DisableLockdown)
}

#[tauri::command]
fn set_active_profile(profile_id: String) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::SetActiveProfile { profile_id });
    }
    let mut cfg = AppConfig::load();
    cfg.set_active_profile(&profile_id)?;
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "config": cfg, "status": st }))
}

#[tauri::command]
fn create_profile(
    name: String,
    description: String,
    accent: String,
) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::CreateProfile {
            name,
            description,
            accent,
        });
    }
    let mut cfg = AppConfig::load();
    let profile = cfg.create_profile(name, description, accent)?;
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "profile": profile, "config": cfg, "status": st }))
}

#[tauri::command]
fn delete_profile(profile_id: String) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::DeleteProfile { profile_id });
    }
    let mut cfg = AppConfig::load();
    cfg.delete_profile(&profile_id)?;
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "config": cfg, "status": st }))
}

#[tauri::command]
fn add_whitelist_app(
    path: String,
    display_name: Option<String>,
) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::AddWhitelistApp { path, display_name });
    }
    let mut cfg = AppConfig::load();
    let name = display_name
        .filter(|s| !s.trim().is_empty())
        .or_else(|| Some(get_exe_display_name(&path)));
    cfg.add_whitelist_app(&path, name)?;
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "config": cfg, "status": st }))
}

#[tauri::command]
fn add_whitelist_folder(folder_or_exe_path: String) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::AddWhitelistFolder { folder_or_exe_path });
    }
    let mut cfg = AppConfig::load();
    let added_count = cfg.add_whitelist_folder(&folder_or_exe_path)?;
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "added_count": added_count, "config": cfg, "status": st }))
}

#[tauri::command]
fn remove_whitelist_app(path: String) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::RemoveWhitelistApp { path });
    }
    let mut cfg = AppConfig::load();
    cfg.remove_whitelist_app(&path);
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "config": cfg, "status": st }))
}

#[tauri::command]
fn toggle_whitelist_app(path: String, enabled: bool) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::ToggleWhitelistApp { path, enabled });
    }
    let mut cfg = AppConfig::load();
    cfg.toggle_whitelist_app(&path, enabled);
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "config": cfg, "status": st }))
}

#[tauri::command]
fn update_system_protection(config: SystemProtectionConfig) -> Result<serde_json::Value, String> {
    if is_service_reachable() {
        return send_request_raw(&IpcRequest::UpdateSystemProtection { config });
    }
    let mut cfg = AppConfig::load();
    cfg.system_protection = config;
    cfg.save()?;
    let st = offline_status(&cfg);
    Ok(serde_json::json!({ "config": cfg, "status": st }))
}

#[tauri::command]
fn clear_blocked_feed() -> Result<bool, String> {
    if is_service_reachable() {
        let _ = send_request_raw(&IpcRequest::ClearBlockedFeed)?;
    }
    Ok(true)
}

#[tauri::command]
fn start_standalone_service() -> Result<WindowsServiceInfo, String> {
    if !is_service_reachable() {
        launch_service_elevated("--standalone")?;
        if !wait_for_service_ready(Duration::from_secs(7)) {
            return Err("Servis başlatılamadı veya zaman aşımına uğradı.".to_string());
        }
    }
    Ok(query_windows_service_info())
}

#[tauri::command]
fn install_windows_service() -> Result<WindowsServiceInfo, String> {
    launch_service_elevated("--install")?;
    let _ = wait_for_service_ready(Duration::from_secs(8));
    Ok(query_windows_service_info())
}

#[tauri::command]
fn uninstall_windows_service() -> Result<WindowsServiceInfo, String> {
    launch_service_elevated("--uninstall")?;
    std::thread::sleep(Duration::from_millis(1200));
    Ok(query_windows_service_info())
}

#[tauri::command]
fn stop_service() -> Result<WindowsServiceInfo, String> {
    if is_service_reachable() {
        let _ = send_request_raw(&IpcRequest::ShutdownService);
        std::thread::sleep(Duration::from_millis(500));
    }
    Ok(query_windows_service_info())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(LocalAppState {
            bandwidth: Mutex::new(BandwidthMonitor::new()),
        })
        .setup(|app| {
            let show_item =
                MenuItem::with_id(app, "show", "StreamLimitPC Penceresini Aç", true, None::<&str>)?;
            let toggle_item =
                MenuItem::with_id(app, "toggle", "İzolasyonu Aç / Kapat", true, None::<&str>)?;
            let emergency_item = MenuItem::with_id(
                app,
                "emergency",
                "Acil Durum: Tüm İnterneti Aç",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&show_item, &toggle_item, &emergency_item, &quit_item],
            )?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("StreamLimitPC — Ağ İzolasyon Yöneticisi")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "toggle" => {
                        if let Ok(st) = send_request::<EngineStatus>(&IpcRequest::GetStatus) {
                            if st.lockdown_active {
                                let _ = send_request_raw(&IpcRequest::DisableLockdown);
                            } else if st.allowed_app_count > 0 {
                                let _ = send_request_raw(&IpcRequest::EnableLockdown);
                            } else if let Some(w) = app.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.unminimize();
                                let _ = w.set_focus();
                            }
                        } else if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                    "emergency" => {
                        let _ = send_request_raw(&IpcRequest::DisableLockdown);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                // Keep running in System Tray if isolation is active so user doesn't lose visibility
                if let Ok(st) = send_request::<EngineStatus>(&IpcRequest::GetStatus) {
                    if st.lockdown_active {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
            WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                let exe_paths: Vec<String> = paths
                    .iter()
                    .filter(|p| {
                        p.extension()
                            .map(|ext| ext.eq_ignore_ascii_case("exe"))
                            .unwrap_or(false)
                    })
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                if !exe_paths.is_empty() {
                    let _ = window.emit("exe-dropped", exe_paths);
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_dashboard_snapshot,
            list_running_apps,
            get_exe_icon,
            enable_lockdown,
            disable_lockdown,
            set_active_profile,
            create_profile,
            delete_profile,
            add_whitelist_app,
            add_whitelist_folder,
            remove_whitelist_app,
            toggle_whitelist_app,
            update_system_protection,
            clear_blocked_feed,
            start_standalone_service,
            install_windows_service,
            uninstall_windows_service,
            stop_service,
        ])
        .run(tauri::generate_context!())
        .expect("StreamLimitPC başlatılırken beklenmeyen hata oluştu");
}
