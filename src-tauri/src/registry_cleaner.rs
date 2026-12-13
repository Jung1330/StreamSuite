use std::collections::HashSet;
use std::env;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use winreg::enums::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY, KEY_WRITE,
};
use winreg::RegKey;

use crate::models::{
    DeepScanResult, DeleteErrorItem, DeleteResult, LeftoverItem, RegistryLeftoverItem,
};
use crate::registry::list_installed_programs;
use crate::safety::{is_orphan_whitelisted, is_protected_path, is_protected_registry_key};
use crate::scanner::{
    entry_matches_candidate, extract_program_candidates, extract_publisher_candidate,
    measure_path_full, scan_leftovers_with_options,
};

const CREATE_NO_WINDOW: u32 = 0x08000000;
const ERROR_ACCESS_DENIED: i32 = 5;

const UNINSTALL_PATH: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
const UNINSTALL_PATH_WOW64: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";

fn read_reg_str(key: &RegKey, name: &str) -> String {
    key.get_value::<String, _>(name)
        .map(|s| s.trim().trim_matches('\0').to_string())
        .unwrap_or_default()
}

fn normalize_alnum(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_lowercase()
}

fn scan_software_root(
    root: RegKey,
    hive_name: &str,
    base_subkey: &str,
    access: u32,
    category: &str,
    program_candidates: &[String],
    publisher_candidate: Option<&str>,
    scan_any_parent_depth2: bool,
    seen: &mut HashSet<String>,
    out: &mut Vec<RegistryLeftoverItem>,
) {
    let base = match root.open_subkey_with_flags(base_subkey, access) {
        Ok(k) => k,
        Err(_) => return,
    };

    for name in base.enum_keys().flatten() {
        let subkey_path = format!("{}\\{}", base_subkey, name);
        let full_path = format!("{}\\{}", hive_name, subkey_path);

        if is_protected_registry_key(hive_name, &subkey_path) {
            continue;
        }

        if let Some(reason) = entry_matches_candidate(&name, program_candidates) {
            if seen.insert(full_path.to_ascii_lowercase()) {
                out.push(RegistryLeftoverItem {
                    hive: hive_name.to_string(),
                    subkey: subkey_path,
                    full_path,
                    display_name: name,
                    category: category.to_string(),
                    match_reason: reason,
                });
            }
            continue;
        }

        // Inspect 1 level deeper when parent matches publisher OR when `scan_any_parent_depth2`
        // is enabled (catches Unity/indie game PlayerPrefs in HKCU\SOFTWARE\<Studio>\<Game>!)
        let should_descend = scan_any_parent_depth2
            || publisher_candidate
                .map(|pub_cand| {
                    let pub_list = vec![pub_cand.to_string()];
                    entry_matches_candidate(&name, &pub_list).is_some()
                })
                .unwrap_or(false);

        if should_descend {
            if let Ok(pub_key) = base.open_subkey_with_flags(&name, access) {
                for child in pub_key.enum_keys().flatten() {
                    let child_subkey = format!("{}\\{}\\{}", base_subkey, name, child);
                    let child_full = format!("{}\\{}", hive_name, child_subkey);
                    if is_protected_registry_key(hive_name, &child_subkey) {
                        continue;
                    }
                    if let Some(reason) = entry_matches_candidate(&child, program_candidates) {
                        if seen.insert(child_full.to_ascii_lowercase()) {
                            out.push(RegistryLeftoverItem {
                                hive: hive_name.to_string(),
                                subkey: child_subkey,
                                full_path: child_full,
                                display_name: format!("{}\\{}", name, child),
                                category: category.to_string(),
                                match_reason: format!("{} (under {})", reason, name),
                            });
                        }
                    }
                }
            }
        }
    }
}

