use std::env;
use std::path::{Component, Path, PathBuf};

/// Hardcoded critical system directory names (lowercased) that must NEVER be
/// suggested for leftover removal or deleted by StreamUninstall.
const PROTECTED_LEAF_NAMES: &[&str] = &[
    "windows",
    "microsoft",
    "common files",
    "system32",
    "syswow64",
    "drivers",
    "winsxs",
    "windowsapps",
    "packages",
    "program files",
    "program files (x86)",
    "programdata",
    "users",
    "public",
    "default",
    "all users",
    "appdata",
    "roaming",
    "local",
    "locallow",
    "temp",
    "tmp",
    "boot",
    "recovery",
    "perflogs",
    "system volume information",
    "$recycle.bin",
    "desktop",
    "documents",
    "downloads",
    "pictures",
    "videos",
    "music",
    "favorites",
    "links",
    "contacts",
    "saved games",
    "my games",
    "my music",
    "my pictures",
    "my videos",
    "steam",
    "steamapps",
    "steamlibrary",
    "common",
    "epic games",
    "games",
    "searches",
    "start menu",
    "programs",
    "startup",
    "administrative tools",
    "windows accessories",
    "windows administrative tools",
    "windows system",
    "windows powershell",
    "windows defender",
    "windows security",
    "windows nt",
    "internet explorer",
    "system tools",
    "maintenance",
    "accessories",
];

/// Critical path segments that, if present anywhere in the path, mark it as
/// strictly off-limits.
const PROTECTED_ANYWHERE_SEGMENTS: &[&str] = &[
    "system32",
    "syswow64",
    "winsxs",
    "drivers",
    "common files",
    "windowsapps",
    "$recycle.bin",
    "system volume information",
];

fn normalize_path_str(p: &Path) -> String {
    let raw = p.to_string_lossy().replace('/', "\\");
    let trimmed = raw.trim().trim_end_matches('\\');
    trimmed.to_ascii_lowercase()
}

fn protected_root_paths() -> Vec<String> {
    let mut roots = vec![
        "c:".to_string(),
        "c:\\windows".to_string(),
        "c:\\program files".to_string(),
        "c:\\program files (x86)".to_string(),
        "c:\\program files\\common files".to_string(),
        "c:\\program files (x86)\\common files".to_string(),
        "c:\\programdata".to_string(),
        "c:\\programdata\\microsoft".to_string(),
        "c:\\users".to_string(),
    ];

    for var in [
        "SYSTEMROOT",
        "WINDIR",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "COMMONPROGRAMFILES",
        "COMMONPROGRAMFILES(X86)",
        "PROGRAMDATA",
        "APPDATA",
        "LOCALAPPDATA",
        "USERPROFILE",
        "PUBLIC",
    ] {
        if let Ok(val) = env::var(var) {
            let norm = normalize_path_str(Path::new(&val));
            if !norm.is_empty() {
                roots.push(norm);
            }
        }
    }

    if let Ok(appdata) = env::var("APPDATA") {
        let sm = PathBuf::from(&appdata).join("Microsoft\\Windows\\Start Menu");
        roots.push(normalize_path_str(&sm));
        roots.push(normalize_path_str(&sm.join("Programs")));
        roots.push(normalize_path_str(&PathBuf::from(&appdata).join("Microsoft")));
    }

    if let Ok(local) = env::var("LOCALAPPDATA") {
        roots.push(normalize_path_str(&PathBuf::from(&local).join("Microsoft")));
        roots.push(normalize_path_str(&PathBuf::from(&local).join("Packages")));
        roots.push(normalize_path_str(&PathBuf::from(&local).join("Programs")));
    }

    if let Ok(pd) = env::var("PROGRAMDATA") {
        let sm = PathBuf::from(&pd).join("Microsoft\\Windows\\Start Menu");
        roots.push(normalize_path_str(&sm));
        roots.push(normalize_path_str(&sm.join("Programs")));
        roots.push(normalize_path_str(&PathBuf::from(&pd).join("Microsoft")));
    }

    roots
}

