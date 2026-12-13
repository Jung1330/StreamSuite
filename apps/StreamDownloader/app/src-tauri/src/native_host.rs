#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::PathBuf;

pub const NATIVE_HOST_NAME: &str = "com.streamdownloader.host";
pub const FIREFOX_EXT_ID: &str = "streamdownloader@jung1330.dev";

fn host_dir() -> PathBuf {
    let dir = dirs::config_dir()
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_default())
        .join("StreamDownloader");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Handles `--native-host` mode invoked by Chrome / Firefox Native Messaging.
/// Spawns the GUI app detached, replies `{"ok":true}` over native messaging stdout, and exits.
pub fn handle_native_host_mode() {
    use std::io::{Read, Write};

    // Read optional 4-byte length-prefixed stdin message (non-fatal if empty)
    let mut len_buf = [0u8; 4];
    if std::io::stdin().read_exact(&mut len_buf).is_ok() {
        let len = u32::from_le_bytes(len_buf) as usize;
        if len > 0 && len < 65536 {
            let mut body = vec![0u8; len];
            let _ = std::io::stdin().read_exact(&mut body);
        }
    }

    // Launch main StreamDownloader GUI detached (without --native-host)
    if let Ok(exe) = std::env::current_exe() {
        let mut cmd = std::process::Command::new(exe);
        #[cfg(target_os = "windows")]
        {
            const DETACHED_PROCESS: u32 = 0x00000008;
            const CREATE_NEW_PROCESS_GROUP: u32 = 0x00000200;
            cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
        }
        let _ = cmd.spawn();
    }

    // Write 4-byte length-prefixed JSON response per Native Messaging protocol
    let reply = br#"{"ok":true,"launched":true}"#;
    let len_bytes = (reply.len() as u32).to_le_bytes();
    let mut out = std::io::stdout();
    let _ = out.write_all(&len_bytes);
    let _ = out.write_all(reply);
    let _ = out.flush();
}

/// Registers `streamdownloader://` URI protocol + Native Messaging host manifests & HKCU registry keys
/// for Firefox, Chrome, Edge, and Brave.
pub fn register_native_hosts(chrome_ext_id: Option<&str>) {
    #[cfg(target_os = "windows")]
    {
        let exe = match std::env::current_exe() {
            Ok(p) => p,
            Err(_) => return,
        };
        let exe_str = exe.to_string_lossy().to_string();
        let dir = host_dir();

        // 0) Register custom URI protocol `streamdownloader://` (works in ALL browsers with zero extension ID!)
        set_hkcu_default("Software\\Classes\\streamdownloader", "URL:StreamDownloader Protocol");
        set_hkcu_value("Software\\Classes\\streamdownloader", "URL Protocol", "");
        set_hkcu_default(
            "Software\\Classes\\streamdownloader\\shell\\open\\command",
            &format!("\"{}\" \"%1\"", exe_str),
        );

        // Use explorer.exe so the Windows Shell spawns StreamDownloader.exe OUTSIDE
        // Chrome/Vivaldi/Firefox's Native Messaging Job Object, guarded by tasklist single-instance check!
        let launcher_path = dir.join("native-host.cmd");
        let cmd_body = format!(
            "@echo off\r\ntasklist /FI \"IMAGENAME eq StreamDownloader.exe\" 2>NUL | find /I \"StreamDownloader.exe\" >NUL && exit /b 0\r\nexplorer.exe \"{}\"\r\n",
            exe_str
        );
        let _ = std::fs::write(&launcher_path, cmd_body);

        // 1) Firefox manifest
        let ff_manifest_path = dir.join("native-host-firefox.json");
        let ff_json = serde_json::json!({
            "name": NATIVE_HOST_NAME,
            "description": "StreamDownloader Native Launcher",
            "path": launcher_path.to_string_lossy(),
            "type": "stdio",
            "allowed_extensions": [FIREFOX_EXT_ID]
        });
        if let Ok(text) = serde_json::to_string_pretty(&ff_json) {
            let _ = std::fs::write(&ff_manifest_path, text);
            set_hkcu_default(
                &format!("Software\\Mozilla\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                &ff_manifest_path.to_string_lossy(),
            );
        }

        // 2) Chrome / Edge / Brave manifest (persist known extension IDs across restarts)
        let ids_path = dir.join("chrome-ext-ids.json");
        let mut ids: Vec<String> = std::fs::read_to_string(&ids_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        if let Some(new_id) = chrome_ext_id.map(|s| s.trim()).filter(|s| !s.is_empty()) {
            if !ids.iter().any(|x| x == new_id) {
                ids.push(new_id.to_string());
                if let Ok(s) = serde_json::to_string_pretty(&ids) {
                    let _ = std::fs::write(&ids_path, s);
                }
            }
        }

        if !ids.is_empty() {
            let origins: Vec<String> = ids
                .iter()
                .map(|id| format!("chrome-extension://{}/", id))
                .collect();
            let ch_manifest_path = dir.join("native-host-chrome.json");
            let ch_json = serde_json::json!({
                "name": NATIVE_HOST_NAME,
                "description": "StreamDownloader Native Launcher",
                "path": launcher_path.to_string_lossy(),
                "type": "stdio",
                "allowed_origins": origins
            });
            if let Ok(text) = serde_json::to_string_pretty(&ch_json) {
                let _ = std::fs::write(&ch_manifest_path, text);
                let manifest_str = ch_manifest_path.to_string_lossy();
                for subkey in [
                    format!("Software\\Google\\Chrome\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                    format!("Software\\Microsoft\\Edge\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                    format!("Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                    format!("Software\\Chromium\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                    format!("Software\\Vivaldi\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                    format!("Software\\Opera Software\\NativeMessagingHosts\\{}", NATIVE_HOST_NAME),
                ] {
                    set_hkcu_default(&subkey, &manifest_str);
                }
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn set_hkcu_default(subkey: &str, value: &str) {
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let _ = std::process::Command::new("reg")
        .args([
            "add",
            &format!("HKCU\\{}", subkey),
            "/ve",
            "/t",
            "REG_SZ",
            "/d",
            value,
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}

#[cfg(target_os = "windows")]
fn set_hkcu_value(subkey: &str, name: &str, value: &str) {
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    let _ = std::process::Command::new("reg")
        .args([
            "add",
            &format!("HKCU\\{}", subkey),
            "/v",
            name,
            "/t",
            "REG_SZ",
            "/d",
            value,
            "/f",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
}
