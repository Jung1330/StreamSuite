use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledProgram {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub install_date: String,
    pub install_date_raw: String,
    pub estimated_size_kb: u64,
    pub install_location: String,
    pub uninstall_string: String,
    pub quiet_uninstall_string: String,
    pub registry_hive: String,
    pub registry_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftoverItem {
    pub path: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub last_modified: String,
    pub last_modified_ts: u64,
    pub category: String,
    pub is_dir: bool,
    pub match_reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryLeftoverItem {
    pub hive: String,
    pub subkey: String,
    pub full_path: String,
    pub display_name: String,
    pub category: String,
    pub match_reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeepScanResult {
    pub files: Vec<LeftoverItem>,
    pub registry_keys: Vec<RegistryLeftoverItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallResult {
    pub exit_code: Option<i32>,
    pub command_executed: String,
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteErrorItem {
    pub path: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub deleted: Vec<String>,
    pub failed: Vec<DeleteErrorItem>,
    pub freed_bytes: u64,
    pub backup_dir: Option<String>,
}

// --- Install Monitor (Snapshot & Diff) ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorStatus {
    pub active: bool,
    pub started_at: String,
    pub disk_entries_count: usize,
    pub reg_entries_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDiffSession {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub added_paths: Vec<LeftoverItem>,
    pub modified_paths: Vec<LeftoverItem>,
    pub added_registry_keys: Vec<RegistryLeftoverItem>,
}

// --- Windows Store / UWP Apps ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UwpApp {
    pub name: String,
    pub display_name: String,
    pub package_full_name: String,
    pub publisher: String,
    pub version: String,
    pub install_location: String,
    pub is_protected: bool,
    pub protection_reason: String,
}

// --- Broken Shortcuts (.lnk) ---

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrokenShortcutItem {
    pub shortcut_path: String,
    pub name: String,
    pub location: String,
    pub target_path: String,
}
