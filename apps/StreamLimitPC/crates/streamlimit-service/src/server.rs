use crate::state::EngineState;
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use streamlimit_core::protocol::{IpcRequest, IpcResponse, PIPE_NAME};
use windows::core::PCWSTR;
use windows::Win32::Foundation::{
    CloseHandle, GetLastError, LocalFree, ERROR_IO_PENDING, ERROR_PIPE_CONNECTED, HANDLE, HLOCAL,
    INVALID_HANDLE_VALUE, WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows::Win32::Security::Authorization::{
    ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
use windows::Win32::Storage::FileSystem::{
    FlushFileBuffers, ReadFile, WriteFile, FILE_FLAG_OVERLAPPED, PIPE_ACCESS_DUPLEX,
};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_BYTE,
    PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};
use windows::Win32::System::Threading::{CreateEventW, WaitForSingleObject};
use windows::Win32::System::IO::{CancelIo, GetOverlappedResult, OVERLAPPED};

// Allows LocalSystem (SY) & Administrators (BA) full control, and local Authenticated Users (AU) Read/Write.
// Combined with PIPE_REJECT_REMOTE_CLIENTS, only local desktop processes can connect.
const PIPE_SDDL: &str = "D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;AU)";

struct SendHandle(HANDLE);
unsafe impl Send for SendHandle {}
impl SendHandle {
    fn raw(self) -> HANDLE {
        self.0
    }
}

pub fn run_pipe_server(state: Arc<Mutex<EngineState>>, shutdown: Arc<AtomicBool>) -> Result<(), String> {
    let pipe_wide = to_wide(PIPE_NAME);
    let sddl_wide = to_wide(PIPE_SDDL);

    tracing::info!("Named Pipe sunucusu başlatılıyor: {}", PIPE_NAME);

    while !shutdown.load(Ordering::Relaxed) {
        let pipe = match create_pipe_instance(&pipe_wide, &sddl_wide) {
            Ok(h) => h,
            Err(e) => {
                tracing::error!("Pipe oluşturulamadı: {}", e);
                std::thread::sleep(std::time::Duration::from_millis(300));
                continue;
            }
        };

        let connected = wait_for_client_or_shutdown(pipe, &shutdown);
        if !connected {
            unsafe {
                let _ = CloseHandle(pipe);
            }
            continue;
        }

        let state_clone = Arc::clone(&state);
        let wrapped = SendHandle(pipe);
        std::thread::spawn(move || {
            let h = wrapped.raw();
            handle_client(h, &state_clone);
            unsafe {
                let _ = FlushFileBuffers(h);
                let _ = DisconnectNamedPipe(h);
                let _ = CloseHandle(h);
            }
        });
    }

    tracing::info!("Named Pipe sunucusu durduruldu.");
    Ok(())
}

fn create_pipe_instance(pipe_wide: &[u16], sddl_wide: &[u16]) -> Result<HANDLE, String> {
    unsafe {
        let mut sd = PSECURITY_DESCRIPTOR::default();
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            PCWSTR(sddl_wide.as_ptr()),
            SDDL_REVISION_1,
            &mut sd,
            None,
        )
        .map_err(|e| format!("Security descriptor oluşturulamadı: {e}"))?;

        let sa = SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: sd.0,
            bInheritHandle: false.into(),
        };

        let pipe = CreateNamedPipeW(
            PCWSTR(pipe_wide.as_ptr()),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            65536,
            65536,
            5000,
            Some(&sa),
        );

        let _ = LocalFree(HLOCAL(sd.0));

        if pipe == INVALID_HANDLE_VALUE || pipe.is_invalid() {
            return Err(format!("CreateNamedPipeW hatası: {:?}", GetLastError()));
        }
        Ok(pipe)
    }
}

