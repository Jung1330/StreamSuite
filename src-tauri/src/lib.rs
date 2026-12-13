mod catalog;
mod updater;

use catalog::{
    default_catalog, find_installed_binary, get_suite_dir, load_state, save_state, AppViewItem,
};
use serde::Serialize;
use std::collections::HashSet;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{ProcessesToUpdate, System};
use tauri::AppHandle;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SuiteInfo {
    pub suite_dir: String,
    pub version: String,
    pub last_checked_unix: u64,
    pub has_extensions_dir: bool,
}

fn running_process_names() -> HashSet<String> {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    sys.processes()
        .values()
        .map(|p| p.name().to_string_lossy().to_lowercase())
        .collect()
}

fn build_app_views() -> Vec<AppViewItem> {
    let suite_dir = get_suite_dir();
    let state = load_state(&suite_dir);
    let running = running_process_names();

    default_catalog()
        .into_iter()
        .map(|entry| {
            let found = find_installed_binary(&suite_dir, &entry);
            let installed = if entry.category == "other" {
                true
            } else {
                found.is_some()
            };
            let file_size = found
                .as_ref()
                .and_then(|p| std::fs::metadata(p).ok())
                .map(|m| m.len());
            let installed_path = found.as_ref().map(|p| p.to_string_lossy().to_string());

            let is_running = entry
                .process_names
                .iter()
                .any(|pname| running.contains(&pname.to_lowercase()));

            let cached = state.release_cache.get(&entry.id);
            let installed_ver = state
                .installed_versions
                .get(&entry.id)
                .cloned()
                .or_else(|| if installed && entry.category != "other" { Some("Yerel".into()) } else { None });
            let latest_ver = cached.map(|c| c.latest_version.clone());

            let update_available = match (&installed_ver, &latest_ver) {
                (Some(iv), Some(lv)) if installed && entry.category != "other" => {
                    iv != "Yerel" && iv != lv && cached.and_then(|c| c.asset_url.as_ref()).is_some()
                }
                _ => false,
            };

            let release_page_url = cached
                .map(|c| c.html_url.clone())
                .filter(|u| !u.is_empty())
                .unwrap_or_else(|| format!("https://github.com/{}/releases/latest", entry.repo));

            AppViewItem {
                id: entry.id,
                name: entry.name,
                category: entry.category,
                icon: entry.icon,
                repo: entry.repo,
                desc_tr: entry.desc_tr,
                desc_en: entry.desc_en,
                notes_tr: entry.notes_tr,
                notes_en: entry.notes_en,
                has_extensions: entry.has_extensions,
                installed,
                running: is_running,
                installed_path,
                file_size,
                installed_version: installed_ver,
                latest_version: latest_ver,
                release_notes: cached
                    .map(|c| c.release_notes.clone())
                    .filter(|s| !s.trim().is_empty()),
                download_url: cached.and_then(|c| c.asset_url.clone()),
                release_page_url,
                update_available,
            }
        })
        .collect()
}

#[tauri::command]
fn get_suite_info() -> SuiteInfo {
    let dir = get_suite_dir();
    let state = load_state(&dir);
    SuiteInfo {
        suite_dir: dir.to_string_lossy().to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        last_checked_unix: state.last_checked_unix,
        has_extensions_dir: dir.join("Extensions").exists(),
    }
}

#[tauri::command]
fn get_apps_status() -> Vec<AppViewItem> {
    build_app_views()
}

#[tauri::command]
fn launch_app(id: String) -> Result<String, String> {
    let suite_dir = get_suite_dir();
    let entry = default_catalog()
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Uygulama katalogda bulunamadı.".to_string())?;

    let bin = find_installed_binary(&suite_dir, &entry)
        .ok_or_else(|| format!("{} kurulu değil. Önce indir.", entry.name))?;

    let work_dir = bin.parent().unwrap_or(&suite_dir);
    Command::new(&bin)
        .current_dir(work_dir)
        .spawn()
        .map_err(|e| format!("{} başlatılamadı: {e}", entry.name))?;

    Ok(format!("{} başlatıldı", entry.name))
}

#[tauri::command]
fn stop_app(id: String) -> Result<String, String> {
    let entry = default_catalog()
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Uygulama katalogda bulunamadı.".to_string())?;

    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let mut killed = 0usize;
    for proc_item in sys.processes().values() {
        let pname = proc_item.name().to_string_lossy().to_lowercase();
        if entry.process_names.iter().any(|n| n.to_lowercase() == pname) {
            if proc_item.kill() {
                killed += 1;
            }
        }
    }

    if killed > 0 {
        Ok(format!("{} durduruldu", entry.name))
    } else {
        Ok(format!("{} zaten kapalı", entry.name))
    }
}

