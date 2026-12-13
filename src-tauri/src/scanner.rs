use std::collections::HashSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

use crate::models::{DeleteErrorItem, DeleteResult, LeftoverItem};
use crate::safety::{is_protected_path, is_protected_token};

/// Strip version suffixes, architecture tags, and punctuation to obtain clean
/// candidate matching strings from a program's display name.
pub(crate) fn extract_program_candidates(program_name: &str) -> Vec<String> {
    let mut cleaned = program_name.trim().to_string();

    // Remove parenthetical suffixes like "(64-bit)", "(x64)", "(x86)", "(Remove only)"
    while let (Some(start), Some(end)) = (cleaned.find('('), cleaned.find(')')) {
        if end > start {
            cleaned.replace_range(start..=end, " ");
        } else {
            break;
        }
    }

    // Remove trailing version numbers like "2.4.1", "v1.0", "2024"
    let words: Vec<&str> = cleaned
        .split_whitespace()
        .filter(|w| {
            let lw = w.to_ascii_lowercase();
            let trimmed = lw.trim_start_matches('v');
            let is_ver = !trimmed.is_empty()
                && trimmed.chars().all(|c| c.is_ascii_digit() || c == '.' || c == '-' || c == '_');
            !is_ver && !matches!(lw.as_str(), "x64" | "x86" | "64-bit" | "32-bit" | "edition" | "setup")
        })
        .collect();

    let joined = words.join(" ").trim().to_string();
    let mut out = Vec::new();
    if !joined.is_empty() && !is_protected_token(&joined) {
        out.push(joined.clone());
    }

    // Compact alphanumeric form (e.g. "Visual Studio Code" -> "visualstudiocode")
    let compact: String = joined
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_lowercase();
    if compact.len() >= 4 && !is_protected_token(&compact) {
        out.push(compact);
    }

    // First distinctive word if long enough (e.g. "Discord", "Spotify", "Blender")
    if let Some(first) = words.first() {
        let f = first.trim_matches(|c: char| !c.is_ascii_alphanumeric());
        if f.len() >= 5 && !is_protected_token(f) {
            out.push(f.to_string());
        }
    }

    out
}

pub(crate) fn extract_publisher_candidate(publisher: &str) -> Option<String> {
    let mut cleaned = publisher.trim().to_string();
    for suffix in [
        " incorporated",
        " corporation",
        " technologies",
        " software",
        " studios",
        " studio",
        " games",
        " corp.",
        " corp",
        " inc.",
        " inc",
        " ltd.",
        " ltd",
        " llc",
        " gmbh",
        " co.",
        ",",
    ] {
        if cleaned.to_ascii_lowercase().ends_with(suffix) {
            let new_len = cleaned.len().saturating_sub(suffix.len());
            cleaned.truncate(new_len);
            cleaned = cleaned.trim().to_string();
        }
    }

    if cleaned.len() >= 3 && !is_protected_token(&cleaned) {
        Some(cleaned)
    } else {
        None
    }
}

fn normalize_alnum(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_lowercase()
}

pub(crate) fn entry_matches_candidate(entry_name: &str, candidates: &[String]) -> Option<String> {
    let entry_lower = entry_name.to_ascii_lowercase();
    let entry_stem = entry_lower
        .strip_suffix(".lnk")
        .or_else(|| entry_lower.strip_suffix(".url"))
        .unwrap_or(&entry_lower);
    let entry_compact = normalize_alnum(entry_stem);

    if entry_compact.len() < 3 || is_protected_token(entry_stem) {
        return None;
    }

    for cand in candidates {
        let cand_lower = cand.to_ascii_lowercase();
        let cand_compact = normalize_alnum(&cand_lower);
        if cand_compact.len() < 3 {
            continue;
        }

        // Exact match (normal or compact)
        if entry_stem == cand_lower || entry_compact == cand_compact {
            return Some(format!("Exact match: {}", cand));
        }

        // Strong containment when candidate is specific enough (>= 5 chars)
        if cand_compact.len() >= 5 && entry_compact.contains(&cand_compact) {
            return Some(format!("Matched name: {}", cand));
        }

        // Reverse containment only if entry itself is specific (>= 6 chars) and starts with it
        if entry_compact.len() >= 6 && cand_compact.starts_with(&entry_compact) {
            return Some(format!("Matched prefix: {}", cand));
        }
    }

    None
}