fn wait_for_client_or_shutdown(pipe: HANDLE, shutdown: &AtomicBool) -> bool {
    unsafe {
        let Ok(event) = CreateEventW(None, true, false, None) else {
            return false;
        };
        let mut overlapped = OVERLAPPED {
            hEvent: event,
            ..Default::default()
        };

        let res = ConnectNamedPipe(pipe, Some(&mut overlapped));
        if res.is_ok() {
            let _ = CloseHandle(event);
            return true;
        }

        let err = GetLastError();
        if err == ERROR_PIPE_CONNECTED {
            let _ = CloseHandle(event);
            return true;
        }
        if err != ERROR_IO_PENDING {
            let _ = CloseHandle(event);
            return false;
        }

        loop {
            if shutdown.load(Ordering::Relaxed) {
                let _ = CancelIo(pipe);
                let _ = CloseHandle(event);
                return false;
            }
            let wait = WaitForSingleObject(event, 200);
            if wait == WAIT_OBJECT_0 {
                let mut transferred = 0u32;
                let ok = GetOverlappedResult(pipe, &overlapped, &mut transferred, false).is_ok();
                let _ = CloseHandle(event);
                return ok;
            }
            if wait != WAIT_TIMEOUT {
                let _ = CancelIo(pipe);
                let _ = CloseHandle(event);
                return false;
            }
        }
    }
}

fn handle_client(pipe: HANDLE, state: &Arc<Mutex<EngineState>>) {
    let Some(req_line) = read_line_overlapped(pipe) else {
        return;
    };
    let trimmed = req_line.trim();
    if trimmed.is_empty() {
        return;
    }

    let response = match serde_json::from_str::<IpcRequest>(trimmed) {
        Ok(req) => match state.lock() {
            Ok(mut guard) => guard.handle_request(req),
            Err(_) => IpcResponse::err("Motor durumu kilitlenemedi."),
        },
        Err(err) => IpcResponse::err(format!("Geçersiz IPC isteği: {err}")),
    };

    if let Ok(mut out) = serde_json::to_string(&response) {
        out.push('\n');
        let _ = write_all_overlapped(pipe, out.as_bytes());
    }
}

fn read_line_overlapped(pipe: HANDLE) -> Option<String> {
    let mut accumulated = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];

    unsafe {
        let event = CreateEventW(None, true, false, None).ok()?;

        loop {
            let mut overlapped = OVERLAPPED {
                hEvent: event,
                ..Default::default()
            };
            let mut bytes_read = 0u32;
            let res = ReadFile(
                pipe,
                Some(&mut chunk),
                Some(&mut bytes_read),
                Some(&mut overlapped),
            );

            let n = if res.is_ok() {
                bytes_read as usize
            } else if GetLastError() == ERROR_IO_PENDING {
                let wait = WaitForSingleObject(event, 10_000);
                if wait != WAIT_OBJECT_0 {
                    let _ = CancelIo(pipe);
                    let _ = CloseHandle(event);
                    return None;
                }
                let mut transferred = 0u32;
                if GetOverlappedResult(pipe, &overlapped, &mut transferred, false).is_err() {
                    let _ = CloseHandle(event);
                    return None;
                }
                transferred as usize
            } else {
                let _ = CloseHandle(event);
                return None;
            };

            if n == 0 {
                break;
            }
            accumulated.extend_from_slice(&chunk[..n]);
            if accumulated.contains(&b'\n') || accumulated.len() > 2 * 1024 * 1024 {
                break;
            }
        }

        let _ = CloseHandle(event);
    }

    String::from_utf8(accumulated).ok()
}

fn write_all_overlapped(pipe: HANDLE, mut data: &[u8]) -> Result<(), ()> {
    unsafe {
        let event = CreateEventW(None, true, false, None).map_err(|_| ())?;

        while !data.is_empty() {
            let mut overlapped = OVERLAPPED {
                hEvent: event,
                ..Default::default()
            };
            let mut written = 0u32;
            let res = WriteFile(pipe, Some(data), Some(&mut written), Some(&mut overlapped));

            let n = if res.is_ok() {
                written as usize
            } else if GetLastError() == ERROR_IO_PENDING {
                let wait = WaitForSingleObject(event, 10_000);
                if wait != WAIT_OBJECT_0 {
                    let _ = CancelIo(pipe);
                    let _ = CloseHandle(event);
                    return Err(());
                }
                let mut transferred = 0u32;
                if GetOverlappedResult(pipe, &overlapped, &mut transferred, false).is_err() {
                    let _ = CloseHandle(event);
                    return Err(());
                }
                transferred as usize
            } else {
                let _ = CloseHandle(event);
                return Err(());
            };

            if n == 0 {
                let _ = CloseHandle(event);
                return Err(());
            }
            data = &data[n..];
        }

        let _ = CloseHandle(event);
    }
    Ok(())
}

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}
