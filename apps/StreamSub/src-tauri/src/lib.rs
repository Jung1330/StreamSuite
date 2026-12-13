mod audio;
mod export;
mod state;
mod translate;
mod whisper;

use state::{
    AppState, AudioDeviceInfo, CaptureConfig, EngineStatus, OverlayConfig, TranscriptEntry,
};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, State, WindowEvent};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tokio::sync::mpsc;

#[tauri::command]
fn list_audio_devices() -> Result<Vec<AudioDeviceInfo>, String> {
    audio::list_audio_devices()
}

#[tauri::command]
fn get_engine_status() -> EngineStatus {
    whisper::get_engine_status()
}

#[tauri::command]
async fn download_engine(app: AppHandle, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    whisper::download_whisper_engine(app, state.http_client.clone()).await
}

#[tauri::command]
async fn download_model(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    model_id: String,
) -> Result<(), String> {
    whisper::download_model(app, state.http_client.clone(), model_id).await
}

#[tauri::command]
fn delete_model(model_id: String) -> Result<(), String> {
    whisper::delete_model(&model_id)
}

#[tauri::command]
fn open_models_folder() -> Result<(), String> {
    let dir = whisper::models_dir();
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn get_capture_config(state: State<'_, Arc<AppState>>) -> Result<CaptureConfig, String> {
    Ok(state.capture_config.read().await.clone())
}

#[tauri::command]
async fn update_capture_config(
    state: State<'_, Arc<AppState>>,
    config: CaptureConfig,
) -> Result<(), String> {
    *state.capture_config.write().await = config;
    Ok(())
}

#[tauri::command]
async fn get_overlay_config(state: State<'_, Arc<AppState>>) -> Result<OverlayConfig, String> {
    Ok(state.overlay_config.read().await.clone())
}

fn apply_overlay_window_state(app: &AppHandle, config: &OverlayConfig) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        let _ = overlay.set_always_on_top(true);
        let _ = overlay.set_ignore_cursor_events(config.locked);
        if config.visible {
            let _ = overlay.show();
        } else {
            let _ = overlay.hide();
        }
    }
    let _ = app.emit("overlay-config", config.clone());
}

#[tauri::command]
async fn update_overlay_config(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    config: OverlayConfig,
) -> Result<(), String> {
    *state.overlay_config.write().await = config.clone();
    apply_overlay_window_state(&app, &config);
    Ok(())
}

