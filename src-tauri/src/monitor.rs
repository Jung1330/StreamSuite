use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter};

use crate::models::{AppSettings, EngineStatus, PauseReason, PauseStateEvent};
use crate::tray;
use crate::AppState;

/// Rectangle representation for pure geometry checks and unit tests.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bounds {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Bounds {
    pub fn width(self) -> i32 {
        self.right - self.left
    }

    pub fn height(self) -> i32 {
        self.bottom - self.top
    }
}

/// Checks if a window rectangle covers the full monitor rectangle (within a 2px DWM border tolerance).
pub fn rect_covers_monitor(window: Bounds, monitor: Bounds) -> bool {
    const TOLERANCE: i32 = 2;
    if window.width() <= 0 || window.height() <= 0 || monitor.width() <= 0 || monitor.height() <= 0 {
        return false;
    }
    window.left <= monitor.left + TOLERANCE
        && window.top <= monitor.top + TOLERANCE
        && window.right >= monitor.right - TOLERANCE
        && window.bottom >= monitor.bottom - TOLERANCE
}

/// Desktop / shell windows that should never trigger fullscreen or maximized pause.
pub fn is_ignored_shell_class(class_name: &str) -> bool {
    matches!(
        class_name,
        "Progman"
            | "WorkerW"
            | "SHELLDLL_DefView"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "NotifyIconOverflowWindow"
            | "Windows.UI.Core.CoreWindow"
            | "EdgeUiInputTopWndClass"
            | "TopLevelWindowForOverflowXamlIsland"
    )
}

/// Computes the highest-priority pause reason from live system signals and user preferences.
pub fn evaluate_pause_reason(
    manual_paused: bool,
    settings: &AppSettings,
    fullscreen_detected: bool,
    maximized_detected: bool,
    on_battery: bool,
) -> PauseReason {
    if manual_paused {
        return PauseReason::Manual;
    }
    if settings.pause_on_fullscreen && fullscreen_detected {
        return PauseReason::Fullscreen;
    }
    if settings.pause_on_maximized && maximized_detected {
        return PauseReason::Maximized;
    }
    if settings.pause_on_battery && on_battery {
        return PauseReason::Battery;
    }
    PauseReason::None
}

#[derive(Debug, Clone, Copy, Default)]
pub struct SystemSnapshot {
    pub on_battery: bool,
    pub fullscreen_detected: bool,
    pub maximized_detected: bool,
}

#[cfg(windows)]
mod win_probe {
    use std::ffi::c_void;
    use std::mem::size_of;

    use windows::Win32::Foundation::{BOOL, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::System::Threading::GetCurrentProcessId;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId,
        IsIconic, IsWindowVisible, IsZoomed,
    };

    use super::{is_ignored_shell_class, rect_covers_monitor, Bounds, SystemSnapshot};

    fn get_window_class(hwnd: HWND) -> String {
        let mut buf = [0u16; 256];
        let len = unsafe { GetClassNameW(hwnd, &mut buf) };
        if len > 0 {
            String::from_utf16_lossy(&buf[..len as usize])
        } else {
            String::new()
        }
    }

