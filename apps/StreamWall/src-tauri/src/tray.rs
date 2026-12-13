use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};

pub const TRAY_ID: &str = "streamwall-tray";
pub const MENU_OPEN: &str = "tray_open";
pub const MENU_TOGGLE_PAUSE: &str = "tray_toggle_pause";
pub const MENU_STOP: &str = "tray_stop";
pub const MENU_QUIT: &str = "tray_quit";

struct TrayLabels {
    open: &'static str,
    toggle_pause: &'static str,
    stop: &'static str,
    quit: &'static str,
}

fn labels_for(language: &str, is_paused: bool) -> TrayLabels {
    if language == "en" {
        TrayLabels {
            open: "Open Control Panel",
            toggle_pause: if is_paused { "Resume Wallpaper" } else { "Pause Wallpaper" },
            stop: "Stop Wallpaper",
            quit: "Quit StreamWall",
        }
    } else {
        TrayLabels {
            open: "Paneli Aç",
            toggle_pause: if is_paused { "Devam Et" } else { "Duraklat" },
            stop: "Duvar Kağıdını Kapat",
            quit: "Çıkış",
        }
    }
}

pub fn build_tray_menu<R: Runtime>(
    app: &AppHandle<R>,
    language: &str,
    is_paused: bool,
    is_running: bool,
) -> tauri::Result<Menu<R>> {
    let labels = labels_for(language, is_paused);
    let open_item = MenuItem::with_id(app, MENU_OPEN, labels.open, true, None::<&str>)?;
    let pause_item = MenuItem::with_id(
        app,
        MENU_TOGGLE_PAUSE,
        labels.toggle_pause,
        is_running,
        None::<&str>,
    )?;
    let stop_item = MenuItem::with_id(app, MENU_STOP, labels.stop, is_running, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, labels.quit, true, None::<&str>)?;

    Menu::with_items(app, &[&open_item, &pause_item, &stop_item, &sep, &quit_item])
}

pub fn setup_tray(app: &AppHandle, language: &str) -> tauri::Result<()> {
    let menu = build_tray_menu(app, language, false, false)?;
    let icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("StreamWall")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_control_panel(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => show_control_panel(app),
            MENU_TOGGLE_PAUSE => {
                crate::toggle_manual_pause_internal(app);
            }
            MENU_STOP => {
                let _ = crate::stop_wallpaper_internal(app, None);
            }
            MENU_QUIT => {
                crate::shutdown_and_exit(app);
            }
            _ => {}
        })
        .build(app)?;

    Ok(())
}

pub fn refresh_tray_menu(app: &AppHandle, language: &str, is_paused: bool, is_running: bool) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, language, is_paused, is_running) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

pub fn show_control_panel<R: Runtime>(app: &AppHandle<R>) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}
