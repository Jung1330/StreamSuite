use crate::sender;
use crate::state::{generate_pin, AppState, LocalDeviceInfo, PeerDevice, WebDropFile};
use std::path::PathBuf;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub async fn get_local_info(state: State<'_, AppState>) -> Result<LocalDeviceInfo, String> {
    Ok(state.local_info().await)
}

#[tauri::command]
pub async fn get_peers(state: State<'_, AppState>) -> Result<Vec<PeerDevice>, String> {
    let s = state.inner.read().await;
    Ok(s.peers.values().cloned().collect())
}

#[tauri::command]
pub async fn rotate_pin(state: State<'_, AppState>) -> Result<LocalDeviceInfo, String> {
    {
        let mut s = state.inner.write().await;
        s.pin = generate_pin();
    }
    Ok(state.local_info().await)
}

#[tauri::command]
pub async fn pair_manual_peer(
    state: State<'_, AppState>,
    address: String,
    pin: String,
) -> Result<PeerDevice, String> {
    sender::pair_manual_peer(&state, &address, &pin).await
}

#[tauri::command]
pub async fn send_files(
    state: State<'_, AppState>,
    peer_id: String,
    paths: Vec<String>,
    pin: String,
    zip_folders: bool,
) -> Result<(), String> {
    sender::send_files(state.inner().clone(), peer_id, paths, pin, zip_folders).await
}

#[tauri::command]
pub async fn send_clipboard(
    state: State<'_, AppState>,
    peer_id: String,
    text: String,
    pin: String,
) -> Result<(), String> {
    sender::send_clipboard(&state, &peer_id, text, pin).await
}

#[tauri::command]
pub async fn respond_transfer_request(
    state: State<'_, AppState>,
    transfer_id: String,
    accepted: bool,
    trust_sender: bool,
) -> Result<(), String> {
    let mut s = state.inner.write().await;
    if let Some(pending) = s.pending_decisions.remove(&transfer_id) {
        if accepted && trust_sender {
            s.trusted_devices.insert(pending.sender_id.clone());
            if let Some(peer) = s.peers.get_mut(&pending.sender_id) {
                peer.trusted = true;
            }
        }
        let _ = pending.responder.send(accepted);
    }
    Ok(())
}

#[tauri::command]
pub async fn get_webdrop_files(state: State<'_, AppState>) -> Result<Vec<WebDropFile>, String> {
    Ok(state.inner.read().await.webdrop_files.clone())
}

#[tauri::command]
pub async fn add_webdrop_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<WebDropFile>, String> {
    let mut s = state.inner.write().await;
    for raw in paths {
        let p = PathBuf::from(&raw);
        if let Ok(meta) = std::fs::metadata(&p) {
            if meta.is_file() {
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("file")
                    .to_string();
                s.webdrop_files.push(WebDropFile {
                    id: Uuid::new_v4().to_string(),
                    name,
                    path: raw,
                    size: meta.len(),
                });
            }
        }
    }
    Ok(s.webdrop_files.clone())
}

#[tauri::command]
pub async fn remove_webdrop_file(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<WebDropFile>, String> {
    let mut s = state.inner.write().await;
    s.webdrop_files.retain(|f| f.id != id);
    Ok(s.webdrop_files.clone())
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    name: String,
    save_dir: String,
    auto_accept_trusted: bool,
) -> Result<LocalDeviceInfo, String> {
    {
        let mut s = state.inner.write().await;
        if !name.is_empty() {
            s.name = name;
        }
        if !save_dir.is_empty() {
            let p = PathBuf::from(&save_dir);
            let _ = std::fs::create_dir_all(&p);
            s.save_dir = p;
        }
        s.auto_accept_trusted = auto_accept_trusted;
    }
    Ok(state.local_info().await)
}
