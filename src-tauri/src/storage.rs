use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::models::{LibraryData, WallpaperItem, WallpaperKind};
use crate::protocol;

pub const BUILTIN_AURORA_ID: &str = "builtin-aurora";
pub const BUILTIN_STARFIELD_ID: &str = "builtin-starfield";
pub const BUILTIN_CLOCK_ID: &str = "builtin-clock";

pub fn library_file_path() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("USERPROFILE")
                .map(|p| PathBuf::from(p).join("AppData").join("Roaming"))
        })
        .unwrap_or_else(|| PathBuf::from("."));

    base.join("StreamWall").join("library.json")
}

pub fn append_engine_log(line: &str) {
    use std::io::Write;
    let log_path = library_file_path()
        .parent()
        .map(|p| p.join("engine.log"))
        .unwrap_or_else(|| PathBuf::from("engine.log"));
    if let Some(parent) = log_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&log_path) {
        let ts = unix_now_secs();
        let _ = writeln!(f, "[{ts}] {line}");
    }
}

pub fn builtin_templates() -> Vec<WallpaperItem> {
    vec![
        WallpaperItem {
            id: BUILTIN_AURORA_ID.to_string(),
            name: "Aurora Akışı".to_string(),
            kind: WallpaperKind::Builtin,
            source: "aurora".to_string(),
            media_url: None,
            favorite: true,
            builtin: true,
            added_at: 1,
            extension: Some("canvas".to_string()),
        },
        WallpaperItem {
            id: BUILTIN_STARFIELD_ID.to_string(),
            name: "Yıldız Alanı".to_string(),
            kind: WallpaperKind::Builtin,
            source: "starfield".to_string(),
            media_url: None,
            favorite: false,
            builtin: true,
            added_at: 2,
            extension: Some("canvas".to_string()),
        },
        WallpaperItem {
            id: BUILTIN_CLOCK_ID.to_string(),
            name: "Minimal Dijital Saat".to_string(),
            kind: WallpaperKind::Builtin,
            source: "clock".to_string(),
            media_url: None,
            favorite: false,
            builtin: true,
            added_at: 3,
            extension: Some("canvas".to_string()),
        },
    ]
}

pub fn classify_wallpaper_file(path: &Path) -> Option<(WallpaperKind, String)> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let kind = match ext.as_str() {
        "mp4" | "webm" | "mkv" | "mov" | "m4v" | "ogv" => WallpaperKind::Video,
        "gif" | "webp" | "png" | "jpg" | "jpeg" | "bmp" | "avif" => WallpaperKind::Image,
        "html" | "htm" => WallpaperKind::Html,
        _ => return None,
    };
    Some((kind, ext))
}

pub fn ensure_builtins_and_urls(data: &mut LibraryData) {
    let builtins = builtin_templates();
    for template in builtins.into_iter().rev() {
        if let Some(existing) = data.wallpapers.iter_mut().find(|w| w.id == template.id) {
            existing.kind = WallpaperKind::Builtin;
            existing.source = template.source;
            existing.builtin = true;
            existing.media_url = None;
            existing.extension = template.extension;
        } else {
            data.wallpapers.insert(0, template);
        }
    }

    for item in &mut data.wallpapers {
        if !item.builtin {
            item.media_url = protocol::path_to_media_url(Path::new(&item.source));
        } else {
            item.media_url = None;
        }
    }

    data.settings = data.settings.clone().sanitized();
}

pub fn load_library_from(path: &Path) -> LibraryData {
    let mut data = match fs::read_to_string(path) {
        Ok(content) => serde_json::from_str::<LibraryData>(&content).unwrap_or_default(),
        Err(_) => LibraryData::default(),
    };
    ensure_builtins_and_urls(&mut data);
    data
}

