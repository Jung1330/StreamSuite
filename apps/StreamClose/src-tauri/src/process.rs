use std::collections::{HashMap, HashSet};
use std::thread;
use std::time::Duration;

use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};

use crate::models::RunningApp;
use crate::safety::{is_protected_name, is_protected_pid, normalize_exe_name};

/// Lists currently running non-protected applications, aggregated by executable name.
pub fn list_running_apps(throttled_pids: &HashSet<u32>) -> Vec<RunningApp> {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_memory().with_cpu(),
    );

    let mut grouped: HashMap<String, RunningApp> = HashMap::new();

    for (pid, proc_) in sys.processes() {
        let pid_u32 = pid.as_u32();
        if is_protected_pid(pid_u32) {
            continue;
        }

        let raw_name = proc_.name().to_string_lossy().to_string();
        let exe_name = normalize_exe_name(&raw_name);
        if is_protected_name(&exe_name) {
            continue;
        }

        let mem_mb = proc_.memory() as f64 / (1024.0 * 1024.0);
        let cpu = proc_.cpu_usage();
        let is_eco = throttled_pids.contains(&pid_u32);

        grouped
            .entry(exe_name.clone())
            .and_modify(|app| {
                app.pid_count += 1;
                app.memory_mb += mem_mb;
                app.cpu_percent += cpu;
                if is_eco {
                    app.eco_qos_active = true;
                }
            })
            .or_insert(RunningApp {
                name: raw_name,
                exe_name,
                pid_count: 1,
                memory_mb: mem_mb,
                cpu_percent: cpu,
                eco_qos_active: is_eco,
            });
    }

    let mut apps: Vec<RunningApp> = grouped.into_values().collect();
    apps.sort_by(|a, b| {
        b.memory_mb
            .partial_cmp(&a.memory_mb)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    apps
}

/// Gracefully closes all processes matching `exe_name` via `WM_CLOSE`, then
/// terminates any surviving PIDs if they did not exit within the grace window.
/// Returns `true` if at least one matching process was found and closed.
pub fn close_app_gracefully_then_force(sys: &mut System, exe_name: &str) -> bool {
    let target = normalize_exe_name(exe_name);
    if is_protected_name(&target) {
        return false;
    }

    let pids = collect_matching_pids(sys, &target);
    if pids.is_empty() {
        return false;
    }

    // 1. Send graceful WM_CLOSE to all top-level windows belonging to these PIDs
    #[cfg(windows)]
    send_wm_close_to_pids(&pids);

    // 2. Wait briefly (up to 750ms) in small increments so fast-closing apps exit cleanly
    for _ in 0..5 {
        thread::sleep(Duration::from_millis(150));
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );
        if collect_matching_pids(sys, &target).is_empty() {
            return true;
        }
    }

    // 3. Force terminate any stubborn surviving PIDs
    let survivors = collect_matching_pids(sys, &target);
    #[cfg(windows)]
    for pid in survivors {
        if !is_protected_pid(pid) {
            terminate_pid(pid);
        }
    }

    #[cfg(not(windows))]
    let _ = survivors;

    true
}

pub fn collect_matching_pids(sys: &System, normalized_exe: &str) -> Vec<u32> {
    if is_protected_name(normalized_exe) {
        return Vec::new();
    }

    let mut pids = Vec::new();
    for (pid, proc_) in sys.processes() {
        let pid_u32 = pid.as_u32();
        if is_protected_pid(pid_u32) {
            continue;
        }
        let name = normalize_exe_name(&proc_.name().to_string_lossy());
        if name == normalized_exe {
            pids.push(pid_u32);
        }
    }
    pids
}

#[cfg(windows)]
fn send_wm_close_to_pids(pids: &[u32]) {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE,
    };

    struct EnumContext<'a> {
        pids: &'a [u32],
    }

    unsafe extern "system" fn enum_callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &*(lparam.0 as *const EnumContext);
        let mut window_pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut window_pid));
        if window_pid != 0 && ctx.pids.contains(&window_pid) {
            let _ = PostMessageW(hwnd, WM_CLOSE, WPARAM(0), LPARAM(0));
        }
        BOOL(1)
    }

    let ctx = EnumContext { pids };
    unsafe {
        let _ = EnumWindows(
            Some(enum_callback),
            LPARAM(&ctx as *const EnumContext as isize),
        );
    }
}

#[cfg(windows)]
fn terminate_pid(pid: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    if is_protected_pid(pid) {
        return;
    }

    unsafe {
        if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
            let _ = TerminateProcess(handle, 0);
            let _ = CloseHandle(handle);
        }
    }
}
