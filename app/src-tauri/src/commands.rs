use crate::engine::DownloadManager;
use crate::models::{
    AddDownloadRequest, AppSettings, CustomHeaders, DownloadItem, DownloadPromptPayload,
    ProbeResult,
};
use crate::system;
use crate::ytdlp::{self, MediaInfoResult};
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use tauri::State;

pub struct AppState {
    pub manager: Arc<DownloadManager>,
}

#[tauri::command]
pub async fn get_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadItem>, String> {
    Ok(state.manager.get_downloads().await)
}

#[tauri::command]
pub async fn probe_url(
    state: State<'_, AppState>,
    url: String,
    cookie: Option<String>,
    referer: Option<String>,
    user_agent: Option<String>,
) -> Result<ProbeResult, String> {
    let headers = CustomHeaders {
        cookie,
        referer,
        user_agent,
        extra: Default::default(),
    };
    state.manager.probe_url(&url, &headers).await
}

#[tauri::command]
pub async fn get_media_formats(url: String) -> Result<MediaInfoResult, String> {
    ytdlp::fetch_media_info(&url).await
}

#[tauri::command]
pub async fn add_download(
    state: State<'_, AppState>,
    request: AddDownloadRequest,
) -> Result<DownloadItem, String> {
    state.manager.add_download(request).await
}

#[tauri::command]
pub async fn pause_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.manager.pause_download(&id).await
}

#[tauri::command]
pub async fn resume_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.manager.resume_download(&id).await
}

#[tauri::command]
pub async fn retry_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.manager.retry_download(&id).await
}

#[tauri::command]
pub async fn remove_download(
    state: State<'_, AppState>,
    id: String,
    delete_file: bool,
) -> Result<(), String> {
    state.manager.remove_download(&id, delete_file).await
}

#[tauri::command]
pub async fn pause_all(state: State<'_, AppState>) -> Result<(), String> {
    state.manager.pause_all().await
}

#[tauri::command]
pub async fn resume_all(state: State<'_, AppState>) -> Result<(), String> {
    state.manager.resume_all().await
}

#[tauri::command]
pub async fn set_download_speed_limit(
    state: State<'_, AppState>,
    id: String,
    limit_bps: u64,
) -> Result<(), String> {
    state.manager.set_download_speed_limit(&id, limit_bps).await
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.manager.get_settings().await)
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state.manager.update_settings(settings).await
}

#[tauri::command]
pub async fn open_file(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("File does not exist".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn open_folder(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    #[cfg(target_os = "windows")]
    {
        if p.exists() {
            Command::new("explorer")
                .args(["/select,", &path])
                .spawn()
                .map_err(|e| e.to_string())?;
        } else if let Some(parent) = p.parent() {
            Command::new("explorer")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let dir = p.parent().unwrap_or(p);
        let cmd = if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        Command::new(cmd)
            .arg(dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn compute_file_hash(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || system::compute_sha256(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cancel_shutdown() -> Result<(), String> {
    system::cancel_shutdown();
    Ok(())
}

#[tauri::command]
pub async fn take_pending_prompts(
    state: State<'_, AppState>,
) -> Result<Vec<DownloadPromptPayload>, String> {
    Ok(state.manager.take_pending_prompts().await)
}

#[tauri::command]
pub async fn take_prompt_session(
    state: State<'_, AppState>,
    key: String,
) -> Result<Option<DownloadPromptPayload>, String> {
    Ok(state.manager.take_prompt_session(&key).await)
}

#[tauri::command]
pub async fn open_download_window(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let items = state.manager.get_downloads().await;
    let title = items
        .into_iter()
        .find(|d| d.id == id)
        .map(|d| format!("{} — StreamDownloader", d.filename))
        .unwrap_or_else(|| "StreamDownloader".to_string());
    state
        .manager
        .open_download_dialog_window(None, Some(id), &title)
        .await
}

#[tauri::command]
pub async fn start_link_refresh(state: State<'_, AppState>, id: String) -> Result<String, String> {
    state.manager.start_link_refresh(&id).await
}

#[tauri::command]
pub async fn cancel_link_refresh(state: State<'_, AppState>) -> Result<(), String> {
    state.manager.cancel_link_refresh().await;
    Ok(())
}

#[tauri::command]
pub async fn pick_directory() -> Result<Option<String>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .pick_folder()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(picked)
}

#[tauri::command]
pub async fn pick_torrent_file() -> Result<Option<String>, String> {
    let picked = tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Torrent Files", &["torrent"])
            .pick_file()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(picked)
}
