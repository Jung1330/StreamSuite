use std::collections::{HashMap, HashSet};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
use winreg::RegKey;

use crate::models::{LeftoverItem, MonitorStatus, RegistryLeftoverItem, SnapshotDiffSession};
use crate::safety::{is_orphan_whitelisted, is_protected_path, is_protected_registry_key};
use crate::scanner::{format_unix_date, measure_path_full};

#[derive(Debug, Clone)]
struct ActiveSnapshot {
    started_at: String,
    /// lowercase path -> (original path, category, modified_ts)
    disk_entries: HashMap<String, (String, String, u64)>,
    /// lowercase full_path -> (hive, subkey, full_path, display_name, category)
    reg_entries: HashMap<String, (String, String, String, String, String)>,
}

static ACTIVE_SNAPSHOT: OnceLock<Mutex<Option<ActiveSnapshot>>> = OnceLock::new();

fn snapshot_lock() -> &'static Mutex<Option<ActiveSnapshot>> {
    ACTIVE_SNAPSHOT.get_or_init(|| Mutex::new(None))
}

fn sessions_dir() -> PathBuf {
    env::var("APPDATA")
        .map(|a| PathBuf::from(a).join("StreamUninstall").join("snapshots"))
        .unwrap_or_else(|_| PathBuf::from(r"C:\ProgramData\StreamUninstall\snapshots"))
}

fn current_timestamp_string() -> (u64, String) {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let date = format_unix_date(ts);
    let hh = (ts % 86_400) / 3600;
    let mm = (ts % 3600) / 60;
    (ts, format!("{} {:02}:{:02} UTC", date, hh, mm))
}

