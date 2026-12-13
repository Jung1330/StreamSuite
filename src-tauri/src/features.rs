use crate::scanner::{check_protection, FileItem, ScanIndex};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const PARTIAL_CHUNK_SIZE: usize = 64 * 1024; // 64 KB head + 64 KB tail
const FULL_BUF_SIZE: usize = 256 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct DuplicateGroup {
    pub hash: String,
    pub size: u64,
    pub wasted_bytes: u64,
    pub files: Vec<FileItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DuplicateReport {
    pub groups: Vec<DuplicateGroup>,
    pub total_groups: usize,
    pub total_duplicate_files: usize,
    pub total_wasted_bytes: u64,
    pub min_size_mb: u64,
    pub duration_ms: u64,
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

fn compute_partial_hash(path: &str, size: u64) -> Option<[u8; 32]> {
    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; PARTIAL_CHUNK_SIZE];

    if size <= (PARTIAL_CHUNK_SIZE as u64) * 2 {
        loop {
            let n = file.read(&mut buf).ok()?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
    } else {
        // First 64 KB
        let n1 = file.read(&mut buf).ok()?;
        hasher.update(&buf[..n1]);
        // Last 64 KB
        file.seek(SeekFrom::End(-(PARTIAL_CHUNK_SIZE as i64))).ok()?;
        let n2 = file.read(&mut buf).ok()?;
        hasher.update(&buf[..n2]);
    }

    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    Some(out)
}

fn compute_full_hash(path: &str) -> Option<[u8; 32]> {
    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; FULL_BUF_SIZE];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    Some(out)
}

pub fn find_duplicates_in_index(index: &ScanIndex, min_size_mb: u64) -> DuplicateReport {
    let start = Instant::now();
    let min_bytes = min_size_mb.saturating_mul(1024 * 1024).max(1);

    // Stage 1: Group non-deleted files >= min_bytes by exact size
    let mut by_size: HashMap<u64, Vec<usize>> = HashMap::new();
    for node in &index.nodes {
        if node.deleted || node.is_dir || node.size < min_bytes {
            continue;
        }
        by_size.entry(node.size).or_default().push(node.id);
    }

    let size_candidates: Vec<(u64, usize, String)> = by_size
        .into_iter()
        .filter(|(_, ids)| ids.len() >= 2)
        .flat_map(|(sz, ids)| {
            ids.into_iter()
                .map(move |id| (sz, id, index.nodes[id].path.clone()))
        })
        .collect();

    // Stage 2: Parallel partial SHA-256 (head 64 KB + tail 64 KB)
    let partial_hashed: Vec<(u64, [u8; 32], usize, String)> = size_candidates
        .into_par_iter()
        .filter_map(|(sz, id, path)| {
            let h = compute_partial_hash(&path, sz)?;
            Some((sz, h, id, path))
        })
        .collect();

    let mut by_partial: HashMap<(u64, [u8; 32]), Vec<(usize, String)>> = HashMap::new();
    for (sz, h, id, path) in partial_hashed {
        by_partial.entry((sz, h)).or_default().push((id, path));
    }

    let full_candidates: Vec<(u64, usize, String)> = by_partial
        .into_iter()
        .filter(|(_, items)| items.len() >= 2)
        .flat_map(|((sz, _), items)| items.into_iter().map(move |(id, path)| (sz, id, path)))
        .collect();

    // Stage 3: Parallel full SHA-256 verification
    let full_hashed: Vec<(u64, [u8; 32], usize)> = full_candidates
        .into_par_iter()
        .filter_map(|(sz, id, path)| {
            let h = compute_full_hash(&path)?;
            Some((sz, h, id))
        })
        .collect();

    let mut by_full: HashMap<(u64, [u8; 32]), Vec<usize>> = HashMap::new();
    for (sz, h, id) in full_hashed {
        by_full.entry((sz, h)).or_default().push(id);
    }

    let mut groups: Vec<DuplicateGroup> = by_full
        .into_iter()
        .filter(|(_, ids)| ids.len() >= 2)
        .map(|((sz, hash_bytes), mut ids)| {
            // Sort by path length / alphabetically so the cleanest/shortest path is kept first
            ids.sort_by(|&a, &b| {
                index.nodes[a]
                    .path
                    .len()
                    .cmp(&index.nodes[b].path.len())
                    .then_with(|| index.nodes[a].path.cmp(&index.nodes[b].path))
            });
            let files: Vec<FileItem> = ids
                .into_iter()
                .map(|id| {
                    let n = &index.nodes[id];
                    FileItem {
                        id: n.id,
                        name: n.name.clone(),
                        path: n.path.clone(),
                        extension: n.extension.clone(),
                        size: n.size,
                        category: n.category,
                        protection: check_protection(&n.path),
                        last_touched: n.last_touched,
                    }
                })
                .collect();
            let wasted = sz.saturating_mul((files.len() as u64).saturating_sub(1));
            DuplicateGroup {
                hash: hex_encode(&hash_bytes),
                size: sz,
                wasted_bytes: wasted,
                files,
            }
        })
        .collect();

    groups.sort_by(|a, b| b.wasted_bytes.cmp(&a.wasted_bytes));

    let total_groups = groups.len();
    let total_duplicate_files: usize = groups
        .iter()
        .map(|g| g.files.len().saturating_sub(1))
        .sum();
    let total_wasted_bytes: u64 = groups.iter().map(|g| g.wasted_bytes).sum();

    DuplicateReport {
        groups,
        total_groups,
        total_duplicate_files,
        total_wasted_bytes,
        min_size_mb,
        duration_ms: start.elapsed().as_millis() as u64,
    }
}

// =======================
// Snapshot Diff Feature
// =======================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskSnapshot {
    pub id: String,
    pub root_path: String,
    pub created_at_epoch: u64,
    pub total_size: u64,
    pub total_files: u64,
    pub folders: HashMap<String, u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotMeta {
    pub id: String,
    pub root_path: String,
    pub created_at_epoch: u64,
    pub total_size: u64,
    pub total_files: u64,
    pub folder_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct FolderDiffItem {
    pub path: String,
    pub name: String,
    pub previous_size: u64,
    pub current_size: u64,
    pub delta_bytes: i64,
    pub status: String, // "grew" | "shrunk" | "new" | "removed"
}

#[derive(Debug, Clone, Serialize)]
pub struct SnapshotDiffReport {
    pub snapshot_id: String,
    pub snapshot_created_at: u64,
    pub root_path: String,
    pub previous_total: u64,
    pub current_total: u64,
    pub total_delta: i64,
    pub grown_count: usize,
    pub shrunk_count: usize,
    pub entries: Vec<FolderDiffItem>,
}

fn snapshots_dir() -> Result<PathBuf, String> {
    let base = std::env::var("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    let dir = base.join("StreamDisk").join("snapshots");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create snapshots dir: {}", e))?;
    Ok(dir)
}

fn sanitize_snapshot_id(id: &str) -> Result<String, String> {
    if id.is_empty()
        || id.contains("..")
        || id.contains('/')
        || id.contains('\\')
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err("Invalid snapshot id".to_string());
    }
    Ok(id.to_string())
}

