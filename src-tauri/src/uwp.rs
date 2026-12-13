use std::os::windows::process::CommandExt;
use std::process::Command;

use serde::Deserialize;

use crate::models::UwpApp;

const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Critical Windows Store / UWP system packages that must NEVER be uninstalled.
const PROTECTED_UWP_PREFIXES: &[&str] = &[
    "microsoft.windowsstore",
    "microsoft.windows.",
    "microsoft.aad.brokerplugin",
    "microsoft.accountscontrol",
    "microsoft.bioenrollment",
    "microsoft.creddialoghost",
    "microsoft.lockapp",
    "microsoft.desktopappinstaller",
    "microsoft.ui.xaml",
    "microsoft.vclibs",
    "microsoft.net.",
    "microsoft.services.store",
    "microsoft.storepurchaseapp",
    "microsoft.windowsterminal",
    "microsoft.microsoftedge",
    "microsoft.ecapp",
    "microsoft.win32webviewhost",
    "microsoft.winget",
    "microsoft.sechealthui",
    "microsoft.xboxidentityprovider",
    "windows.cbspreview",
    "windows.immersivecontrolpanel",
    "windows.printdialog",
    "ncsiuwpapp",
    "microsoftwindows.",
];

#[derive(Debug, Deserialize)]
struct RawAppx {
    #[serde(rename = "Name")]
    name: Option<String>,
    #[serde(rename = "PackageFullName")]
    package_full_name: Option<String>,
    #[serde(rename = "Publisher")]
    publisher: Option<String>,
    #[serde(rename = "Version")]
    version: Option<String>,
    #[serde(rename = "InstallLocation")]
    install_location: Option<String>,
    #[serde(rename = "IsFramework")]
    is_framework: Option<bool>,
    #[serde(rename = "NonRemovable")]
    non_removable: Option<bool>,
    #[serde(rename = "SignatureKind")]
    signature_kind: Option<serde_json::Value>,
}

pub fn is_protected_uwp_name(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    PROTECTED_UWP_PREFIXES
        .iter()
        .any(|prefix| lower.starts_with(prefix))
}

fn friendly_uwp_name(name: &str) -> String {
    name.strip_prefix("Microsoft.")
        .or_else(|| name.strip_prefix("MicrosoftWindows."))
        .unwrap_or(name)
        .replace('.', " ")
}

fn clean_publisher(raw: &str) -> String {
    // Publisher strings look like "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond..."
    for part in raw.split(',') {
        let trimmed = part.trim();
        if let Some(cn) = trimmed.strip_prefix("CN=") {
            return cn.trim().to_string();
        }
    }
    raw.trim().to_string()
}

pub fn list_uwp_apps() -> Result<Vec<UwpApp>, String> {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$pkgs = @(Get-AppxPackage | Where-Object { -not $_.IsFramework } | Select-Object Name, PackageFullName, Publisher, Version, InstallLocation, IsFramework, NonRemovable, SignatureKind)
$pkgs | ConvertTo-Json -Depth 2 -Compress
"#;

    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to run Get-AppxPackage: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Get-AppxPackage failed: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() || stdout == "null" {
        return Ok(Vec::new());
    }

    let raw_list: Vec<RawAppx> = if stdout.starts_with('[') {
        serde_json::from_str(&stdout).map_err(|e| format!("Failed to parse UWP JSON: {}", e))?
    } else {
        let single: RawAppx =
            serde_json::from_str(&stdout).map_err(|e| format!("Failed to parse UWP JSON: {}", e))?;
        vec![single]
    };

    let mut apps: Vec<UwpApp> = raw_list
        .into_iter()
        .filter_map(|raw| {
            let name = raw.name?.trim().to_string();
            let full_name = raw.package_full_name?.trim().to_string();
            if name.is_empty() || full_name.is_empty() {
                return None;
            }

            let is_framework = raw.is_framework.unwrap_or(false);
            let non_removable = raw.non_removable.unwrap_or(false);
            // SignatureKind == 4 or "System" indicates an OS system package
            let is_system_sig = match &raw.signature_kind {
                Some(serde_json::Value::Number(n)) => n.as_u64() == Some(4),
                Some(serde_json::Value::String(s)) => s.eq_ignore_ascii_case("System"),
                _ => false,
            };

            let protected_by_name = is_protected_uwp_name(&name);
            let is_protected = is_framework || non_removable || is_system_sig || protected_by_name;
            let protection_reason = if non_removable {
                "Windows NonRemovable system package".to_string()
            } else if is_system_sig || protected_by_name {
                "Critical Windows system component".to_string()
            } else if is_framework {
                "Shared runtime framework".to_string()
            } else {
                String::new()
            };

            Some(UwpApp {
                display_name: friendly_uwp_name(&name),
                name,
                package_full_name: full_name,
                publisher: clean_publisher(raw.publisher.as_deref().unwrap_or("")),
                version: raw.version.unwrap_or_default(),
                install_location: raw.install_location.unwrap_or_default(),
                is_protected,
                protection_reason,
            })
        })
        .collect();

    apps.sort_by(|a, b| {
        a.is_protected
            .cmp(&b.is_protected)
            .then_with(|| a.display_name.to_ascii_lowercase().cmp(&b.display_name.to_ascii_lowercase()))
    });

    Ok(apps)
}

fn ps_single_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

pub fn uninstall_uwp_app(package_full_name: &str) -> Result<String, String> {
    let trimmed = package_full_name.trim();
    if trimmed.is_empty() {
        return Err("PackageFullName is empty.".to_string());
    }

    // Extract package name prefix before the first '_' for safety guard check
    let pkg_name = trimmed.split('_').next().unwrap_or(trimmed);
    if is_protected_uwp_name(pkg_name) {
        return Err("Blocked by safety guard: critical Windows UWP system package.".to_string());
    }

    let script = format!(
        "Remove-AppxPackage -Package {} -ErrorAction Stop",
        ps_single_quote(trimmed)
    );

    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to invoke Remove-AppxPackage: {}", e))?;

    if output.status.success() {
        Ok(format!("Successfully removed {}", trimmed))
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(if stderr.is_empty() {
            "Remove-AppxPackage failed.".to_string()
        } else {
            stderr
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protects_critical_uwp_packages() {
        assert!(is_protected_uwp_name("Microsoft.WindowsStore"));
        assert!(is_protected_uwp_name("Microsoft.Windows.ShellExperienceHost"));
        assert!(is_protected_uwp_name("Microsoft.DesktopAppInstaller"));
        assert!(is_protected_uwp_name("Microsoft.VCLibs.140.00"));
        assert!(!is_protected_uwp_name("Microsoft.BingNews"));
        assert!(!is_protected_uwp_name("SpotifyAB.SpotifyMusic"));
    }
}
