use crate::models::MonitorInfo;

/// Pure coordinate helper: converts a monitor's virtual-screen rectangle into
/// coordinates relative to its desktop parent window (`WorkerW` or `Progman`).
pub fn compute_relative_position(
    monitor_x: i32,
    monitor_y: i32,
    parent_origin_x: i32,
    parent_origin_y: i32,
) -> (i32, i32) {
    (monitor_x - parent_origin_x, monitor_y - parent_origin_y)
}

/// Sort monitors consistently: Primary monitor first, then left-to-right, top-to-bottom.
pub fn normalize_monitors(mut monitors: Vec<MonitorInfo>) -> Vec<MonitorInfo> {
    monitors.sort_by(|a, b| {
        b.is_primary
            .cmp(&a.is_primary)
            .then_with(|| a.x.cmp(&b.x))
            .then_with(|| a.y.cmp(&b.y))
    });
    for (idx, m) in monitors.iter_mut().enumerate() {
        m.index = idx;
    }
    monitors
}

#[cfg(windows)]
mod win_impl {
    use std::ffi::c_void;
    use std::ptr::null_mut;

    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{BOOL, COLORREF, HWND, LPARAM, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, InvalidateRect, MapWindowPoints, RedrawWindow,
        UpdateWindow, HDC, HMONITOR, MONITORINFOEXW, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE,
        RDW_UPDATENOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetWindowLongW, GetWindowRect, PostMessageW,
        SendMessageTimeoutW, SetLayeredWindowAttributes, SetParent, SetWindowLongW, SetWindowPos,
        ShowWindow, SystemParametersInfoW, GWL_EXSTYLE, GWL_STYLE, LWA_ALPHA, SIZE_RESTORED,
        SMTO_NORMAL, SPIF_SENDCHANGE, SPI_GETDESKWALLPAPER, SPI_SETDESKWALLPAPER, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SW_HIDE, SW_SHOWNA,
        SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, WM_SIZE, WS_BORDER, WS_CAPTION, WS_CHILD,
        WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_DLGFRAME, WS_EX_APPWINDOW, WS_EX_LAYERED,
        WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP, WS_EX_TOOLWINDOW, WS_MAXIMIZEBOX,
        WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME, WS_VISIBLE,
    };

    use super::{compute_relative_position, normalize_monitors};
    use crate::models::MonitorInfo;
    use crate::storage;

    const MONITORINFOF_PRIMARY_FLAG: u32 = 1;

    #[derive(Debug, Clone, Copy)]
    pub enum DesktopLayerTarget {
        /// Classic Windows 10 & Windows 11 <= 23H2:
        /// Top-level `WorkerW` sibling right behind the window containing `SHELLDLL_DefView`.
        ClassicWorkerW { workerw: HWND },
        /// Windows 11 24H2+ (Raised Desktop):
        /// `Progman` carries `WS_EX_NOREDIRECTIONBITMAP` with `SHELLDLL_DefView` (top) and
        /// `WorkerW` (bottom) as direct children. A `WS_EX_LAYERED` child is sandwiched between them.
        RaisedProgman {
            progman: HWND,
            defview: HWND,
            child_workerw: Option<HWND>,
        },
        /// Safe fallback: direct child of `Progman` placed behind `SHELLDLL_DefView` if present.
        FallbackProgman {
            progman: HWND,
            defview: Option<HWND>,
        },
    }