fn modified_ts(path: &Path) -> u64 {
    fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn capture_disk_root(
    root: &Path,
    category: &str,
    depth2: bool,
    out: &mut HashMap<String, (String, String, u64)>,
) {
    let rd = match fs::read_dir(root) {
        Ok(r) => r,
        Err(_) => return,
    };

    for entry in rd.flatten() {
        let path = entry.path();
        if is_protected_path(&path) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if is_orphan_whitelisted(&name) {
            continue;
        }
        let path_str = path.to_string_lossy().to_string();
        let ts = modified_ts(&path);
        out.insert(
            path_str.to_ascii_lowercase(),
            (path_str, category.to_string(), ts),
        );

        if depth2 && path.is_dir() {
            if let Ok(sub_rd) = fs::read_dir(&path) {
                for sub in sub_rd.flatten() {
                    let sub_path = sub.path();
                    if !sub_path.is_dir() || is_protected_path(&sub_path) {
                        continue;
                    }
                    let sub_str = sub_path.to_string_lossy().to_string();
                    let sub_ts = modified_ts(&sub_path);
                    out.insert(
                        sub_str.to_ascii_lowercase(),
                        (sub_str, category.to_string(), sub_ts),
                    );
                }
            }
        }
    }
}

fn capture_reg_root(
    root: RegKey,
    hive: &str,
    base_subkey: &str,
    access: u32,
    category: &str,
    depth2: bool,
    out: &mut HashMap<String, (String, String, String, String, String)>,
) {
    let base = match root.open_subkey_with_flags(base_subkey, access) {
        Ok(k) => k,
        Err(_) => return,
    };

    for name in base.enum_keys().flatten() {
        let subkey = format!("{}\\{}", base_subkey, name);
        if is_protected_registry_key(hive, &subkey) {
            continue;
        }
        let full = format!("{}\\{}", hive, subkey);
        out.insert(
            full.to_ascii_lowercase(),
            (
                hive.to_string(),
                subkey.clone(),
                full,
                name.clone(),
                category.to_string(),
            ),
        );

        if depth2 {
            if let Ok(child_root) = base.open_subkey_with_flags(&name, access) {
                for child in child_root.enum_keys().flatten() {
                    let child_sub = format!("{}\\{}", subkey, child);
                    if is_protected_registry_key(hive, &child_sub) {
                        continue;
                    }
                    let child_full = format!("{}\\{}", hive, child_sub);
                    out.insert(
                        child_full.to_ascii_lowercase(),
                        (
                            hive.to_string(),
                            child_sub,
                            child_full,
                            format!("{}\\{}", name, child),
                            category.to_string(),
                        ),
                    );
                }
            }
        }
    }
}

fn take_snapshot() -> ActiveSnapshot {
    let (_, started_at) = current_timestamp_string();
    let mut disk_entries = HashMap::new();
    let mut reg_entries = HashMap::new();

    if let Ok(appdata) = env::var("APPDATA") {
        capture_disk_root(Path::new(&appdata), "AppData Roaming", true, &mut disk_entries);
    }
    if let Ok(local) = env::var("LOCALAPPDATA") {
        capture_disk_root(Path::new(&local), "AppData Local", false, &mut disk_entries);
    }
    if let Ok(up) = env::var("USERPROFILE") {
        let local_low = PathBuf::from(&up).join(r"AppData\LocalLow");
        capture_disk_root(&local_low, "AppData LocalLow", true, &mut disk_entries);
    }
    let pd = env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    capture_disk_root(Path::new(&pd), "ProgramData", false, &mut disk_entries);

    for (env_key, fallback, label) in [
        ("PROGRAMFILES", r"C:\Program Files", "Program Files"),
        ("PROGRAMFILES(X86)", r"C:\Program Files (x86)", "Program Files (x86)"),
    ] {
        let dir = env::var(env_key).unwrap_or_else(|_| fallback.to_string());
        capture_disk_root(Path::new(&dir), label, false, &mut disk_entries);
    }

    capture_reg_root(
        RegKey::predef(HKEY_CURRENT_USER),
        "HKCU",
        "SOFTWARE",
        KEY_READ,
        "Registry (HKCU)",
        true,
        &mut reg_entries,
    );
    capture_reg_root(
        RegKey::predef(HKEY_LOCAL_MACHINE),
        "HKLM",
        "SOFTWARE",
        KEY_READ | KEY_WOW64_64KEY,
        "Registry (HKLM)",
        false,
        &mut reg_entries,
    );
    capture_reg_root(
        RegKey::predef(HKEY_LOCAL_MACHINE),
        "HKLM",
        r"SOFTWARE\WOW6432Node",
        KEY_READ | KEY_WOW64_32KEY,
        "Registry (HKLM WOW6432)",
        false,
        &mut reg_entries,
    );

    ActiveSnapshot {
        started_at,
        disk_entries,
        reg_entries,
    }
}

pub fn start_monitoring() -> Result<MonitorStatus, String> {
    let snap = take_snapshot();
    let status = MonitorStatus {
        active: true,
        started_at: snap.started_at.clone(),
        disk_entries_count: snap.disk_entries.len(),
        reg_entries_count: snap.reg_entries.len(),
    };
    let mut guard = snapshot_lock()
        .lock()
        .map_err(|_| "Monitor lock poisoned".to_string())?;
    *guard = Some(snap);
    Ok(status)
}

pub fn get_monitor_status() -> Result<MonitorStatus, String> {
    let guard = snapshot_lock()
        .lock()
        .map_err(|_| "Monitor lock poisoned".to_string())?;
    if let Some(snap) = guard.as_ref() {
        Ok(MonitorStatus {
            active: true,
            started_at: snap.started_at.clone(),
            disk_entries_count: snap.disk_entries.len(),
            reg_entries_count: snap.reg_entries.len(),
        })
    } else {
        Ok(MonitorStatus {
            active: false,
            started_at: String::new(),
            disk_entries_count: 0,
            reg_entries_count: 0,
        })
    }
}

pub fn cancel_monitoring() -> Result<(), String> {
    let mut guard = snapshot_lock()
        .lock()
        .map_err(|_| "Monitor lock poisoned".to_string())?;
    *guard = None;
    Ok(())
}

pub fn finish_monitoring(session_name: &str) -> Result<SnapshotDiffSession, String> {
    let baseline = {
        let mut guard = snapshot_lock()
            .lock()
            .map_err(|_| "Monitor lock poisoned".to_string())?;
        guard
            .take()
            .ok_or_else(|| "No active monitoring snapshot found.".to_string())?
    };

    let after = take_snapshot();

    let mut added_paths = Vec::new();
    let mut modified_paths = Vec::new();
    let mut added_keys_set = HashSet::new();

    for (key, (orig_path, category, after_ts)) in &after.disk_entries {
        let p = Path::new(orig_path);
        if is_protected_path(p) || !p.exists() {
            continue;
        }

        match baseline.disk_entries.get(key) {
            None => {
                // Skip child if its parent folder is already newly added
                let parent_added = p
                    .parent()
                    .map(|pp| {
                        let pk = pp.to_string_lossy().to_ascii_lowercase();
                        after.disk_entries.contains_key(&pk) && !baseline.disk_entries.contains_key(&pk)
                    })
                    .unwrap_or(false);
                if parent_added {
                    continue;
                }
                let (size_bytes, file_count, last_modified_ts, last_modified) =
                    measure_path_full(p);
                added_paths.push(LeftoverItem {
                    path: orig_path.clone(),
                    size_bytes,
                    file_count,
                    last_modified,
                    last_modified_ts,
                    category: category.clone(),
                    is_dir: p.is_dir(),
                    match_reason: "Created during monitored install".to_string(),
                });
                added_keys_set.insert(key.clone());
            }
            Some((_, _, before_ts)) if *after_ts > *before_ts => {
                let (size_bytes, file_count, last_modified_ts, last_modified) =
                    measure_path_full(p);
                modified_paths.push(LeftoverItem {
                    path: orig_path.clone(),
                    size_bytes,
                    file_count,
                    last_modified,
                    last_modified_ts,
                    category: category.clone(),
                    is_dir: p.is_dir(),
                    match_reason: "Modified during monitored install".to_string(),
                });
            }
            _ => {}
        }
    }

    let mut added_registry_keys = Vec::new();
    for (key, (hive, subkey, full_path, display_name, category)) in &after.reg_entries {
        if !baseline.reg_entries.contains_key(key) && !is_protected_registry_key(hive, subkey) {
            added_registry_keys.push(RegistryLeftoverItem {
                hive: hive.clone(),
                subkey: subkey.clone(),
                full_path: full_path.clone(),
                display_name: display_name.clone(),
                category: category.clone(),
                match_reason: "Created during monitored install".to_string(),
            });
        }
    }

    added_paths.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    modified_paths.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    added_registry_keys.sort_by(|a, b| a.full_path.cmp(&b.full_path));

    let (ts, created_at) = current_timestamp_string();
    let clean_name = if session_name.trim().is_empty() {
        format!("Install_{}", ts)
    } else {
        session_name.trim().to_string()
    };

    let session = SnapshotDiffSession {
        id: format!("snap_{}", ts),
        name: clean_name,
        created_at,
        added_paths,
        modified_paths,
        added_registry_keys,
    };

    let dir = sessions_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create snapshots dir: {}", e))?;
    let file_path = dir.join(format!("{}.json", session.id));
    let json = serde_json::to_string_pretty(&session)
        .map_err(|e| format!("Failed to serialize snapshot: {}", e))?;
    fs::write(&file_path, json).map_err(|e| format!("Failed to save snapshot: {}", e))?;

    Ok(session)
}

pub fn list_snapshot_sessions() -> Vec<SnapshotDiffSession> {
    let dir = sessions_dir();
    let rd = match fs::read_dir(dir) {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };

    let mut sessions = Vec::new();
    for entry in rd.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("json") {
            if let Ok(content) = fs::read_to_string(&path) {
                if let Ok(sess) = serde_json::from_str::<SnapshotDiffSession>(&content) {
                    sessions.push(sess);
                }
            }
        }
    }

    sessions.sort_by(|a, b| b.id.cmp(&a.id));
    sessions
}

pub fn delete_snapshot_session(id: &str) -> Result<(), String> {
    if id.contains("..") || id.contains('\\') || id.contains('/') {
        return Err("Invalid session id.".to_string());
    }
    let file_path = sessions_dir().join(format!("{}.json", id));
    if file_path.exists() {
        fs::remove_file(&file_path).map_err(|e| format!("Failed to delete session: {}", e))?;
    }
    Ok(())
}