#[tauri::command]
async fn toggle_overlay_visibility(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<bool, String> {
    let updated = {
        let mut cfg = state.overlay_config.write().await;
        cfg.visible = !cfg.visible;
        cfg.clone()
    };
    apply_overlay_window_state(&app, &updated);
    Ok(updated.visible)
}

#[tauri::command]
async fn set_overlay_locked(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    locked: bool,
) -> Result<bool, String> {
    let updated = {
        let mut cfg = state.overlay_config.write().await;
        cfg.locked = locked;
        if !locked {
            cfg.visible = true;
        }
        cfg.clone()
    };
    apply_overlay_window_state(&app, &updated);
    Ok(updated.locked)
}

#[tauri::command]
async fn start_capture(app: AppHandle, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    if state.is_capturing.load(Ordering::SeqCst) {
        return Ok(());
    }

    let cfg = state.capture_config.read().await.clone();

    // Ensure whisper engine and chosen model are installed
    let status = whisper::get_engine_status();
    if !status.engine_installed {
        return Err("ENGINE_NOT_INSTALLED".to_string());
    }
    let model_ok = status
        .models
        .iter()
        .any(|m| m.id == cfg.model_id && m.installed);
    if !model_ok {
        return Err(format!("MODEL_NOT_INSTALLED:{}", cfg.model_id));
    }

    state.stop_signal.store(false, Ordering::SeqCst);
    state.is_capturing.store(true, Ordering::SeqCst);

    let (tx, mut rx) = mpsc::channel::<audio::AudioSegment>(8);

    // Spawn WASAPI capture thread
    let app_audio = app.clone();
    let state_audio = state.inner().clone();
    let source_kind = cfg.source_kind.clone();
    let device_id = cfg.device_id.clone();

    std::thread::Builder::new()
        .name("streamsub-wasapi".to_string())
        .spawn(move || {
            audio::run_wasapi_capture(app_audio, state_audio, source_kind, device_id, tx);
        })
        .map_err(|e| format!("Failed to spawn audio thread: {e}"))?;

    // Spawn async transcription + translation consumer
    let app_worker = app.clone();
    let state_worker = state.inner().clone();

    tauri::async_runtime::spawn(async move {
        while let Some(seg) = rx.recv().await {
            if state_worker.stop_signal.load(Ordering::Relaxed) {
                break;
            }
            let live_cfg = state_worker.capture_config.read().await.clone();
            let model_id = live_cfg.model_id.clone();
            let source_lang = live_cfg.source_lang.clone();

            let text_res = tokio::task::spawn_blocking(move || {
                whisper::transcribe_samples(&seg.samples, &model_id, &source_lang)
            })
            .await;

            let original = match text_res {
                Ok(Ok(t)) => t,
                Ok(Err(e)) => {
                    let _ = app_worker.emit("whisper-error", e);
                    continue;
                }
                Err(_) => continue,
            };

            if original.trim().is_empty() {
                continue;
            }

            let translated = if live_cfg.translate_enabled {
                match translate::translate_text(
                    &state_worker.http_client,
                    &original,
                    &live_cfg.source_lang,
                    &live_cfg.target_lang,
                )
                .await
                {
                    Ok(tr) if !tr.is_empty() => Some(tr),
                    _ => None,
                }
            } else {
                None
            };

            let now = chrono::Local::now();
            let entry = TranscriptEntry {
                id: uuid::Uuid::new_v4().to_string(),
                timestamp_ms: now.timestamp_millis(),
                start_ms: seg.start_ms,
                end_ms: seg.end_ms,
                time_label: now.format("%H:%M:%S").to_string(),
                original,
                translated,
                source_lang: live_cfg.source_lang.clone(),
                target_lang: live_cfg.target_lang.clone(),
            };

            if let Ok(mut list) = state_worker.transcripts.lock() {
                list.push(entry.clone());
                if list.len() > 2000 {
                    let excess = list.len() - 2000;
                    list.drain(0..excess);
                }
            }

            let _ = app_worker.emit("subtitle-update", entry);
        }
    });

    Ok(())
}

#[tauri::command]
fn stop_capture(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    state.stop_signal.store(true, Ordering::SeqCst);
    state.is_capturing.store(false, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
fn is_capturing(state: State<'_, Arc<AppState>>) -> bool {
    state.is_capturing.load(Ordering::SeqCst)
}

#[tauri::command]
fn get_transcripts(state: State<'_, Arc<AppState>>) -> Vec<TranscriptEntry> {
    state
        .transcripts
        .lock()
        .map(|l| l.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn clear_transcripts(app: AppHandle, state: State<'_, Arc<AppState>>) -> Result<(), String> {
    if let Ok(mut list) = state.transcripts.lock() {
        list.clear();
    }
    let _ = app.emit("transcripts-cleared", ());
    Ok(())
}

#[tauri::command]
async fn export_transcripts(
    state: State<'_, Arc<AppState>>,
    format: String,
) -> Result<Option<String>, String> {
    let entries = state
        .transcripts
        .lock()
        .map(|l| l.clone())
        .unwrap_or_default();
    if entries.is_empty() {
        return Err("NO_TRANSCRIPTS".to_string());
    }
    let display_mode = state.overlay_config.read().await.display_mode.clone();

    tokio::task::spawn_blocking(move || {
        export::save_transcript_dialog(&entries, &format, &display_mode)
    })
    .await
    .map_err(|e| format!("Export task failed: {e}"))?
}

#[tauri::command]
async fn send_test_subtitle(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    original: String,
    translated: Option<String>,
) -> Result<(), String> {
    let now = chrono::Local::now();
    let cfg = state.capture_config.read().await.clone();
    let entry = TranscriptEntry {
        id: uuid::Uuid::new_v4().to_string(),
        timestamp_ms: now.timestamp_millis(),
        start_ms: 0,
        end_ms: 3000,
        time_label: now.format("%H:%M:%S").to_string(),
        original,
        translated,
        source_lang: cfg.source_lang,
        target_lang: cfg.target_lang,
    };
    let _ = app.emit("subtitle-update", entry);
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app_state = Arc::new(AppState::new());

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(app_state.clone())
        .setup(move |app| {
            // Position overlay at bottom-center of primary monitor and lock click-through by default
            if let Some(overlay) = app.get_webview_window("overlay") {
                if let Ok(Some(monitor)) = overlay.primary_monitor() {
                    let mon_size = monitor.size();
                    let mon_pos = monitor.position();
                    let ov_w = 860i32;
                    let ov_h = 190i32;
                    let x = mon_pos.x + ((mon_size.width as i32 - ov_w) / 2);
                    let y = mon_pos.y + (mon_size.height as i32 - ov_h - 70);
                    let _ = overlay.set_position(PhysicalPosition::new(x, y));
                }
                let _ = overlay.set_always_on_top(true);
                let _ = overlay.set_ignore_cursor_events(true);
            }

            // Close entire app when main window closes
            if let Some(main_win) = app.get_webview_window("main") {
                let handle = app.handle().clone();
                let state_close = app_state.clone();
                main_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { .. } = event {
                        state_close.stop_signal.store(true, Ordering::SeqCst);
                        handle.exit(0);
                    }
                });
            }

            // Register global shortcut Ctrl+Alt+C to toggle overlay visibility
            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyC);
            let handle_sc = app.handle().clone();
            let state_sc = app_state.clone();
            let _ = app.global_shortcut().on_shortcut(shortcut, move |_app, _sc, event| {
                if event.state() == ShortcutState::Pressed {
                    let h = handle_sc.clone();
                    let st = state_sc.clone();
                    tauri::async_runtime::spawn(async move {
                        let updated = {
                            let mut cfg = st.overlay_config.write().await;
                            cfg.visible = !cfg.visible;
                            cfg.clone()
                        };
                        apply_overlay_window_state(&h, &updated);
                    });
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_audio_devices,
            get_engine_status,
            download_engine,
            download_model,
            delete_model,
            open_models_folder,
            get_capture_config,
            update_capture_config,
            get_overlay_config,
            update_overlay_config,
            toggle_overlay_visibility,
            set_overlay_locked,
            start_capture,
            stop_capture,
            is_capturing,
            get_transcripts,
            clear_transcripts,
            export_transcripts,
            send_test_subtitle,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamSub");
}