/// Converts Unix timestamp (seconds) to `YYYY-MM-DD` (UTC) without external date crates.
pub(crate) fn format_unix_date(secs: u64) -> String {
    if secs == 0 {
        return String::new();
    }
    // Civil-from-days algorithm (Howard Hinnant)
    let z = (secs / 86_400) as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}", year, m, d)
}

pub(crate) fn measure_path_full(path: &Path) -> (u64, u64, u64, String) {
    let mut latest_ts: u64 = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    if path.is_file() {
        let bytes = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        return (bytes, 1, latest_ts, format_unix_date(latest_ts));
    }

    let mut total_bytes: u64 = 0;
    let mut file_count: u64 = 0;

    for entry in WalkDir::new(path).follow_links(false).into_iter().flatten() {
        if entry.file_type().is_file() {
            file_count += 1;
            if let Ok(meta) = entry.metadata() {
                total_bytes = total_bytes.saturating_add(meta.len());
                if let Ok(mod_time) = meta.modified() {
                    if let Ok(dur) = mod_time.duration_since(UNIX_EPOCH) {
                        if dur.as_secs() > latest_ts {
                            latest_ts = dur.as_secs();
                        }
                    }
                }
            }
        }
    }

    (total_bytes, file_count, latest_ts, format_unix_date(latest_ts))
}

pub fn measure_path(path: &Path) -> (u64, u64) {
    let (b, c, _, _) = measure_path_full(path);
    (b, c)
}

fn scan_directory_root(
    root: &Path,
    category: &str,
    program_candidates: &[String],
    publisher_candidate: Option<&str>,
    include_files: bool,
    scan_any_parent_depth2: bool,
    seen: &mut HashSet<String>,
    results: &mut Vec<LeftoverItem>,
) {
    let entries = match fs::read_dir(root) {
        Ok(rd) => rd,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let is_dir = path.is_dir();
        if !is_dir && !include_files {
            continue;
        }
        if is_protected_path(&path) {
            continue;
        }

        let name = entry.file_name().to_string_lossy().to_string();

        // 1. Direct program/game name match
        if let Some(reason) = entry_matches_candidate(&name, program_candidates) {
            let key = path.to_string_lossy().to_ascii_lowercase();
            if seen.insert(key) {
                let (size_bytes, file_count, last_modified_ts, last_modified) =
                    measure_path_full(&path);
                results.push(LeftoverItem {
                    path: path.to_string_lossy().to_string(),
                    size_bytes,
                    file_count,
                    last_modified,
                    last_modified_ts,
                    category: category.to_string(),
                    is_dir,
                    match_reason: reason,
                });
            }
            continue;
        }

        // 2. Inspect 1 level deeper when parent matches publisher OR when `scan_any_parent_depth2`
        //    is enabled (essential for Unity/indie games in AppData\LocalLow\<Studio>\<Game>!).
        if is_dir {
            let should_descend = scan_any_parent_depth2
                || publisher_candidate
                    .map(|pub_cand| {
                        let pub_list = vec![pub_cand.to_string()];
                        entry_matches_candidate(&name, &pub_list).is_some()
                    })
                    .unwrap_or(false);

            if should_descend {
                if let Ok(sub_entries) = fs::read_dir(&path) {
                    for sub in sub_entries.flatten() {
                        let sub_path = sub.path();
                        let sub_is_dir = sub_path.is_dir();
                        if !sub_is_dir && !include_files {
                            continue;
                        }
                        if is_protected_path(&sub_path) {
                            continue;
                        }
                        let sub_name = sub.file_name().to_string_lossy().to_string();
                        if let Some(reason) = entry_matches_candidate(&sub_name, program_candidates) {
                            let key = sub_path.to_string_lossy().to_ascii_lowercase();
                            if seen.insert(key) {
                                let (size_bytes, file_count, last_modified_ts, last_modified) =
                                    measure_path_full(&sub_path);
                                results.push(LeftoverItem {
                                    path: sub_path.to_string_lossy().to_string(),
                                    size_bytes,
                                    file_count,
                                    last_modified,
                                    last_modified_ts,
                                    category: category.to_string(),
                                    is_dir: sub_is_dir,
                                    match_reason: format!("{} (under {})", reason, name),
                                });
                            }
                        }
                    }
                }
            }
        }
    }
}

