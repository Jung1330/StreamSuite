use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

use crate::models::UninstallResult;

const CREATE_NO_WINDOW: u32 = 0x08000000;
const ERROR_ELEVATION_REQUIRED: i32 = 740;

/// Splits a Windows command string into `(executable, raw_arguments)`.
/// Handles quoted paths (`"C:\Program Files\App\unins.exe" /SILENT`) as well
/// as unquoted paths containing spaces (`C:\Program Files\App\unins.exe /S`).
fn split_command_line(cmd: &str) -> Option<(String, String)> {
    let trimmed = cmd.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Some(rest) = trimmed.strip_prefix('"') {
        if let Some(end_quote) = rest.find('"') {
            let exe = rest[..end_quote].trim().to_string();
            let args = rest[end_quote + 1..].trim().to_string();
            return Some((exe, args));
        }
    }

    // Try progressively longer prefixes ending in `.exe` or `.msi` or `.bat` or `.cmd`
    let lower = trimmed.to_ascii_lowercase();
    for ext in [".exe", ".msi", ".bat", ".cmd"] {
        if let Some(pos) = lower.find(ext) {
            let end = pos + ext.len();
            let candidate = &trimmed[..end];
            let after = &trimmed[end..];
            if after.is_empty() || after.starts_with(' ') || after.starts_with('\t') {
                if Path::new(candidate).exists()
                    || candidate.eq_ignore_ascii_case("msiexec.exe")
                    || candidate.eq_ignore_ascii_case("rundll32.exe")
                {
                    return Some((candidate.trim().to_string(), after.trim().to_string()));
                }
            }
        }
    }

    // Fallback: split on first whitespace
    match trimmed.find(char::is_whitespace) {
        Some(idx) => Some((
            trimmed[..idx].trim().to_string(),
            trimmed[idx..].trim().to_string(),
        )),
        None => Some((trimmed.to_string(), String::new())),
    }
}

/// If the uninstall command is `MsiExec.exe /I{GUID}`, switch `/I` to `/X`
/// so Windows Installer performs uninstall instead of modify/repair.
fn normalize_msi_uninstall(exe: &str, args: &str) -> (String, String) {
    let exe_lower = exe.to_ascii_lowercase();
    if exe_lower.ends_with("msiexec.exe") || exe_lower == "msiexec" {
        let fixed_args = if args.contains("/I{") {
            args.replacen("/I{", "/X{", 1)
        } else if args.contains("/i{") {
            args.replacen("/i{", "/X{", 1)
        } else if args.contains("/I ") {
            args.replacen("/I ", "/X ", 1)
        } else if args.contains("/i ") {
            args.replacen("/i ", "/X ", 1)
        } else {
            args.to_string()
        };
        return (exe.to_string(), fixed_args);
    }
    (exe.to_string(), args.to_string())
}

fn ps_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

fn run_elevated_and_wait(exe: &str, args: &str) -> Result<Option<i32>, String> {
    let script = if args.is_empty() {
        format!(
            "$p = Start-Process -FilePath {} -Verb RunAs -Wait -PassThru; exit $p.ExitCode",
            ps_single_quote(exe)
        )
    } else {
        format!(
            "$p = Start-Process -FilePath {} -ArgumentList {} -Verb RunAs -Wait -PassThru; exit $p.ExitCode",
            ps_single_quote(exe),
            ps_single_quote(args)
        )
    };

    let status = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Failed to launch elevated uninstaller: {}", e))?;

    Ok(status.code())
}

pub fn run_uninstaller(
    uninstall_string: &str,
    quiet_uninstall_string: Option<&str>,
    use_quiet: bool,
) -> Result<UninstallResult, String> {
    let chosen_raw = if use_quiet {
        quiet_uninstall_string
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(uninstall_string)
    } else if !uninstall_string.trim().is_empty() {
        uninstall_string
    } else {
        quiet_uninstall_string.unwrap_or("")
    };

    let (exe_raw, args_raw) = split_command_line(chosen_raw)
        .ok_or_else(|| "Uninstall command is empty or invalid.".to_string())?;

    let (exe, args) = normalize_msi_uninstall(&exe_raw, &args_raw);
    let command_executed = if args.is_empty() {
        exe.clone()
    } else {
        format!("\"{}\" {}", exe, args)
    };

    let mut command = Command::new(&exe);
    if !args.is_empty() {
        command.raw_arg(&args);
    }

    match command.status() {
        Ok(status) => {
            let code = status.code();
            // 0 = success, 3010 = success (reboot required), 1641 = reboot initiated
            let ok = matches!(code, Some(0) | Some(3010) | Some(1641));
            let msg = match code {
                Some(0) => "Uninstaller completed successfully.".to_string(),
                Some(3010) | Some(1641) => "Uninstaller completed (system restart may be required).".to_string(),
                Some(1602) => "Uninstaller was cancelled by the user.".to_string(),
                Some(c) => format!("Uninstaller exited with code {}.", c),
                None => "Uninstaller process terminated.".to_string(),
            };
            Ok(UninstallResult {
                exit_code: code,
                command_executed,
                success: ok,
                message: msg,
            })
        }
        Err(err) if err.raw_os_error() == Some(ERROR_ELEVATION_REQUIRED) => {
            let code = run_elevated_and_wait(&exe, &args)?;
            let ok = matches!(code, Some(0) | Some(3010) | Some(1641));
            let msg = if ok {
                "Elevated uninstaller completed successfully.".to_string()
            } else {
                format!("Elevated uninstaller exited with code {:?}.", code)
            };
            Ok(UninstallResult {
                exit_code: code,
                command_executed,
                success: ok,
                message: msg,
            })
        }
        Err(err) => Err(format!("Could not start uninstaller ({}): {}", exe, err)),
    }
}