/// Returns `true` if `path` is a protected system/root location and MUST NOT
/// be suggested or deleted under any circumstance.
pub fn is_protected_path(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty() {
        return true;
    }

    // Reject path traversal segments
    for comp in path.components() {
        if matches!(comp, Component::ParentDir) {
            return true;
        }
    }

    let norm = normalize_path_str(path);
    if norm.len() <= 3 {
        // Drive root like "c:" or "c:\"
        return true;
    }

    // Count normal components (excluding prefix and root)
    let normal_segments: Vec<String> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(os) => Some(os.to_string_lossy().to_ascii_lowercase()),
            _ => None,
        })
        .collect();

    // Never allow deleting drive root or top-level directory (e.g. C:\Windows, C:\Users, C:\Tools)
    if normal_segments.len() < 2 {
        return true;
    }

    // Block everything inside Windows directory
    if let Some(first) = normal_segments.first() {
        if first == "windows" {
            return true;
        }
    }
    if let Ok(windir) = env::var("WINDIR") {
        let win_norm = normalize_path_str(Path::new(&windir));
        if !win_norm.is_empty()
            && (norm == win_norm || norm.starts_with(&format!("{}\\", win_norm)))
        {
            return true;
        }
    }

    // Block exact protected roots
    let roots = protected_root_paths();
    if roots.iter().any(|r| r == &norm) {
        return true;
    }

    // Block any path containing critical system segments
    for seg in &normal_segments {
        if PROTECTED_ANYWHERE_SEGMENTS.contains(&seg.as_str()) {
            return true;
        }
    }

    // Block protected leaf directory/file names
    if let Some(leaf) = normal_segments.last() {
        if PROTECTED_LEAF_NAMES.contains(&leaf.as_str()) {
            return true;
        }
    }

    // Block direct children of C:\Users (user profile folders themselves)
    if normal_segments.len() == 2 && normal_segments[0] == "users" {
        return true;
    }

    // Block Microsoft subfolder directly under AppData/LocalAppData/ProgramData/Program Files
    if normal_segments.len() >= 2 {
        let last = normal_segments.last().unwrap();
        if last == "microsoft" || last.starts_with("microsoft ") && last.contains("windows") {
            return true;
        }
    }

    false
}

/// Returns `true` if a publisher/token name is too generic or system-critical
/// to be used for broad leftover folder matching.
pub fn is_protected_token(token: &str) -> bool {
    let t = token.trim().to_ascii_lowercase();
    if t.len() < 3 {
        return true;
    }
    PROTECTED_LEAF_NAMES.contains(&t.as_str())
        || matches!(
            t.as_str(),
            "app"
                | "apps"
                | "application"
                | "pro"
                | "win"
                | "win32"
                | "win64"
                | "x64"
                | "x86"
                | "system"
                | "common"
                | "client"
                | "server"
                | "service"
                | "services"
                | "tool"
                | "tools"
                | "helper"
                | "update"
                | "updater"
                | "launcher"
                | "installer"
                | "uninstall"
                | "uninstaller"
                | "setup"
                | "runtime"
                | "driver"
                | "shared"
                | "data"
                | "program"
                | "files"
                | "cache"
                | "config"
                | "user"
                | "core"
                | "base"
                | "main"
                | "test"
                | "demo"
                | "software"
                | "corporation"
                | "technologies"
                | "inc"
                | "ltd"
                | "llc"
        )
}

/// Critical Registry key leaf names that must NEVER be suggested or deleted.
const PROTECTED_REGISTRY_NAMES: &[&str] = &[
    "microsoft",
    "windows",
    "windows nt",
    "classes",
    "policies",
    "clients",
    "registeredapplications",
    "wow6432node",
    "odbc",
    "uninstall",
    "currentversion",
    "run",
    "runonce",
    "explorer",
    "shell",
    "system",
    "security",
    "sam",
    "hardware",
    "controlset001",
    "controlset002",
    "currentcontrolset",
    "services",
    "drivers",
    "software",
    "default",
    "policies",
    "intel",
    "amd",
    "nvidia corporation",
    "realtek",
];

