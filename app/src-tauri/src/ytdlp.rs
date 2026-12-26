use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaFormatOption {
    pub format_id: String,
    pub label: String,
    pub resolution: String,
    pub ext: String,
    pub filesize: u64,
    pub is_audio_only: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaInfoResult {
    pub title: String,
    pub url: String,
    pub formats: Vec<MediaFormatOption>,
}

pub fn is_video_page_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("youtube.com/watch")
        || lower.contains("youtube.com/shorts/")
        || lower.contains("youtu.be/")
        || lower.contains("vimeo.com/")
        || lower.contains("dailymotion.com/video/")
        || lower.contains("twitch.tv/videos/")
        || lower.contains("twitter.com/") && lower.contains("/status/")
        || lower.contains("x.com/") && lower.contains("/status/")
        || lower.contains("tiktok.com/") && lower.contains("/video/")
        || lower.contains("instagram.com/reel/")
}

fn bin_dir() -> PathBuf {
    let dir = dirs::config_dir()
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_default())
        .join("StreamDownloader")
        .join("bin");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub async fn ensure_ytdlp() -> Result<PathBuf, String> {
    // 1) Check %APPDATA%\StreamDownloader\bin\yt-dlp.exe
    let local_bin = bin_dir().join(if cfg!(target_os = "windows") {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    });
    if local_bin.exists() {
        return Ok(local_bin);
    }

    // 2) Check next to current executable
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let sibling = parent.join("yt-dlp.exe");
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
    check_cmd.arg("yt-dlp");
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

    // 4) Auto-download official yt-dlp.exe into %APPDATA%\StreamDownloader\bin\
    let download_url = if cfg!(target_os = "windows") {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    } else {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
    };

    tracing::info!("Downloading yt-dlp binary to {:?}...", local_bin);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(download_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download yt-dlp: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Failed to download yt-dlp: HTTP {}", resp.status()));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read yt-dlp bytes: {}", e))?;

    let tmp = local_bin.with_extension("tmp");
    tokio::fs::write(&tmp, &bytes)
        .await
        .map_err(|e| format!("Failed to save yt-dlp: {}", e))?;
    tokio::fs::rename(&tmp, &local_bin)
        .await
        .map_err(|e| format!("Failed to finalize yt-dlp: {}", e))?;

    Ok(local_bin)
}

pub async fn ensure_ffmpeg() -> Result<Option<PathBuf>, String> {
    let dir = bin_dir();
    let local_bin = dir.join(if cfg!(target_os = "windows") {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    });
    if local_bin.exists() {
        return Ok(Some(dir));
    }

    // Check next to current executable
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            if parent.join("ffmpeg.exe").exists() {
                return Ok(Some(parent.to_path_buf()));
            }
        }
    }

    // Check PATH
    let mut check_cmd = Command::new(if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    });
    check_cmd.arg("ffmpeg");
    #[cfg(target_os = "windows")]
    check_cmd.creation_flags(CREATE_NO_WINDOW);
    if let Ok(out) = check_cmd.output().await {
        if out.status.success() {
            return Ok(None); // Already on PATH
        }
    }

    // Auto-download portable ffmpeg.exe on Windows (from BtbN/FFmpeg-Builds essentials)
    #[cfg(target_os = "windows")]
    {
        tracing::info!("ffmpeg not found on PATH, downloading portable ffmpeg.exe...");
        let zip_url = "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip";
        let zip_path = dir.join("ffmpeg-essentials.zip");
        let extract_dir = dir.join("ffmpeg-tmp");

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(300))
            .build()
            .map_err(|e| e.to_string())?;

        let resp = client
            .get(zip_url)
            .send()
            .await
            .map_err(|e| format!("Failed to download ffmpeg: {}", e))?;

        if !resp.status().is_success() {
            return Err(format!("Failed to download ffmpeg: HTTP {}", resp.status()));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read ffmpeg archive: {}", e))?;

        tokio::fs::write(&zip_path, &bytes)
            .await
            .map_err(|e| format!("Failed to write ffmpeg zip: {}", e))?;

        let _ = std::fs::remove_dir_all(&extract_dir);
        let _ = std::fs::create_dir_all(&extract_dir);

        // Extract using Windows built-in tar.exe (supports .zip natively on Win 10/11)
        let mut tar_cmd = Command::new("tar");
        tar_cmd
            .args([
                "-xf",
                &zip_path.to_string_lossy(),
                "-C",
                &extract_dir.to_string_lossy(),
            ])
            .creation_flags(CREATE_NO_WINDOW);

        let status = tar_cmd
            .status()
            .await
            .map_err(|e| format!("Failed to extract ffmpeg: {}", e))?;

        if status.success() {
            // Find ffmpeg.exe and ffprobe.exe inside extracted subfolder
            if let Ok(entries) = std::fs::read_dir(&extract_dir) {
                for entry in entries.flatten() {
                    let bin_sub = entry.path().join("bin");
                    let ff = bin_sub.join("ffmpeg.exe");
                    if ff.exists() {
                        let _ = std::fs::copy(&ff, &local_bin);
                        let fp = bin_sub.join("ffprobe.exe");
                        if fp.exists() {
                            let _ = std::fs::copy(&fp, dir.join("ffprobe.exe"));
                        }
                        break;
                    }
                }
            }
        }

        let _ = std::fs::remove_file(&zip_path);
        let _ = std::fs::remove_dir_all(&extract_dir);

        if local_bin.exists() {
            return Ok(Some(dir));
        }
    }

    Ok(None)
}