fn scan_uninstall_root_for_program(
    root: RegKey,
    hive_name: &str,
    base_subkey: &str,
    access: u32,
    program_candidates: &[String],
    seen: &mut HashSet<String>,
    out: &mut Vec<RegistryLeftoverItem>,
) {
    let base = match root.open_subkey_with_flags(base_subkey, access) {
        Ok(k) => k,
        Err(_) => return,
    };

    for key_name in base.enum_keys().flatten() {
        let subkey_path = format!("{}\\{}", base_subkey, key_name);
        if is_protected_registry_key(hive_name, &subkey_path) {
            continue;
        }

        let sub = match base.open_subkey_with_flags(&key_name, access) {
            Ok(k) => k,
            Err(_) => continue,
        };

        let display_name = read_reg_str(&sub, "DisplayName");
        let matched = entry_matches_candidate(&key_name, program_candidates).or_else(|| {
            if !display_name.is_empty() {
                entry_matches_candidate(&display_name, program_candidates)
            } else {
                None
            }
        });

        if let Some(reason) = matched {
            let full_path = format!("{}\\{}", hive_name, subkey_path);
            if seen.insert(full_path.to_ascii_lowercase()) {
                out.push(RegistryLeftoverItem {
                    hive: hive_name.to_string(),
                    subkey: subkey_path,
                    full_path,
                    display_name: if display_name.is_empty() {
                        key_name
                    } else {
                        display_name
                    },
                    category: "Registry Uninstall".to_string(),
                    match_reason: reason,
                });
            }
        }
    }
}

/// Scans HKCU\SOFTWARE, HKLM\SOFTWARE, HKLM\SOFTWARE\WOW6432Node, and Uninstall keys
/// for registry leftovers belonging to `program_name` / `publisher`.
pub fn scan_registry_leftovers(
    program_name: &str,
    publisher: &str,
    include_uninstall_keys: bool,
) -> Vec<RegistryLeftoverItem> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();

    let program_candidates = extract_program_candidates(program_name);
    if program_candidates.is_empty() {
        return out;
    }
    let publisher_candidate = extract_publisher_candidate(publisher);

    scan_software_root(
        RegKey::predef(HKEY_CURRENT_USER),
        "HKCU",
        "SOFTWARE",
        KEY_READ,
        "Registry (HKCU)",
        &program_candidates,
        publisher_candidate.as_deref(),
        true,
        &mut seen,
        &mut out,
    );

    scan_software_root(
        RegKey::predef(HKEY_LOCAL_MACHINE),
        "HKLM",
        "SOFTWARE",
        KEY_READ | KEY_WOW64_64KEY,
        "Registry (HKLM)",
        &program_candidates,
        publisher_candidate.as_deref(),
        false,
        &mut seen,
        &mut out,
    );

    scan_software_root(
        RegKey::predef(HKEY_LOCAL_MACHINE),
        "HKLM",
        r"SOFTWARE\WOW6432Node",
        KEY_READ | KEY_WOW64_32KEY,
        "Registry (HKLM WOW6432)",
        &program_candidates,
        publisher_candidate.as_deref(),
        false,
        &mut seen,
        &mut out,
    );

    if include_uninstall_keys {
        scan_uninstall_root_for_program(
            RegKey::predef(HKEY_CURRENT_USER),
            "HKCU",
            UNINSTALL_PATH,
            KEY_READ,
            &program_candidates,
            &mut seen,
            &mut out,
        );
        scan_uninstall_root_for_program(
            RegKey::predef(HKEY_LOCAL_MACHINE),
            "HKLM",
            UNINSTALL_PATH,
            KEY_READ | KEY_WOW64_64KEY,
            &program_candidates,
            &mut seen,
            &mut out,
        );
        scan_uninstall_root_for_program(
            RegKey::predef(HKEY_LOCAL_MACHINE),
            "HKLM",
            UNINSTALL_PATH_WOW64,
            KEY_READ | KEY_WOW64_32KEY,
            &program_candidates,
            &mut seen,
            &mut out,
        );
    }

    out
}

/// Forced Trace / Deep Search by keyword across ALL disk locations (AppData Roaming/Local/LocalLow,
/// ProgramData, Documents, My Games, Saved Games, Program Files, Game Libraries) + Regedit.
pub fn deep_scan_by_name(
    program_name: &str,
    publisher: &str,
    install_location: &str,
    include_program_files: bool,
) -> DeepScanResult {
    let files = scan_leftovers_with_options(
        program_name,
        publisher,
        install_location,
        include_program_files,
    );
    let registry_keys = scan_registry_leftovers(program_name, publisher, true);
    DeepScanResult {
        files,
        registry_keys,
    }
}

