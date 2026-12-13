use jwalk::WalkDirGeneric;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FileCategory {
    Video,
    GamesBinaries,
    Archives,
    Images,
    Documents,
    Audio,
    CodeDev,
    Other,
}

impl FileCategory {
    pub fn from_extension(ext: &str) -> Self {
        match ext.to_ascii_lowercase().as_str() {
            "mp4" | "mkv" | "avi" | "mov" | "wmv" | "webm" | "flv" | "m4v" | "m2ts"
            | "mpg" | "mpeg" | "3gp" | "vob" => FileCategory::Video,

            "exe" | "dll" | "msi" | "pak" | "vpk" | "wad" | "bin" | "iso" | "img" | "rom"
            | "so" | "sys" | "appx" | "msix" | "bsp" | "uasset" | "upk" | "rpf" | "vdf"
            | "nsp" | "xci" | "apk" | "ipa" | "dmg" | "vhd" | "vhdx" | "vmdk" => {
                FileCategory::GamesBinaries
            }

            "zip" | "rar" | "7z" | "tar" | "gz" | "bz2" | "xz" | "zst" | "cab" | "lz4"
            | "tgz" | "tbz2" => FileCategory::Archives,

            "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "svg" | "psd" | "ai" | "raw"
            | "cr2" | "nef" | "arw" | "heic" | "heif" | "ico" | "tif" | "tiff" | "dds"
            | "tga" | "exr" => FileCategory::Images,

            "pdf" | "docx" | "doc" | "xlsx" | "xls" | "pptx" | "ppt" | "txt" | "md" | "csv"
            | "epub" | "rtf" | "odt" | "ods" | "odp" | "pages" | "numbers" | "key" => {
                FileCategory::Documents
            }

            "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a" | "wma" | "opus" | "aiff" | "mid"
            | "midi" => FileCategory::Audio,

            "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "rs" | "py" | "cs" | "cpp" | "cc"
            | "c" | "h" | "hpp" | "java" | "kt" | "go" | "rb" | "php" | "swift" | "json"
            | "xml" | "yaml" | "yml" | "toml" | "html" | "htm" | "css" | "scss" | "sql"
            | "sqlite" | "db" | "lock" | "map" | "pdb" | "lib" | "obj" | "o" | "a" | "wasm"
            | "sh" | "ps1" | "bat" | "cmd" => FileCategory::CodeDev,

            _ => FileCategory::Other,
        }
    }

