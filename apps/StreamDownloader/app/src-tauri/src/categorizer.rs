use crate::models::Category;
use std::path::Path;

pub fn categorize_filename(filename: &str) -> Category {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "exe" | "msi" | "msix" | "appx" | "bat" | "cmd" | "ps1" | "apk" | "dmg" | "pkg"
        | "deb" | "rpm" | "appimage" => Category::Programs,

        "mp4" | "mkv" | "webm" | "avi" | "mov" | "wmv" | "flv" | "m4v" | "mpg" | "mpeg"
        | "3gp" | "ts" | "m3u8" | "ogv" => Category::Videos,

        "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "iso" | "cab" | "tgz" | "zst" => {
            Category::Archives
        }

        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "rtf"
        | "csv" | "epub" | "odt" | "ods" | "odp" | "json" | "xml" => Category::Documents,

        "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" | "aiff" | "mid" => {
            Category::Music
        }

        _ => Category::Other,
    }
}

pub fn sanitize_filename(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('"').trim_matches('\'');
    let mut cleaned: String = trimmed
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();

    cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() {
        "download.bin".to_string()
    } else if cleaned.len() > 200 {
        cleaned.chars().take(200).collect()
    } else {
        cleaned
    }
}