/// Builds a normalized token set representing all currently installed programs & existing
/// Program Files directories so the Orphan Scanner can accurately identify unmatched folders/keys.
fn build_installed_token_set() -> HashSet<String> {
    let mut tokens = HashSet::new();

    let mut add_token = |raw: &str| {
        let compact = normalize_alnum(raw);
        if compact.len() >= 3 {
            tokens.insert(compact);
        }
        for word in raw.split(|c: char| !c.is_ascii_alphanumeric()) {
            let w = word.to_ascii_lowercase();
            if w.len() >= 4 {
                tokens.insert(w);
            }
        }
    };

    for prog in list_installed_programs() {
        add_token(&prog.name);
        add_token(&prog.publisher);
        if !prog.registry_key.starts_with('{') {
            add_token(&prog.registry_key);
        }
        if !prog.install_location.is_empty() {
            let p = Path::new(&prog.install_location);
            if let Some(leaf) = p.file_name().and_then(|n| n.to_str()) {
                add_token(leaf);
            }
            if let Some(parent) = p.parent().and_then(|pp| pp.file_name()).and_then(|n| n.to_str()) {
                let pl = parent.to_ascii_lowercase();
                if pl != "program files" && pl != "program files (x86)" && pl != "common" {
                    add_token(parent);
                }
            }
        }
    }

    // Also include currently present top-level folder names in Program Files & Program Files (x86)
    for (env_key, fallback) in [
        ("PROGRAMFILES", r"C:\Program Files"),
        ("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
    ] {
        let dir = env::var(env_key).unwrap_or_else(|_| fallback.to_string());
        if let Ok(rd) = fs::read_dir(dir) {
            for entry in rd.flatten() {
                if entry.path().is_dir() {
                    if let Some(name) = entry.file_name().to_str() {
                        add_token(name);
                    }
                }
            }
        }
    }

    tokens
}

fn matches_installed_set(entry_name: &str, installed_tokens: &HashSet<String>) -> bool {
    let compact = normalize_alnum(entry_name);
    if compact.len() < 3 {
        return true;
    }
    if installed_tokens.contains(&compact) {
        return true;
    }

    // Check individual distinctive words of the folder/key name
    for word in entry_name.split(|c: char| !c.is_ascii_alphanumeric()) {
        let w = word.to_ascii_lowercase();
        if w.len() >= 4 && installed_tokens.contains(&w) {
            return true;
        }
    }

    // Substring match against installed tokens when reasonably specific (>= 5 chars)
    if compact.len() >= 5 {
        for tok in installed_tokens {
            if tok.len() >= 5 && (tok.contains(&compact) || compact.contains(tok.as_str())) {
                return true;
            }
        }
    }

    false
}

fn scan_disk_root_for_orphans(
    root: &Path,
    category: &str,
    installed_tokens: &HashSet<String>,
    seen: &mut HashSet<String>,
    out: &mut Vec<LeftoverItem>,
) {
    let rd = match fs::read_dir(root) {
        Ok(r) => r,
        Err(_) => return,
    };

    for entry in rd.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        if is_protected_path(&path) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if is_orphan_whitelisted(&name) {
            continue;
        }
        if matches_installed_set(&name, installed_tokens) {
            continue;
        }

        let key = path.to_string_lossy().to_ascii_lowercase();
        if seen.insert(key) {
            let (size_bytes, file_count, last_modified_ts, last_modified) =
                measure_path_full(&path);
            out.push(LeftoverItem {
                path: path.to_string_lossy().to_string(),
                size_bytes,
                file_count,
                last_modified,
                last_modified_ts,
                category: category.to_string(),
                is_dir: true,
                match_reason: "No matching installed program found".to_string(),
            });
        }
    }
}

