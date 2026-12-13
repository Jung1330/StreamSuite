use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Instant;

#[cfg(windows)]
use std::mem::size_of;
#[cfg(windows)]
use std::sync::Mutex;
#[cfg(windows)]
use windows::Win32::Foundation::{LPARAM, LRESULT, POINT, WPARAM};
#[cfg(windows)]
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
};
#[cfg(windows)]
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
#[cfg(windows)]
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP,
    VIRTUAL_KEY, VK_C, VK_CONTROL, VK_LCONTROL, VK_LMENU, VK_MENU, VK_RCONTROL, VK_RMENU,
    VK_SHIFT, VK_V,
};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetCursorPos, GetMessageW, GetSystemMetrics,
    SetWindowsHookExW, TranslateMessage, KBDLLHOOKSTRUCT, MSG, SM_CXVIRTUALSCREEN,
    SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, WH_KEYBOARD_LL, WM_KEYDOWN,
    WM_SYSKEYDOWN,
};

static DOUBLE_CTRL_C_ENABLED: AtomicBool = AtomicBool::new(false);
static DOUBLE_CTRL_C_CALLBACK: OnceLock<Box<dyn Fn() + Send + Sync + 'static>> = OnceLock::new();

#[cfg(windows)]
static LAST_CTRL_C_TIME: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();

pub fn set_double_ctrl_c_enabled(enabled: bool) {
    DOUBLE_CTRL_C_ENABLED.store(enabled, Ordering::Relaxed);
}

/// Computes the physical screen coordinates `(x, y)` for the popup window
/// near the current mouse cursor, clamped safely inside the active monitor's work area.
#[cfg(windows)]
pub fn compute_popup_position(logical_width: f64, logical_height: f64) -> (i32, i32) {
    unsafe {
        let mut pt = POINT { x: 200, y: 200 };
        let _ = GetCursorPos(&mut pt);

        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);

        let mut dpi_x: u32 = 96;
        let mut dpi_y: u32 = 96;
        let scale = if GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
            && dpi_x > 0
        {
            dpi_x as f64 / 96.0
        } else {
            1.0
        };

        let phys_w = (logical_width * scale).round() as i32;
        let phys_h = (logical_height * scale).round() as i32;
        let offset_x = (14.0 * scale).round() as i32;
        let offset_y = (18.0 * scale).round() as i32;
        let margin = (12.0 * scale).round() as i32;

        let mut mi = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };

        if GetMonitorInfoW(hmon, &mut mi).as_bool() {
            let work = mi.rcWork;
            let mut x = pt.x + offset_x;
            let mut y = pt.y + offset_y;

            // Flip left if overflowing right edge
            if x + phys_w + margin > work.right {
                x = pt.x - phys_w - offset_x;
            }
            // Flip above if overflowing bottom edge
            if y + phys_h + margin > work.bottom {
                y = pt.y - phys_h - offset_y;
            }

            // Final hard clamp inside monitor work area
            let min_x = work.left + margin;
            let max_x = (work.right - phys_w - margin).max(min_x);
            let min_y = work.top + margin;
            let max_y = (work.bottom - phys_h - margin).max(min_y);

            x = x.clamp(min_x, max_x);
            y = y.clamp(min_y, max_y);
            (x, y)
        } else {
            (pt.x + offset_x, pt.y + offset_y)
        }
    }
}

#[cfg(not(windows))]
pub fn compute_popup_position(_logical_width: f64, _logical_height: f64) -> (i32, i32) {
    (200, 200)
}