    fn is_window_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        let ok = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                size_of::<u32>() as u32,
            )
            .is_ok()
        };
        ok && cloaked != 0
    }

    fn get_effective_rect(hwnd: HWND) -> Option<Bounds> {
        let mut rect = RECT::default();
        let dwm_ok = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut rect as *mut RECT as *mut c_void,
                size_of::<RECT>() as u32,
            )
            .is_ok()
        };
        if !dwm_ok && unsafe { GetWindowRect(hwnd, &mut rect) }.is_err() {
            return None;
        }
        Some(Bounds {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
        })
    }

    fn is_app_window_candidate(hwnd: HWND, own_pid: u32) -> bool {
        if hwnd.0.is_null() {
            return false;
        }
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                return false;
            }
            let mut pid: u32 = 0;
            let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == 0 || pid == own_pid {
                return false;
            }
        }
        if is_window_cloaked(hwnd) {
            return false;
        }
        let cls = get_window_class(hwnd);
        if cls.is_empty() || is_ignored_shell_class(&cls) {
            return false;
        }
        true
    }

    pub fn check_on_battery() -> bool {
        let mut status = SYSTEM_POWER_STATUS::default();
        if unsafe { GetSystemPowerStatus(&mut status) }.is_ok() {
            // ACLineStatus == 0 means running on battery (offline); 1 = AC; 255 = unknown.
            status.ACLineStatus == 0
        } else {
            false
        }
    }

    pub fn check_foreground_fullscreen(own_pid: u32) -> bool {
        let fg = unsafe { GetForegroundWindow() };
        if !is_app_window_candidate(fg, own_pid) {
            return false;
        }

        let Some(win_bounds) = get_effective_rect(fg) else {
            return false;
        };

        let hmon = unsafe { MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) };
        if hmon.0.is_null() {
            return false;
        }

        let mut mi = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if !unsafe { GetMonitorInfoW(hmon, &mut mi) }.as_bool() {
            return false;
        }

        let mon_bounds = Bounds {
            left: mi.rcMonitor.left,
            top: mi.rcMonitor.top,
            right: mi.rcMonitor.right,
            bottom: mi.rcMonitor.bottom,
        };

        rect_covers_monitor(win_bounds, mon_bounds)
    }

    struct MaximizedSearch {
        own_pid: u32,
        found: bool,
    }

    unsafe extern "system" fn enum_maximized_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut MaximizedSearch);
        if is_app_window_candidate(hwnd, ctx.own_pid) && IsZoomed(hwnd).as_bool() {
            ctx.found = true;
            return BOOL(0);
        }
        BOOL(1)
    }

    pub fn check_any_maximized(own_pid: u32) -> bool {
        let mut ctx = MaximizedSearch {
            own_pid,
            found: false,
        };
        unsafe {
            let _ = EnumWindows(
                Some(enum_maximized_proc),
                LPARAM(&mut ctx as *mut MaximizedSearch as isize),
            );
        }
        ctx.found
    }

    pub fn sample_system(check_maximized: bool) -> SystemSnapshot {
        let own_pid = unsafe { GetCurrentProcessId() };
        let on_battery = check_on_battery();
        let fullscreen_detected = check_foreground_fullscreen(own_pid);
        let maximized_detected = if check_maximized {
            check_any_maximized(own_pid)
        } else {
            false
        };
        SystemSnapshot {
            on_battery,
            fullscreen_detected,
            maximized_detected,
        }
    }
}

#[cfg(not(windows))]
mod win_probe {
    use super::SystemSnapshot;

    pub fn sample_system(_check_maximized: bool) -> SystemSnapshot {
        SystemSnapshot::default()
    }
}

pub fn sample_system(check_maximized: bool) -> SystemSnapshot {
    win_probe::sample_system(check_maximized)
}

