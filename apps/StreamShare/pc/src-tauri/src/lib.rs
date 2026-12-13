mod commands;
mod discovery;
mod protocol;
mod sender;
mod server;
mod state;
mod webdrop;

use crate::protocol::DEFAULT_HTTP_PORT;
use crate::state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let (listener, port) = bind_http_listener(DEFAULT_HTTP_PORT);
            let app_state = AppState::new(handle, port);
            app.manage(app_state.clone());

            let server_state = app_state.clone();
            tauri::async_runtime::spawn(async move {
                discovery::start_discovery(server_state.clone());
                let router = server::build_router(server_state);
                if let Ok(tokio_listener) = tokio::net::TcpListener::from_std(listener) {
                    let _ = axum::serve(tokio_listener, router).await;
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_local_info,
            commands::get_peers,
            commands::rotate_pin,
            commands::pair_manual_peer,
            commands::send_files,
            commands::send_clipboard,
            commands::respond_transfer_request,
            commands::get_webdrop_files,
            commands::add_webdrop_files,
            commands::remove_webdrop_file,
            commands::update_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamShare");
}

fn bind_http_listener(preferred: u16) -> (std::net::TcpListener, u16) {
    for port in preferred..preferred.saturating_add(30) {
        if let Ok(l) = std::net::TcpListener::bind(("0.0.0.0", port)) {
            let _ = l.set_nonblocking(true);
            return (l, port);
        }
    }
    let l = std::net::TcpListener::bind(("0.0.0.0", 0)).expect("failed to bind local HTTP port");
    let _ = l.set_nonblocking(true);
    let port = l.local_addr().map(|a| a.port()).unwrap_or(preferred);
    (l, port)
}
