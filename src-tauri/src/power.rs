use crate::models::BatteryStatus;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use std::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Standard Windows "Power Saver" scheme GUID.
pub const POWER_SAVER_GUID: &str = "a1841308-3541-4fab-bc81-f71556f20b4a";

#[cfg(windows)]
pub fn get_battery_status() -> BatteryStatus {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut status = SYSTEM_POWER_STATUS::default();
    let ok = unsafe { GetSystemPowerStatus(&mut status) }.is_ok();

    if !ok {
        return BatteryStatus {
            percent: None,
            is_charging: false,
            on_ac_power: true,
            has_battery: false,
            remaining_seconds: None,
            power_saver_active: false,
        };
    }

    let has_battery = (status.BatteryFlag & 128) == 0 && status.BatteryFlag != 255;
    let is_charging = (status.BatteryFlag & 8) != 0;
    let on_ac_power = status.ACLineStatus == 1;
    let percent = if status.BatteryLifePercent <= 100 && has_battery {
        Some(status.BatteryLifePercent)
    } else {
        None
    };
    let remaining_seconds = if status.BatteryLifeTime != u32::MAX && has_battery && !on_ac_power {
        Some(status.BatteryLifeTime)
    } else {
        None
    };
    let power_saver_active = status.SystemStatusFlag == 1;

    BatteryStatus {
        percent,
        is_charging,
        on_ac_power,
        has_battery,
        remaining_seconds,
        power_saver_active,
    }
}

#[cfg(not(windows))]
pub fn get_battery_status() -> BatteryStatus {
    BatteryStatus {
        percent: Some(100),
        is_charging: false,
        on_ac_power: true,
        has_battery: false,
        remaining_seconds: None,
        power_saver_active: false,
    }
}

#[cfg(windows)]
pub fn get_active_power_scheme() -> Option<String> {
    let output = Command::new("powercfg")
        .args(["/getactivescheme"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    // Extract GUID (36-char format xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)
    for token in stdout.split_whitespace() {
        let trimmed = token.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '-');
        if trimmed.len() == 36 && trimmed.chars().filter(|&c| c == '-').count() == 4 {
            return Some(trimmed.to_ascii_lowercase());
        }
    }
    None
}

#[cfg(not(windows))]
pub fn get_active_power_scheme() -> Option<String> {
    None
}

#[cfg(windows)]
pub fn set_power_scheme(guid: &str) -> Result<(), String> {
    let output = Command::new("powercfg")
        .args(["/setactive", guid])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;

    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            format!("powercfg exited with {}", output.status)
        } else {
            stderr
        })
    }
}

#[cfg(not(windows))]
pub fn set_power_scheme(_guid: &str) -> Result<(), String> {
    Ok(())
}
