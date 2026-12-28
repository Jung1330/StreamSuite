use std::path::{Path, PathBuf};
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio_util::sync::CancellationToken;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn is_magnet_url(raw: &str) -> bool {
    raw.trim().to_ascii_lowercase().starts_with("magnet:?")
}

pub fn is_local_torrent_path(raw: &str) -> bool {
    let trimmed = raw.trim().trim_matches('"');
    let lower = trimmed.to_ascii_lowercase();
    if !lower.ends_with(".torrent") {
        return false;
    }
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return false;
    }
    Path::new(trimmed).exists() || lower.starts_with("file:///")
}

pub fn is_torrent_source(raw: &str) -> bool {
    let trimmed = raw.trim().trim_matches('"');
    if is_magnet_url(trimmed) || is_local_torrent_path(trimmed) {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        let path_part = lower.split('?').next().unwrap_or(&lower).split('#').next().unwrap_or(&lower);
        return path_part.ends_with(".torrent");
    }
    false
}

/// Extracts a human-readable display name from a magnet URI or .torrent URL/path.
pub fn extract_torrent_display_name(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('"');
    if is_magnet_url(trimmed) {
        if let Ok(parsed) = url::Url::parse(trimmed) {
            for (k, v) in parsed.query_pairs() {
                if k == "dn" && !v.trim().is_empty() {
                    return v.trim().to_string();
                }
            }
            for (k, v) in parsed.query_pairs() {
                if k == "xt" {
                    if let Some(hash) = v.rsplit(':').next() {
                        let short: String = hash.chars().take(12).collect();
                        if !short.is_empty() {
                            return format!("torrent-{}", short);
                        }
                    }
                }
            }
        }
        return "magnet-download".to_string();
    }

    let clean = trimmed
        .strip_prefix("file:///")
        .unwrap_or(trimmed)
        .split('?')
        .next()
        .unwrap_or(trimmed)
        .split('#')
        .next()
        .unwrap_or(trimmed);

    let fname = clean
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("torrent-download");
    let stripped = fname
        .strip_suffix(".torrent")
        .or_else(|| fname.strip_suffix(".TORRENT"))
        .unwrap_or(fname);
    if stripped.is_empty() {
        "torrent-download".to_string()
    } else {
        stripped.to_string()
    }
}