    pub fn all() -> &'static [FileCategory] {
        &[
            FileCategory::Video,
            FileCategory::GamesBinaries,
            FileCategory::Archives,
            FileCategory::Images,
            FileCategory::Documents,
            FileCategory::Audio,
            FileCategory::CodeDev,
            FileCategory::Other,
        ]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProtectionLevel {
    None,
    Warn,
    Protected,
}

/// Normalize a Windows path for system-path protection checks.
pub fn check_protection(path_str: &str) -> ProtectionLevel {
    let cleaned = path_str
        .trim()
        .trim_start_matches(r"\\?\")
        .replace('/', "\\");
    let trimmed = cleaned.trim_end_matches('\\');
    let lower = trimmed.to_ascii_lowercase();

    if lower.len() <= 2 && lower.ends_with(':') {
        return ProtectionLevel::Protected;
    }

    let rest = if lower.len() >= 3 && lower.as_bytes()[1] == b':' && lower.as_bytes()[2] == b'\\' {
        &lower[3..]
    } else {
        lower.as_str()
    };

    if rest.is_empty() {
        return ProtectionLevel::Protected;
    }

    if rest == "windows"
        || rest.starts_with("windows\\")
        || rest == "system volume information"
        || rest.starts_with("system volume information\\")
        || rest == "$recycle.bin"
        || rest.starts_with("$recycle.bin\\")
        || rest == "recovery"
        || rest.starts_with("recovery\\")
        || rest == "boot"
        || rest.starts_with("boot\\")
        || rest == "efi"
        || rest.starts_with("efi\\")
        || rest == "program files"
        || rest == "program files (x86)"
        || rest == "programdata"
        || rest == "users"
        || rest == "perflogs"
        || rest == "pagefile.sys"
        || rest == "hiberfil.sys"
        || rest == "swapfile.sys"
        || rest == "bootmgr"
        || rest == "bootnxt"
    {
        return ProtectionLevel::Protected;
    }

    if rest.starts_with("program files\\")
        || rest.starts_with("program files (x86)\\")
        || rest.starts_with("programdata\\")
        || rest.contains("\\appdata\\")
    {
        return ProtectionLevel::Warn;
    }

    ProtectionLevel::None
}

#[derive(Debug, Clone)]
pub struct ArenaNode {
    pub id: usize,
    pub parent: Option<usize>,
    pub name: String,
    pub path: String,
    pub extension: String,
    pub is_dir: bool,
    pub size: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub last_touched: u64,
    pub category: FileCategory,
    pub children: Vec<usize>,
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScanProgress {
    pub scanned_files: u64,
    pub scanned_dirs: u64,
    pub scanned_bytes: u64,
    pub skipped_count: u64,
    pub current_path: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeItem {
    pub id: usize,
    pub name: String,
    pub path: String,
    pub extension: String,
    pub is_dir: bool,
    pub size: u64,
    pub matched_size: u64,
    pub matched_files: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub category: FileCategory,
    pub protection: ProtectionLevel,
    pub percent_of_parent: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct BreadcrumbItem {
    pub id: usize,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeView {
    pub node: NodeItem,
    pub breadcrumbs: Vec<BreadcrumbItem>,
    pub children: Vec<NodeItem>,
    pub total_children: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileItem {
    pub id: usize,
    pub name: String,
    pub path: String,
    pub extension: String,
    pub size: u64,
    pub category: FileCategory,
    pub protection: ProtectionLevel,
    pub last_touched: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct CategoryStat {
    pub category: FileCategory,
    pub size: u64,
    pub file_count: u64,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScanSummary {
    pub root_id: usize,
    pub root_path: String,
    pub total_size: u64,
    pub total_files: u64,
    pub total_dirs: u64,
    pub skipped_count: u64,
    pub duration_ms: u64,
    pub cancelled: bool,
    pub top_files: Vec<FileItem>,
    pub categories: Vec<CategoryStat>,
}

pub struct ScanIndex {
    pub root_path: String,
    pub nodes: Vec<ArenaNode>,
    pub skipped_count: u64,
    pub duration_ms: u64,
    pub top_files: Vec<FileItem>,
    pub categories: Vec<CategoryStat>,
}

impl ScanIndex {
    pub fn build_summary(&self, cancelled: bool) -> ScanSummary {
        let root = &self.nodes[0];
        ScanSummary {
            root_id: 0,
            root_path: self.root_path.clone(),
            total_size: root.size,
            total_files: root.file_count,
            total_dirs: root.dir_count,
            skipped_count: self.skipped_count,
            duration_ms: self.duration_ms,
            cancelled,
            top_files: self.top_files.clone(),
            categories: self.categories.clone(),
        }
    }

    pub fn recompute_stats(&mut self) {
        let mut cat_map: HashMap<FileCategory, (u64, u64)> = HashMap::new();
        for c in FileCategory::all() {
            cat_map.insert(*c, (0, 0));
        }

        let mut heap: BinaryHeap<Reverse<(u64, usize)>> = BinaryHeap::with_capacity(101);
        let mut total_file_bytes: u64 = 0;

        for node in &self.nodes {
            if node.deleted || node.is_dir {
                continue;
            }
            total_file_bytes = total_file_bytes.saturating_add(node.size);
            let entry = cat_map.entry(node.category).or_insert((0, 0));
            entry.0 = entry.0.saturating_add(node.size);
            entry.1 = entry.1.saturating_add(1);

            if node.size > 0 {
                if heap.len() < 100 {
                    heap.push(Reverse((node.size, node.id)));
                } else if let Some(&Reverse((min_sz, _))) = heap.peek() {
                    if node.size > min_sz {
                        heap.pop();
                        heap.push(Reverse((node.size, node.id)));
                    }
                }
            }
        }

        let mut top_ids: Vec<(u64, usize)> = heap.into_iter().map(|Reverse(x)| x).collect();
        top_ids.sort_by(|a, b| b.0.cmp(&a.0));

        self.top_files = top_ids
            .into_iter()
            .map(|(_, id)| {
                let n = &self.nodes[id];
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

        let mut cats: Vec<CategoryStat> = FileCategory::all()
            .iter()
            .map(|&cat| {
                let (sz, cnt) = cat_map.get(&cat).copied().unwrap_or((0, 0));
                let pct = if total_file_bytes > 0 {
                    (sz as f64 / total_file_bytes as f64) * 100.0
                } else {
                    0.0
                };
                CategoryStat {
                    category: cat,
                    size: sz,
                    file_count: cnt,
                    percent: pct,
                }
            })
            .collect();
        cats.sort_by(|a, b| b.size.cmp(&a.size));
        self.categories = cats;
    }

    fn compute_subtree_match(&self, start_id: usize, ext_set: &HashSet<String>) -> (u64, u64) {
        let mut total_sz = 0u64;
        let mut total_files = 0u64;
        let mut stack = vec![start_id];
        while let Some(cid) = stack.pop() {
            let n = &self.nodes[cid];
            if n.deleted {
                continue;
            }
            if n.is_dir {
                stack.extend_from_slice(&n.children);
            } else if ext_set.contains(&n.extension) {
                total_sz = total_sz.saturating_add(n.size);
                total_files = total_files.saturating_add(1);
            }
        }
        (total_sz, total_files)
    }

    pub fn get_node_view(
        &self,
        node_id: usize,
        limit: Option<usize>,
        extensions: Option<&[String]>,
    ) -> Result<NodeView, String> {
        let node = self
            .nodes
            .get(node_id)
            .filter(|n| !n.deleted)
            .ok_or_else(|| "Node not found".to_string())?;

        let ext_set: Option<HashSet<String>> = extensions.and_then(|list| {
            let s: HashSet<String> = list
                .iter()
                .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
                .filter(|e| !e.is_empty())
                .collect();
            if s.is_empty() {
                None
            } else {
                Some(s)
            }
        });

        let mut crumbs = Vec::new();
        let mut curr = Some(node_id);
        while let Some(cid) = curr {
            let cn = &self.nodes[cid];
            crumbs.push(BreadcrumbItem {
                id: cn.id,
                name: cn.name.clone(),
                path: cn.path.clone(),
            });
            curr = cn.parent;
        }
        crumbs.reverse();

        let parent_size = node.size;
        let active_children: Vec<usize> = node
            .children
            .iter()
            .copied()
            .filter(|&cid| !self.nodes[cid].deleted)
            .collect();
        let total_children = active_children.len();
        let take_n = limit.unwrap_or(total_children).min(total_children);

        let mut children: Vec<NodeItem> = active_children
            .into_iter()
            .take(take_n)
            .map(|cid| {
                let c = &self.nodes[cid];
                let (matched_size, matched_files) = match &ext_set {
                    Some(set) => self.compute_subtree_match(cid, set),
                    None => (c.size, c.file_count),
                };
                let pct = if parent_size > 0 {
                    (c.size as f64 / parent_size as f64) * 100.0
                } else {
                    0.0
                };
                NodeItem {
                    id: c.id,
                    name: c.name.clone(),
                    path: c.path.clone(),
                    extension: c.extension.clone(),
                    is_dir: c.is_dir,
                    size: c.size,
                    matched_size,
                    matched_files,
                    file_count: c.file_count,
                    dir_count: c.dir_count,
                    category: c.category,
                    protection: check_protection(&c.path),
                    percent_of_parent: pct,
                }
            })
            .collect();

        // When extension filter is active, sort matching items first by matched_size desc
        if ext_set.is_some() {
            children.sort_by(|a, b| {
                b.matched_size
                    .cmp(&a.matched_size)
                    .then_with(|| b.size.cmp(&a.size))
            });
        }

        let (node_matched_sz, node_matched_files) = match &ext_set {
            Some(set) => self.compute_subtree_match(node.id, set),
            None => (node.size, node.file_count),
        };

        let root_size = self.nodes[0].size;
        let node_item = NodeItem {
            id: node.id,
            name: node.name.clone(),
            path: node.path.clone(),
            extension: node.extension.clone(),
            is_dir: node.is_dir,
            size: node.size,
            matched_size: node_matched_sz,
            matched_files: node_matched_files,
            file_count: node.file_count,
            dir_count: node.dir_count,
            category: node.category,
            protection: check_protection(&node.path),
            percent_of_parent: if root_size > 0 {
                (node.size as f64 / root_size as f64) * 100.0
            } else {
                100.0
            },
        };

        Ok(NodeView {
            node: node_item,
            breadcrumbs: crumbs,
            children,
            total_children,
        })
    }

    pub fn get_forgotten_files(&self, min_size_mb: u64, older_than_days: u64) -> Vec<FileItem> {
        let min_bytes = min_size_mb.saturating_mul(1024 * 1024);
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let cutoff = now_secs.saturating_sub(older_than_days.saturating_mul(86_400));

        let mut items: Vec<FileItem> = self
            .nodes
            .iter()
            .filter(|n| {
                !n.deleted
                    && !n.is_dir
                    && n.size >= min_bytes
                    && n.last_touched > 0
                    && n.last_touched <= cutoff
            })
            .map(|n| FileItem {
                id: n.id,
                name: n.name.clone(),
                path: n.path.clone(),
                extension: n.extension.clone(),
                size: n.size,
                category: n.category,
                protection: check_protection(&n.path),
                last_touched: n.last_touched,
            })
            .collect();

        items.sort_by(|a, b| b.size.cmp(&a.size));
        items.truncate(300);
        items
    }

    pub fn mark_deleted(&mut self, node_id: usize) -> Option<u64> {
        let freed = self.mark_deleted_no_recompute(node_id)?;
        self.recompute_stats();
        Some(freed)
    }

    pub fn mark_deleted_no_recompute(&mut self, node_id: usize) -> Option<u64> {
        if node_id == 0 || node_id >= self.nodes.len() || self.nodes[node_id].deleted {
            return None;
        }
        let freed_bytes = self.nodes[node_id].size;
        let freed_files = if self.nodes[node_id].is_dir {
            self.nodes[node_id].file_count
        } else {
            1
        };
        let freed_dirs = if self.nodes[node_id].is_dir {
            self.nodes[node_id].dir_count + 1
        } else {
            0
        };
        let parent_id = self.nodes[node_id].parent;

        let mut stack = vec![node_id];
        while let Some(curr) = stack.pop() {
            if !self.nodes[curr].deleted {
                self.nodes[curr].deleted = true;
                let kids = self.nodes[curr].children.clone();
                stack.extend(kids);
            }
        }

        if let Some(pid) = parent_id {
            self.nodes[pid].children.retain(|&c| c != node_id);
        }

        let mut anc = parent_id;
        while let Some(aid) = anc {
            self.nodes[aid].size = self.nodes[aid].size.saturating_sub(freed_bytes);
            self.nodes[aid].file_count = self.nodes[aid].file_count.saturating_sub(freed_files);
            self.nodes[aid].dir_count = self.nodes[aid].dir_count.saturating_sub(freed_dirs);
            let mut kids = std::mem::take(&mut self.nodes[aid].children);
            kids.sort_by(|&a, &b| self.nodes[b].size.cmp(&self.nodes[a].size));
            self.nodes[aid].children = kids;
            anc = self.nodes[aid].parent;
        }

        Some(freed_bytes)
    }
}

fn display_name_for_path(p: &Path) -> String {
    if let Some(name) = p.file_name().and_then(|s| s.to_str()) {
        if !name.is_empty() {
            return name.to_string();
        }
    }
    p.to_string_lossy().to_string()
}

fn ensure_dir_node(
    nodes: &mut Vec<ArenaNode>,
    dir_map: &mut HashMap<PathBuf, usize>,
    dir_path: &Path,
) -> usize {
    if let Some(&id) = dir_map.get(dir_path) {
        return id;
    }
    let parent_id = match dir_path.parent() {
        Some(parent) if parent != dir_path => {
            if let Some(&pid) = dir_map.get(parent) {
                Some(pid)
            } else {
                Some(ensure_dir_node(nodes, dir_map, parent))
            }
        }
        _ => Some(0),
    };

    let id = nodes.len();
    let name = display_name_for_path(dir_path);
    nodes.push(ArenaNode {
        id,
        parent: parent_id,
        name,
        path: dir_path.to_string_lossy().to_string(),
        extension: String::new(),
        is_dir: true,
        size: 0,
        file_count: 0,
        dir_count: 0,
        last_touched: 0,
        category: FileCategory::Other,
        children: Vec::new(),
        deleted: false,
    });
    if let Some(pid) = parent_id {
        if pid < nodes.len() {
            nodes[pid].children.push(id);
        }
    }
    dir_map.insert(dir_path.to_path_buf(), id);
    id
}

fn system_time_to_epoch(st: Result<SystemTime, std::io::Error>) -> u64 {
    st.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn run_parallel_scan<F>(
    root_str: &str,
    cancel_flag: Arc<AtomicBool>,
    mut on_progress: F,
) -> Result<(ScanIndex, bool), String>
where
    F: FnMut(ScanProgress),
{
    let root_path = PathBuf::from(root_str);
    if !root_path.exists() {
        return Err(format!("Path does not exist: {}", root_str));
    }
    if !root_path.is_dir() {
        return Err(format!("Path is not a directory: {}", root_str));
    }

    let start = Instant::now();
    let scanned_files = Arc::new(AtomicU64::new(0));
    let scanned_dirs = Arc::new(AtomicU64::new(0));
    let scanned_bytes = Arc::new(AtomicU64::new(0));

    let sf_clone = Arc::clone(&scanned_files);
    let sd_clone = Arc::clone(&scanned_dirs);
    let sb_clone = Arc::clone(&scanned_bytes);
    let cancel_clone = Arc::clone(&cancel_flag);

    // client_state holds Option<(size_bytes, last_touched_epoch)>
    let walker = WalkDirGeneric::<((), Option<(u64, u64)>)>::new(&root_path)
        .skip_hidden(false)
        .follow_links(false)
        .sort(false)
        .process_read_dir(move |_depth, _path, _state, children| {
            if cancel_clone.load(Ordering::Relaxed) {
                children.clear();
                return;
            }
            for child_res in children.iter_mut() {
                if let Ok(entry) = child_res {
                    if entry.file_type.is_symlink() {
                        entry.read_children_path = None;
                        entry.client_state = Some((0, 0));
                    } else if entry.file_type.is_dir() {
                        sd_clone.fetch_add(1, Ordering::Relaxed);
                    } else {
                        let (sz, touched) = match entry.metadata() {
                            Ok(m) => {
                                let mod_ts = system_time_to_epoch(m.modified());
                                let acc_ts = system_time_to_epoch(m.accessed());
                                (m.len(), mod_ts.max(acc_ts))
                            }
                            Err(_) => (0, 0),
                        };
                        entry.client_state = Some((sz, touched));
                        sf_clone.fetch_add(1, Ordering::Relaxed);
                        sb_clone.fetch_add(sz, Ordering::Relaxed);
                    }
                }
            }
        });

    let mut nodes: Vec<ArenaNode> = Vec::with_capacity(65_536);
    let mut dir_map: HashMap<PathBuf, usize> = HashMap::with_capacity(8_192);

    let root_display = display_name_for_path(&root_path);
    nodes.push(ArenaNode {
        id: 0,
        parent: None,
        name: root_display,
        path: root_path.to_string_lossy().to_string(),
        extension: String::new(),
        is_dir: true,
        size: 0,
        file_count: 0,
        dir_count: 0,
        last_touched: 0,
        category: FileCategory::Other,
        children: Vec::new(),
        deleted: false,
    });
    dir_map.insert(root_path.clone(), 0);

    let mut skipped_count: u64 = 0;
    let mut last_emit = Instant::now();
    let mut cancelled = false;

    for entry_res in walker {
        if cancel_flag.load(Ordering::Relaxed) {
            cancelled = true;
            break;
        }

        match entry_res {
            Ok(entry) => {
                if entry.depth == 0 || entry.file_type.is_symlink() {
                    continue;
                }

                let full_path = entry.path();

                if last_emit.elapsed() >= Duration::from_millis(120) {
                    on_progress(ScanProgress {
                        scanned_files: scanned_files.load(Ordering::Relaxed),
                        scanned_dirs: scanned_dirs.load(Ordering::Relaxed),
                        scanned_bytes: scanned_bytes.load(Ordering::Relaxed),
                        skipped_count,
                        current_path: full_path.to_string_lossy().to_string(),
                        elapsed_ms: start.elapsed().as_millis() as u64,
                    });
                    last_emit = Instant::now();
                }

                if entry.file_type.is_dir() {
                    ensure_dir_node(&mut nodes, &mut dir_map, &full_path);
                } else {
                    let (sz, touched) = entry.client_state.unwrap_or((0, 0));
                    let parent_id = match full_path.parent() {
                        Some(p) => ensure_dir_node(&mut nodes, &mut dir_map, p),
                        None => 0,
                    };
                    let name = entry.file_name.to_string_lossy().to_string();
                    let ext = Path::new(&name)
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    let category = FileCategory::from_extension(&ext);
                    let id = nodes.len();
                    nodes.push(ArenaNode {
                        id,
                        parent: Some(parent_id),
                        name,
                        path: full_path.to_string_lossy().to_string(),
                        extension: ext,
                        is_dir: false,
                        size: sz,
                        file_count: 1,
                        dir_count: 0,
                        last_touched: touched,
                        category,
                        children: Vec::new(),
                        deleted: false,
                    });
                    nodes[parent_id].children.push(id);
                }
            }
            Err(_) => {
                skipped_count += 1;
            }
        }
    }

    for id in (1..nodes.len()).rev() {
        let size = nodes[id].size;
        let files = nodes[id].file_count;
        let dirs = if nodes[id].is_dir {
            nodes[id].dir_count + 1
        } else {
            0
        };
        if let Some(pid) = nodes[id].parent {
            nodes[pid].size = nodes[pid].size.saturating_add(size);
            nodes[pid].file_count = nodes[pid].file_count.saturating_add(files);
            nodes[pid].dir_count = nodes[pid].dir_count.saturating_add(dirs);
        }
    }

    let sizes: Vec<u64> = nodes.iter().map(|n| n.size).collect();
    for node in &mut nodes {
        if node.is_dir && node.children.len() > 1 {
            node.children.sort_unstable_by(|&a, &b| sizes[b].cmp(&sizes[a]));
        }
    }

    on_progress(ScanProgress {
        scanned_files: nodes[0].file_count,
        scanned_dirs: nodes[0].dir_count,
        scanned_bytes: nodes[0].size,
        skipped_count,
        current_path: root_str.to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
    });

    let mut index = ScanIndex {
        root_path: root_str.to_string(),
        nodes,
        skipped_count,
        duration_ms: start.elapsed().as_millis() as u64,
        top_files: Vec::new(),
        categories: Vec::new(),
    };
    index.recompute_stats();

    Ok((index, cancelled))
}
