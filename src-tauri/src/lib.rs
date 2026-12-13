mod features;
mod scanner;

use features::{
    delete_saved_snapshot, diff_index_with_snapshot, find_duplicates_in_index,
    list_saved_snapshots, save_snapshot_from_index, DuplicateReport, SnapshotDiffReport,
    SnapshotMeta,
};
use scanner::{
    check_protection, run_parallel_scan, CategoryStat, FileItem, NodeView, ProtectionLevel,
    ScanIndex, ScanSummary,
};
use serde::{Deserialize, Serialize};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use sysinfo::{DiskKind, Disks};
use tauri::{AppHandle, Emitter, State};

pub struct AppState {
    pub scan_index: Arc<Mutex<Option<ScanIndex>>>,
    pub cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DriveInfo {
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub kind: String,
    pub total_space: u64,
    pub available_space: u64,
    pub used_space: u64,
    pub used_percent: f64,
    pub is_removable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TrashResult {
    pub freed_bytes: u64,
    pub deleted_count: usize,
    pub summary: Option<ScanSummary>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BatchTrashInput {
    pub node_id: Option<usize>,
    pub path: String,
}

#[tauri::command]
fn get_drives() -> Vec<DriveInfo> {
    let disks = Disks::new_with_refreshed_list();
    let mut result: Vec<DriveInfo> = disks
        .list()
        .iter()
        .map(|d| {
            let total = d.total_space();
            let avail = d.available_space();
            let used = total.saturating_sub(avail);
            let used_percent = if total > 0 {
                (used as f64 / total as f64) * 100.0
            } else {
                0.0
            };
            let kind = match d.kind() {
                DiskKind::SSD => "SSD".to_string(),
                DiskKind::HDD => "HDD".to_string(),
                _ => "Disk".to_string(),
            };
            let label = d.name().to_string_lossy().to_string();
            let mount = d.mount_point().to_string_lossy().to_string();
            let fs = d.file_system().to_string_lossy().to_string();
            DriveInfo {
                name: label,
                mount_point: mount,
                file_system: fs,
                kind,
                total_space: total,
                available_space: avail,
                used_space: used,
                used_percent,
                is_removable: d.is_removable(),
            }
        })
        .collect();

    result.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    result
}

#[tauri::command]
async fn start_scan(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<ScanSummary, String> {
    {
        let mut guard = state.cancel_flag.lock().map_err(|e| e.to_string())?;
        if let Some(old) = guard.as_ref() {
            old.store(true, Ordering::Relaxed);
        }
        let flag = Arc::new(AtomicBool::new(false));
        *guard = Some(Arc::clone(&flag));
    }

    let cancel_flag = {
        let guard = state.cancel_flag.lock().map_err(|e| e.to_string())?;
        guard.clone().unwrap()
    };

    let app_clone = app.clone();
    let path_clone = path.clone();

    let (index, cancelled) = tauri::async_runtime::spawn_blocking(move || {
        run_parallel_scan(&path_clone, cancel_flag, |progress| {
            let _ = app_clone.emit("scan-progress", progress);
        })
    })
    .await
    .map_err(|e| format!("Scan task failed: {}", e))??;

    let summary = index.build_summary(cancelled);

    {
        let mut idx_guard = state.scan_index.lock().map_err(|e| e.to_string())?;
        *idx_guard = Some(index);
    }

    Ok(summary)
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) -> Result<(), String> {
    let guard = state.cancel_flag.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = guard.as_ref() {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
fn get_node_view(
    state: State<'_, AppState>,
    node_id: usize,
    limit: Option<usize>,
    extensions: Option<Vec<String>>,
) -> Result<NodeView, String> {
    let guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
    index.get_node_view(node_id, limit, extensions.as_deref())
}

#[tauri::command]
fn get_top_files(state: State<'_, AppState>) -> Result<Vec<FileItem>, String> {
    let guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
    Ok(index.top_files.clone())
}

#[tauri::command]
fn get_categories(state: State<'_, AppState>) -> Result<Vec<CategoryStat>, String> {
    let guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
    Ok(index.categories.clone())
}

#[tauri::command]
fn get_forgotten_files(
    state: State<'_, AppState>,
    min_size_mb: Option<u64>,
    older_than_days: Option<u64>,
) -> Result<Vec<FileItem>, String> {
    let guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
    Ok(index.get_forgotten_files(min_size_mb.unwrap_or(500), older_than_days.unwrap_or(180)))
}

#[tauri::command]
async fn find_duplicates(
    state: State<'_, AppState>,
    min_size_mb: Option<u64>,
) -> Result<DuplicateReport, String> {
    let index_arc = Arc::clone(&state.scan_index);
    let min_mb = min_size_mb.unwrap_or(1).max(1);

    tauri::async_runtime::spawn_blocking(move || {
        let guard = index_arc.lock().map_err(|e| e.to_string())?;
        let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
        Ok(find_duplicates_in_index(index, min_mb))
    })
    .await
    .map_err(|e| format!("Duplicate scan failed: {}", e))?
}

#[tauri::command]
fn save_snapshot(state: State<'_, AppState>) -> Result<SnapshotMeta, String> {
    let guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
    save_snapshot_from_index(index)
}

#[tauri::command]
fn list_snapshots(root_path: Option<String>) -> Result<Vec<SnapshotMeta>, String> {
    list_saved_snapshots(root_path.as_deref())
}

#[tauri::command]
fn diff_with_snapshot(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> Result<SnapshotDiffReport, String> {
    let guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    let index = guard.as_ref().ok_or_else(|| "No active scan".to_string())?;
    diff_index_with_snapshot(index, &snapshot_id)
}

#[tauri::command]
fn delete_snapshot(snapshot_id: String) -> Result<(), String> {
    delete_saved_snapshot(&snapshot_id)
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
        Err("Only supported on Windows".to_string())
    }
}

#[tauri::command]
fn trash_item(
    state: State<'_, AppState>,
    node_id: Option<usize>,
    path: String,
) -> Result<TrashResult, String> {
    if check_protection(&path) == ProtectionLevel::Protected {
        return Err("Protected Windows system path cannot be deleted.".to_string());
    }

    trash::delete(&path).map_err(|e| format!("Failed to move to Recycle Bin: {}", e))?;

    let mut guard = state.scan_index.lock().map_err(|e| e.to_string())?;
    if let Some(index) = guard.as_mut() {
        let target_id = node_id.or_else(|| {
            index
                .nodes
                .iter()
                .find(|n| !n.deleted && n.path.eq_ignore_ascii_case(&path))
                .map(|n| n.id)
        });
        let freed = target_id.and_then(|id| index.mark_deleted(id)).unwrap_or(0);
        let summary = index.build_summary(false);
        return Ok(TrashResult {
            freed_bytes: freed,
            deleted_count: 1,
            summary: Some(summary),
        });
    }

    Ok(TrashResult {
        freed_bytes: 0,
        deleted_count: 1,
        summary: None,
    })
}

#[tauri::command]
fn trash_batch(
    state: State<'_, AppState>,
    items: Vec<BatchTrashInput>,
) -> Result<TrashResult, String> {
    let mut freed_total = 0u64;
    let mut deleted_count = 0usize;

    let mut guard = state.scan_index.lock().map_err(|e| e.to_string())?;

    for item in items {
        if check_protection(&item.path) == ProtectionLevel::Protected {
            continue;
        }
        if trash::delete(&item.path).is_ok() {
            deleted_count += 1;
            if let Some(index) = guard.as_mut() {
                let target_id = item.node_id.or_else(|| {
                    index
                        .nodes
                        .iter()
                        .find(|n| !n.deleted && n.path.eq_ignore_ascii_case(&item.path))
                        .map(|n| n.id)
                });
                if let Some(freed) = target_id.and_then(|id| index.mark_deleted_no_recompute(id)) {
                    freed_total = freed_total.saturating_add(freed);
                }
            }
        }
    }

    let summary = if let Some(index) = guard.as_mut() {
        if deleted_count > 0 {
            index.recompute_stats();
        }
        Some(index.build_summary(false))
    } else {
        None
    };

    Ok(TrashResult {
        freed_bytes: freed_total,
        deleted_count,
        summary,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            scan_index: Arc::new(Mutex::new(None)),
            cancel_flag: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            get_drives,
            start_scan,
            cancel_scan,
            get_node_view,
            get_top_files,
            get_categories,
            get_forgotten_files,
            find_duplicates,
            save_snapshot,
            list_snapshots,
            diff_with_snapshot,
            delete_snapshot,
            reveal_in_explorer,
            trash_item,
            trash_batch
        ])
        .run(tauri::generate_context!())
        .expect("error while running StreamDisk");
}