fn bin_dir() -> PathBuf {
    let dir = dirs::config_dir()
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_default())
        .join("StreamDownloader")
        .join("bin");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub async fn ensure_aria2c() -> Result<PathBuf, String> {
    let bin_name = if cfg!(target_os = "windows") {
        "aria2c.exe"
    } else {
        "aria2c"
    };

    // 1) Check %APPDATA%\StreamDownloader\bin\aria2c.exe
    let local_bin = bin_dir().join(bin_name);
    if local_bin.exists() {
        return Ok(local_bin);
    }

    // 2) Check next to current executable
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let sibling = parent.join(bin_name);
            if sibling.exists() {
                return Ok(sibling);
            }
        }
    }

    // 3) Check PATH
    let mut check_cmd = Command::new(if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    });
    check_cmd.arg("aria2c");
    #[cfg(target_os = "windows")]
    check_cmd.creation_flags(CREATE_NO_WINDOW);
    if let Ok(out) = check_cmd.output().await {
        if out.status.success() {
            if let Ok(s) = String::from_utf8(out.stdout) {
                if let Some(first) = s.lines().next().map(|l| l.trim()).filter(|l| !l.is_empty()) {
                    return Ok(PathBuf::from(first));
                }
            }
        }
    }

    // 4) Auto-download official portable aria2c.exe on Windows
    #[cfg(target_os = "windows")]
    {
        let zip_url = "https://github.com/aria2/aria2/releases/download/release-1.37.0/aria2-1.37.0-win-64bit-build1.zip";
        tracing::info!("Downloading portable aria2c.exe into {:?}...", bin_dir());

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(180))
            .build()
            .map_err(|e| e.to_string())?;

        let resp = client
            .get(zip_url)
            .send()
            .await
            .map_err(|e| format!("Failed to download aria2c: {}", e))?;

        if !resp.status().is_success() {
            return Err(format!("Failed to download aria2c: HTTP {}", resp.status()));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read aria2c zip: {}", e))?;

        let tmp_zip = bin_dir().join("aria2-tmp.zip");
        let tmp_extract = bin_dir().join("aria2-extract");
        tokio::fs::write(&tmp_zip, &bytes)
            .await
            .map_err(|e| format!("Failed to write aria2c zip: {}", e))?;

        let _ = std::fs::remove_dir_all(&tmp_extract);
        let mut expand = Command::new("powershell");
        expand
            .args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                    tmp_zip.to_string_lossy(),
                    tmp_extract.to_string_lossy()
                ),
            ])
            .creation_flags(CREATE_NO_WINDOW);
        let status = expand
            .status()
            .await
            .map_err(|e| format!("Failed to extract aria2c: {}", e))?;
        if !status.success() {
            let _ = std::fs::remove_file(&tmp_zip);
            return Err("Failed to extract aria2c archive".to_string());
        }

        // Find aria2c.exe inside extracted directory
        let mut found = None;
        if let Ok(entries) = std::fs::read_dir(&tmp_extract) {
            for ent in entries.flatten() {
                let p = ent.path();
                if p.is_file() && p.file_name().and_then(|n| n.to_str()) == Some("aria2c.exe") {
                    found = Some(p);
                    break;
                }
                if p.is_dir() {
                    let cand = p.join("aria2c.exe");
                    if cand.exists() {
                        found = Some(cand);
                        break;
                    }
                }
            }
        }

        let Some(extracted_exe) = found else {
            let _ = std::fs::remove_file(&tmp_zip);
            let _ = std::fs::remove_dir_all(&tmp_extract);
            return Err("aria2c.exe not found inside downloaded archive".to_string());
        };

        tokio::fs::copy(&extracted_exe, &local_bin)
            .await
            .map_err(|e| format!("Failed to install aria2c.exe: {}", e))?;

        let _ = std::fs::remove_file(&tmp_zip);
        let _ = std::fs::remove_dir_all(&tmp_extract);
        return Ok(local_bin);
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("aria2c not found in PATH. Please install aria2.".to_string())
    }
}

fn parse_size_token(tok: &str) -> u64 {
    let s = tok.trim();
    if s.is_empty() {
        return 0;
    }
    let idx = s
        .find(|c: char| !c.is_ascii_digit() && c != '.')
        .unwrap_or(s.len());
    let num: f64 = s[..idx].parse().unwrap_or(0.0);
    let unit = s[idx..].trim().to_ascii_lowercase();
    let mult: f64 = match unit.as_str() {
        "b" | "" => 1.0,
        "k" | "kb" | "kib" => 1024.0,
        "m" | "mb" | "mib" => 1024.0 * 1024.0,
        "g" | "gb" | "gib" => 1024.0 * 1024.0 * 1024.0,
        "t" | "tb" | "tib" => 1024.0 * 1024.0 * 1024.0 * 1024.0,
        _ => 1.0,
    };
    (num * mult) as u64
}

fn parse_eta_token(tok: &str) -> Option<u64> {
    let mut s = tok.trim();
    if s.is_empty() {
        return None;
    }
    let mut total: u64 = 0;
    let mut matched = false;
    while !s.is_empty() {
        let num_end = s
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(s.len());
        if num_end == 0 {
            break;
        }
        let val: u64 = s[..num_end].parse().ok()?;
        let rest = &s[num_end..];
        let unit_end = rest
            .find(|c: char| c.is_ascii_digit())
            .unwrap_or(rest.len());
        let unit = &rest[..unit_end];
        match unit {
            "d" => total += val * 86400,
            "h" => total += val * 3600,
            "m" => total += val * 60,
            "s" => total += val,
            _ => {}
        }
        matched = true;
        s = &rest[unit_end..];
    }
    if matched {
        Some(total)
    } else {
        None
    }
}

