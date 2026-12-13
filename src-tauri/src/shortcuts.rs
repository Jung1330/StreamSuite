use std::env;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Deserialize;

use crate::models::BrokenShortcutItem;

const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Deserialize)]
struct RawShortcut {
    #[serde(rename = "ShortcutPath")]
    shortcut_path: String,
    #[serde(rename = "TargetPath")]
    target_path: String,
    #[serde(rename = "Location")]
    location: String,
}

pub fn scan_broken_shortcuts() -> Result<Vec<BrokenShortcutItem>, String> {
    let mut roots: Vec<(String, String)> = Vec::new();

    if let Ok(up) = env::var("USERPROFILE") {
        let desktop = PathBuf::from(&up).join("Desktop");
        if desktop.exists() {
            roots.push((desktop.to_string_lossy().to_string(), "Desktop".to_string()));
        }
    }
    let pub_desktop = PathBuf::from(r"C:\Users\Public\Desktop");
    if pub_desktop.exists() {
        roots.push((
            pub_desktop.to_string_lossy().to_string(),
            "Public Desktop".to_string(),
        ));
    }
    if let Ok(appdata) = env::var("APPDATA") {
        let user_sm = PathBuf::from(&appdata).join(r"Microsoft\Windows\Start Menu");
        if user_sm.exists() {
            roots.push((
                user_sm.to_string_lossy().to_string(),
                "Start Menu (User)".to_string(),
            ));
        }
    }
    let pd = env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    let common_sm = PathBuf::from(&pd).join(r"Microsoft\Windows\Start Menu");
    if common_sm.exists() {
        roots.push((
            common_sm.to_string_lossy().to_string(),
            "Start Menu (All Users)".to_string(),
        ));
    }

    if roots.is_empty() {
        return Ok(Vec::new());
    }

    let roots_ps: Vec<String> = roots
        .iter()
        .map(|(p, loc)| {
            format!(
                "@{{ Path='{}'; Loc='{}' }}",
                p.replace('\'', "''"),
                loc.replace('\'', "''")
            )
        })
        .collect();

    let script = format!(
        r#"
$ErrorActionPreference = 'SilentlyContinue'
$wsh = New-Object -ComObject WScript.Shell
$roots = @({roots})
$out = @()
foreach ($r in $roots) {{
    Get-ChildItem -Path $r.Path -Filter '*.lnk' -Recurse -File | ForEach-Object {{
        try {{
            $sc = $wsh.CreateShortcut($_.FullName)
            $t = [string]$sc.TargetPath
            if ($t -and $t -match '^[A-Za-z]:\\') {{
                $out += [PSCustomObject]@{{
                    ShortcutPath = $_.FullName
                    TargetPath   = $t
                    Location     = $r.Loc
                }}
            }}
        }} catch {{}}
    }}
}}
$out | ConvertTo-Json -Depth 2 -Compress
"#,
        roots = roots_ps.join(", ")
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
        .map_err(|e| format!("Failed to scan shortcuts: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() || stdout == "null" {
        return Ok(Vec::new());
    }

    let raw_list: Vec<RawShortcut> = if stdout.starts_with('[') {
        serde_json::from_str(&stdout).map_err(|e| format!("Failed to parse shortcut JSON: {}", e))?
    } else {
        let single: RawShortcut = serde_json::from_str(&stdout)
            .map_err(|e| format!("Failed to parse shortcut JSON: {}", e))?;
        vec![single]
    };

    let mut broken = Vec::new();
    for item in raw_list {
        let target = item.target_path.trim();
        if target.is_empty() {
            continue;
        }
        // Only flag when the target file/folder truly does not exist on disk
        if !Path::new(target).exists() {
            let name = Path::new(&item.shortcut_path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Shortcut")
                .to_string();
            broken.push(BrokenShortcutItem {
                shortcut_path: item.shortcut_path,
                name,
                location: item.location,
                target_path: target.to_string(),
            });
        }
    }

    broken.sort_by(|a, b| {
        a.location
            .cmp(&b.location)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    Ok(broken)
}
