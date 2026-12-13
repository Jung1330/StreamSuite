use crate::catalog::{AppCatalogEntry, CachedReleaseInfo};
use futures_util::StreamExt;
use qrcode::render::svg;
use qrcode::QrCode;
use serde::{Deserialize, Serialize};
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    body: Option<String>,
    html_url: String,
    assets: Vec<GhAsset>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub id: String,
    pub percent: u8,
    pub downloaded: u64,
    pub total: u64,
}

pub fn pick_best_asset(entry: &AppCatalogEntry, assets: &[GhAsset]) -> Option<(String, String, u64)> {
    if entry.category == "android" {
        if let Some(a) = assets.iter().find(|a| a.name.to_lowercase().ends_with(".apk")) {
            return Some((a.name.clone(), a.browser_download_url.clone(), a.size));
        }
    } else if entry.category == "pc" {
        // Prefer direct .exe matching app name, then any .exe (excluding service-only), then .zip
        if let Some(a) = assets.iter().find(|a| {
            let n = a.name.to_lowercase();
            n.ends_with(".exe") && !n.contains("service") && !n.contains("setup")
        }) {
            return Some((a.name.clone(), a.browser_download_url.clone(), a.size));
        }
        if let Some(a) = assets.iter().find(|a| a.name.to_lowercase().ends_with(".zip")) {
            return Some((a.name.clone(), a.browser_download_url.clone(), a.size));
        }
        if let Some(a) = assets.iter().find(|a| a.name.to_lowercase().ends_with(".exe")) {
            return Some((a.name.clone(), a.browser_download_url.clone(), a.size));
        }
    }
    None
}

pub async fn fetch_latest_release(
    client: &reqwest::Client,
    entry: &AppCatalogEntry,
) -> Option<CachedReleaseInfo> {
    let url = format!("https://api.github.com/repos/{}/releases/latest", entry.repo);
    let resp = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", "StreamSuite/1.0")
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let rel = resp.json::<GhRelease>().await.ok()?;
    let picked = pick_best_asset(entry, &rel.assets);
    let (asset_name, asset_url, asset_size) = match picked {
        Some((n, u, s)) => (Some(n), Some(u), Some(s)),
        None => (None, None, None),
    };

    Some(CachedReleaseInfo {
        latest_version: rel.tag_name,
        release_notes: rel.body.unwrap_or_default(),
        asset_url,
        asset_name,
        asset_size,
        html_url: rel.html_url,
    })
}

pub async fn download_and_install_asset(
    app: &AppHandle,
    client: &reqwest::Client,
    suite_dir: &Path,
    entry: &AppCatalogEntry,
    rel: &CachedReleaseInfo,
) -> Result<PathBuf, String> {
    let url = rel
        .asset_url
        .as_ref()
        .ok_or_else(|| "Bu sürümde indirilebilir dosya bulunamadı.".to_string())?;
    let asset_name = rel
        .asset_name
        .clone()
        .unwrap_or_else(|| entry.default_filename.clone());

    let resp = client
        .get(url)
        .header("User-Agent", "StreamSuite/1.0")
        .send()
        .await
        .map_err(|e| format!("İndirme başlatılamadı: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub HTTP hatası: {}", resp.status()));
    }

    let total = resp.content_length().or(rel.asset_size).unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut buffer: Vec<u8> = Vec::with_capacity(total.min(32 * 1024 * 1024) as usize);
    let mut stream = resp.bytes_stream();
    let mut last_pct: u8 = 255;

    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|e| format!("İndirme kesildi: {e}"))?;
        downloaded += bytes.len() as u64;
        buffer.extend_from_slice(&bytes);

        let pct = if total > 0 {
            ((downloaded.saturating_mul(100)) / total).min(99) as u8
        } else {
            50
        };
        if pct != last_pct {
            last_pct = pct;
            let _ = app.emit(
                "download-progress",
                DownloadProgressEvent {
                    id: entry.id.clone(),
                    percent: pct,
                    downloaded,
                    total,
                },
            );
        }
    }

    let final_path = if asset_name.to_lowercase().ends_with(".zip") {
        extract_zip_into_suite(suite_dir, &buffer, entry)?
    } else {
        let target_name = if entry.default_filename.is_empty() {
            asset_name
        } else {
            entry.default_filename.clone()
        };
        let target_path = suite_dir.join(&target_name);
        let tmp_path = suite_dir.join(format!("{target_name}.tmp"));
        std::fs::write(&tmp_path, &buffer).map_err(|e| format!("Dosya yazılamadı: {e}"))?;
        if target_path.exists() {
            let _ = std::fs::remove_file(&target_path);
        }
        std::fs::rename(&tmp_path, &target_path).map_err(|e| format!("Dosya taşınamadı: {e}"))?;
        target_path
    };

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            id: entry.id.clone(),
            percent: 100,
            downloaded,
            total: total.max(downloaded),
        },
    );

    Ok(final_path)
}

fn extract_zip_into_suite(
    suite_dir: &Path,
    zip_bytes: &[u8],
    entry: &AppCatalogEntry,
) -> Result<PathBuf, String> {
    let reader = Cursor::new(zip_bytes);
    let mut archive = zip::ZipArchive::new(reader).map_err(|e| format!("ZIP açılamadı: {e}"))?;
    let mut main_exe: Option<PathBuf> = None;

    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
        if file.is_dir() {
            continue;
        }
        let enclosed = match file.enclosed_name() {
            Some(p) => p.to_path_buf(),
            None => continue,
        };
        let fname = match enclosed.file_name().and_then(|s| s.to_str()) {
            Some(s) => s.to_string(),
            None => continue,
        };
        let lower = fname.to_lowercase();
        if lower.ends_with(".exe") || lower.ends_with(".dll") || lower.ends_with(".xpi") {
            let out_path = suite_dir.join(&fname);
            let mut data = Vec::new();
            file.read_to_end(&mut data).map_err(|e| e.to_string())?;
            let tmp = suite_dir.join(format!("{fname}.tmp"));
            std::fs::write(&tmp, &data).map_err(|e| format!("Çıkarma hatası: {e}"))?;
            if out_path.exists() {
                let _ = std::fs::remove_file(&out_path);
            }
            std::fs::rename(&tmp, &out_path).map_err(|e| e.to_string())?;
            if lower.ends_with(".exe") && !lower.contains("service") {
                main_exe = Some(out_path);
            }
        }
    }

    Ok(main_exe.unwrap_or_else(|| suite_dir.join(&entry.default_filename)))
}

pub fn build_qr_svg(content: &str) -> Result<String, String> {
    let code = QrCode::new(content.as_bytes()).map_err(|e| format!("QR üretilemedi: {e}"))?;
    let image = code
        .render::<svg::Color>()
        .min_dimensions(180, 180)
        .dark_color(svg::Color("#111111"))
        .light_color(svg::Color("#ffffff"))
        .build();
    Ok(image)
}