/// Parses an aria2c progress line such as:
/// `[#a1b2c3 12MiB/100MiB(12%) CN:15 SD:8 DL:2.4MiB ETA:36s]`
fn parse_aria2_progress_line(line: &str) -> Option<(u64, u64, u64, Option<u64>)> {
    let start = line.find("[#")?;
    let end = line[start..].find(']')? + start;
    let inner = &line[start + 2..end];
    let mut downloaded = 0u64;
    let mut total = 0u64;
    let mut speed = 0u64;
    let mut eta = None;

    for part in inner.split_whitespace() {
        if part.contains('/') && part.contains('(') {
            let before_paren = part.split('(').next().unwrap_or("");
            let mut halves = before_paren.split('/');
            if let (Some(dl_s), Some(tot_s)) = (halves.next(), halves.next()) {
                downloaded = parse_size_token(dl_s);
                total = parse_size_token(tot_s);
            }
        } else if let Some(dl_rate) = part.strip_prefix("DL:") {
            speed = parse_size_token(dl_rate);
        } else if let Some(eta_s) = part.strip_prefix("ETA:") {
            eta = parse_eta_token(eta_s);
        }
    }

    if total > 0 || downloaded > 0 || speed > 0 {
        Some((downloaded, total, speed, eta))
    } else {
        None
    }
}

pub async fn run_torrent_download<F>(
    source: &str,
    save_dir: &Path,
    speed_limit_bps: u64,
    proxy_url: &str,
    cancel: CancellationToken,
    mut on_progress: F,
) -> Result<Option<String>, String>
where
    F: FnMut(u64, u64, u64, Option<u64>) + Send + 'static,
{
    let aria2c = ensure_aria2c().await?;
    let _ = std::fs::create_dir_all(save_dir);

    let clean_source = source
        .trim()
        .trim_matches('"')
        .strip_prefix("file:///")
        .unwrap_or(source.trim().trim_matches('"'));

    let mut cmd = Command::new(&aria2c);
    cmd.arg(format!("--dir={}", save_dir.to_string_lossy()))
        .arg("--seed-time=0")
        .arg("--enable-dht=true")
        .arg("--enable-peer-exchange=true")
        .arg("--bt-enable-lpd=true")
        .arg("--follow-torrent=true")
        .arg("--continue=true")
        .arg("--file-allocation=trunc")
        .arg("--summary-interval=1")
        .arg("--console-log-level=notice")
        .arg("--bt-max-peers=80")
        .arg("--max-connection-per-server=16")
        .arg("--allow-overwrite=true");

    if speed_limit_bps > 0 {
        cmd.arg(format!("--max-download-limit={}", speed_limit_bps));
    }
    if !proxy_url.trim().is_empty() {
        cmd.arg(format!("--all-proxy={}", proxy_url.trim()));
    }

    cmd.arg(clean_source)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start aria2c: {}", e))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture aria2c stdout".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Failed to capture aria2c stderr".to_string())?;

    let mut out_lines = BufReader::new(stdout).lines();
    let mut err_lines = BufReader::new(stderr).lines();
    let mut last_error = String::new();
    let mut completed_path: Option<String> = None;

    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                return Ok(completed_path);
            }
            line = out_lines.next_line() => {
                match line {
                    Ok(Some(l)) => {
                        if let Some((dl, tot, spd, eta)) = parse_aria2_progress_line(&l) {
                            on_progress(dl, tot, spd, eta);
                        }
                        if let Some(pos) = l.find("Download complete: ") {
                            let p = l[pos + "Download complete: ".len()..].trim();
                            if !p.is_empty() {
                                completed_path = Some(p.to_string());
                            }
                        }
                    }
                    Ok(None) => break,
                    Err(_) => break,
                }
            }
            eline = err_lines.next_line() => {
                if let Ok(Some(l)) = eline {
                    let t = l.trim();
                    if !t.is_empty() {
                        last_error = t.to_string();
                    }
                }
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Failed to wait for aria2c: {}", e))?;

    if cancel.is_cancelled() {
        return Ok(completed_path);
    }

    if status.success() {
        Ok(completed_path)
    } else if !last_error.is_empty() {
        Err(format!("Torrent/Magnet error: {}", last_error))
    } else {
        Err(format!("aria2c exited with status {}", status))
    }
}
