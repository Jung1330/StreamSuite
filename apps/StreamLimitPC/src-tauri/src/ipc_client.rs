use serde::de::DeserializeOwned;
use std::ffi::OsStr;
use std::fs::OpenOptions;
use std::io::{BufRead, BufReader, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use streamlimit_core::protocol::{IpcRequest, IpcResponse, PIPE_NAME, SERVICE_NAME};
use windows::core::PCWSTR;
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
use windows_service::service::{ServiceAccess, ServiceState};
use windows_service::service_manager::{ServiceManager, ServiceManagerAccess};

pub fn send_request_raw(req: &IpcRequest) -> Result<serde_json::Value, String> {
    let deadline = Instant::now() + Duration::from_millis(1200);

    let mut file = loop {
        match OpenOptions::new().read(true).write(true).open(PIPE_NAME) {
            Ok(f) => break f,
            Err(e) => {
                // Retry briefly on ERROR_PIPE_BUSY (231)
                if e.raw_os_error() == Some(231) && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(25));
                    continue;
                }
                return Err(format!("Arka plan servisine bağlanılamadı: {e}"));
            }
        }
    };

    let mut payload =
        serde_json::to_string(req).map_err(|e| format!("İstek serileştirilemedi: {e}"))?;
    payload.push('\n');

    file.write_all(payload.as_bytes())
        .map_err(|e| format!("Servis yazma hatası: {e}"))?;
    let _ = file.flush();

    let mut reader = BufReader::new(file);
    let mut line = String::new();
    reader
        .read_line(&mut line)
        .map_err(|e| format!("Servis okuma hatası: {e}"))?;

    if line.trim().is_empty() {
        return Err("Servisten boş yanıt alındı.".to_string());
    }

    let resp: IpcResponse =
        serde_json::from_str(&line).map_err(|e| format!("Servis yanıtı çözümlenemedi: {e}"))?;

    match resp {
        IpcResponse::Ok { data } => Ok(data),
        IpcResponse::Error { message } => Err(message),
    }
}

pub fn send_request<T: DeserializeOwned>(req: &IpcRequest) -> Result<T, String> {
    let val = send_request_raw(req)?;
    serde_json::from_value(val).map_err(|e| format!("Veri modeli çözümlenemedi: {e}"))
}

pub fn is_service_reachable() -> bool {
    send_request_raw(&IpcRequest::Ping).is_ok()
}

pub fn find_service_executable() -> Result<PathBuf, String> {
    let current = std::env::current_exe()
        .map_err(|e| format!("Mevcut uygulama yolu bulunamadı: {e}"))?;
    if let Some(dir) = current.parent() {
        let sibling = dir.join("streamlimit-service.exe");
        if sibling.exists() {
            return Ok(sibling);
        }
    }

    // Fallback search in workspace target directories during development
    for rel in [
        r"target\release\streamlimit-service.exe",
        r"target\debug\streamlimit-service.exe",
    ] {
        let candidate = PathBuf::from(rel);
        if candidate.exists() {
            return Ok(candidate);
        }
    }

    Err("streamlimit-service.exe bulunamadı. Lütfen projeyi workspace üzerinden derleyin (cargo build).".to_string())
}

pub fn launch_service_elevated(args: &str) -> Result<(), String> {
    let exe_path = find_service_executable()?;
    let verb = to_wide("runas");
    let file = to_wide(&exe_path.to_string_lossy());
    let params = to_wide(args);
    let dir = exe_path
        .parent()
        .map(|p| to_wide(&p.to_string_lossy()))
        .unwrap_or_else(|| to_wide("."));

    unsafe {
        let hinst = ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR(params.as_ptr()),
            PCWSTR(dir.as_ptr()),
            SW_HIDE,
        );
        // ShellExecuteW returns value > 32 on success
        if (hinst.0 as isize) <= 32 {
            return Err(
                "Yönetici izni onaylanmadı veya arka plan servisi başlatılamadı (UAC iptal edildi)."
                    .to_string(),
            );
        }
    }
    Ok(())
}

pub fn wait_for_service_ready(timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if is_service_reachable() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(180));
    }
    false
}

#[derive(serde::Serialize)]
pub struct WindowsServiceInfo {
    pub installed: bool,
    pub running: bool,
    pub pipe_connected: bool,
    pub service_exe_found: bool,
    pub service_exe_path: String,
}

pub fn query_windows_service_info() -> WindowsServiceInfo {
    let pipe_connected = is_service_reachable();
    let exe = find_service_executable();
    let (service_exe_found, service_exe_path) = match exe {
        Ok(p) => (true, p.to_string_lossy().into_owned()),
        Err(_) => (false, String::new()),
    };

    let (installed, running) = match ServiceManager::local_computer(
        None::<&str>,
        ServiceManagerAccess::CONNECT,
    ) {
        Ok(mgr) => match mgr.open_service(SERVICE_NAME, ServiceAccess::QUERY_STATUS) {
            Ok(svc) => {
                let is_running = svc
                    .query_status()
                    .map(|s| s.current_state == ServiceState::Running)
                    .unwrap_or(false);
                (true, is_running)
            }
            Err(_) => (false, false),
        },
        Err(_) => (false, false),
    };

    WindowsServiceInfo {
        installed,
        running,
        pipe_connected,
        service_exe_found,
        service_exe_path,
    }
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}
