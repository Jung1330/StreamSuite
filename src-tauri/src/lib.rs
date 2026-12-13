mod models;
mod ocr;
mod storage;
mod translator;
mod win_util;

use crate::models::{
    AppSettings, HistoryItem, OcrOverlayPayload, OpenMainPayload, PopupTriggerPayload,
    ToggleVocabRequest, ToggleVocabResponse, TranslateRequest, TranslateResponse, VocabItem,
};
use crate::storage::{
    export_vocab_to_csv, load_history, load_settings, load_vocab, save_history, save_settings,
    save_vocab, MAX_HISTORY_ITEMS,
};
use crate::translator::{build_http_client, TranslationCache};
use arboard::Clipboard;
use reqwest::Client;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const POPUP_LOGICAL_WIDTH: f64 = 430.0;
const POPUP_LOGICAL_HEIGHT: f64 = 310.0;

pub struct AppState {
    pub settings: Mutex<AppSettings>,
    pub history: Mutex<Vec<HistoryItem>>,
    pub vocab: Mutex<Vec<VocabItem>>,
    pub cache: tokio::sync::Mutex<TranslationCache>,
    pub http: Client,
    pub request_counter: AtomicU64,
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn read_clipboard_text() -> Option<String> {
    let mut cb = Clipboard::new().ok()?;
    let txt = cb.get_text().ok()?;
    let trimmed = txt.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

fn write_clipboard_text(text: &str) -> Result<(), String> {
    let mut cb = Clipboard::new().map_err(|e| format!("Pano açılamadı: {}", e))?;
    cb.set_text(text.to_string())
        .map_err(|e| format!("Panoya kopyalanamadı: {}", e))
}

fn show_popup_with_text(app: &AppHandle, text: String) {
    let req_id = if let Some(state) = app.try_state::<AppState>() {
        state.request_counter.fetch_add(1, Ordering::Relaxed) + 1
    } else {
        1
    };

    let (x, y) = win_util::compute_popup_position(POPUP_LOGICAL_WIDTH, POPUP_LOGICAL_HEIGHT);

    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.set_position(PhysicalPosition::new(x, y));
        let _ = popup.show();
        let _ = popup.unminimize();
        let _ = popup.set_focus();
        let _ = popup.emit(
            "popup-translate",
            PopupTriggerPayload {
                text,
                request_id: req_id,
            },
        );
    }
}

fn show_popup_with_clipboard(app: &AppHandle, auto_copy: bool) {
    let app_handle = app.clone();
    std::thread::spawn(move || {
        if auto_copy {
            win_util::simulate_ctrl_c();
            std::thread::sleep(std::time::Duration::from_millis(90));
        }
        let text = read_clipboard_text().unwrap_or_default();
        show_popup_with_text(&app_handle, text);
    });
}

fn open_ocr_overlay(app: &AppHandle) {
    let (vx, vy, vw, vh) = win_util::get_virtual_screen_bounds();
    if let Some(ocr_win) = app.get_webview_window("ocr") {
        let _ = ocr_win.set_position(PhysicalPosition::new(vx, vy));
        let _ = ocr_win.set_size(PhysicalSize::new(vw as u32, vh as u32));
        let _ = ocr_win.show();
        let _ = ocr_win.set_focus();
        let _ = ocr_win.emit("ocr-start", OcrOverlayPayload { vx, vy, vw, vh });
    }
}

fn run_writeback_mode(app: &AppHandle) {
    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let prev_clipboard = read_clipboard_text();

        // Copy currently highlighted text in the active window
        let copied = tokio::task::spawn_blocking(|| {
            win_util::simulate_ctrl_c();
            std::thread::sleep(std::time::Duration::from_millis(95));
            read_clipboard_text()
        })
        .await
        .ok()
        .flatten();

        let Some(selected_text) = copied else {
            return;
        };

        let Some(state) = app_handle.try_state::<AppState>() else {
            return;
        };

        let settings = match state.settings.lock() {
            Ok(g) => g.clone(),
            Err(_) => return,
        };

        let req = TranslateRequest {
            text: selected_text,
            source_lang: "auto".to_string(),
            target_lang: settings.default_target.clone(),
            save_history: true,
        };

        let Ok(res) = translator::translate(&state.http, &state.cache, &settings, &req).await
        else {
            return;
        };

        // Save to history
        let item = HistoryItem {
            id: format!(
                "{}-{}",
                now_unix_secs(),
                state.request_counter.fetch_add(1, Ordering::Relaxed)
            ),
            source_text: res.source_text.clone(),
            translated_text: res.translated_text.clone(),
            source_lang: res.detected_source_lang.clone(),
            target_lang: res.target_lang.clone(),
            provider: res.provider.clone(),
            timestamp: now_unix_secs(),
        };
        if let Ok(mut hist) = state.history.lock() {
            let is_dup = hist.first().map_or(false, |top| {
                top.source_text == item.source_text && top.target_lang == item.target_lang
            });
            if !is_dup {
                hist.insert(0, item);
                hist.truncate(MAX_HISTORY_ITEMS);
                let _ = save_history(&hist);
                let _ = app_handle.emit("history-updated", ());
            }
        }

        // Write translation to clipboard, paste in-place, then restore previous clipboard
        let translated = res.translated_text.clone();
        let _ = tokio::task::spawn_blocking(move || {
            if write_clipboard_text(&translated).is_ok() {
                std::thread::sleep(std::time::Duration::from_millis(40));
                win_util::simulate_ctrl_v();
                if let Some(prev) = prev_clipboard {
                    std::thread::sleep(std::time::Duration::from_millis(260));
                    let _ = write_clipboard_text(&prev);
                }
            }
        })
        .await;
    });
}

