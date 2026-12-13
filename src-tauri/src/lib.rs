mod config;
mod ecoqos;
mod models;
mod power;
mod process;
mod safety;
mod session;
mod tray;

use tauri::{AppHandle, Manager, State, WindowEvent};

use crate::models::{BatteryStatus, RunningApp, SessionConfig, SessionStatus, SessionSummary};
use crate::power::get_battery_status;
use crate::process::list_running_apps;
use crate::session::{spawn_monitor_thread, AppState};

#[tauri::command]
fn cmd_get_running_apps(state: State<'_, AppState>) -> Vec<RunningApp> {
    let throttled = state.get_throttled_pids();
    list_running_apps(&throttled)
}

#[tauri::command]
fn cmd_get_battery_status() -> BatteryStatus {
    get_battery_status()
}

#[tauri::command]
fn cmd_get_config(state: State<'_, AppState>) -> SessionConfig {
    state.get_config()
}

#[tauri::command]
fn cmd_update_config(
    state: State<'_, AppState>,
    config: SessionConfig,
) -> Result<SessionConfig, String> {
    state.update_config(config)
}

#[tauri::command]
fn cmd_get_session_status(state: State<'_, AppState>) -> SessionStatus {
    state.get_status()
}

#[tauri::command]
fn cmd_start_session(app: AppHandle, state: State<'_, AppState>) -> SessionStatus {
    state.start_session(Some(&app), None)
}

#[tauri::command]
fn cmd_stop_session(app: AppHandle, state: State<'_, AppState>) -> SessionSummary {
    state.stop_session(Some(&app))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = AppState::new();
    let state_for_setup = app_state.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .manage(app_state)
        .setup(move |app| {
            let handle = app.handle().clone();
            tray::setup_tray(&handle, state_for_setup.clone())?;
            spawn_monitor_thread(state_for_setup.clone(), handle);

            // Hide to tray instead of quitting when user clicks the window X button
            if let Some(main_win) = app.get_webview_window("main") {
                let win_clone = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = win_clone.hide();
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cmd_get_running_apps,
            cmd_get_battery_status,
            cmd_get_config,
            cmd_update_config,
            cmd_get_session_status,
            cmd_start_session,
            cmd_stop_session,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamClose");
}