fn collect_folder_map(index: &ScanIndex) -> HashMap<String, u64> {
    let mut map = HashMap::new();
    // Compute depth for each node via parent pointer; store folders with depth <= 4 or size >= 5 MB
    let mut depths = vec![0u32; index.nodes.len()];
    for node in &index.nodes {
        if let Some(pid) = node.parent {
            depths[node.id] = depths[pid].saturating_add(1);
        }
        if node.deleted || !node.is_dir || node.id == 0 {
            continue;
        }
        if depths[node.id] <= 4 || node.size >= 5 * 1024 * 1024 {
            map.insert(node.path.clone(), node.size);
        }
    }
    map
}

pub fn save_snapshot_from_index(index: &ScanIndex) -> Result<SnapshotMeta, String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let folders = collect_folder_map(index);
    let root = &index.nodes[0];
    let id = format!("snap_{}", now);

    let snapshot = DiskSnapshot {
        id: id.clone(),
        root_path: index.root_path.clone(),
        created_at_epoch: now,
        total_size: root.size,
        total_files: root.file_count,
        folders,
    };

    let dir = snapshots_dir()?;
    let file_path = dir.join(format!("{}.json", id));
    let json = serde_json::to_string(&snapshot)
        .map_err(|e| format!("Failed to serialize snapshot: {}", e))?;
    fs::write(&file_path, json).map_err(|e| format!("Failed to write snapshot: {}", e))?;

    Ok(SnapshotMeta {
        id: snapshot.id,
        root_path: snapshot.root_path,
        created_at_epoch: snapshot.created_at_epoch,
        total_size: snapshot.total_size,
        total_files: snapshot.total_files,
        folder_count: snapshot.folders.len(),
    })
}