fn register_all_shortcuts(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    // 1. Instant Translate Popup Shortcut
    let main_sc = settings.shortcut.trim();
    if !main_sc.is_empty() {
        let h = app.clone();
        gs.on_shortcut(main_sc, move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let auto_copy = h
                    .try_state::<AppState>()
                    .and_then(|s| s.settings.lock().ok().map(|g| g.auto_copy_on_shortcut))
                    .unwrap_or(true);
                show_popup_with_clipboard(&h, auto_copy);
            }
        })
        .map_err(|e| format!("Ana kısayol kaydedilemedi ('{}'): {}", main_sc, e))?;
    }

    // 2. Screen Region OCR Shortcut
    let ocr_sc = settings.ocr_shortcut.trim();
    if !ocr_sc.is_empty() && !ocr_sc.eq_ignore_ascii_case(main_sc) {
        let h = app.clone();
        gs.on_shortcut(ocr_sc, move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                open_ocr_overlay(&h);
            }
        })
        .map_err(|e| format!("OCR kısayolu kaydedilemedi ('{}'): {}", ocr_sc, e))?;
    }

    // 3. Write-Back In-Place Replace Shortcut
    let wb_sc = settings.writeback_shortcut.trim();
    if !wb_sc.is_empty()
        && !wb_sc.eq_ignore_ascii_case(main_sc)
        && !wb_sc.eq_ignore_ascii_case(ocr_sc)
    {
        let h = app.clone();
        gs.on_shortcut(wb_sc, move |_app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                run_writeback_mode(&h);
            }
        })
        .map_err(|e| format!("Write-Back kısayolu kaydedilemedi ('{}'): {}", wb_sc, e))?;
    }

    Ok(())
}

