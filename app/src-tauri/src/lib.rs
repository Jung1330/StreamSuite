mod api;
mod categorizer;
mod commands;
mod engine;
mod limiter;
mod models;
mod native_host;
mod resolver;
mod storage;
mod system;
mod torrent;
mod ytdlp;

pub fn handle_native_host() {
    native_host::handle_native_host_mode();
}

use commands::AppState;
use engine::DownloadManager;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "stream_downloader=info".into()),
        )
        .init();

    let manager = DownloadManager::new();
    let manager_for_setup = Arc::clone(&manager);
    let manager_for_close = Arc::clone(&manager);

    tauri::Builder::default()
        .manage(AppState { manager })
        .setup(move |app| {
            native_host::register_native_hosts(None);
            let handle = app.handle().clone();
            let mgr = Arc::clone(&manager_for_setup);

            // Start hidden in System Tray if launched with `--minimized` (Windows startup)
            if std::env::args().any(|a| a == "--minimized") {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }

            let mgr_clip = Arc::clone(&manager_for_setup);
            let mgr_resume = Arc::clone(&manager_for_setup);
            tauri::async_runtime::spawn(async move {
                mgr.set_app_handle(handle).await;
                let port = mgr.get_settings().await.api_port;
                api::start_local_api(mgr, port).await;
            });

            // Auto-resume unfinished downloads on startup if enabled in Settings
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
                if mgr_resume.get_settings().await.auto_resume_on_startup {
                    let _ = mgr_resume.resume_all().await;
                }
            });

            // Background Clipboard Monitor loop (active only when enabled in Settings)
            tauri::async_runtime::spawn(async move {
                let mut last_seen = system::read_clipboard_text().unwrap_or_default();
                loop {
                    tokio::time::sleep(std::time::Duration::from_millis(900)).await;
                    let enabled = mgr_clip.get_settings().await.clipboard_monitor;
                    if !enabled {
                        continue;
                    }
                    if let Some(text) = system::read_clipboard_text() {
                        if text != last_seen {
                            last_seen = text.clone();
                            if let Some(url) = system::looks_like_downloadable_url(&text) {
                                let req = models::AddDownloadRequest {
                                    url,
                                    filename: None,
                                    save_dir: None,
                                    segments: None,
                                    speed_limit_bps: None,
                                    cookie: None,
                                    referer: None,
                                    user_agent: None,
                                    auto_start: Some(true),
                                    format_id: None,
                                    is_audio_only: None,
                                };
                                let _ = mgr_clip.prompt_download(req).await;
                            }
                        }
                    }
                }
            });

            // Build System Tray
            let show_item = MenuItem::with_id(app, "show", "StreamDownloader'ı Göster / Show", true, None::<&str>)?;
            let pause_all_item = MenuItem::with_id(app, "pause_all", "Tümünü Duraklat / Pause All", true, None::<&str>)?;
            let resume_all_item = MenuItem::with_id(app, "resume_all", "Tümünü Devam Ettir / Resume All", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Çıkış / Quit", true, None::<&str>)?;

            let menu = Menu::with_items(app, &[&show_item, &pause_all_item, &resume_all_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("StreamDownloader")
                .on_menu_event(|app, event| {
                    let state = app.state::<AppState>();
                    let mgr = Arc::clone(&state.manager);
                    match event.id.as_ref() {
                        "show" => {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.unminimize();
                                let _ = win.set_focus();
                            }
                        }
                        "pause_all" => {
                            tauri::async_runtime::spawn(async move {
                                let _ = mgr.pause_all().await;
                            });
                        }
                        "resume_all" => {
                            tauri::async_runtime::spawn(async move {
                                let _ = mgr.resume_all().await;
                            });
                        }
                        "quit" => {
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                let _ = mgr.pause_all().await;
                                app_handle.exit(0);
                            });
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let mgr = Arc::clone(&manager_for_close);
                    let minimize_to_tray = tauri::async_runtime::block_on(async {
                        mgr.get_settings().await.minimize_to_tray
                    });
                    if minimize_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_downloads,
            commands::probe_url,
            commands::get_media_formats,
            commands::add_download,
            commands::pause_download,
            commands::resume_download,
            commands::retry_download,
            commands::remove_download,
            commands::pause_all,
            commands::resume_all,
            commands::set_download_speed_limit,
            commands::get_settings,
            commands::update_settings,
            commands::open_file,
            commands::open_folder,
            commands::pick_directory,
            commands::pick_torrent_file,
            commands::compute_file_hash,
            commands::cancel_shutdown,
            commands::take_pending_prompts,
            commands::take_prompt_session,
            commands::open_download_window,
            commands::start_link_refresh,
            commands::cancel_link_refresh,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamDownloader");
}