/// Returns `true` if a Windows Registry key (`hive`, `subkey`) is critical/protected
/// and MUST NOT be suggested or deleted.
pub fn is_protected_registry_key(hive: &str, subkey: &str) -> bool {
    let hive_up = hive.trim().to_ascii_uppercase();
    if hive_up != "HKCU" && hive_up != "HKLM" && hive_up != "HKEY_CURRENT_USER" && hive_up != "HKEY_LOCAL_MACHINE" {
        return true;
    }

    let trimmed = subkey.trim().trim_matches('\\');
    if trimmed.is_empty() || trimmed.contains("..") {
        return true;
    }

    let segments: Vec<String> = trimmed
        .split('\\')
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase())
        .collect();

    // Must be at least SOFTWARE\<Something>
    if segments.len() < 2 || segments[0] != "software" {
        return true;
    }

    let leaf = segments.last().unwrap().as_str();
    if PROTECTED_REGISTRY_NAMES.contains(&leaf) {
        return true;
    }

    // Allow uninstall subkeys ONLY when they are a specific child under ...\Uninstall\<AppKey>
    let is_uninstall_child = segments.len() >= 2
        && segments[segments.len() - 2] == "uninstall"
        && (trimmed.to_ascii_lowercase().starts_with(r"software\microsoft\windows\currentversion\uninstall\")
            || trimmed.to_ascii_lowercase().starts_with(r"software\wow6432node\microsoft\windows\currentversion\uninstall\"));

    if is_uninstall_child {
        // Never allow deleting Microsoft Windows core uninstall keys
        if leaf.starts_with("microsoft.windows") || leaf == "windows" || leaf == "microsoft" {
            return true;
        }
        return false;
    }

    // Outside of Uninstall\<Key>, NEVER touch anything under SOFTWARE\Microsoft or SOFTWARE\WOW6432Node\Microsoft
    if segments.len() >= 2 && segments[1] == "microsoft" {
        return true;
    }
    if segments.len() >= 3 && segments[1] == "wow6432node" && segments[2] == "microsoft" {
        return true;
    }

    // Must be at least SOFTWARE\WOW6432Node\<App> if under WOW6432Node
    if segments[1] == "wow6432node" && segments.len() < 3 {
        return true;
    }

    // Never allow deleting SOFTWARE\Classes or SOFTWARE\Policies subtrees
    if segments.len() >= 2 && matches!(segments[1].as_str(), "classes" | "policies" | "clients" | "odbc" | "registeredapplications") {
        return true;
    }

    false
}

/// Hardcoded system, Microsoft, Windows, GPU driver, and core runtime names
/// that must NEVER be flagged as "Orphan Leftovers" during Orphan Scanning.
const ORPHAN_WHITELIST_NAMES: &[&str] = &[
    // OS / Windows / Microsoft
    "microsoft",
    "windows",
    "windowsapps",
    "windows nt",
    "windows defender",
    "windows security",
    "windows powershell",
    "windowsapps",
    "packages",
    "package cache",
    "connecteddevicesplatform",
    "crashdumps",
    "d3dscache",
    "d3dcache",
    "elevateddiagnostics",
    "diagnostics",
    "comms",
    "peerdistrepub",
    "publishers",
    "virtualstore",
    "toastnotificationmanager",
    "speech",
    "squirreltemp",
    "onedrive",
    "edge",
    "internet explorer",
    "usoprivate",
    "usoshared",
    "uso",
    "software distribution",
    "identities",
    "low",
    "cryptneturlcache",
    "history",
    "inetcache",
    "inetcookies",
    "caches",
    "cache",
    "temp",
    "tmp",
    "fontconfig",
    "iconcache",
    "appmodel",
    "classes",
    "policies",
    "clients",
    "odbc",
    "registeredapplications",
    "wow6432node",
    "winevt",
    "default",
    "public",
    "all users",
    "start menu",
    "programs",
    "startup",
    "common files",
    "system32",
    "syswow64",
    "drivers",
    "desktop",
    "documents",
    "downloads",
    "pictures",
    "videos",
    "music",
    "saved games",
    "my games",
    // GPU & Hardware Drivers
    "nvidia",
    "nvidia corporation",
    "nv_cache",
    "dxcache",
    "glcache",
    "amd",
    "ati",
    "amdc",
    "intel",
    "intel corporation",
    "realtek",
    "realtek semiconductor",
    "qualcomm",
    "broadcom",
    "khronos",
    "vulkan",
    "directx",
    "opencl",
    "opengl",
    "nahimic",
    "dolby",
    "creative",
    "synaptics",
    "elan",
    "alps",
    "audio",
    "bluetooth",
    // Core Runtimes & Dev Tooling
    "dotnet",
    ".dotnet",
    "mono",
    "java",
    "sun",
    "oracle",
    "python",
    "pip",
    "node",
    "npm",
    "npm-cache",
    "cargo",
    "rustup",
    "nuget",
    "gtk",
    "qt",
    "webview2",
    "ebwebview",
    "cef",
    "chromium",
    "electron",
    "google",
    "mozilla",
    "mozilla firefox",
    // StreamUninstall itself
    "streamuninstall",
    "com.jung1330.streamuninstall",
];

/// Returns `true` if `name` is in the strict system/Microsoft/Windows/GPU driver
/// whitelist and should NEVER be suggested by the Orphan Scanner.
pub fn is_orphan_whitelisted(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    if lower.is_empty() || lower.starts_with('.') || lower.starts_with("regid.") {
        return true;
    }
    if lower.starts_with("microsoft")
        || lower.starts_with("windows")
        || lower.starts_with("nvidia")
        || lower.starts_with("intel")
        || lower.starts_with("amd")
        || lower.starts_with("realtek")
    {
        return true;
    }
    ORPHAN_WHITELIST_NAMES.contains(&lower.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_critical_windows_paths() {
        assert!(is_protected_path(Path::new(r"C:\")));
        assert!(is_protected_path(Path::new(r"C:\Windows")));
        assert!(is_protected_path(Path::new(r"C:\Windows\System32")));
        assert!(is_protected_path(Path::new(r"C:\Windows\System32\drivers")));
        assert!(is_protected_path(Path::new(r"C:\Program Files")));
        assert!(is_protected_path(Path::new(r"C:\Program Files (x86)")));
        assert!(is_protected_path(Path::new(r"C:\Program Files\Common Files")));
        assert!(is_protected_path(Path::new(r"C:\Program Files\Common Files\SomeApp")));
        assert!(is_protected_path(Path::new(r"C:\ProgramData")));
        assert!(is_protected_path(Path::new(r"C:\ProgramData\Microsoft")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator\AppData\Roaming")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator\AppData\Roaming\Microsoft")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator\AppData\Local\Temp")));
        assert!(is_protected_path(Path::new(r"C:\Program Files\..\Windows")));
    }

    #[test]
    fn allows_legitimate_app_leftovers() {
        assert!(!is_protected_path(Path::new(r"C:\Users\Administrator\AppData\Roaming\Discord")));
        assert!(!is_protected_path(Path::new(r"C:\Users\Administrator\AppData\Local\Spotify")));
        assert!(!is_protected_path(Path::new(r"C:\Users\Administrator\AppData\LocalLow\ZeekerssRBLX\Lethal Company")));
        assert!(!is_protected_path(Path::new(r"C:\Users\Administrator\Documents\My Games\Skyrim")));
        assert!(!is_protected_path(Path::new(r"C:\Users\Administrator\Saved Games\Cyberpunk 2077")));
        assert!(!is_protected_path(Path::new(r"C:\ProgramData\OBSStudio")));
        assert!(!is_protected_path(Path::new(r"C:\Program Files\MyCustomApp")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator\Documents\My Games")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator\Saved Games")));
        assert!(is_protected_path(Path::new(r"C:\Users\Administrator\AppData\LocalLow")));
        assert!(is_protected_path(Path::new(r"D:\SteamLibrary\steamapps\common")));
    }

    #[test]
    fn protects_critical_registry_keys() {
        assert!(is_protected_registry_key("HKLM", r"SOFTWARE"));
        assert!(is_protected_registry_key("HKLM", r"SOFTWARE\Microsoft"));
        assert!(is_protected_registry_key("HKLM", r"SOFTWARE\Microsoft\Windows"));
        assert!(is_protected_registry_key("HKLM", r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"));
        assert!(is_protected_registry_key("HKCU", r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"));
        assert!(is_protected_registry_key("HKLM", r"SOFTWARE\WOW6432Node"));
        assert!(is_protected_registry_key("HKLM", r"SOFTWARE\Classes\Something"));
        assert!(is_protected_registry_key("HKLM", r"SYSTEM\CurrentControlSet"));

        assert!(!is_protected_registry_key("HKCU", r"SOFTWARE\Discord"));
        assert!(!is_protected_registry_key("HKLM", r"SOFTWARE\WOW6432Node\MyOldApp"));
        assert!(!is_protected_registry_key(
            "HKLM",
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\MyOldApp"
        ));
    }

    #[test]
    fn whitelists_system_and_gpu_folders_for_orphan_scan() {
        assert!(is_orphan_whitelisted("Microsoft"));
        assert!(is_orphan_whitelisted("Windows"));
        assert!(is_orphan_whitelisted("NVIDIA Corporation"));
        assert!(is_orphan_whitelisted("AMD"));
        assert!(is_orphan_whitelisted("Intel"));
        assert!(is_orphan_whitelisted("Realtek"));
        assert!(is_orphan_whitelisted("D3DSCache"));
        assert!(is_orphan_whitelisted("CrashDumps"));
        assert!(!is_orphan_whitelisted("SomeOldIndieGame"));
    }
}