    impl DesktopLayerTarget {
        pub fn mode_name(&self) -> &'static str {
            match self {
                Self::ClassicWorkerW { .. } => "classic-workerw",
                Self::RaisedProgman { .. } => "win11-24h2-progman",
                Self::FallbackProgman { .. } => "fallback-progman",
            }
        }
    }

    unsafe extern "system" fn enum_monitor_proc(
        hmonitor: HMONITOR,
        _hdc: HDC,
        _clip: *mut RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let list = &mut *(lparam.0 as *mut Vec<MonitorInfo>);
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;

        if GetMonitorInfoW(hmonitor, &mut info.monitorInfo).as_bool() {
            let rect = info.monitorInfo.rcMonitor;
            let raw_name = String::from_utf16_lossy(
                &info
                    .szDevice
                    .iter()
                    .copied()
                    .take_while(|&c| c != 0)
                    .collect::<Vec<u16>>(),
            );
            let short_name = raw_name
                .trim_start_matches(r"\\.\")
                .trim()
                .to_string();
            let id = if raw_name.is_empty() {
                format!("monitor-{}", list.len())
            } else {
                raw_name.clone()
            };

            list.push(MonitorInfo {
                id,
                index: list.len(),
                name: if short_name.is_empty() {
                    format!("DISPLAY{}", list.len() + 1)
                } else {
                    short_name
                },
                x: rect.left,
                y: rect.top,
                width: (rect.right - rect.left).max(1),
                height: (rect.bottom - rect.top).max(1),
                is_primary: (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY_FLAG) != 0,
            });
        }
        BOOL(1)
    }

    pub fn enumerate_monitors() -> Vec<MonitorInfo> {
        let mut monitors: Vec<MonitorInfo> = Vec::new();
        unsafe {
            let _ = EnumDisplayMonitors(
                HDC::default(),
                None,
                Some(enum_monitor_proc),
                LPARAM(&mut monitors as *mut Vec<MonitorInfo> as isize),
            );
        }
        normalize_monitors(monitors)
    }

    struct DefViewSearch {
        defview_owner: HWND,
        defview: HWND,
        sibling_workerw: HWND,
    }

    unsafe extern "system" fn enum_windows_for_workerw(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam.0 as *mut DefViewSearch);
        if let Ok(defview) = FindWindowExW(hwnd, HWND(null_mut()), w!("SHELLDLL_DefView"), PCWSTR::null()) {
            if !defview.0.is_null() {
                state.defview_owner = hwnd;
                state.defview = defview;
                if let Ok(workerw) = FindWindowExW(HWND(null_mut()), hwnd, w!("WorkerW"), PCWSTR::null()) {
                    state.sibling_workerw = workerw;
                }
                return BOOL(0);
            }
        }
        BOOL(1)
    }

    fn find_child_window(parent: HWND, class_name: PCWSTR) -> Option<HWND> {
        unsafe {
            FindWindowExW(parent, HWND(null_mut()), class_name, PCWSTR::null())
                .ok()
                .filter(|h| !h.0.is_null())
        }
    }

    /// Triggers `Progman` `0x052C` and resolves the correct desktop layer across
    /// Windows 10, Windows 11 <= 23H2, and Windows 11 24H2+ (Raised Desktop).
    pub fn resolve_desktop_layer() -> Result<DesktopLayerTarget, String> {
        unsafe {
            let progman = FindWindowW(w!("Progman"), PCWSTR::null())
                .map_err(|e| format!("Progman window not found: {e}"))?;
            if progman.0.is_null() {
                return Err("Progman window handle is null".to_string());
            }

            // Standard Progman 0x052C trigger to create/expose the background WorkerW layer.
            let mut result: usize = 0;
            let _ = SendMessageTimeoutW(
                progman,
                0x052C,
                WPARAM(0x0000_000D),
                LPARAM(0x0000_0001),
                SMTO_NORMAL,
                1000,
                Some(&mut result),
            );

            // Check Windows 11 24H2+ indicators first.
            let progman_ex = GetWindowLongW(progman, GWL_EXSTYLE) as u32;
            let is_raised_desktop = (progman_ex & WS_EX_NOREDIRECTIONBITMAP.0) != 0;
            let progman_defview = find_child_window(progman, w!("SHELLDLL_DefView"));
            let mut progman_child_workerw = find_child_window(progman, w!("WorkerW"));

            // Secondary 0x052C(0, 0) nudge if child WorkerW wasn't spawned yet on 24H2+.
            if is_raised_desktop && progman_child_workerw.is_none() {
                let _ = SendMessageTimeoutW(
                    progman,
                    0x052C,
                    WPARAM(0),
                    LPARAM(0),
                    SMTO_NORMAL,
                    1000,
                    Some(&mut result),
                );
                progman_child_workerw = find_child_window(progman, w!("WorkerW"));
            }

            // Scan top-level windows for classic `SHELLDLL_DefView` + sibling `WorkerW`.
            let mut search = DefViewSearch {
                defview_owner: HWND(null_mut()),
                defview: HWND(null_mut()),
                sibling_workerw: HWND(null_mut()),
            };
            let _ = EnumWindows(
                Some(enum_windows_for_workerw),
                LPARAM(&mut search as *mut DefViewSearch as isize),
            );

            storage::append_engine_log(&format!(
                "resolve_desktop_layer: progman={:?} ex=0x{:X} raised={} p_defview={:?} p_workerw={:?} enum_owner={:?} enum_defview={:?} enum_workerw={:?}",
                progman.0,
                progman_ex,
                is_raised_desktop,
                progman_defview.map(|h| h.0),
                progman_child_workerw.map(|h| h.0),
                search.defview_owner.0,
                search.defview.0,
                search.sibling_workerw.0,
            ));

            // Branch 1: Windows 11 24H2+ Raised Desktop (Progman hosts DefView + child WorkerW)
            if is_raised_desktop {
                if let Some(defview) = progman_defview.or_else(|| {
                    if !search.defview.0.is_null() {
                        Some(search.defview)
                    } else {
                        None
                    }
                }) {
                    return Ok(DesktopLayerTarget::RaisedProgman {
                        progman,
                        defview,
                        child_workerw: progman_child_workerw,
                    });
                }
            }

            // Branch 2: Classic Windows 10 / Windows 11 <= 23H2 sibling WorkerW behind DefView
            if !search.sibling_workerw.0.is_null() {
                return Ok(DesktopLayerTarget::ClassicWorkerW {
                    workerw: search.sibling_workerw,
                });
            }

            // Branch 3: Child WorkerW under Progman (24H2+ style even if flag absent)
            if let (Some(defview), Some(child_workerw)) = (progman_defview, progman_child_workerw) {
                return Ok(DesktopLayerTarget::RaisedProgman {
                    progman,
                    defview,
                    child_workerw: Some(child_workerw),
                });
            }

            // Retry with 0x052C(0, 0) once for older builds that respond to zeroed params.
            let _ = SendMessageTimeoutW(
                progman,
                0x052C,
                WPARAM(0),
                LPARAM(0),
                SMTO_NORMAL,
                1000,
                Some(&mut result),
            );
            let mut retry_search = DefViewSearch {
                defview_owner: HWND(null_mut()),
                defview: HWND(null_mut()),
                sibling_workerw: HWND(null_mut()),
            };
            let _ = EnumWindows(
                Some(enum_windows_for_workerw),
                LPARAM(&mut retry_search as *mut DefViewSearch as isize),
            );
            if !retry_search.sibling_workerw.0.is_null() {
                return Ok(DesktopLayerTarget::ClassicWorkerW {
                    workerw: retry_search.sibling_workerw,
                });
            }

            // Branch 4: Safe fallback directly behind SHELLDLL_DefView under Progman
            Ok(DesktopLayerTarget::FallbackProgman {
                progman,
                defview: progman_defview,
            })
        }
    }

    fn map_monitor_to_parent(parent: HWND, monitor: &MonitorInfo) -> (i32, i32) {
        unsafe {
            let mut pt = POINT {
                x: monitor.x,
                y: monitor.y,
            };
            // MapWindowPoints translates virtual-desktop screen coords to parent client coords,
            // accurately handling negative left/top coordinates on multi-monitor setups.
            let mapped = MapWindowPoints(HWND(null_mut()), parent, std::slice::from_mut(&mut pt));
            if mapped != 0 {
                return (pt.x, pt.y);
            }

            let mut parent_rect = RECT::default();
            if GetWindowRect(parent, &mut parent_rect).is_ok() {
                return compute_relative_position(
                    monitor.x,
                    monitor.y,
                    parent_rect.left,
                    parent_rect.top,
                );
            }
            (monitor.x, monitor.y)
        }
    }

    /// Embeds a frameless wallpaper window behind desktop icons on the specified monitor.
    /// Returns the active desktop embedding mode string.
    pub fn embed_window_on_monitor(raw_hwnd: isize, monitor: &MonitorInfo) -> Result<String, String> {
        let hwnd = HWND(raw_hwnd as *mut c_void);
        if hwnd.0.is_null() {
            return Err("Wallpaper window HWND is null".to_string());
        }

        let target = resolve_desktop_layer()?;
        let mode = target.mode_name().to_string();

        unsafe {
            // Convert top-level window into a clean borderless child window.
            let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            let stripped_style = style
                & !(WS_POPUP.0
                    | WS_CAPTION.0
                    | WS_THICKFRAME.0
                    | WS_BORDER.0
                    | WS_DLGFRAME.0
                    | WS_MINIMIZEBOX.0
                    | WS_MAXIMIZEBOX.0
                    | WS_SYSMENU.0);
            let child_style =
                stripped_style | WS_CHILD.0 | WS_VISIBLE.0 | WS_CLIPSIBLINGS.0 | WS_CLIPCHILDREN.0;
            SetWindowLongW(hwnd, GWL_STYLE, child_style as i32);

            let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            let mut new_ex =
                (ex_style & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0;

            match target {
                DesktopLayerTarget::RaisedProgman {
                    progman,
                    defview,
                    child_workerw,
                } => {
                    // Win11 24H2+: WS_EX_LAYERED is required for child windows inside
                    // WS_EX_NOREDIRECTIONBITMAP Progman to composite behind SHELLDLL_DefView.
                    new_ex |= WS_EX_LAYERED.0;
                    SetWindowLongW(hwnd, GWL_EXSTYLE, new_ex as i32);
                    let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA);

                    let prev_parent = SetParent(hwnd, progman);
                    // Re-apply LWA_ALPHA after SetParent so DWM keeps full opacity on the child surface.
                    let _ = SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA);

                    let (rel_x, rel_y) = map_monitor_to_parent(progman, monitor);

                    // Insert strictly beneath SHELLDLL_DefView (icons remain on top and interactive)
                    let pos_res = SetWindowPos(
                        hwnd,
                        defview,
                        rel_x,
                        rel_y,
                        monitor.width,
                        monitor.height,
                        SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                    );

                    // Keep Windows' static background WorkerW below our wallpaper surface
                    if let Some(workerw) = child_workerw {
                        let _ = SetWindowPos(
                            workerw,
                            hwnd,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                        );
                    }

                    let _ = InvalidateRect(progman, None, false);
                    storage::append_engine_log(&format!(
                        "embed RaisedProgman: hwnd={:?} prev_parent={:?} rel=({},{}) size={}x{} pos_ok={}",
                        hwnd.0,
                        prev_parent.ok().map(|h| h.0),
                        rel_x,
                        rel_y,
                        monitor.width,
                        monitor.height,
                        pos_res.is_ok()
                    ));
                }
                DesktopLayerTarget::ClassicWorkerW { workerw } => {
                    SetWindowLongW(hwnd, GWL_EXSTYLE, new_ex as i32);
                    let prev_parent = SetParent(hwnd, workerw);
                    let (rel_x, rel_y) = map_monitor_to_parent(workerw, monitor);

                    let pos_res = SetWindowPos(
                        hwnd,
                        HWND(null_mut()),
                        rel_x,
                        rel_y,
                        monitor.width,
                        monitor.height,
                        SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                    );
                    storage::append_engine_log(&format!(
                        "embed ClassicWorkerW: hwnd={:?} prev_parent={:?} rel=({},{}) size={}x{} pos_ok={}",
                        hwnd.0,
                        prev_parent.ok().map(|h| h.0),
                        rel_x,
                        rel_y,
                        monitor.width,
                        monitor.height,
                        pos_res.is_ok()
                    ));
                }
                DesktopLayerTarget::FallbackProgman { progman, defview } => {
                    SetWindowLongW(hwnd, GWL_EXSTYLE, new_ex as i32);
                    let prev_parent = SetParent(hwnd, progman);
                    let (rel_x, rel_y) = map_monitor_to_parent(progman, monitor);

                    let pos_res = if let Some(dv) = defview {
                        SetWindowPos(
                            hwnd,
                            dv,
                            rel_x,
                            rel_y,
                            monitor.width,
                            monitor.height,
                            SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                        )
                    } else {
                        SetWindowPos(
                            hwnd,
                            HWND(null_mut()),
                            rel_x,
                            rel_y,
                            monitor.width,
                            monitor.height,
                            SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                        )
                    };
                    storage::append_engine_log(&format!(
                        "embed FallbackProgman: hwnd={:?} prev_parent={:?} rel=({},{}) size={}x{} pos_ok={}",
                        hwnd.0,
                        prev_parent.ok().map(|h| h.0),
                        rel_x,
                        rel_y,
                        monitor.width,
                        monitor.height,
                        pos_res.is_ok()
                    ));
                }
            }

            let _ = ShowWindow(hwnd, SW_SHOWNA);
            let _ = UpdateWindow(hwnd);
            // Pulse WM_SIZE so wry/WebView2 syncs controller bounds to exact monitor physical pixels.
            let lparam_size =
                (((monitor.height as u32) & 0xFFFF) << 16) | ((monitor.width as u32) & 0xFFFF);
            let _ = PostMessageW(
                hwnd,
                WM_SIZE,
                WPARAM(SIZE_RESTORED as usize),
                LPARAM(lparam_size as isize),
            );
        }

        Ok(mode)
    }

    /// Cleanly detaches a wallpaper window from `WorkerW` / `Progman` before closing.
    pub fn detach_window(raw_hwnd: isize) {
        let hwnd = HWND(raw_hwnd as *mut c_void);
        if hwnd.0.is_null() {
            return;
        }
        unsafe {
            let _ = ShowWindow(hwnd, SW_HIDE);
            let _ = SetParent(hwnd, HWND(null_mut()));
        }
    }

    /// Forces Windows desktop to repaint the user's original wallpaper cleanly so no
    /// black or frozen artifacts remain after stopping or exiting StreamWall.
    pub fn refresh_desktop_wallpaper() {
        unsafe {
            let mut path_buf = [0u16; 520];
            let got_path = SystemParametersInfoW(
                SPI_GETDESKWALLPAPER,
                path_buf.len() as u32,
                Some(path_buf.as_mut_ptr() as *mut c_void),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
            .is_ok();

            if got_path && path_buf[0] != 0 {
                let _ = SystemParametersInfoW(
                    SPI_SETDESKWALLPAPER,
                    0,
                    Some(path_buf.as_ptr() as *mut c_void),
                    SPIF_SENDCHANGE,
                );
            }

            // Also repaint Progman and any background WorkerW directly (covers solid-color desktops).
            if let Ok(progman) = FindWindowW(w!("Progman"), PCWSTR::null()) {
                if !progman.0.is_null() {
                    let _ = InvalidateRect(progman, None, true);
                    let _ = RedrawWindow(
                        progman,
                        None,
                        None,
                        RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
                    );
                }
            }

            let mut search = DefViewSearch {
                defview_owner: HWND(null_mut()),
                defview: HWND(null_mut()),
                sibling_workerw: HWND(null_mut()),
            };
            let _ = EnumWindows(
                Some(enum_windows_for_workerw),
                LPARAM(&mut search as *mut DefViewSearch as isize),
            );
            if !search.sibling_workerw.0.is_null() {
                let _ = InvalidateRect(search.sibling_workerw, None, true);
                let _ = RedrawWindow(
                    search.sibling_workerw,
                    None,
                    None,
                    RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_UPDATENOW,
                );
            }
        }
    }
}

