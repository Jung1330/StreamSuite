use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::session::AppState;

pub fn setup_tray(app: &AppHandle, state: AppState) -> tauri::Result<()> {
    let show_item = MenuItem::with_id(app, "show", "StreamClose'u Göster / Show", true, None::<&str>)?;
    let toggle_item = MenuItem::with_id(
        app,
        "toggle_session",
        "Oturumu Başlat / Durdur (Toggle Session)",
        true,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Çıkış / Quit", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&show_item, &toggle_item, &separator, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("streamclose-tray")
        .tooltip("StreamClose — Session Guard & EcoQoS")
        .menu(&menu)
        .show_menu_on_left_click(false);

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let state_for_menu = state.clone();
    builder
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => {
                show_main_window(app);
            }
            "toggle_session" => {
                let is_active = state_for_menu.get_status().active;
                if is_active {
                    state_for_menu.stop_session(Some(app));
                } else {
                    state_for_menu.start_session(Some(app), None);
                }
            }
            "quit" => {
                // Gracefully restore EcoQoS & power plan before exiting
                if state_for_menu.get_status().active {
                    state_for_menu.stop_session(Some(app));
                }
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
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}