#[tauri::command]
async fn translate_text(
    req: TranslateRequest,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<TranslateResponse, String> {
    let settings = state
        .settings
        .lock()
        .map_err(|_| "Ayar kilidi alınamadı".to_string())?
        .clone();

    let res = translator::translate(&state.http, &state.cache, &settings, &req).await?;

    if req.save_history {
        let item = HistoryItem {
            id: format!(
                "{}-{}",
                now_unix_secs(),
                state.request_counter.fetch_add(1, Ordering::Relaxed)
            ),
            source_text: res.source_text.clone(),
            translated_text: res.translated_text.clone(),
            source_lang: res.detected_source_lang.clone(),
            target_lang: res.target_lang.clone(),
            provider: res.provider.clone(),
            timestamp: now_unix_secs(),
        };

        if let Ok(mut hist) = state.history.lock() {
            let is_dup = hist.first().map_or(false, |top| {
                top.source_text == item.source_text && top.target_lang == item.target_lang
            });
            if !is_dup {
                hist.insert(0, item);
                hist.truncate(MAX_HISTORY_ITEMS);
                let _ = save_history(&hist);
                let _ = app.emit("history-updated", ());
            }
        }
    }

    Ok(res)
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let guard = state
        .settings
        .lock()
        .map_err(|_| "Ayarlar okunamadı".to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
fn save_app_settings(
    new_settings: AppSettings,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<AppSettings, String> {
    register_all_shortcuts(&app, &new_settings)?;
    win_util::set_double_ctrl_c_enabled(new_settings.double_ctrl_c);

    save_settings(&new_settings)?;

    if let Ok(mut guard) = state.settings.lock() {
        *guard = new_settings.clone();
    }

    let _ = app.emit("settings-updated", new_settings.clone());
    Ok(new_settings)
}

#[tauri::command]
fn get_history(state: State<'_, AppState>) -> Result<Vec<HistoryItem>, String> {
    let guard = state
        .history
        .lock()
        .map_err(|_| "Geçmiş okunamadı".to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
fn delete_history_item(
    id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<HistoryItem>, String> {
    let mut guard = state
        .history
        .lock()
        .map_err(|_| "Geçmiş kilidi alınamadı".to_string())?;
    guard.retain(|item| item.id != id);
    save_history(&guard)?;
    let cloned = guard.clone();
    let _ = app.emit("history-updated", ());
    Ok(cloned)
}

#[tauri::command]
fn clear_history(state: State<'_, AppState>, app: AppHandle) -> Result<(), String> {
    let mut guard = state
        .history
        .lock()
        .map_err(|_| "Geçmiş kilidi alınamadı".to_string())?;
    guard.clear();
    save_history(&guard)?;
    let _ = app.emit("history-updated", ());
    Ok(())
}

#[tauri::command]
fn get_vocab(state: State<'_, AppState>) -> Result<Vec<VocabItem>, String> {
    let guard = state
        .vocab
        .lock()
        .map_err(|_| "Kelime defteri okunamadı".to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
fn toggle_vocab(
    req: ToggleVocabRequest,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<ToggleVocabResponse, String> {
    let src = req.source_text.trim().to_string();
    let tgt = req.translated_text.trim().to_string();
    if src.is_empty() || tgt.is_empty() {
        return Err("Kaydedilecek kelime veya çeviri boş.".to_string());
    }

    let mut guard = state
        .vocab
        .lock()
        .map_err(|_| "Kelime defteri kilidi alınamadı".to_string())?;

    let existing_idx = guard.iter().position(|item| {
        item.source_text.eq_ignore_ascii_case(&src)
            && item.target_lang.eq_ignore_ascii_case(&req.target_lang)
    });

    let saved = if let Some(idx) = existing_idx {
        guard.remove(idx);
        false
    } else {
        guard.insert(
            0,
            VocabItem {
                id: format!(
                    "v-{}-{}",
                    now_unix_secs(),
                    state.request_counter.fetch_add(1, Ordering::Relaxed)
                ),
                source_text: src,
                translated_text: tgt,
                source_lang: req.source_lang,
                target_lang: req.target_lang,
                pos_summary: req.pos_summary,
                timestamp: now_unix_secs(),
            },
        );
        true
    };

    save_vocab(&guard)?;
    let items = guard.clone();
    let _ = app.emit("vocab-updated", ());
    Ok(ToggleVocabResponse { saved, items })
}

#[tauri::command]
fn delete_vocab_item(
    id: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Vec<VocabItem>, String> {
    let mut guard = state
        .vocab
        .lock()
        .map_err(|_| "Kelime defteri kilidi alınamadı".to_string())?;
    guard.retain(|item| item.id != id);
    save_vocab(&guard)?;
    let items = guard.clone();
    let _ = app.emit("vocab-updated", ());
    Ok(items)
}

#[tauri::command]
fn export_vocab_csv(state: State<'_, AppState>) -> Result<String, String> {
    let guard = state
        .vocab
        .lock()
        .map_err(|_| "Kelime defteri okunamadı".to_string())?;
    export_vocab_to_csv(&guard)
}

#[tauri::command]
async fn clear_cache(state: State<'_, AppState>) -> Result<usize, String> {
    let mut guard = state.cache.lock().await;
    let prev = guard.len();
    guard.clear();
    Ok(prev)
}

#[tauri::command]
async fn get_cache_size(state: State<'_, AppState>) -> Result<usize, String> {
    let guard = state.cache.lock().await;
    Ok(guard.len())
}

#[tauri::command]
fn copy_to_clipboard(text: String) -> Result<(), String> {
    write_clipboard_text(&text)
}

#[tauri::command]
fn read_clipboard() -> Result<String, String> {
    Ok(read_clipboard_text().unwrap_or_default())
}

#[tauri::command]
fn hide_popup(app: AppHandle) -> Result<(), String> {
    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
    Ok(())
}

#[tauri::command]
fn start_ocr_capture(app: AppHandle) -> Result<(), String> {
    open_ocr_overlay(&app);
    Ok(())
}

#[tauri::command]
fn hide_ocr_overlay(app: AppHandle) -> Result<(), String> {
    if let Some(ocr_win) = app.get_webview_window("ocr") {
        let _ = ocr_win.hide();
    }
    Ok(())
}

#[tauri::command]
async fn ocr_region_and_translate(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    app: AppHandle,
) -> Result<(), String> {
    // Hide the dimmed overlay first so GDI captures the clean underlying screen
    if let Some(ocr_win) = app.get_webview_window("ocr") {
        let _ = ocr_win.hide();
    }

    let recognized = tokio::task::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_millis(75));
        ocr::recognize_screen_region(x, y, width, height)
    })
    .await
    .map_err(|e| format!("OCR iş parçacığı hatası: {}", e))?;

    match recognized {
        Ok(text) => {
            show_popup_with_text(&app, text);
            Ok(())
        }
        Err(err) => {
            // Still surface the message in popup or return error cleanly
            show_popup_with_text(&app, String::new());
            Err(err)
        }
    }
}

#[tauri::command]
fn open_main_with_text(payload: OpenMainPayload, app: AppHandle) -> Result<(), String> {
    if let Some(popup) = app.get_webview_window("popup") {
        let _ = popup.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        let _ = main.emit("open-in-main", payload);
    }
    Ok(())
}

#[tauri::command]
fn trigger_clipboard_popup(app: AppHandle) -> Result<(), String> {
    show_popup_with_clipboard(&app, false);
    Ok(())
}

pub fn run() {
    let initial_settings = load_settings();
    let initial_history = load_history();
    let initial_vocab = load_vocab();
    let double_cc = initial_settings.double_ctrl_c;
    let boot_settings = initial_settings.clone();

    let state = AppState {
        settings: Mutex::new(initial_settings),
        history: Mutex::new(initial_history),
        vocab: Mutex::new(initial_vocab),
        cache: tokio::sync::Mutex::new(TranslationCache::new()),
        http: build_http_client(),
        request_counter: AtomicU64::new(1),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(state)
        .setup(move |app| {
            let handle = app.handle().clone();

            // Register global shortcuts (Translate, OCR, Write-Back)
            if let Err(err) = register_all_shortcuts(&handle, &boot_settings) {
                eprintln!("[StreamTranslate] Shortcut warning: {}", err);
            }

            // Start optional double Ctrl+C hook
            win_util::set_double_ctrl_c_enabled(double_cc);
            let hook_handle = handle.clone();
            win_util::start_double_ctrl_c_listener(move || {
                show_popup_with_clipboard(&hook_handle, false);
            });

            // Build system tray
            let show_item =
                MenuItem::with_id(app, "show", "StreamTranslate'i Aç", true, None::<&str>)?;
            let translate_item =
                MenuItem::with_id(app, "translate_clip", "Panoyu Çevir", true, None::<&str>)?;
            let ocr_item = MenuItem::with_id(
                app,
                "ocr_capture",
                "Ekran Bölgesi Çevir (OCR)",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &translate_item, &ocr_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&menu)
                .tooltip("StreamTranslate")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(main) = app.get_webview_window("main") {
                            let _ = main.show();
                            let _ = main.unminimize();
                            let _ = main.set_focus();
                        }
                    }
                    "translate_clip" => {
                        show_popup_with_clipboard(app, false);
                    }
                    "ocr_capture" => {
                        open_ocr_overlay(app);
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
                        if let Some(main) = app.get_webview_window("main") {
                            if main.is_visible().unwrap_or(false) {
                                let _ = main.hide();
                            } else {
                                let _ = main.show();
                                let _ = main.unminimize();
                                let _ = main.set_focus();
                            }
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            let _tray = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            translate_text,
            get_settings,
            save_app_settings,
            get_history,
            delete_history_item,
            clear_history,
            get_vocab,
            toggle_vocab,
            delete_vocab_item,
            export_vocab_csv,
            clear_cache,
            get_cache_size,
            copy_to_clipboard,
            read_clipboard,
            hide_popup,
            start_ocr_capture,
            hide_ocr_overlay,
            ocr_region_and_translate,
            open_main_with_text,
            trigger_clipboard_popup
        ])
        .run(tauri::generate_context!())
        .expect("StreamTranslate başlatılırken hata oluştu");
}
