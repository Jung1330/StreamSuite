use crate::state::{DownloadProgress, EngineStatus, ModelInfo};
use futures_util::StreamExt;
use reqwest::Client;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const FALLBACK_WHISPER_ZIP_URL: &str =
    "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";

pub fn base_data_dir() -> PathBuf {
    if let Some(local) = dirs::data_local_dir() {
        local.join("StreamSub")
    } else {
        PathBuf::from("StreamSubData")
    }
}

pub fn models_dir() -> PathBuf {
    let dir = base_data_dir().join("models");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn bin_dir() -> PathBuf {
    let dir = base_data_dir().join("bin");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn whisper_cli_path() -> PathBuf {
    let dir = bin_dir();
    let cli = dir.join("whisper-cli.exe");
    if cli.exists() {
        return cli;
    }
    let main_exe = dir.join("main.exe");
    if main_exe.exists() {
        return main_exe;
    }
    cli
}

pub fn model_catalog() -> Vec<ModelInfo> {
    let dir = models_dir();
    let defs = [
        (
            "tiny",
            "Whisper Tiny (Multilingual)",
            "ggml-tiny.bin",
            75u32,
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
        ),
        (
            "base",
            "Whisper Base (Multilingual)",
            "ggml-base.bin",
            142u32,
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
        ),
        (
            "small",
            "Whisper Small (Multilingual)",
            "ggml-small.bin",
            466u32,
            "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        ),
    ];

    defs.into_iter()
        .map(|(id, name, filename, size_mb, url)| {
            let path = dir.join(filename);
            let meta = fs::metadata(&path).ok();
            let file_size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let installed = file_size_bytes > 10 * 1024 * 1024; // > 10 MB sanity check
            ModelInfo {
                id: id.to_string(),
                name: name.to_string(),
                filename: filename.to_string(),
                size_mb,
                installed,
                file_size_bytes,
                url: url.to_string(),
            }
        })
        .collect()
}

pub fn get_engine_status() -> EngineStatus {
    let cli = whisper_cli_path();
    EngineStatus {
        engine_installed: cli.exists(),
        engine_path: cli.to_string_lossy().to_string(),
        models_dir: models_dir().to_string_lossy().to_string(),
        models: model_catalog(),
    }
}

pub fn model_path_for_id(model_id: &str) -> Option<PathBuf> {
    let catalog = model_catalog();
    catalog
        .into_iter()
        .find(|m| m.id == model_id)
        .map(|m| models_dir().join(m.filename))
}

pub fn delete_model(model_id: &str) -> Result<(), String> {
    if let Some(path) = model_path_for_id(model_id) {
        if path.exists() {
            fs::remove_file(&path).map_err(|e| format!("Failed to delete model: {e}"))?;
        }
        Ok(())
    } else {
        Err(format!("Unknown model id: {model_id}"))
    }
}

fn emit_progress(
    app: &AppHandle,
    id: &str,
    downloaded: u64,
    total: u64,
    status: &str,
    message: &str,
) {
    let percent = if total > 0 {
        ((downloaded as f64 / total as f64) * 100.0).min(100.0) as f32
    } else {
        0.0
    };
    let _ = app.emit(
        "download-progress",
        DownloadProgress {
            id: id.to_string(),
            downloaded,
            total,
            percent,
            status: status.to_string(),
            message: message.to_string(),
        },
    );
}

async fn resolve_whisper_zip_url(client: &Client) -> String {
    let api_url = "https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10";
    if let Ok(resp) = client
        .get(api_url)
        .header("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
    {
        if let Ok(releases) = resp.json::<Value>().await {
            if let Some(arr) = releases.as_array() {
                for rel in arr {
                    if let Some(assets) = rel.get("assets").and_then(|a| a.as_array()) {
                        for asset in assets {
                            let name = asset
                                .get("name")
                                .and_then(|n| n.as_str())
                                .unwrap_or_default();
                            if name.eq_ignore_ascii_case("whisper-bin-x64.zip") {
                                if let Some(url) = asset
                                    .get("browser_download_url")
                                    .and_then(|u| u.as_str())
                                {
                                    return url.to_string();
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    FALLBACK_WHISPER_ZIP_URL.to_string()
}

pub async fn download_whisper_engine(app: AppHandle, client: Client) -> Result<(), String> {
    let id = "engine";
    emit_progress(&app, id, 0, 0, "downloading", "Resolving whisper.cpp release...");
    let url = resolve_whisper_zip_url(&client).await;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| {
            let msg = format!("Download failed: {e}");
            emit_progress(&app, id, 0, 0, "error", &msg);
            msg
        })?;

    if !resp.status().is_success() {
        let msg = format!("HTTP {} while downloading whisper.cpp", resp.status());
        emit_progress(&app, id, 0, 0, "error", &msg);
        return Err(msg);
    }

    let total = resp.content_length().unwrap_or(0);
    let zip_path = bin_dir().join("whisper-bin-x64.zip.tmp");
    let mut file = File::create(&zip_path).map_err(|e| format!("Cannot create temp zip: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now();
    let mut stream = resp.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let data = chunk.map_err(|e| {
            let msg = format!("Stream error: {e}");
            emit_progress(&app, id, downloaded, total, "error", &msg);
            msg
        })?;
        file.write_all(&data)
            .map_err(|e| format!("Write error: {e}"))?;
        downloaded += data.len() as u64;
        if last_emit.elapsed().as_millis() >= 120 {
            emit_progress(&app, id, downloaded, total, "downloading", "Downloading whisper.cpp...");
            last_emit = std::time::Instant::now();
        }
    }
    drop(file);

    emit_progress(&app, id, downloaded, total, "extracting", "Extracting whisper-cli.exe...");

    let target_dir = bin_dir();
    let zip_file = File::open(&zip_path).map_err(|e| format!("Cannot open zip: {e}"))?;
    let mut archive =
        zip::ZipArchive::new(zip_file).map_err(|e| format!("Invalid zip archive: {e}"))?;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Zip entry error: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let Some(fname) = Path::new(entry.name()).file_name() else {
            continue;
        };
        let fname_str = fname.to_string_lossy().to_lowercase();
        if fname_str.ends_with(".exe") || fname_str.ends_with(".dll") {
            let out_path = target_dir.join(fname);
            let mut out_file =
                File::create(&out_path).map_err(|e| format!("Cannot write {fname_str}: {e}"))?;
            let mut buf = Vec::new();
            entry
                .read_to_end(&mut buf)
                .map_err(|e| format!("Read zip entry failed: {e}"))?;
            out_file
                .write_all(&buf)
                .map_err(|e| format!("Write extracted file failed: {e}"))?;
        }
    }

    let _ = fs::remove_file(&zip_path);

    if !whisper_cli_path().exists() {
        let msg = "whisper-cli.exe not found inside archive".to_string();
        emit_progress(&app, id, downloaded, total, "error", &msg);
        return Err(msg);
    }

    emit_progress(&app, id, total.max(downloaded), total.max(downloaded), "done", "Ready");
    Ok(())
}

pub async fn download_model(
    app: AppHandle,
    client: Client,
    model_id: String,
) -> Result<(), String> {
    let model = model_catalog()
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| format!("Unknown model: {model_id}"))?;

    emit_progress(&app, &model.id, 0, 0, "downloading", "Connecting to HuggingFace...");

    let resp = client.get(&model.url).send().await.map_err(|e| {
        let msg = format!("Download failed: {e}");
        emit_progress(&app, &model.id, 0, 0, "error", &msg);
        msg
    })?;

    if !resp.status().is_success() {
        let msg = format!("HTTP {} while downloading model", resp.status());
        emit_progress(&app, &model.id, 0, 0, "error", &msg);
        return Err(msg);
    }

    let total = resp.content_length().unwrap_or(0);
    let final_path = models_dir().join(&model.filename);
    let tmp_path = models_dir().join(format!("{}.part", model.filename));
    let mut file = File::create(&tmp_path).map_err(|e| format!("Cannot create temp file: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = std::time::Instant::now();
    let mut stream = resp.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let data = chunk.map_err(|e| {
            let msg = format!("Stream error: {e}");
            emit_progress(&app, &model.id, downloaded, total, "error", &msg);
            msg
        })?;
        file.write_all(&data)
            .map_err(|e| format!("Write error: {e}"))?;
        downloaded += data.len() as u64;
        if last_emit.elapsed().as_millis() >= 150 {
            emit_progress(
                &app,
                &model.id,
                downloaded,
                total,
                "downloading",
                &format!("Downloading {}...", model.filename),
            );
            last_emit = std::time::Instant::now();
        }
    }
    drop(file);

    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&tmp_path, &final_path).map_err(|e| format!("Cannot finalize model file: {e}"))?;

    emit_progress(
        &app,
        &model.id,
        total.max(downloaded),
        total.max(downloaded),
        "done",
        "Installed",
    );
    Ok(())
}

/// Writes 16 kHz mono f32 samples (-1.0..1.0) to a 16-bit PCM WAV file.
pub fn write_wav_16k_mono(path: &Path, samples: &[f32]) -> Result<(), String> {
    let mut file = File::create(path).map_err(|e| format!("WAV create error: {e}"))?;
    let sample_rate: u32 = 16_000;
    let channels: u16 = 1;
    let bits_per_sample: u16 = 16;
    let byte_rate: u32 = sample_rate * channels as u32 * (bits_per_sample as u32 / 8);
    let block_align: u16 = channels * (bits_per_sample / 8);
    let data_size: u32 = (samples.len() * 2) as u32;
    let chunk_size: u32 = 36 + data_size;

    let mut header = Vec::with_capacity(44);
    header.extend_from_slice(b"RIFF");
    header.extend_from_slice(&chunk_size.to_le_bytes());
    header.extend_from_slice(b"WAVE");
    header.extend_from_slice(b"fmt ");
    header.extend_from_slice(&16u32.to_le_bytes()); // Subchunk1Size
    header.extend_from_slice(&1u16.to_le_bytes()); // PCM
    header.extend_from_slice(&channels.to_le_bytes());
    header.extend_from_slice(&sample_rate.to_le_bytes());
    header.extend_from_slice(&byte_rate.to_le_bytes());
    header.extend_from_slice(&block_align.to_le_bytes());
    header.extend_from_slice(&bits_per_sample.to_le_bytes());
    header.extend_from_slice(b"data");
    header.extend_from_slice(&data_size.to_le_bytes());

    file.write_all(&header)
        .map_err(|e| format!("WAV header write error: {e}"))?;

    let mut pcm = Vec::with_capacity(samples.len() * 2);
    for &s in samples {
        let clamped = s.clamp(-1.0, 1.0);
        let v = (clamped * 32767.0) as i16;
        pcm.extend_from_slice(&v.to_le_bytes());
    }
    file.write_all(&pcm)
        .map_err(|e| format!("WAV data write error: {e}"))?;

    Ok(())
}

/// Runs whisper-cli.exe on a 16kHz mono float buffer and returns cleaned transcript text.
pub fn transcribe_samples(
    samples: &[f32],
    model_id: &str,
    source_lang: &str,
) -> Result<String, String> {
    let cli = whisper_cli_path();
    if !cli.exists() {
        return Err("whisper-cli.exe is not installed".to_string());
    }
    let model_path = model_path_for_id(model_id)
        .filter(|p| p.exists())
        .ok_or_else(|| format!("Whisper model '{model_id}' is not installed"))?;

    let tmp_wav = std::env::temp_dir().join(format!("streamsub_{}.wav", uuid::Uuid::new_v4()));
    write_wav_16k_mono(&tmp_wav, samples)?;

    let lang = if source_lang.is_empty() {
        "auto"
    } else {
        source_lang
    };

    let threads = std::thread::available_parallelism()
        .map(|n| n.get().clamp(2, 8))
        .unwrap_or(4);

    let mut cmd = Command::new(&cli);
    cmd.current_dir(bin_dir())
        .arg("-m")
        .arg(&model_path)
        .arg("-f")
        .arg(&tmp_wav)
        .arg("-l")
        .arg(lang)
        .arg("-t")
        .arg(threads.to_string())
        .arg("-nt")
        .arg("--no-prints");

    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd.output();
    let _ = fs::remove_file(&tmp_wav);

    let output = output.map_err(|e| format!("Failed to execute whisper-cli: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("whisper-cli error: {}", stderr.trim()));
    }

    let raw = String::from_utf8_lossy(&output.stdout);
    let cleaned = clean_whisper_output(&raw);
    Ok(cleaned)
}

fn clean_whisper_output(raw: &str) -> String {
    let joined = raw
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .filter(|l| {
            let lower = l.to_lowercase();
            // Filter obvious non-speech / hallucination tags
            !(lower == "[blank_audio]"
                || lower == "(blank audio)"
                || lower == "[silence]"
                || lower == "(silence)"
                || lower == "[music]"
                || lower == "(music)"
                || lower == "[applause]"
                || lower == "(applause)"
                || lower == "[inaudible]"
                || lower == "(inaudible)"
                || lower == "♪"
                || lower == "...")
        })
        .collect::<Vec<_>>()
        .join(" ");

    let trimmed = joined.trim();
    // Ignore pure bracketed markers like [Speaking foreign language]
    if (trimmed.starts_with('[') && trimmed.ends_with(']'))
        || (trimmed.starts_with('(') && trimmed.ends_with(')'))
    {
        return String::new();
    }
    trimmed.to_string()
}