#[tauri::command]
async fn check_updates() -> Result<Vec<AppViewItem>, String> {
    let suite_dir = get_suite_dir();
    let mut state = load_state(&suite_dir);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| e.to_string())?;

    let entries = default_catalog();
    let mut handles = Vec::new();
    for entry in entries {
        let c = client.clone();
        handles.push(tokio::spawn(async move {
            let res = updater::fetch_latest_release(&c, &entry).await;
            (entry.id, res)
        }));
    }

    for h in handles {
        if let Ok((id, Some(rel))) = h.await {
            state.release_cache.insert(id, rel);
        }
    }

    state.last_checked_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let _ = save_state(&suite_dir, &state);
    Ok(build_app_views())
}

#[tauri::command]
async fn download_app(app: AppHandle, id: String) -> Result<Vec<AppViewItem>, String> {
    let suite_dir = get_suite_dir();
    let entry = default_catalog()
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Uygulama bulunamadı.".to_string())?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| e.to_string())?;

    let mut state = load_state(&suite_dir);
    let rel = match state.release_cache.get(&id).cloned() {
        Some(r) if r.asset_url.is_some() => r,
        _ => updater::fetch_latest_release(&client, &entry)
            .await
            .ok_or_else(|| format!("{} için GitHub Release bulunamadı.", entry.name))?,
    };

    // Stop running instance before overwriting .exe
    let _ = stop_app(id.clone());

    updater::download_and_install_asset(&app, &client, &suite_dir, &entry, &rel).await?;

    state
        .installed_versions
        .insert(id.clone(), rel.latest_version.clone());
    state.release_cache.insert(id, rel);
    let _ = save_state(&suite_dir, &state);

    Ok(build_app_views())
}

#[tauri::command]
fn open_suite_folder() -> Result<(), String> {
    let dir = get_suite_dir();
    Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("Klasör açılamadı: {e}"))?;
    Ok(())
}

#[tauri::command]
fn reveal_app(id: String) -> Result<(), String> {
    let suite_dir = get_suite_dir();
    let entry = default_catalog()
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| "Uygulama bulunamadı.".to_string())?;

    if let Some(path) = find_installed_binary(&suite_dir, &entry) {
        Command::new("explorer")
            .arg(format!("/select,{}", path.to_string_lossy()))
            .spawn()
            .map_err(|e| e.to_string())?;
    } else {
        open_suite_folder()?;
    }
    Ok(())
}

#[tauri::command]
fn open_extensions_folder() -> Result<(), String> {
    let dir = get_suite_dir();
    let ext = dir.join("Extensions");
    let target = if ext.exists() { ext } else { dir };
    Command::new("explorer")
        .arg(&target)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Geçersiz URL".into());
    }
    Command::new("cmd")
        .args(["/C", "start", "", &url])
        .spawn()
        .map_err(|e| format!("Tarayıcı açılamadı: {e}"))?;
    Ok(())
}

#[tauri::command]
fn generate_qr_svg(url: String) -> Result<String, String> {
    updater::build_qr_svg(&url)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_suite_info,
            get_apps_status,
            launch_app,
            stop_app,
            check_updates,
            download_app,
            open_suite_folder,
            reveal_app,
            open_extensions_folder,
            open_external_url,
            generate_qr_svg,
        ])
        .run(tauri::generate_context!())
        .expect("StreamSuite başlatılırken hata oluştu");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn catalog_has_unique_ids() {
        let cat = default_catalog();
        let mut ids = HashSet::new();
        for item in &cat {
            assert!(ids.insert(item.id.clone()), "Duplicate id: {}", item.id);
        }
        assert!(cat.len() >= 15);
    }

    #[test]
    fn qr_svg_generates_valid_svg() {
        let svg = updater::build_qr_svg("https://github.com/Jung1330/StreamLimitMobile/releases/latest").unwrap();
        assert!(svg.contains("<svg"));
        assert!(svg.contains("</svg>"));
    }

    #[test]
    fn detects_streamhub_binaries_when_present() {
        let hub = PathBuf::from(r"C:\Users\Administrator\Desktop\Projects\StreamHUB");
        if hub.exists() {
            let cat = default_catalog();
            let found_count = cat
                .iter()
                .filter(|e| find_installed_binary(&hub, e).is_some())
                .count();
            assert!(found_count >= 10, "Expected >=10 binaries in StreamHUB, found {found_count}");
        }
    }
}