/// True Orphan Scanner: compares `AppData\Roaming`, `AppData\Local`, `AppData\LocalLow`,
/// `ProgramData`, and `HKCU\SOFTWARE` against installed programs + hardcoded system/GPU whitelist.
pub fn scan_orphaned_leftovers() -> DeepScanResult {
    let installed_tokens = build_installed_token_set();
    let mut files = Vec::new();
    let mut registry_keys = Vec::new();
    let mut seen_files = HashSet::new();
    let mut seen_reg = HashSet::new();

    if let Ok(appdata) = env::var("APPDATA") {
        scan_disk_root_for_orphans(
            Path::new(&appdata),
            "AppData Roaming",
            &installed_tokens,
            &mut seen_files,
            &mut files,
        );
    }

    if let Ok(local_appdata) = env::var("LOCALAPPDATA") {
        scan_disk_root_for_orphans(
            Path::new(&local_appdata),
            "AppData Local",
            &installed_tokens,
            &mut seen_files,
            &mut files,
        );
    }

    if let Ok(user_profile) = env::var("USERPROFILE") {
        let local_low = PathBuf::from(&user_profile).join(r"AppData\LocalLow");
        scan_disk_root_for_orphans(
            &local_low,
            "AppData LocalLow",
            &installed_tokens,
            &mut seen_files,
            &mut files,
        );
    }

    let program_data = env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    scan_disk_root_for_orphans(
        Path::new(&program_data),
        "ProgramData",
        &installed_tokens,
        &mut seen_files,
        &mut files,
    );

    // HKCU\SOFTWARE orphan keys
    if let Ok(base) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags("SOFTWARE", KEY_READ) {
        for name in base.enum_keys().flatten() {
            let subkey = format!("SOFTWARE\\{}", name);
            if is_protected_registry_key("HKCU", &subkey) || is_orphan_whitelisted(&name) {
                continue;
            }
            if matches_installed_set(&name, &installed_tokens) {
                continue;
            }
            let full_path = format!("HKCU\\{}", subkey);
            if seen_reg.insert(full_path.to_ascii_lowercase()) {
                registry_keys.push(RegistryLeftoverItem {
                    hive: "HKCU".to_string(),
                    subkey,
                    full_path,
                    display_name: name,
                    category: "Registry (HKCU)".to_string(),
                    match_reason: "No matching installed program found".to_string(),
                });
            }
        }
    }

    files.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    registry_keys.sort_by(|a, b| {
        a.display_name
            .to_ascii_lowercase()
            .cmp(&b.display_name.to_ascii_lowercase())
    });

    DeepScanResult {
        files,
        registry_keys,
    }
}

fn ps_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

fn sanitize_filename(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect()
}

fn backup_registry_keys(keys: &[(String, String)]) -> Option<String> {
    if keys.is_empty() {
        return None;
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let base_dir = env::var("USERPROFILE")
        .map(|up| PathBuf::from(up).join("Documents").join("StreamUninstall_Backups"))
        .unwrap_or_else(|_| PathBuf::from(r"C:\StreamUninstall_Backups"));

    let backup_folder = base_dir.join(format!("reg_backup_{}", ts));
    if fs::create_dir_all(&backup_folder).is_err() {
        return None;
    }

    let mut exported_any = false;
    for (idx, (hive, subkey)) in keys.iter().enumerate() {
        let full = format!("{}\\{}", hive, subkey);
        let safe_name = sanitize_filename(&full);
        let truncated: String = safe_name.chars().take(80).collect();
        let out_file = backup_folder.join(format!("{:02}_{}.reg", idx + 1, truncated));

        let status = Command::new("reg.exe")
            .args(["export", &full, &out_file.to_string_lossy(), "/y"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();

        if matches!(status, Ok(s) if s.success()) {
            exported_any = true;
        }
    }

    if exported_any {
        Some(backup_folder.to_string_lossy().to_string())
    } else {
        None
    }
}

fn delete_registry_keys_elevated(items: &[(String, String)]) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }

    let mut commands = Vec::new();
    for (hive, subkey) in items {
        let full = format!("{}\\{}", hive, subkey);
        commands.push(format!(
            "& reg.exe delete {} /f | Out-Null",
            ps_single_quote(&full)
        ));
    }
    let inner_script = commands.join("; ");
    let wrapper = format!(
        "$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',{}) -Verb RunAs -Wait -PassThru; exit $p.ExitCode",
        ps_single_quote(&inner_script)
    );

    let status = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &wrapper,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Failed to launch elevated registry cleaner: {}", e))?;

    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "Elevated registry cleanup cancelled or failed (exit code {:?}).",
            status.code()
        ))
    }
}