/// Spawns the lightweight 500ms background performance monitor thread.
pub fn start_performance_watcher(
    app: AppHandle,
    state: Arc<Mutex<AppState>>,
    stop_flag: Arc<AtomicBool>,
) {
    thread::Builder::new()
        .name("streamwall-perf-watcher".to_string())
        .spawn(move || {
            let mut last_status: Option<EngineStatus> = None;

            while !stop_flag.load(Ordering::Relaxed) {
                thread::sleep(Duration::from_millis(500));
                if stop_flag.load(Ordering::Relaxed) {
                    break;
                }

                let (check_maximized, settings_snapshot, manual_paused, active_monitors, desktop_mode, language) = {
                    let guard = match state.lock() {
                        Ok(g) => g,
                        Err(_) => continue,
                    };
                    (
                        guard.library.settings.pause_on_maximized,
                        guard.library.settings.clone(),
                        guard.manual_paused,
                        guard.active_monitor_ids(),
                        guard.desktop_mode.clone(),
                        guard.library.settings.language.clone(),
                    )
                };

                let snap = sample_system(check_maximized);
                let pause_reason = evaluate_pause_reason(
                    manual_paused,
                    &settings_snapshot,
                    snap.fullscreen_detected,
                    snap.maximized_detected,
                    snap.on_battery,
                );
                let is_paused = pause_reason != PauseReason::None;

                let new_status = EngineStatus {
                    is_running: !active_monitors.is_empty(),
                    active_monitors,
                    is_paused,
                    manual_paused,
                    pause_reason,
                    on_battery: snap.on_battery,
                    fullscreen_detected: snap.fullscreen_detected,
                    maximized_detected: snap.maximized_detected,
                    desktop_mode,
                };

                let pause_changed = last_status
                    .as_ref()
                    .map(|prev| {
                        prev.is_paused != new_status.is_paused
                            || prev.pause_reason != new_status.pause_reason
                    })
                    .unwrap_or(true);

                let status_changed = last_status
                    .as_ref()
                    .map(|prev| prev != &new_status)
                    .unwrap_or(true);

                if status_changed {
                    if let Ok(mut guard) = state.lock() {
                        guard.status = new_status.clone();
                    }
                    let _ = app.emit("engine-status", &new_status);

                    if pause_changed {
                        let _ = app.emit(
                            "wallpaper-pause-state",
                            &PauseStateEvent {
                                paused: new_status.is_paused,
                                reason: new_status.pause_reason,
                            },
                        );
                        tray::refresh_tray_menu(
                            &app,
                            &language,
                            new_status.is_paused,
                            new_status.is_running,
                        );
                    }
                    last_status = Some(new_status);
                }
            }
        })
        .ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_fullscreen_window_on_primary_and_secondary_monitors() {
        let primary = Bounds {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
        };
        assert!(rect_covers_monitor(primary, primary));
        // 1px DWM tolerance
        assert!(rect_covers_monitor(
            Bounds {
                left: 1,
                top: 1,
                right: 1919,
                bottom: 1079
            },
            primary
        ));
        // Maximized window with taskbar visible (height 1040 vs 1080) is NOT fullscreen
        assert!(!rect_covers_monitor(
            Bounds {
                left: 0,
                top: 0,
                right: 1920,
                bottom: 1040
            },
            primary
        ));
        // Secondary left monitor at (-2560, 0) -> (0, 1440)
        let left_mon = Bounds {
            left: -2560,
            top: 0,
            right: 0,
            bottom: 1440,
        };
        assert!(rect_covers_monitor(left_mon, left_mon));
    }

    #[test]
    fn prioritizes_pause_reasons_accurately() {
        let mut settings = AppSettings::default();
        assert_eq!(
            evaluate_pause_reason(false, &settings, false, false, false),
            PauseReason::None
        );
        assert_eq!(
            evaluate_pause_reason(true, &settings, true, true, true),
            PauseReason::Manual
        );
        assert_eq!(
            evaluate_pause_reason(false, &settings, true, true, true),
            PauseReason::Fullscreen
        );
        // Maximized disabled by default
        assert_eq!(
            evaluate_pause_reason(false, &settings, false, true, false),
            PauseReason::None
        );
        settings.pause_on_maximized = true;
        assert_eq!(
            evaluate_pause_reason(false, &settings, false, true, false),
            PauseReason::Maximized
        );
        assert_eq!(
            evaluate_pause_reason(false, &settings, false, false, true),
            PauseReason::Battery
        );
        settings.pause_on_battery = false;
        assert_eq!(
            evaluate_pause_reason(false, &settings, false, false, true),
            PauseReason::None
        );
    }

    #[test]
    fn excludes_windows_shell_classes() {
        assert!(is_ignored_shell_class("Progman"));
        assert!(is_ignored_shell_class("WorkerW"));
        assert!(is_ignored_shell_class("SHELLDLL_DefView"));
        assert!(is_ignored_shell_class("Shell_TrayWnd"));
        assert!(!is_ignored_shell_class("Chrome_WidgetWin_1"));
        assert!(!is_ignored_shell_class("UnrealWindow"));
    }
}
