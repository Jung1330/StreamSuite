use crate::models::PostAction;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::Path;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Adds or removes StreamDownloader from Windows HKCU Run startup key.
pub fn set_windows_autostart(enabled: bool, minimized: bool) {
    #[cfg(target_os = "windows")]
    {
        let key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
        if enabled {
            if let Ok(exe) = std::env::current_exe() {
                let val = if minimized {
                    format!("\"{}\" --minimized", exe.to_string_lossy())
                } else {
                    format!("\"{}\"", exe.to_string_lossy())
                };
                let _ = std::process::Command::new("reg")
                    .args(["add", key, "/v", "StreamDownloader", "/t", "REG_SZ", "/d", &val, "/f"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
            }
        } else {
            let _ = std::process::Command::new("reg")
                .args(["delete", key, "/v", "StreamDownloader", "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (enabled, minimized);
    }
}

/// Executes Sleep or Shutdown after all downloads complete.
pub fn execute_post_action(action: &PostAction) {
    #[cfg(target_os = "windows")]
    match action {
        PostAction::None => {}
        PostAction::Sleep => {
            let _ = std::process::Command::new("rundll32.exe")
                .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
        PostAction::Shutdown => {
            let _ = std::process::Command::new("shutdown")
                .args([
                    "/s",
                    "/t",
                    "30",
                    "/c",
                    "StreamDownloader: All downloads completed.",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = action;
    }
}

pub fn cancel_shutdown() {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("shutdown")
            .args(["/a"])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
    }
}

/// Computes SHA-256 hex digest of a file in streaming 64 KB chunks.
pub fn compute_sha256(path: &str) -> Result<String, String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err("File not found".to_string());
    }
    let mut file = File::open(p).map_err(|e| format!("Failed to open file: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed to read file: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{:02x}", b));
    }
    Ok(hex)
}

/// Reads plain Unicode text from Windows clipboard via Win32 FFI (zero extra crates).
#[cfg(target_os = "windows")]
pub fn read_clipboard_text() -> Option<String> {
    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: *mut std::ffi::c_void) -> i32;
        fn CloseClipboard() -> i32;
        fn GetClipboardData(format: u32) -> *mut std::ffi::c_void;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalLock(hmem: *mut std::ffi::c_void) -> *const u16;
        fn GlobalUnlock(hmem: *mut std::ffi::c_void) -> i32;
    }

    const CF_UNICODETEXT: u32 = 13;
    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return None;
        }
        let handle = GetClipboardData(CF_UNICODETEXT);
        if handle.is_null() {
            CloseClipboard();
            return None;
        }
        let ptr = GlobalLock(handle);
        if ptr.is_null() {
            CloseClipboard();
            return None;
        }
        let mut len = 0usize;
        // Cap at 4096 chars so we never copy huge clipboard payloads
        while len < 4096 && *ptr.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(ptr, len);
        let text = String::from_utf16_lossy(slice);
        GlobalUnlock(handle);
        CloseClipboard();
        Some(text)
    }
}

#[cfg(not(target_os = "windows"))]
pub fn read_clipboard_text() -> Option<String> {
    None
}

/// Returns true if a clipboard string is a single clean HTTP/HTTPS/magnet URL that looks downloadable.
pub fn looks_like_downloadable_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.contains('\n') || trimmed.contains('\r') || trimmed.contains(' ') {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("magnet:?xt=urn:btih:") || lower.starts_with("magnet:?xt=urn:btmh:") {
        return Some(trimmed.to_string());
    }
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return None;
    }
    let is_video_host = lower.contains("youtube.com/watch")
        || lower.contains("youtube.com/shorts/")
        || lower.contains("youtu.be/")
        || lower.contains("mediafire.com/file/")
        || lower.contains("workupload.com/")
        || lower.contains("gofile.io/d/")
        || lower.contains("pixeldrain.com/u/")
        || lower.contains("vimeo.com/");

    if is_video_host {
        return Some(trimmed.to_string());
    }

    let path_only = lower.split('?').next().unwrap_or(&lower);
    const EXTS: &[&str] = &[
        ".exe", ".msi", ".zip", ".rar", ".7z", ".tar", ".gz", ".iso", ".mp4", ".mkv", ".webm",
        ".avi", ".mp3", ".flac", ".wav", ".pdf", ".apk", ".dmg", ".bin", ".deb", ".rpm", ".torrent",
    ];
    if EXTS.iter().any(|e| path_only.ends_with(e)) {
        return Some(trimmed.to_string());
    }
    None
}
