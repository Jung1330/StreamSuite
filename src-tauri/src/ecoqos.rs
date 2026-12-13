use crate::safety::{is_protected_name, is_protected_pid};

#[cfg(windows)]
use std::ffi::c_void;
#[cfg(windows)]
use std::mem::size_of;

/// Applies or removes Windows EcoQoS (Efficiency Mode) on a specific process ID
/// using the official Win32 `SetProcessInformation(ProcessPowerThrottling)` API.
#[cfg(windows)]
pub fn set_eco_qos(pid: u32, exe_name: &str, enable: bool) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, SetPriorityClass, SetProcessInformation, ProcessPowerThrottling,
        BELOW_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
        PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_STATE, PROCESS_SET_INFORMATION,
    };

    if is_protected_pid(pid) || is_protected_name(exe_name) {
        return false;
    }

    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SET_INFORMATION, false, pid) else {
            return false;
        };

        let state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            StateMask: if enable {
                PROCESS_POWER_THROTTLING_EXECUTION_SPEED
            } else {
                0
            },
        };

        let res = SetProcessInformation(
            handle,
            ProcessPowerThrottling,
            &state as *const PROCESS_POWER_THROTTLING_STATE as *const c_void,
            size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        );

        let priority = if enable {
            BELOW_NORMAL_PRIORITY_CLASS
        } else {
            NORMAL_PRIORITY_CLASS
        };
        let _ = SetPriorityClass(handle, priority);

        let _ = CloseHandle(handle);
        res.is_ok()
    }
}

/// Restores EcoQoS state on a PID when stopping a session (we only have the PID).
#[cfg(windows)]
pub fn restore_eco_qos_by_pid(pid: u32) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, SetPriorityClass, SetProcessInformation, ProcessPowerThrottling,
        NORMAL_PRIORITY_CLASS, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
        PROCESS_SET_INFORMATION,
    };

    if is_protected_pid(pid) {
        return false;
    }

    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SET_INFORMATION, false, pid) else {
            return false;
        };

        let state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            StateMask: 0,
        };

        let res = SetProcessInformation(
            handle,
            ProcessPowerThrottling,
            &state as *const PROCESS_POWER_THROTTLING_STATE as *const c_void,
            size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        );

        let _ = SetPriorityClass(handle, NORMAL_PRIORITY_CLASS);
        let _ = CloseHandle(handle);
        res.is_ok()
    }
}

#[cfg(not(windows))]
pub fn set_eco_qos(_pid: u32, _exe_name: &str, _enable: bool) -> bool {
    false
}

#[cfg(not(windows))]
pub fn restore_eco_qos_by_pid(_pid: u32) -> bool {
    false
}
