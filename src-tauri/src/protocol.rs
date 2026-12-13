use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, CONTROLS};
use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use tauri::http::{header, Request, Response, StatusCode};

use crate::models::{LibraryData, WallpaperKind};

/// Encode path segments safely for `http://streamwall.localhost/fs/...` URLs.
const SEGMENT_ENCODE_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'?')
    .add(b'&')
    .add(b'+')
    .add(b'<')
    .add(b'>')
    .add(b'`')
    .add(b'{')
    .add(b'}')
    .add(b'[')
    .add(b']')
    .add(b'^')
    .add(b'\\');

/// Maximum chunk size returned for open-ended HTTP Range requests (2 MiB).
const MAX_RANGE_CHUNK: u64 = 2 * 1024 * 1024;

/// Convert a local Windows filesystem path into a custom-protocol URL loadable by WebView2.
/// Example: `C:\Users\Admin\My Video.mp4` -> `http://streamwall.localhost/fs/C/Users/Admin/My%20Video.mp4`
pub fn path_to_media_url(path: &Path) -> Option<String> {
    let raw = path.to_string_lossy();
    let trimmed = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
    let normalized = trimmed.replace('\\', "/");

    let bytes = normalized.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = (bytes[0] as char).to_ascii_uppercase();
        let rest = normalized[2..].trim_start_matches('/');
        let encoded_segments: Vec<String> = rest
            .split('/')
            .filter(|s| !s.is_empty())
            .map(|seg| utf8_percent_encode(seg, SEGMENT_ENCODE_SET).to_string())
            .collect();
        if encoded_segments.is_empty() {
            return None;
        }
        return Some(format!(
            "http://streamwall.localhost/fs/{}/{}",
            drive,
            encoded_segments.join("/")
        ));
    }

    None
}

/// Parse a custom protocol request path `/fs/<drive>/<segments...>` back into a safe `PathBuf`.
/// Rejects path traversal components (`..`).
pub fn request_path_to_local_path(uri_path: &str) -> Option<PathBuf> {
    let rest = uri_path.strip_prefix("/fs/")?;
    let mut parts = rest.split('/');
    let drive_raw = parts.next()?;
    if drive_raw.len() != 1 || !drive_raw.as_bytes()[0].is_ascii_alphabetic() {
        return None;
    }
    let drive = drive_raw.to_ascii_uppercase();
    let mut path = PathBuf::from(format!("{drive}:\\"));

    let mut has_segment = false;
    for seg in parts {
        if seg.is_empty() {
            continue;
        }
        let decoded = percent_decode_str(seg).decode_utf8().ok()?;
        if decoded == "." || decoded == ".." || decoded.contains('\\') || decoded.contains('/') {
            return None;
        }
        let p = Path::new(decoded.as_ref());
        if p.components().any(|c| matches!(c, Component::ParentDir | Component::Prefix(_) | Component::RootDir)) {
            return None;
        }
        path.push(decoded.as_ref());
        has_segment = true;
    }

    if has_segment {
        Some(path)
    } else {
        None
    }
}

/// Build an allowlist check from the current library:
/// - Exact file paths of imported wallpapers
/// - Parent directories of imported HTML wallpapers (so local HTML can load sibling CSS/JS/assets)
pub fn is_path_authorized(target: &Path, library: &LibraryData) -> bool {
    let canonical_target = match std::fs::canonicalize(target) {
        Ok(p) => p,
        Err(_) => return false,
    };

    let mut allowed_files: HashSet<PathBuf> = HashSet::new();
    let mut allowed_dirs: Vec<PathBuf> = Vec::new();

    for item in &library.wallpapers {
        if item.builtin {
            continue;
        }
        let src_path = PathBuf::from(&item.source);
        if let Ok(canon) = std::fs::canonicalize(&src_path) {
            if item.kind == WallpaperKind::Html {
                if let Some(parent) = canon.parent() {
                    allowed_dirs.push(parent.to_path_buf());
                }
            }
            allowed_files.insert(canon);
        }
    }

    if allowed_files.contains(&canonical_target) {
        return true;
    }

    allowed_dirs
        .iter()
        .any(|dir| canonical_target.starts_with(dir))
}

pub fn mime_type_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "wasm" => "application/wasm",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

/// Parse an HTTP `Range: bytes=start-end` header into an inclusive `(start, end)` range.
pub fn parse_byte_range(range_header: &str, file_size: u64) -> Option<(u64, u64)> {
    if file_size == 0 {
        return None;
    }
    let spec = range_header.trim().strip_prefix("bytes=")?;
    let first_range = spec.split(',').next()?.trim();
    let (start_str, end_str) = first_range.split_once('-')?;

    if start_str.is_empty() {
        // Suffix range: bytes=-N
        let suffix: u64 = end_str.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = file_size.saturating_sub(suffix);
        return Some((start, file_size - 1));
    }

    let start: u64 = start_str.trim().parse().ok()?;
    if start >= file_size {
        return None;
    }

    let end = if end_str.trim().is_empty() {
        (start.saturating_add(MAX_RANGE_CHUNK - 1)).min(file_size - 1)
    } else {
        let parsed_end: u64 = end_str.trim().parse().ok()?;
        parsed_end.min(file_size - 1)
    };

    if end < start {
        return None;
    }

    Some((start, end))
}