/// Releases modifier keys that might still be held from a global shortcut,
/// then synthesizes a clean Ctrl+C keypress so selected text is copied to clipboard.
#[cfg(windows)]
pub fn simulate_ctrl_c() {
    fn key_input(vk: VIRTUAL_KEY, key_up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up {
                        KEYEVENTF_KEYUP
                    } else {
                        Default::default()
                    },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    unsafe {
        // Release Alt / Shift / Ctrl if still pressed from shortcut
        let release_mods = [
            key_input(VK_MENU, true),
            key_input(VK_LMENU, true),
            key_input(VK_RMENU, true),
            key_input(VK_SHIFT, true),
            key_input(VK_CONTROL, true),
            key_input(VK_LCONTROL, true),
            key_input(VK_RCONTROL, true),
        ];
        let _ = SendInput(&release_mods, size_of::<INPUT>() as i32);
    }

    std::thread::sleep(std::time::Duration::from_millis(35));

    unsafe {
        let copy_seq = [
            key_input(VK_CONTROL, false),
            key_input(VK_C, false),
            key_input(VK_C, true),
            key_input(VK_CONTROL, true),
        ];
        let _ = SendInput(&copy_seq, size_of::<INPUT>() as i32);
    }
}

#[cfg(not(windows))]
pub fn simulate_ctrl_c() {}

/// Synthesizes a clean Ctrl+V keypress to paste translated text in-place (Write-Back Mode).
#[cfg(windows)]
pub fn simulate_ctrl_v() {
    fn key_input(vk: VIRTUAL_KEY, key_up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: if key_up {
                        KEYEVENTF_KEYUP
                    } else {
                        Default::default()
                    },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        }
    }

    unsafe {
        let paste_seq = [
            key_input(VK_CONTROL, false),
            key_input(VK_V, false),
            key_input(VK_V, true),
            key_input(VK_CONTROL, true),
        ];
        let _ = SendInput(&paste_seq, size_of::<INPUT>() as i32);
    }
}

#[cfg(not(windows))]
pub fn simulate_ctrl_v() {}

/// Returns the virtual desktop bounding rectangle `(x, y, width, height)` in physical pixels.
#[cfg(windows)]
pub fn get_virtual_screen_bounds() -> (i32, i32, i32, i32) {
    unsafe {
        let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
        let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
        let w = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(800);
        let h = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(600);
        (x, y, w, h)
    }
}

#[cfg(not(windows))]
pub fn get_virtual_screen_bounds() -> (i32, i32, i32, i32) {
    (0, 0, 1920, 1080)
}

/// Starts the low-level Windows keyboard hook thread to detect rapid double `Ctrl+C`.
#[cfg(windows)]
pub fn start_double_ctrl_c_listener<F>(on_trigger: F)
where
    F: Fn() + Send + Sync + 'static,
{
    let _ = DOUBLE_CTRL_C_CALLBACK.set(Box::new(on_trigger));
    let _ = LAST_CTRL_C_TIME.set(Mutex::new(None));

    std::thread::spawn(|| unsafe {
        let hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(ll_keyboard_proc), None, 0);
        if hook.is_err() {
            return;
        }
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    });
}

#[cfg(not(windows))]
pub fn start_double_ctrl_c_listener<F>(_on_trigger: F)
where
    F: Fn() + Send + Sync + 'static,
{
}

#[cfg(windows)]
unsafe extern "system" fn ll_keyboard_proc(
    n_code: i32,
    w_param: WPARAM,
    l_param: LPARAM,
) -> LRESULT {
    if n_code >= 0 && DOUBLE_CTRL_C_ENABLED.load(Ordering::Relaxed) {
        let msg = w_param.0 as u32;
        if msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN {
            let kb = &*(l_param.0 as *const KBDLLHOOKSTRUCT);
            // Ignore injected synthetic keys (such as our own simulate_ctrl_c)
            let is_injected = (kb.flags.0 & 0x10) != 0;
            if !is_injected && kb.vkCode == VK_C.0 as u32 {
                let ctrl_down = (GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0;
                let alt_down = (GetAsyncKeyState(VK_MENU.0 as i32) as u16 & 0x8000) != 0;
                let shift_down = (GetAsyncKeyState(VK_SHIFT.0 as i32) as u16 & 0x8000) != 0;

                if ctrl_down && !alt_down && !shift_down {
                    if let Some(lock) = LAST_CTRL_C_TIME.get() {
                        let now = Instant::now();
                        let mut should_fire = false;
                        if let Ok(mut guard) = lock.lock() {
                            if let Some(prev) = *guard {
                                let elapsed = now.duration_since(prev).as_millis();
                                if (60..=450).contains(&elapsed) {
                                    should_fire = true;
                                    *guard = None;
                                } else {
                                    *guard = Some(now);
                                }
                            } else {
                                *guard = Some(now);
                            }
                        }
                        if should_fire {
                            if let Some(cb) = DOUBLE_CTRL_C_CALLBACK.get() {
                                std::thread::spawn(move || {
                                    // Give the OS 70ms to finish writing the second Ctrl+C to clipboard
                                    std::thread::sleep(std::time::Duration::from_millis(70));
                                    cb();
                                });
                            }
                        }
                    }
                }
            }
        }
    }
    CallNextHookEx(None, n_code, w_param, l_param)
}
