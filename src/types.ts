export type Language = "tr" | "en";

export type SortField = "name" | "size" | "date";
export type SortDirection = "asc" | "desc";

export interface InstalledProgram {
  id: string;
  name: string;
  publisher: string;
  version: string;
  installDate: string;
  installDateRaw: string;
  estimatedSizeKb: number;
  installLocation: string;
  uninstallString: string;
  quietUninstallString: string;
  registryHive: string;
  registryKey: string;
}

export interface LeftoverItem {
  path: string;
  sizeBytes: number;
  fileCount: number;
  lastModified: string;
  lastModifiedTs: number;
  category: string;
  isDir: boolean;
  matchReason: string;
}

export interface RegistryLeftoverItem {
  hive: string;
  subkey: string;
  fullPath: string;
  displayName: string;
  category: string;
  matchReason: string;
}

export interface DeepScanResult {
  files: LeftoverItem[];
  registryKeys: RegistryLeftoverItem[];
}

export interface UninstallResult {
  exitCode: number | null;
  commandExecuted: string;
  success: boolean;
  message: string;
}

export interface DeleteErrorItem {
  path: string;
  error: string;
}

export interface DeleteResult {
  deleted: string[];
  failed: DeleteErrorItem[];
  freedBytes: number;
  backupDir: string | null;
}

export interface MonitorStatus {
  active: boolean;
  startedAt: string;
  diskEntriesCount: number;
  regEntriesCount: number;
}

export interface SnapshotDiffSession {
  id: string;
  name: string;
  createdAt: string;
  addedPaths: LeftoverItem[];
  modifiedPaths: LeftoverItem[];
  addedRegistryKeys: RegistryLeftoverItem[];
}

export interface UwpApp {
  name: string;
  displayName: string;
  packageFullName: string;
  publisher: string;
  version: string;
  installLocation: string;
  isProtected: boolean;
  protectionReason: string;
}

export interface BrokenShortcutItem {
  shortcutPath: string;
  name: string;
  location: string;
  targetPath: string;
}
