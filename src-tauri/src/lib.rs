mod models;
mod monitor;
mod registry;
mod registry_cleaner;
mod safety;
mod scanner;
mod shortcuts;
mod uninstaller;
mod uwp;

use std::path::PathBuf;
use std::process::Command;

use models::{
    BrokenShortcutItem, DeepScanResult, DeleteResult, InstalledProgram, LeftoverItem,
    MonitorStatus, SnapshotDiffSession, UninstallResult, UwpApp,
};

#[tauri::command]
async fn list_installed_programs() -> Result<Vec<InstalledProgram>, String> {
    tauri::async_runtime::spawn_blocking(registry::list_installed_programs)
        .await
        .map_err(|e| format!("Failed to read registry: {}", e))
}

#[tauri::command]
async fn run_uninstaller(
    uninstall_string: String,
    quiet_uninstall_string: Option<String>,
    use_quiet: bool,
) -> Result<UninstallResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        uninstaller::run_uninstaller(
            &uninstall_string,
            quiet_uninstall_string.as_deref(),
            use_quiet,
        )
    })
    .await
    .map_err(|e| format!("Uninstaller task failed: {}", e))?
}

#[tauri::command]
async fn scan_leftovers(
    program_name: String,
    publisher: String,
    install_location: String,
) -> Result<Vec<LeftoverItem>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        scanner::scan_leftovers(&program_name, &publisher, &install_location)
    })
    .await
    .map_err(|e| format!("Leftover scan failed: {}", e))
}

#[tauri::command]
async fn deep_scan_leftovers(
    program_name: String,
    publisher: String,
    install_location: String,
    include_program_files: bool,
) -> Result<DeepScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        registry_cleaner::deep_scan_by_name(
            &program_name,
            &publisher,
            &install_location,
            include_program_files,
        )
    })
    .await
    .map_err(|e| format!("Deep leftover scan failed: {}", e))
}

#[tauri::command]
async fn scan_orphaned_leftovers() -> Result<DeepScanResult, String> {
    tauri::async_runtime::spawn_blocking(registry_cleaner::scan_orphaned_leftovers)
        .await
        .map_err(|e| format!("Orphan scan failed: {}", e))
}

#[tauri::command]
async fn delete_leftovers(paths: Vec<String>, permanent: bool) -> Result<DeleteResult, String> {
    tauri::async_runtime::spawn_blocking(move || scanner::delete_leftovers(paths, permanent))
        .await
        .map_err(|e| format!("Delete operation failed: {}", e))
}

#[tauri::command]
async fn delete_registry_keys(
    keys: Vec<(String, String)>,
    create_backup: Option<bool>,
) -> Result<DeleteResult, String> {
    let backup = create_backup.unwrap_or(true);
    tauri::async_runtime::spawn_blocking(move || {
        registry_cleaner::delete_registry_keys(keys, backup)
    })
    .await
    .map_err(|e| format!("Registry delete operation failed: {}", e))
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err("Path does not exist on disk.".to_string());
    }

    Command::new("explorer.exe")
        .arg(format!("/select,{}", target.to_string_lossy()))
        .spawn()
        .map_err(|e| format!("Failed to open Explorer: {}", e))?;

    Ok(())
}

#[tauri::command]
fn open_in_regedit(full_path: String) -> Result<(), String> {
    registry_cleaner::open_in_regedit(&full_path)
}

// --- Install Monitor commands ---

#[tauri::command]
async fn start_install_monitor() -> Result<MonitorStatus, String> {
    tauri::async_runtime::spawn_blocking(monitor::start_monitoring)
        .await
        .map_err(|e| format!("Monitor start failed: {}", e))?
}

#[tauri::command]
fn get_install_monitor_status() -> Result<MonitorStatus, String> {
    monitor::get_monitor_status()
}

#[tauri::command]
fn cancel_install_monitor() -> Result<(), String> {
    monitor::cancel_monitoring()
}

#[tauri::command]
async fn finish_install_monitor(session_name: String) -> Result<SnapshotDiffSession, String> {
    tauri::async_runtime::spawn_blocking(move || monitor::finish_monitoring(&session_name))
        .await
        .map_err(|e| format!("Monitor diff failed: {}", e))?
}

#[tauri::command]
async fn list_snapshot_sessions() -> Result<Vec<SnapshotDiffSession>, String> {
    tauri::async_runtime::spawn_blocking(monitor::list_snapshot_sessions)
        .await
        .map_err(|e| format!("Failed to list snapshots: {}", e))
}

#[tauri::command]
fn delete_snapshot_session(id: String) -> Result<(), String> {
    monitor::delete_snapshot_session(&id)
}

// --- UWP / Windows Store commands ---

#[tauri::command]
async fn list_uwp_apps() -> Result<Vec<UwpApp>, String> {
    tauri::async_runtime::spawn_blocking(uwp::list_uwp_apps)
        .await
        .map_err(|e| format!("Failed to list UWP apps: {}", e))?
}

#[tauri::command]
async fn uninstall_uwp_app(package_full_name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || uwp::uninstall_uwp_app(&package_full_name))
        .await
        .map_err(|e| format!("Failed to uninstall UWP app: {}", e))?
}

// --- Broken Shortcuts commands ---

#[tauri::command]
async fn scan_broken_shortcuts() -> Result<Vec<BrokenShortcutItem>, String> {
    tauri::async_runtime::spawn_blocking(shortcuts::scan_broken_shortcuts)
        .await
        .map_err(|e| format!("Shortcut scan failed: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            list_installed_programs,
            run_uninstaller,
            scan_leftovers,
            deep_scan_leftovers,
            scan_orphaned_leftovers,
            delete_leftovers,
            delete_registry_keys,
            reveal_in_explorer,
            open_in_regedit,
            start_install_monitor,
            get_install_monitor_status,
            cancel_install_monitor,
            finish_install_monitor,
            list_snapshot_sessions,
            delete_snapshot_session,
            list_uwp_apps,
            uninstall_uwp_app,
            scan_broken_shortcuts,
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamUninstall");
}
