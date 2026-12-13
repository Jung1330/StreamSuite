use std::collections::HashSet;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
use winreg::RegKey;

use crate::models::InstalledProgram;

const UNINSTALL_PATH: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
const UNINSTALL_PATH_WOW64: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall";

fn format_install_date(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() == 8 && trimmed.chars().all(|c| c.is_ascii_digit()) {
        format!("{}-{}-{}", &trimmed[0..4], &trimmed[4..6], &trimmed[6..8])
    } else {
        trimmed.to_string()
    }
}

fn read_string_value(key: &RegKey, name: &str) -> String {
    key.get_value::<String, _>(name)
        .map(|s| s.trim().trim_matches('\0').to_string())
        .unwrap_or_default()
}

fn read_u32_value(key: &RegKey, name: &str) -> Option<u32> {
    key.get_value::<u32, _>(name).ok()
}

fn collect_from_key(
    root: RegKey,
    subpath: &str,
    access: u32,
    hive_label: &str,
    seen_ids: &mut HashSet<String>,
    out: &mut Vec<InstalledProgram>,
) {
    let uninstall_key = match root.open_subkey_with_flags(subpath, access) {
        Ok(k) => k,
        Err(_) => return,
    };

    for subkey_name in uninstall_key.enum_keys().flatten() {
        let subkey = match uninstall_key.open_subkey_with_flags(&subkey_name, access) {
            Ok(k) => k,
            Err(_) => continue,
        };

        let display_name = read_string_value(&subkey, "DisplayName");
        if display_name.is_empty() {
            continue;
        }

        // Skip Windows system components and patches/updates
        if read_u32_value(&subkey, "SystemComponent") == Some(1) {
            continue;
        }
        let parent_key = read_string_value(&subkey, "ParentKeyName");
        if !parent_key.is_empty() {
            continue;
        }
        let release_type = read_string_value(&subkey, "ReleaseType").to_ascii_lowercase();
        if matches!(
            release_type.as_str(),
            "update" | "hotfix" | "security update" | "servicepack"
        ) {
            continue;
        }

        let uninstall_string = read_string_value(&subkey, "UninstallString");
        let quiet_uninstall_string = read_string_value(&subkey, "QuietUninstallString");
        if uninstall_string.is_empty() && quiet_uninstall_string.is_empty() {
            continue;
        }

        let publisher = read_string_value(&subkey, "Publisher");
        let version = read_string_value(&subkey, "DisplayVersion");
        let install_date_raw = read_string_value(&subkey, "InstallDate");
        let install_date = format_install_date(&install_date_raw);
        let estimated_size_kb = read_u32_value(&subkey, "EstimatedSize").unwrap_or(0) as u64;
        let install_location = read_string_value(&subkey, "InstallLocation")
            .trim_matches('"')
            .to_string();

        let id = format!("{}\\{}", hive_label, subkey_name);
        if !seen_ids.insert(id.to_ascii_lowercase()) {
            continue;
        }

        out.push(InstalledProgram {
            id,
            name: display_name,
            publisher,
            version,
            install_date,
            install_date_raw,
            estimated_size_kb,
            install_location,
            uninstall_string,
            quiet_uninstall_string,
            registry_hive: hive_label.to_string(),
            registry_key: subkey_name,
        });
    }
}

pub fn list_installed_programs() -> Vec<InstalledProgram> {
    let mut programs = Vec::new();
    let mut seen_ids = HashSet::new();

    collect_from_key(
        RegKey::predef(HKEY_LOCAL_MACHINE),
        UNINSTALL_PATH,
        KEY_READ | KEY_WOW64_64KEY,
        "HKLM",
        &mut seen_ids,
        &mut programs,
    );

    collect_from_key(
        RegKey::predef(HKEY_LOCAL_MACHINE),
        UNINSTALL_PATH_WOW64,
        KEY_READ | KEY_WOW64_32KEY,
        "HKLM (WOW6432)",
        &mut seen_ids,
        &mut programs,
    );

    collect_from_key(
        RegKey::predef(HKEY_CURRENT_USER),
        UNINSTALL_PATH,
        KEY_READ,
        "HKCU",
        &mut seen_ids,
        &mut programs,
    );

    programs.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    programs
}