pub async fn fetch_media_info(url: &str) -> Result<MediaInfoResult, String> {
    let ytdlp = ensure_ytdlp().await?;

    let mut cmd = Command::new(&ytdlp);
    cmd.args(["-J", "--no-playlist", "--no-warnings", url])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to run yt-dlp: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("yt-dlp error: {}", stderr.trim()));
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Failed to parse yt-dlp JSON: {}", e))?;

    let title = json
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("video")
        .to_string();

    // Group best video format per height (2160, 1440, 1080, 720, 480, 360, 240)
    let mut by_height: BTreeMap<u64, (String, u64, u64)> = BTreeMap::new();
    let mut best_audio_size: u64 = 0;

    if let Some(formats) = json.get("formats").and_then(|f| f.as_array()) {
        for f in formats {
            let vcodec = f.get("vcodec").and_then(|v| v.as_str()).unwrap_or("none");
            let acodec = f.get("acodec").and_then(|v| v.as_str()).unwrap_or("none");
            let ext = f.get("ext").and_then(|v| v.as_str()).unwrap_or("");
            let filesize = f
                .get("filesize")
                .or_else(|| f.get("filesize_approx"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);

            if vcodec == "none" && acodec != "none" {
                if filesize > best_audio_size {
                    best_audio_size = filesize;
                }
                continue;
            }

            if vcodec == "none" {
                continue;
            }

            let height = f.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
            if height < 144 {
                continue;
            }
            let fps = f.get("fps").and_then(|v| v.as_f64()).unwrap_or(30.0) as u64;
            let fid = match f.get("format_id").and_then(|v| v.as_str()) {
                Some(s) => s.to_string(),
                None => continue,
            };

            // Prefer mp4 / higher fps / larger filesize for each height
            let score = (if ext == "mp4" { 10_000_000_000u64 } else { 0 })
                + (fps * 1_000_000)
                + filesize;

            let replace = match by_height.get(&height) {
                None => true,
                Some((_, prev_score, _)) => score > *prev_score,
            };
            if replace {
                by_height.insert(height, (fid, score, filesize));
            }
        }
    }

    let mut options: Vec<MediaFormatOption> = Vec::new();
    for (&height, (fid, _, v_size)) in by_height.iter().rev() {
        let tag = match height {
            h if h >= 2160 => "4K",
            h if h >= 1440 => "2K",
            h if h >= 1080 => "Full HD",
            h if h >= 720 => "HD",
            _ => "",
        };
        let label = if tag.is_empty() {
            format!("{}p MP4", height)
        } else {
            format!("{}p {} MP4", height, tag)
        };
        let est_total = if *v_size > 0 {
            v_size + best_audio_size
        } else {
            0
        };
        options.push(MediaFormatOption {
            format_id: format!("{}+bestaudio[ext=m4a]/{}+bestaudio/best[height<={}]", fid, fid, height),
            label,
            resolution: format!("{}p", height),
            ext: "mp4".to_string(),
            filesize: est_total,
            is_audio_only: false,
        });
    }

    // Fallback best option if no discrete heights were parsed
    if options.is_empty() {
        options.push(MediaFormatOption {
            format_id: "bestvideo+bestaudio/best".to_string(),
            label: "En İyi Kalite MP4".to_string(),
            resolution: "Best".to_string(),
            ext: "mp4".to_string(),
            filesize: 0,
            is_audio_only: false,
        });
    }

    // Always offer Audio-only MP3 option
    options.push(MediaFormatOption {
        format_id: "bestaudio/best".to_string(),
        label: "Sadece Ses (MP3)".to_string(),
        resolution: "Audio".to_string(),
        ext: "mp3".to_string(),
        filesize: best_audio_size,
        is_audio_only: true,
    });

    Ok(MediaInfoResult {
        title,
        url: url.to_string(),
        formats: options,
    })
}