pub fn save_library_to(path: &Path, data: &LibraryData) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create config directory: {e}"))?;
    }

    let serialized = serde_json::to_string_pretty(data)
        .map_err(|e| format!("Failed to serialize library.json: {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, serialized)
        .map_err(|e| format!("Failed to write temporary library file: {e}"))?;

    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Failed to commit library.json: {e}"))?;

    Ok(())
}

pub fn load_library() -> LibraryData {
    let path = library_file_path();
    let data = load_library_from(&path);
    if !path.exists() {
        let _ = save_library_to(&path, &data);
    }
    data
}

pub fn save_library(data: &LibraryData) -> Result<(), String> {
    save_library_to(&library_file_path(), data)
}

fn unix_now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn stable_file_id(canonical_lower: &str) -> String {
    // Deterministic FNV-1a 64-bit hash so re-importing the same file deduplicates cleanly.
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in canonical_lower.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("local-{hash:016x}")
}

pub fn import_paths_into_library(
    data: &mut LibraryData,
    paths: &[String],
) -> Vec<WallpaperItem> {
    let mut added = Vec::new();
    let now = unix_now_secs();

    for raw in paths {
        let p = PathBuf::from(raw);
        if !p.is_file() {
            continue;
        }
        let Some((kind, ext)) = classify_wallpaper_file(&p) else {
            continue;
        };

        let abs = fs::canonicalize(&p).unwrap_or(p);
        let cleaned_str = abs
            .to_string_lossy()
            .strip_prefix(r"\\?\")
            .map(ToString::to_string)
            .unwrap_or_else(|| abs.to_string_lossy().to_string());
        let cleaned_path = PathBuf::from(&cleaned_str);

        let key_lower = cleaned_str.to_ascii_lowercase();
        if let Some(existing) = data
            .wallpapers
            .iter()
            .find(|w| !w.builtin && w.source.to_ascii_lowercase() == key_lower)
        {
            added.push(existing.clone());
            continue;
        }

        let name = cleaned_path
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Wallpaper")
            .to_string();

        let item = WallpaperItem {
            id: stable_file_id(&key_lower),
            name,
            kind,
            source: cleaned_str,
            media_url: protocol::path_to_media_url(&cleaned_path),
            favorite: false,
            builtin: false,
            added_at: now,
            extension: Some(ext),
        };

        data.wallpapers.push(item.clone());
        added.push(item);
    }

    added
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_supported_wallpaper_extensions() {
        assert_eq!(
            classify_wallpaper_file(Path::new("cyberpunk.mp4")),
            Some((WallpaperKind::Video, "mp4".into()))
        );
        assert_eq!(
            classify_wallpaper_file(Path::new("loop.WEBM")),
            Some((WallpaperKind::Video, "webm".into()))
        );
        assert_eq!(
            classify_wallpaper_file(Path::new("hdr.mkv")),
            Some((WallpaperKind::Video, "mkv".into()))
        );
        assert_eq!(
            classify_wallpaper_file(Path::new("pixel.gif")),
            Some((WallpaperKind::Image, "gif".into()))
        );
        assert_eq!(
            classify_wallpaper_file(Path::new("anim.webp")),
            Some((WallpaperKind::Image, "webp".into()))
        );
        assert_eq!(
            classify_wallpaper_file(Path::new("scene.html")),
            Some((WallpaperKind::Html, "html".into()))
        );
        assert_eq!(classify_wallpaper_file(Path::new("readme.txt")), None);
    }

    #[test]
    fn seeds_three_builtins_and_roundtrips_json() {
        let temp_dir = std::env::temp_dir().join("streamwall_unit_test_storage");
        let _ = fs::remove_dir_all(&temp_dir);
        let file = temp_dir.join("library.json");

        let mut lib = load_library_from(&file);
        assert_eq!(lib.wallpapers.len(), 3);
        assert!(lib.wallpapers.iter().any(|w| w.id == BUILTIN_AURORA_ID));
        assert!(lib.wallpapers.iter().any(|w| w.id == BUILTIN_STARFIELD_ID));
        assert!(lib.wallpapers.iter().any(|w| w.id == BUILTIN_CLOCK_ID));

        lib.settings.language = "en".to_string();
        lib.settings.pause_on_maximized = true;
        save_library_to(&file, &lib).expect("save should succeed");

        let reloaded = load_library_from(&file);
        assert_eq!(reloaded.settings.language, "en");
        assert!(reloaded.settings.pause_on_maximized);
        assert_eq!(reloaded.wallpapers.len(), 3);

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