pub fn scan_leftovers(
    program_name: &str,
    publisher: &str,
    install_location: &str,
) -> Vec<LeftoverItem> {
    scan_leftovers_with_options(program_name, publisher, install_location, false)
}

pub fn scan_leftovers_with_options(
    program_name: &str,
    publisher: &str,
    install_location: &str,
    include_program_files: bool,
) -> Vec<LeftoverItem> {
    let mut results = Vec::new();
    let mut seen = HashSet::new();

    let program_candidates = extract_program_candidates(program_name);
    let publisher_candidate = extract_publisher_candidate(publisher);

    // 1. Check original InstallLocation if it still exists on disk
    let trimmed_install = install_location.trim().trim_matches('"');
    if !trimmed_install.is_empty() {
        let install_path = PathBuf::from(trimmed_install);
        if install_path.exists() && !is_protected_path(&install_path) {
            let key = install_path.to_string_lossy().to_ascii_lowercase();
            if seen.insert(key) {
                let (size_bytes, file_count, last_modified_ts, last_modified) =
                    measure_path_full(&install_path);
                results.push(LeftoverItem {
                    path: install_path.to_string_lossy().to_string(),
                    size_bytes,
                    file_count,
                    last_modified,
                    last_modified_ts,
                    category: "Install Directory".to_string(),
                    is_dir: install_path.is_dir(),
                    match_reason: "Registered install directory".to_string(),
                });
            }
        }
    }

    if program_candidates.is_empty() {
        return results;
    }

    // Optional: scan Program Files, Program Files (x86), and common Game Library folders
    if include_program_files {
        for (env_key, fallback, label) in [
            ("PROGRAMFILES", r"C:\Program Files", "Program Files"),
            ("PROGRAMFILES(X86)", r"C:\Program Files (x86)", "Program Files (x86)"),
        ] {
            let pf = env::var(env_key).unwrap_or_else(|_| fallback.to_string());
            let pf_root = PathBuf::from(pf);
            scan_directory_root(
                &pf_root,
                label,
                &program_candidates,
                publisher_candidate.as_deref(),
                false,
                false,
                &mut seen,
                &mut results,
            );
        }

        // Common game library folders across drives C..G (Steam, Epic Games, custom Games folders)
        for drive in ['C', 'D', 'E', 'F', 'G'] {
            let game_roots = [
                (format!(r"{}:\Games", drive), "Game Folder"),
                (format!(r"{}:\SteamLibrary\steamapps\common", drive), "Steam Library"),
                (format!(r"{}:\Program Files (x86)\Steam\steamapps\common", drive), "Steam Library"),
                (format!(r"{}:\Program Files\Epic Games", drive), "Epic Games"),
                (format!(r"{}:\Epic Games", drive), "Epic Games"),
            ];
            for (dir_str, label) in game_roots {
                let p = PathBuf::from(&dir_str);
                if p.exists() {
                    scan_directory_root(
                        &p,
                        label,
                        &program_candidates,
                        publisher_candidate.as_deref(),
                        false,
                        false,
                        &mut seen,
                        &mut results,
                    );
                }
            }
        }
    }

    // 2. %APPDATA% (Roaming)
    if let Ok(appdata) = env::var("APPDATA") {
        let root = PathBuf::from(&appdata);
        scan_directory_root(
            &root,
            "AppData Roaming",
            &program_candidates,
            publisher_candidate.as_deref(),
            false,
            false,
            &mut seen,
            &mut results,
        );

        // User Start Menu
        let user_start_menu = root.join(r"Microsoft\Windows\Start Menu\Programs");
        scan_directory_root(
            &user_start_menu,
            "Start Menu",
            &program_candidates,
            publisher_candidate.as_deref(),
            true,
            false,
            &mut seen,
            &mut results,
        );
    }

    // 3. %LOCALAPPDATA%
    if let Ok(local_appdata) = env::var("LOCALAPPDATA") {
        let root = PathBuf::from(&local_appdata);
        scan_directory_root(
            &root,
            "AppData Local",
            &program_candidates,
            publisher_candidate.as_deref(),
            false,
            false,
            &mut seen,
            &mut results,
        );
    }

    // 4. Game-specific user directories: AppData\LocalLow (Unity/indie games), Documents\My Games, Saved Games, Documents
    if let Ok(user_profile) = env::var("USERPROFILE") {
        let up = PathBuf::from(&user_profile);

        let local_low = up.join(r"AppData\LocalLow");
        scan_directory_root(
            &local_low,
            "AppData LocalLow",
            &program_candidates,
            publisher_candidate.as_deref(),
            false,
            true, // depth 2: catches <Studio>\<Game> even without knowing studio name!
            &mut seen,
            &mut results,
        );

        let my_games = up.join(r"Documents\My Games");
        scan_directory_root(
            &my_games,
            "Documents / My Games",
            &program_candidates,
            publisher_candidate.as_deref(),
            false,
            false,
            &mut seen,
            &mut results,
        );

        let saved_games = up.join("Saved Games");
        scan_directory_root(
            &saved_games,
            "Saved Games",
            &program_candidates,
            publisher_candidate.as_deref(),
            false,
            false,
            &mut seen,
            &mut results,
        );

        let documents = up.join("Documents");
        scan_directory_root(
            &documents,
            "Documents",
            &program_candidates,
            publisher_candidate.as_deref(),
            false,
            false,
            &mut seen,
            &mut results,
        );
    }

    // 5. C:\ProgramData & Common Start Menu
    let program_data = env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    let pd_root = PathBuf::from(&program_data);
    scan_directory_root(
        &pd_root,
        "ProgramData",
        &program_candidates,
        publisher_candidate.as_deref(),
        false,
        false,
        &mut seen,
        &mut results,
    );

    let common_start_menu = pd_root.join(r"Microsoft\Windows\Start Menu\Programs");
    scan_directory_root(
        &common_start_menu,
        "Start Menu",
        &program_candidates,
        publisher_candidate.as_deref(),
        true,
        false,
        &mut seen,
        &mut results,
    );

    results.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    results
}