/// Runs yt-dlp with ffmpeg muxing and streams progress callbacks:
/// `(downloaded_bytes, total_bytes, speed_bps, eta_secs)`
pub async fn run_ytdlp_download<F>(
    url: &str,
    format_id: &str,
    is_audio_only: bool,
    output_path: &PathBuf,
    cancel: tokio_util::sync::CancellationToken,
    mut on_progress: F,
) -> Result<(), String>
where
    F: FnMut(u64, u64, u64, Option<u64>) + Send,
{
    let ytdlp = ensure_ytdlp().await?;
    let ffmpeg_dir = ensure_ffmpeg().await.ok().flatten();

    let mut cmd = Command::new(&ytdlp);
    cmd.args([
        "--no-playlist",
        "--continue",
        "--newline",
        "--progress-template",
        "download:SDPROG %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s %(progress.eta)s",
        "-f",
        format_id,
    ]);

    if let Some(ref ff_dir) = ffmpeg_dir {
        cmd.args(["--ffmpeg-location", &ff_dir.to_string_lossy()]);
    }

    if is_audio_only {
        cmd.args(["-x", "--audio-format", "mp3", "--audio-quality", "0"]);
    } else {
        cmd.args(["--merge-output-format", "mp4"]);
    }

    cmd.args(["-o", &output_path.to_string_lossy(), url])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start yt-dlp: {}", e))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture yt-dlp stdout".to_string())?;
    let mut reader = BufReader::new(stdout).lines();

    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                let _ = child.kill().await;
                return Ok(());
            }
            line_res = reader.next_line() => {
                match line_res {
                    Ok(Some(line)) => {
                        if let Some(rest) = line.strip_prefix("SDPROG ") {
                            let parts: Vec<&str> = rest.split_whitespace().collect();
                            if parts.len() >= 5 {
                                let dl = parts[0].parse::<f64>().unwrap_or(0.0) as u64;
                                let tot1 = parts[1].parse::<f64>().unwrap_or(0.0) as u64;
                                let tot2 = parts[2].parse::<f64>().unwrap_or(0.0) as u64;
                                let total = if tot1 > 0 { tot1 } else { tot2 };
                                let speed = parts[3].parse::<f64>().unwrap_or(0.0) as u64;
                                let eta = parts[4].parse::<f64>().ok().map(|v| v.max(0.0) as u64);
                                on_progress(dl, total, speed, eta);
                            }
                        }
                    }
                    Ok(None) => break,
                    Err(_) => break,
                }
            }
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("yt-dlp wait error: {}", e))?;

    if !status.success() && !cancel.is_cancelled() {
        return Err(format!("yt-dlp exited with status {}", status));
    }

    Ok(())
}