/// Safely deletes user-confirmed Registry keys (`(hive, subkey)`).
/// Optionally exports `.reg` backups before deleting (`create_backup == true`).
/// Always re-validates against `safety::is_protected_registry_key`.
pub fn delete_registry_keys(keys: Vec<(String, String)>, create_backup: bool) -> DeleteResult {
    let mut deleted = Vec::new();
    let mut failed = Vec::new();
    let mut valid_keys = Vec::new();

    for (hive, subkey) in keys {
        let full = format!("{}\\{}", hive, subkey);
        if is_protected_registry_key(&hive, &subkey) {
            failed.push(DeleteErrorItem {
                path: full,
                error: "Blocked by safety guard: protected registry key.".to_string(),
            });
            continue;
        }
        valid_keys.push((hive.to_ascii_uppercase(), subkey));
    }

    let backup_dir = if create_backup {
        backup_registry_keys(&valid_keys)
    } else {
        None
    };

    let mut needs_elevation: Vec<(String, String)> = Vec::new();

    for (hive_up, subkey) in valid_keys {
        let full = format!("{}\\{}", hive_up, subkey);
        let root = match hive_up.as_str() {
            "HKCU" | "HKEY_CURRENT_USER" => RegKey::predef(HKEY_CURRENT_USER),
            "HKLM" | "HKEY_LOCAL_MACHINE" => RegKey::predef(HKEY_LOCAL_MACHINE),
            _ => {
                failed.push(DeleteErrorItem {
                    path: full,
                    error: "Unsupported registry hive.".to_string(),
                });
                continue;
            }
        };

        match root.delete_subkey_all(&subkey) {
            Ok(()) => deleted.push(full),
            Err(err) if err.raw_os_error() == Some(ERROR_ACCESS_DENIED) => {
                needs_elevation.push((hive_up, subkey));
            }
            Err(err) => {
                failed.push(DeleteErrorItem {
                    path: full,
                    error: err.to_string(),
                });
            }
        }
    }

    if !needs_elevation.is_empty() {
        match delete_registry_keys_elevated(&needs_elevation) {
            Ok(()) => {
                for (hive, subkey) in needs_elevation {
                    let full = format!("{}\\{}", hive, subkey);
                    let root = if hive == "HKCU" {
                        RegKey::predef(HKEY_CURRENT_USER)
                    } else {
                        RegKey::predef(HKEY_LOCAL_MACHINE)
                    };
                    if root.open_subkey_with_flags(&subkey, KEY_READ).is_err() {
                        deleted.push(full);
                    } else {
                        failed.push(DeleteErrorItem {
                            path: full,
                            error: "Registry key still exists after elevated delete.".to_string(),
                        });
                    }
                }
            }
            Err(err) => {
                for (hive, subkey) in needs_elevation {
                    failed.push(DeleteErrorItem {
                        path: format!("{}\\{}", hive, subkey),
                        error: err.clone(),
                    });
                }
            }
        }
    }

    DeleteResult {
        deleted,
        failed,
        freed_bytes: 0,
        backup_dir,
    }
}

/// Opens Windows Registry Editor (`regedit.exe`) navigated directly to `full_path`.
pub fn open_in_regedit(full_path: &str) -> Result<(), String> {
    let expanded = if let Some(rest) = full_path.strip_prefix("HKCU\\") {
        format!("Computer\\HKEY_CURRENT_USER\\{}", rest)
    } else if let Some(rest) = full_path.strip_prefix("HKLM\\") {
        format!("Computer\\HKEY_LOCAL_MACHINE\\{}", rest)
    } else {
        format!("Computer\\{}", full_path)
    };

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok((key, _)) = hkcu.create_subkey_with_flags(
        r"Software\Microsoft\Windows\CurrentVersion\Applets\Regedit",
        KEY_WRITE,
    ) {
        let _ = key.set_value("LastKey", &expanded);
    }

    Command::new("regedit.exe")
        .spawn()
        .map_err(|e| format!("Failed to open Registry Editor: {}", e))?;

    Ok(())
}