/// Safely deletes user-confirmed leftover paths.
/// Defaults to Recycle Bin (`trash::delete`) unless `permanent == true`.
/// Always re-validates every path against `safety::is_protected_path`.
pub fn delete_leftovers(paths: Vec<String>, permanent: bool) -> DeleteResult {
    let mut deleted = Vec::new();
    let mut failed = Vec::new();
    let mut freed_bytes: u64 = 0;

    for raw_path in paths {
        let path = PathBuf::from(&raw_path);

        if is_protected_path(&path) {
            failed.push(DeleteErrorItem {
                path: raw_path,
                error: "Blocked by safety guard: protected system path.".to_string(),
            });
            continue;
        }

        if !path.exists() {
            failed.push(DeleteErrorItem {
                path: raw_path,
                error: "Path no longer exists.".to_string(),
            });
            continue;
        }

        let (size_bytes, _) = measure_path(&path);

        let res = if permanent {
            if path.is_dir() {
                fs::remove_dir_all(&path).map_err(|e| e.to_string())
            } else {
                fs::remove_file(&path).map_err(|e| e.to_string())
            }
        } else {
            trash::delete(&path).map_err(|e| e.to_string())
        };

        match res {
            Ok(()) => {
                freed_bytes = freed_bytes.saturating_add(size_bytes);
                deleted.push(raw_path);
            }
            Err(err) => {
                failed.push(DeleteErrorItem {
                    path: raw_path,
                    error: err,
                });
            }
        }
    }

    DeleteResult {
        deleted,
        failed,
        freed_bytes,
        backup_dir: None,
    }
}