pub fn list_saved_snapshots(root_filter: Option<&str>) -> Result<Vec<SnapshotMeta>, String> {
    let dir = snapshots_dir()?;
    let mut metas = Vec::new();
    let entries = fs::read_dir(&dir).map_err(|e| format!("Failed to read snapshots dir: {}", e))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(snap) = serde_json::from_str::<DiskSnapshot>(&text) {
                if let Some(rf) = root_filter {
                    if !snap.root_path.eq_ignore_ascii_case(rf) {
                        continue;
                    }
                }
                metas.push(SnapshotMeta {
                    id: snap.id,
                    root_path: snap.root_path,
                    created_at_epoch: snap.created_at_epoch,
                    total_size: snap.total_size,
                    total_files: snap.total_files,
                    folder_count: snap.folders.len(),
                });
            }
        }
    }
    metas.sort_by(|a, b| b.created_at_epoch.cmp(&a.created_at_epoch));
    Ok(metas)
}

pub fn delete_saved_snapshot(snapshot_id: &str) -> Result<(), String> {
    let clean = sanitize_snapshot_id(snapshot_id)?;
    let path = snapshots_dir()?.join(format!("{}.json", clean));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete snapshot: {}", e))?;
    }
    Ok(())
}

pub fn diff_index_with_snapshot(
    index: &ScanIndex,
    snapshot_id: &str,
) -> Result<SnapshotDiffReport, String> {
    let clean = sanitize_snapshot_id(snapshot_id)?;
    let path = snapshots_dir()?.join(format!("{}.json", clean));
    let text = fs::read_to_string(&path).map_err(|e| format!("Failed to read snapshot: {}", e))?;
    let snap: DiskSnapshot =
        serde_json::from_str(&text).map_err(|e| format!("Invalid snapshot JSON: {}", e))?;

    let current_folders = collect_folder_map(index);
    let mut entries: Vec<FolderDiffItem> = Vec::new();
    let mut grown_count = 0usize;
    let mut shrunk_count = 0usize;

    // Compare all current folders against snapshot
    for (fpath, &curr_sz) in &current_folders {
        let prev_sz = snap.folders.get(fpath).copied().unwrap_or(0);
        let delta = (curr_sz as i64).saturating_sub(prev_sz as i64);
        if delta == 0 {
            continue;
        }
        if delta > 0 {
            grown_count += 1;
        } else {
            shrunk_count += 1;
        }
        let status = if !snap.folders.contains_key(fpath) {
            "new"
        } else if delta > 0 {
            "grew"
        } else {
            "shrunk"
        };
        let name = std::path::Path::new(fpath)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(fpath.as_str())
            .to_string();
        entries.push(FolderDiffItem {
            path: fpath.clone(),
            name,
            previous_size: prev_sz,
            current_size: curr_sz,
            delta_bytes: delta,
            status: status.to_string(),
        });
    }

    // Folders that existed in snapshot but were removed
    for (fpath, &prev_sz) in &snap.folders {
        if !current_folders.contains_key(fpath) && prev_sz > 0 {
            shrunk_count += 1;
            let name = std::path::Path::new(fpath)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(fpath.as_str())
                .to_string();
            entries.push(FolderDiffItem {
                path: fpath.clone(),
                name,
                previous_size: prev_sz,
                current_size: 0,
                delta_bytes: -(prev_sz as i64),
                status: "removed".to_string(),
            });
        }
    }

    // Sort biggest positive growth first!
    entries.sort_by(|a, b| b.delta_bytes.cmp(&a.delta_bytes));
    entries.truncate(250);

    let current_total = index.nodes[0].size;
    let total_delta = (current_total as i64).saturating_sub(snap.total_size as i64);

    Ok(SnapshotDiffReport {
        snapshot_id: snap.id,
        snapshot_created_at: snap.created_at_epoch,
        root_path: index.root_path.clone(),
        previous_total: snap.total_size,
        current_total,
        total_delta,
        grown_count,
        shrunk_count,
        entries,
    })
}