fn error_response(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(msg.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn handle_media_request(
    request: &Request<Vec<u8>>,
    library: &LibraryData,
) -> Response<Vec<u8>> {
    let uri_path = request.uri().path();
    let local_path = match request_path_to_local_path(uri_path) {
        Some(p) => p,
        None => return error_response(StatusCode::BAD_REQUEST, "Invalid media path"),
    };

    if !is_path_authorized(&local_path, library) {
        return error_response(StatusCode::FORBIDDEN, "Path not authorized in StreamWall library");
    }

    let mut file = match File::open(&local_path) {
        Ok(f) => f,
        Err(_) => return error_response(StatusCode::NOT_FOUND, "Media file not found"),
    };

    let metadata = match file.metadata() {
        Ok(m) => m,
        Err(_) => return error_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to read metadata"),
    };

    let file_size = metadata.len();
    let mime = mime_type_for_path(&local_path);

    if let Some(range_val) = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok()) {
        let (start, end) = match parse_byte_range(range_val, file_size) {
            Some(r) => r,
            None => {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{file_size}"))
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(Vec::new())
                    .unwrap_or_else(|_| Response::new(Vec::new()));
            }
        };

        let chunk_len = (end - start + 1) as usize;
        let mut buf = vec![0u8; chunk_len];
        if file.seek(SeekFrom::Start(start)).is_err() || file.read_exact(&mut buf).is_err() {
            return error_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to read media chunk");
        }

        return Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime)
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{file_size}"))
            .header(header::CONTENT_LENGTH, chunk_len.to_string())
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .header(header::CACHE_CONTROL, "no-cache")
            .body(buf)
            .unwrap_or_else(|_| Response::new(Vec::new()));
    }

    let mut buf = Vec::with_capacity(file_size.min(16 * 1024 * 1024) as usize);
    if file.read_to_end(&mut buf).is_err() {
        return error_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to read file");
    }

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, buf.len().to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, "no-cache")
        .body(buf)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_windows_path_with_spaces_and_turkish_chars() {
        let original = Path::new(r"C:\Users\Ömer Şahin\Masaüstü\Canlı Video #1 (4K).mp4");
        let url = path_to_media_url(original).expect("should encode Windows path");
        assert!(url.starts_with("http://streamwall.localhost/fs/C/"));
        let uri_path = url.strip_prefix("http://streamwall.localhost").unwrap();
        let decoded = request_path_to_local_path(uri_path).expect("should decode path");
        assert_eq!(decoded, original);
    }

    #[test]
    fn rejects_path_traversal() {
        assert!(request_path_to_local_path("/fs/C/Users/../Windows/win.ini").is_none());
        assert!(request_path_to_local_path("/fs/C/Users/%2e%2e/secret.txt").is_none());
        assert!(request_path_to_local_path("/fs/12/bad/drive.mp4").is_none());
    }

    #[test]
    fn parses_open_closed_and_suffix_byte_ranges() {
        assert_eq!(parse_byte_range("bytes=0-1023", 10_000), Some((0, 1023)));
        assert_eq!(parse_byte_range("bytes=0-", 10_000), Some((0, 9_999)));
        assert_eq!(
            parse_byte_range("bytes=0-", 10_000_000),
            Some((0, MAX_RANGE_CHUNK - 1))
        );
        assert_eq!(parse_byte_range("bytes=-500", 10_000), Some((9_500, 9_999)));
        assert_eq!(parse_byte_range("bytes=20000-", 10_000), None);
    }

    #[test]
    fn maps_expected_mime_types() {
        assert_eq!(mime_type_for_path(Path::new("clip.MP4")), "video/mp4");
        assert_eq!(mime_type_for_path(Path::new("loop.webm")), "video/webm");
        assert_eq!(mime_type_for_path(Path::new("movie.mkv")), "video/x-matroska");
        assert_eq!(mime_type_for_path(Path::new("anim.gif")), "image/gif");
        assert_eq!(mime_type_for_path(Path::new("scene.webp")), "image/webp");
        assert_eq!(mime_type_for_path(Path::new("index.html")), "text/html; charset=utf-8");
    }

    #[test]
    fn authorizes_library_media_and_html_sibling_assets_only() {
        use crate::models::WallpaperItem;

        let base = std::env::temp_dir().join("streamwall_unit_test_protocol");
        let html_dir = base.join("html_scene");
        let other_dir = base.join("other");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&html_dir).unwrap();
        std::fs::create_dir_all(&other_dir).unwrap();

        let html_file = html_dir.join("index.html");
        let sibling_js = html_dir.join("app.js");
        let secret_file = other_dir.join("private.txt");
        std::fs::write(&html_file, "<html></html>").unwrap();
        std::fs::write(&sibling_js, "console.log(1);").unwrap();
        std::fs::write(&secret_file, "secret").unwrap();

        let mut lib = LibraryData::default();
        lib.wallpapers.push(WallpaperItem {
            id: "local-html".into(),
            name: "Scene".into(),
            kind: WallpaperKind::Html,
            source: html_file.to_string_lossy().to_string(),
            media_url: None,
            favorite: false,
            builtin: false,
            added_at: 1,
            extension: Some("html".into()),
        });

        assert!(is_path_authorized(&html_file, &lib));
        assert!(is_path_authorized(&sibling_js, &lib));
        assert!(!is_path_authorized(&secret_file, &lib));

        let _ = std::fs::remove_dir_all(&base);
    }
}