#[cfg(windows)]
pub use win_impl::{
    detach_window, embed_window_on_monitor, enumerate_monitors, refresh_desktop_wallpaper,
};

#[cfg(not(windows))]
pub fn enumerate_monitors() -> Vec<MonitorInfo> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn embed_window_on_monitor(_raw_hwnd: isize, _monitor: &MonitorInfo) -> Result<String, String> {
    Err("Desktop embedding is only supported on Windows".to_string())
}

#[cfg(not(windows))]
pub fn detach_window(_raw_hwnd: isize) {}

#[cfg(not(windows))]
pub fn refresh_desktop_wallpaper() {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_negative_multimonitor_origin_relative_to_parent() {
        // Left secondary monitor at (-1920, 0), WorkerW virtual desktop starts at (-1920, 0)
        assert_eq!(compute_relative_position(-1920, 0, -1920, 0), (0, 0));
        // Primary monitor at (0, 0) relative to WorkerW starting at (-1920, 0)
        assert_eq!(compute_relative_position(0, 0, -1920, 0), (1920, 0));
        // Monitor placed above primary at (0, -1080)
        assert_eq!(compute_relative_position(0, -1080, 0, -1080), (0, 0));
        assert_eq!(compute_relative_position(0, 0, 0, -1080), (0, 1080));
    }

    #[test]
    fn sorts_primary_monitor_first_then_left_to_right() {
        let raw = vec![
            MonitorInfo {
                id: r"\\.\DISPLAY2".into(),
                index: 0,
                name: "DISPLAY2".into(),
                x: 1920,
                y: 0,
                width: 1920,
                height: 1080,
                is_primary: false,
            },
            MonitorInfo {
                id: r"\\.\DISPLAY3".into(),
                index: 1,
                name: "DISPLAY3".into(),
                x: -1920,
                y: 0,
                width: 1920,
                height: 1080,
                is_primary: false,
            },
            MonitorInfo {
                id: r"\\.\DISPLAY1".into(),
                index: 2,
                name: "DISPLAY1".into(),
                x: 0,
                y: 0,
                width: 2560,
                height: 1440,
                is_primary: true,
            },
        ];

        let sorted = normalize_monitors(raw);
        assert_eq!(sorted[0].name, "DISPLAY1");
        assert_eq!(sorted[0].index, 0);
        assert_eq!(sorted[1].name, "DISPLAY3");
        assert_eq!(sorted[1].index, 1);
        assert_eq!(sorted[2].name, "DISPLAY2");
        assert_eq!(sorted[2].index, 2);
    }
}
