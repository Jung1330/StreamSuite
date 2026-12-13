export type FileCategory =
  | "video"
  | "games_binaries"
  | "archives"
  | "images"
  | "documents"
  | "audio"
  | "code_dev"
  | "other";

export type ProtectionLevel = "none" | "warn" | "protected";

export interface DriveInfo {
  name: string;
  mount_point: string;
  file_system: string;
  kind: string;
  total_space: number;
  available_space: number;
  used_space: number;
  used_percent: number;
  is_removable: boolean;
}

export interface ScanProgress {
  scanned_files: number;
  scanned_dirs: number;
  scanned_bytes: number;
  skipped_count: number;
  current_path: string;
  elapsed_ms: number;
}

export interface NodeItem {
  id: number;
  name: string;
  path: string;
  extension: string;
  is_dir: boolean;
  size: number;
  matched_size: number;
  matched_files: number;
  file_count: number;
  dir_count: number;
  category: FileCategory;
  protection: ProtectionLevel;
  percent_of_parent: number;
}

export interface BreadcrumbItem {
  id: number;
  name: string;
  path: string;
}

export interface NodeView {
  node: NodeItem;
  breadcrumbs: BreadcrumbItem[];
  children: NodeItem[];
  total_children: number;
}

export interface FileItem {
  id: number;
  name: string;
  path: string;
  extension: string;
  size: number;
  category: FileCategory;
  protection: ProtectionLevel;
  last_touched: number;
}

export interface CategoryStat {
  category: FileCategory;
  size: number;
  file_count: number;
  percent: number;
}

export interface ScanSummary {
  root_id: number;
  root_path: string;
  total_size: number;
  total_files: number;
  total_dirs: number;
  skipped_count: number;
  duration_ms: number;
  cancelled: boolean;
  top_files: FileItem[];
  categories: CategoryStat[];
}

export interface TrashResult {
  freed_bytes: number;
  deleted_count: number;
  summary: ScanSummary | null;
}

export interface DuplicateGroup {
  hash: string;
  size: number;
  wasted_bytes: number;
  files: FileItem[];
}

export interface DuplicateReport {
  groups: DuplicateGroup[];
  total_groups: number;
  total_duplicate_files: number;
  total_wasted_bytes: number;
  min_size_mb: number;
  duration_ms: number;
}

export interface SnapshotMeta {
  id: string;
  root_path: string;
  created_at_epoch: number;
  total_size: number;
  total_files: number;
  folder_count: number;
}

export interface FolderDiffItem {
  path: string;
  name: string;
  previous_size: number;
  current_size: number;
  delta_bytes: number;
  status: "grew" | "shrunk" | "new" | "removed";
}

export interface SnapshotDiffReport {
  snapshot_id: string;
  snapshot_created_at: number;
  root_path: string;
  previous_total: number;
  current_total: number;
  total_delta: number;
  grown_count: number;
  shrunk_count: number;
  entries: FolderDiffItem[];
}

export type ExtensionFilterKey = "all" | "video" | "archive" | "iso" | "exec";

export type ActiveTab = "treemap" | "top_files" | "types" | "duplicates" | "diff";
export type Lang = "tr" | "en";
