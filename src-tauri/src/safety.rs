/// Hardcoded red-line whitelist of critical Windows processes and StreamClose itself.
/// Processes in this list are NEVER displayed in the UI and can NEVER be terminated
/// or throttled by the backend under any circumstance.
const PROTECTED_PROCESSES: &[&str] = &[
    // Core Windows kernel & session processes
    "system",
    "system idle process",
    "idle",
    "registry",
    "memory compression",
    "ntoskrnl.exe",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "lsaiso.exe",
    "svchost.exe",
    // Desktop, shell, audio, input & display
    "dwm.exe",
    "explorer.exe",
    "sihost.exe",
    "audiodg.exe",
    "fontdrvhost.exe",
    "ctfmon.exe",
    "taskhostw.exe",
    "runtimebroker.exe",
    "startmenuexperiencehost.exe",
    "shellexperiencehost.exe",
    "applicationframehost.exe",
    "textinputhost.exe",
    "lockapp.exe",
    "logonui.exe",
    "conhost.exe",
    "dllhost.exe",
    "dashost.exe",
    "wmiprvse.exe",
    "spoolsv.exe",
    "wlanext.exe",
    "searchindexer.exe",
    // Windows Defender & Security
    "msmpeng.exe",
    "nissrv.exe",
    "securityhealthservice.exe",
    "securityhealthsystray.exe",
    "sgrmbroker.exe",
    // StreamClose itself
    "streamclose.exe",
    "streamclose",
];

pub fn normalize_exe_name(name: &str) -> String {
    name.trim().to_ascii_lowercase()
}

pub fn is_protected_name(name: &str) -> bool {
    let normalized = normalize_exe_name(name);
    if normalized.is_empty() {
        return true;
    }
    PROTECTED_PROCESSES.contains(&normalized.as_str())
}

pub fn is_protected_pid(pid: u32) -> bool {
    pid == 0 || pid == 4 || pid == std::process::id()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn critical_processes_are_protected() {
        assert!(is_protected_name("System"));
        assert!(is_protected_name("CSRSS.EXE"));
        assert!(is_protected_name("explorer.exe"));
        assert!(is_protected_name("lsass.exe"));
        assert!(is_protected_name("dwm.exe"));
        assert!(is_protected_name("audiodg.exe"));
        assert!(is_protected_name("StreamClose.exe"));
        assert!(!is_protected_name("discord.exe"));
        assert!(!is_protected_name("spotify.exe"));
    }

    #[test]
    fn critical_pids_are_protected() {
        assert!(is_protected_pid(0));
        assert!(is_protected_pid(4));
        assert!(is_protected_pid(std::process::id()));
    }
}
