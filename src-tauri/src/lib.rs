pub mod desktop;
pub mod models;
pub mod monitor;
pub mod protocol;
pub mod storage;
pub mod tray;

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use tauri::window::Color;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalSize, RunEvent, State, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};

use crate::models::{
    AppSettings, BootstrapState, EngineStatus, LibraryData, MonitorInfo, MonitorRenderPayload,
    PauseReason, PauseStateEvent, WallpaperItem,
};

#[derive(Debug, Clone)]
pub struct ActiveWallpaperWindow {
    pub label: String,
    pub monitor_id: String,
    pub wallpaper_id: String,
    pub raw_hwnd: isize,
}

pub struct AppState {
    pub library: LibraryData,
    pub monitors: Vec<MonitorInfo>,
    pub active_windows: HashMap<String, ActiveWallpaperWindow>,
    pub manual_paused: bool,
    pub desktop_mode: String,
    pub status: EngineStatus,
}

impl AppState {
    pub fn new() -> Self {
        let library = storage::load_library();
        let monitors = desktop::enumerate_monitors();
        Self {
            library,
            monitors,
            active_windows: HashMap::new(),
            manual_paused: false,
            desktop_mode: "idle".to_string(),
            status: EngineStatus::default(),
        }
    }

    pub fn active_monitor_ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = self.active_windows.keys().cloned().collect();
        ids.sort();
        ids
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

pub struct RuntimeHandles {
    pub state: Arc<Mutex<AppState>>,
    pub watcher_stop: Arc<AtomicBool>,
    pub is_quitting: Arc<AtomicBool>,
}

fn wallpaper_label_for_monitor(monitor: &MonitorInfo) -> String {
    format!("wallpaper-{}", monitor.index)
}

fn recompute_and_broadcast_status(app: &AppHandle, state_arc: &Arc<Mutex<AppState>>) -> EngineStatus {
    let (settings, manual_paused, active_monitors, desktop_mode, prev_status) = {
        let guard = state_arc.lock().unwrap();
        (
            guard.library.settings.clone(),
            guard.manual_paused,
            guard.active_monitor_ids(),
            guard.desktop_mode.clone(),
            guard.status.clone(),
        )
    };

    let pause_reason = monitor::evaluate_pause_reason(
        manual_paused,
        &settings,
        prev_status.fullscreen_detected,
        prev_status.maximized_detected,
        prev_status.on_battery,
    );
    let is_paused = pause_reason != PauseReason::None;

    let status = EngineStatus {
        is_running: !active_monitors.is_empty(),
        active_monitors,
        is_paused,
        manual_paused,
        pause_reason,
        on_battery: prev_status.on_battery,
        fullscreen_detected: prev_status.fullscreen_detected,
        maximized_detected: prev_status.maximized_detected,
        desktop_mode,
    };

    if let Ok(mut guard) = state_arc.lock() {
        guard.status = status.clone();
    }

    let _ = app.emit("engine-status", &status);
    let _ = app.emit(
        "wallpaper-pause-state",
        &PauseStateEvent {
            paused: status.is_paused,
            reason: status.pause_reason,
        },
    );
    tray::refresh_tray_menu(app, &settings.language, status.is_paused, status.is_running);

    status
}

fn apply_wallpaper_to_single_monitor(
    app: &AppHandle,
    state_arc: &Arc<Mutex<AppState>>,
    monitor: &MonitorInfo,
    wallpaper: &WallpaperItem,
) -> Result<(), String> {
    let label = wallpaper_label_for_monitor(monitor);

    let (playback, paused, language, existing_window) = {
        let guard = state_arc.lock().map_err(|_| "State lock poisoned")?;
        (
            guard.library.settings.playback.clone(),
            guard.status.is_paused,
            guard.library.settings.language.clone(),
            guard.active_windows.get(&monitor.id).cloned(),
        )
    };

    let payload = MonitorRenderPayload {
        monitor_id: monitor.id.clone(),
        wallpaper: Some(wallpaper.clone()),
        playback,
        paused,
        language,
    };

    if let Some(active) = existing_window {
        if let Some(win) = app.get_webview_window(&active.label) {
            let _ = win.set_size(PhysicalSize::new(
                monitor.width.max(1) as u32,
                monitor.height.max(1) as u32,
            ));
            let mode = desktop::embed_window_on_monitor(active.raw_hwnd, monitor)?;
            {
                let mut guard = state_arc.lock().map_err(|_| "State lock poisoned")?;
                guard.desktop_mode = mode;
                if let Some(entry) = guard.active_windows.get_mut(&monitor.id) {
                    entry.wallpaper_id = wallpaper.id.clone();
                }
                guard
                    .library
                    .assignments
                    .insert(monitor.id.clone(), wallpaper.id.clone());
                let _ = storage::save_library(&guard.library);
            }
            let _ = app.emit_to(&active.label, "wallpaper-update", &payload);
            return Ok(());
        }
    }

    // Pre-register the assignment BEFORE spawning the WebView so `get_monitor_render_state`
    // immediately resolves the wallpaper even if `wallpaper.html` boots before `embed` completes.
    {
        let mut guard = state_arc.lock().map_err(|_| "State lock poisoned")?;
        guard
            .library
            .assignments
            .insert(monitor.id.clone(), wallpaper.id.clone());
    }

    // Create a fresh frameless WebviewWindow for this monitor.
    // IMPORTANT on Windows WebView2:
    // 1. This runs inside an `async` Tauri command so `WebviewWindowBuilder::build()` never deadlocks.
    // 2. Build with `.visible(true)` off-screen at (-32000, -32000) so `wry` sets
    //    `ICoreWebView2Controller::put_IsVisible(TRUE)` from initialization without flashing on screen.
    let encoded_mon = utf8_percent_encode(&monitor.id, NON_ALPHANUMERIC).to_string();
    let url = format!("wallpaper.html?monitor={encoded_mon}");

    storage::append_engine_log(&format!(
        "apply_wallpaper: creating window label={} monitor={} ({}x{} at {},{}) wp={}",
        label, monitor.id, monitor.width, monitor.height, monitor.x, monitor.y, wallpaper.id
    ));

    let win = match WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(format!("StreamWall - {}", monitor.name))
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .skip_taskbar(true)
        .visible(true)
        .focused(false)
        .position(-32000.0, -32000.0)
        .background_color(Color(8, 10, 16, 255))
        .inner_size(monitor.width.max(1) as f64, monitor.height.max(1) as f64)
        .build()
    {
        Ok(w) => w,
        Err(e) => {
            storage::append_engine_log(&format!("WebviewWindowBuilder failed: {e}"));
            if let Ok(mut guard) = state_arc.lock() {
                guard.library.assignments.remove(&monitor.id);
            }
            return Err(format!("Failed to create wallpaper window: {e}"));
        }
    };

    let _ = win.set_size(PhysicalSize::new(
        monitor.width.max(1) as u32,
        monitor.height.max(1) as u32,
    ));
    let _ = win.show();

    #[cfg(windows)]
    let raw_hwnd = win
        .hwnd()
        .map(|h| h.0 as isize)
        .map_err(|e| format!("Failed to acquire wallpaper HWND: {e}"))?;

    #[cfg(not(windows))]
    let raw_hwnd: isize = 0;

    let mode = match desktop::embed_window_on_monitor(raw_hwnd, monitor) {
        Ok(m) => m,
        Err(e) => {
            storage::append_engine_log(&format!("embed_window_on_monitor failed: {e}"));
            let _ = win.destroy();
            if let Ok(mut guard) = state_arc.lock() {
                guard.library.assignments.remove(&monitor.id);
            }
            return Err(e);
        }
    };

    {
        let mut guard = state_arc.lock().map_err(|_| "State lock poisoned")?;
        guard.desktop_mode = mode;
        guard.active_windows.insert(
            monitor.id.clone(),
            ActiveWallpaperWindow {
                label: label.clone(),
                monitor_id: monitor.id.clone(),
                wallpaper_id: wallpaper.id.clone(),
                raw_hwnd,
            },
        );
        guard
            .library
            .assignments
            .insert(monitor.id.clone(), wallpaper.id.clone());
        let _ = storage::save_library(&guard.library);
    }

    let _ = app.emit_to(&label, "wallpaper-update", &payload);
    Ok(())
}

pub fn stop_wallpaper_internal(app: &AppHandle, monitor_id: Option<String>) -> Result<EngineStatus, String> {
    let handles = app.state::<RuntimeHandles>();
    let targets: Vec<ActiveWallpaperWindow> = {
        let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
        match monitor_id {
            Some(ref mid) => {
                guard.library.assignments.remove(mid);
                let _ = storage::save_library(&guard.library);
                guard.active_windows.remove(mid).into_iter().collect()
            }
            None => {
                guard.library.assignments.clear();
                let _ = storage::save_library(&guard.library);
                guard.active_windows.drain().map(|(_, v)| v).collect()
            }
        }
    };

    for active in &targets {
        desktop::detach_window(active.raw_hwnd);
        if let Some(win) = app.get_webview_window(&active.label) {
            let _ = win.destroy();
        }
    }

    if !targets.is_empty() {
        desktop::refresh_desktop_wallpaper();
    }

    {
        let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
        if guard.active_windows.is_empty() {
            guard.desktop_mode = "idle".to_string();
        }
    }

    Ok(recompute_and_broadcast_status(app, &handles.state))
}

pub fn toggle_manual_pause_internal(app: &AppHandle) -> EngineStatus {
    let handles = app.state::<RuntimeHandles>();
    {
        if let Ok(mut guard) = handles.state.lock() {
            guard.manual_paused = !guard.manual_paused;
        }
    }
    recompute_and_broadcast_status(app, &handles.state)
}

pub fn shutdown_and_exit(app: &AppHandle) {
    let handles = app.state::<RuntimeHandles>();
    handles.is_quitting.store(true, Ordering::SeqCst);
    handles.watcher_stop.store(true, Ordering::SeqCst);
    let _ = stop_wallpaper_internal(app, None);
    app.exit(0);
}

#[tauri::command]
fn get_bootstrap_state(handles: State<'_, RuntimeHandles>) -> Result<BootstrapState, String> {
    let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    guard.monitors = desktop::enumerate_monitors();
    Ok(BootstrapState {
        library: guard.library.clone(),
        monitors: guard.monitors.clone(),
        status: guard.status.clone(),
    })
}

#[tauri::command]
fn refresh_monitors(handles: State<'_, RuntimeHandles>) -> Result<Vec<MonitorInfo>, String> {
    let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    guard.monitors = desktop::enumerate_monitors();
    Ok(guard.monitors.clone())
}

#[tauri::command]
fn import_wallpaper_files(
    paths: Vec<String>,
    handles: State<'_, RuntimeHandles>,
) -> Result<LibraryData, String> {
    let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    storage::import_paths_into_library(&mut guard.library, &paths);
    storage::save_library(&guard.library)?;
    Ok(guard.library.clone())
}

#[tauri::command]
async fn delete_wallpaper(
    id: String,
    app: AppHandle,
    handles: State<'_, RuntimeHandles>,
) -> Result<LibraryData, String> {
    let affected_monitors: Vec<String> = {
        let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
        if guard
            .library
            .wallpapers
            .iter()
            .any(|w| w.id == id && w.builtin)
        {
            return Err("Built-in templates cannot be deleted".to_string());
        }
        guard.library.wallpapers.retain(|w| w.id != id);
        let affected: Vec<String> = guard
            .library
            .assignments
            .iter()
            .filter(|(_, wid)| *wid == &id)
            .map(|(mid, _)| mid.clone())
            .collect();
        for mid in &affected {
            guard.library.assignments.remove(mid);
        }
        storage::save_library(&guard.library)?;
        affected
    };

    for mid in affected_monitors {
        let _ = stop_wallpaper_internal(&app, Some(mid));
    }

    let guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    Ok(guard.library.clone())
}

#[tauri::command]
fn toggle_favorite(id: String, handles: State<'_, RuntimeHandles>) -> Result<LibraryData, String> {
    let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    if let Some(item) = guard.library.wallpapers.iter_mut().find(|w| w.id == id) {
        item.favorite = !item.favorite;
        storage::save_library(&guard.library)?;
    }
    Ok(guard.library.clone())
}

#[tauri::command]
async fn apply_wallpaper(
    wallpaper_id: String,
    monitor_id: Option<String>,
    apply_all: bool,
    app: AppHandle,
    handles: State<'_, RuntimeHandles>,
) -> Result<BootstrapState, String> {
    let (wallpaper, target_monitors) = {
        let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
        guard.monitors = desktop::enumerate_monitors();

        let wallpaper = guard
            .library
            .wallpapers
            .iter()
            .find(|w| w.id == wallpaper_id)
            .cloned()
            .ok_or_else(|| format!("Wallpaper not found: {wallpaper_id}"))?;

        let monitors = if apply_all {
            guard.monitors.clone()
        } else if let Some(ref mid) = monitor_id {
            guard
                .monitors
                .iter()
                .filter(|m| &m.id == mid)
                .cloned()
                .collect()
        } else {
            guard.monitors.first().cloned().into_iter().collect()
        };

        if monitors.is_empty() {
            return Err("No target monitor detected".to_string());
        }

        (wallpaper, monitors)
    };

    for mon in &target_monitors {
        apply_wallpaper_to_single_monitor(&app, &handles.state, mon, &wallpaper)?;
    }

    let status = recompute_and_broadcast_status(&app, &handles.state);
    let guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    Ok(BootstrapState {
        library: guard.library.clone(),
        monitors: guard.monitors.clone(),
        status,
    })
}

#[tauri::command]
async fn stop_wallpaper(
    monitor_id: Option<String>,
    app: AppHandle,
    handles: State<'_, RuntimeHandles>,
) -> Result<BootstrapState, String> {
    let status = stop_wallpaper_internal(&app, monitor_id)?;
    let guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    Ok(BootstrapState {
        library: guard.library.clone(),
        monitors: guard.monitors.clone(),
        status,
    })
}

#[tauri::command]
fn toggle_manual_pause(app: AppHandle) -> EngineStatus {
    toggle_manual_pause_internal(&app)
}

#[tauri::command]
fn update_settings(
    settings: AppSettings,
    app: AppHandle,
    handles: State<'_, RuntimeHandles>,
) -> Result<BootstrapState, String> {
    let sanitized = settings.sanitized();
    let payloads: Vec<(String, MonitorRenderPayload)> = {
        let mut guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
        guard.library.settings = sanitized.clone();
        storage::save_library(&guard.library)?;

        let paused = guard.status.is_paused;
        guard
            .active_windows
            .values()
            .map(|aw| {
                let wp = guard
                    .library
                    .wallpapers
                    .iter()
                    .find(|w| w.id == aw.wallpaper_id)
                    .cloned();
                (
                    aw.label.clone(),
                    MonitorRenderPayload {
                        monitor_id: aw.monitor_id.clone(),
                        wallpaper: wp,
                        playback: sanitized.playback.clone(),
                        paused,
                        language: sanitized.language.clone(),
                    },
                )
            })
            .collect()
    };

    for (label, payload) in payloads {
        let _ = app.emit_to(&label, "wallpaper-update", &payload);
    }

    let status = recompute_and_broadcast_status(&app, &handles.state);
    let guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    Ok(BootstrapState {
        library: guard.library.clone(),
        monitors: guard.monitors.clone(),
        status,
    })
}

#[tauri::command]
fn get_monitor_render_state(
    monitor_id: String,
    handles: State<'_, RuntimeHandles>,
) -> Result<MonitorRenderPayload, String> {
    let guard = handles.state.lock().map_err(|_| "State lock poisoned")?;
    let wp_id = guard
        .active_windows
        .get(&monitor_id)
        .map(|a| a.wallpaper_id.clone())
        .or_else(|| guard.library.assignments.get(&monitor_id).cloned());

    let wallpaper = wp_id.and_then(|id| guard.library.wallpapers.iter().find(|w| w.id == id).cloned());

    Ok(MonitorRenderPayload {
        monitor_id,
        wallpaper,
        playback: guard.library.settings.playback.clone(),
        paused: guard.status.is_paused,
        language: guard.library.settings.language.clone(),
    })
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    shutdown_and_exit(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared_state = Arc::new(Mutex::new(AppState::new()));
    let watcher_stop = Arc::new(AtomicBool::new(false));
    let is_quitting = Arc::new(AtomicBool::new(false));

    let protocol_state = Arc::clone(&shared_state);
    let setup_state = Arc::clone(&shared_state);
    let setup_watcher_stop = Arc::clone(&watcher_stop);
    let event_state = Arc::clone(&shared_state);
    let event_quitting = Arc::clone(&is_quitting);
    let exit_watcher_stop = Arc::clone(&watcher_stop);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(RuntimeHandles {
            state: shared_state,
            watcher_stop,
            is_quitting,
        })
        .register_uri_scheme_protocol("streamwall", move |_ctx, request| {
            let library_snapshot = protocol_state
                .lock()
                .map(|g| g.library.clone())
                .unwrap_or_default();
            protocol::handle_media_request(&request, &library_snapshot)
        })
        .setup(move |app| {
            let lang = setup_state
                .lock()
                .map(|g| g.library.settings.language.clone())
                .unwrap_or_else(|_| "tr".to_string());

            tray::setup_tray(app.handle(), &lang)?;
            monitor::start_performance_watcher(
                app.handle().clone(),
                Arc::clone(&setup_state),
                Arc::clone(&setup_watcher_stop),
            );
            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let minimize_to_tray = event_state
                        .lock()
                        .map(|g| g.library.settings.minimize_to_tray)
                        .unwrap_or(true);
                    if minimize_to_tray && !event_quitting.load(Ordering::SeqCst) {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_bootstrap_state,
            refresh_monitors,
            import_wallpaper_files,
            delete_wallpaper,
            toggle_favorite,
            apply_wallpaper,
            stop_wallpaper,
            toggle_manual_pause,
            update_settings,
            get_monitor_render_state,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building StreamWall");

    app.run(move |app_handle, event| {
        if let RunEvent::Exit = event {
            exit_watcher_stop.store(true, Ordering::SeqCst);
            let _ = stop_wallpaper_internal(app_handle, None);
        }
    });
}
