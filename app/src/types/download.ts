export type DownloadStatus =
  | "queued"
  | "downloading"
  | "paused"
  | "completed"
  | "failed";

export type Category =
  | "programs"
  | "videos"
  | "archives"
  | "documents"
  | "music"
  | "other";

export interface SegmentState {
  index: number;
  start: number;
  end: number;
  downloaded: number;
  completed: boolean;
}

export interface CustomHeaders {
  cookie?: string | null;
  referer?: string | null;
  user_agent?: string | null;
  extra: Record<string, string>;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  save_path: string;
  part_path: string;
  category: Category;
  status: DownloadStatus;
  total_size: number;
  downloaded_size: number;
  speed_bps: number;
  eta_seconds: number | null;
  accept_ranges: boolean;
  segment_count: number;
  segments: SegmentState[];
  speed_limit_bps: number;
  headers: CustomHeaders;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export type PostAction = "none" | "sleep" | "shutdown";

export interface AppSettings {
  download_dir: string;
  default_segments: number;
  global_speed_limit_bps: number;
  auto_categorize: boolean;
  max_concurrent_downloads: number;
  language: "tr" | "en";
  minimize_to_tray: boolean;
  api_port: number;
  confirm_browser_downloads: boolean;
  start_with_windows: boolean;
  start_minimized: boolean;
  auto_resume_on_startup: boolean;
  clipboard_monitor: boolean;
  play_sound_on_complete: boolean;
  max_retries: number;
  proxy_url: string;
  post_action: PostAction;
}

export interface BatchLinkItem {
  url: string;
  filename?: string | null;
  referer?: string | null;
}

export interface BatchAddFailure {
  url: string;
  error: string;
}

export interface BatchAddResult {
  succeeded: number;
  failed: BatchAddFailure[];
}

export interface MediaFormatOption {
  format_id: string;
  label: string;
  resolution: string;
  ext: string;
  filesize: number;
  is_audio_only: boolean;
}

export interface DownloadPromptPayload {
  url: string;
  filename: string;
  total_size: number;
  accept_ranges: boolean;
  category: Category;
  save_dir: string;
  cookie?: string | null;
  referer?: string | null;
  user_agent?: string | null;
  formats?: MediaFormatOption[];
  format_id?: string | null;
  is_audio_only?: boolean;
}

export interface AddDownloadRequest {
  url: string;
  filename?: string;
  save_dir?: string;
  segments?: number;
  speed_limit_bps?: number;
  cookie?: string;
  referer?: string;
  user_agent?: string;
  auto_start?: boolean;
  format_id?: string;
  is_audio_only?: boolean;
}

export interface ProbeResult {
  url: string;
  filename: string;
  total_size: number;
  accept_ranges: boolean;
  content_type: string | null;
  category: Category;
}

export interface DownloadProgressEvent {
  id: string;
  status: DownloadStatus;
  downloaded_size: number;
  total_size: number;
  speed_bps: number;
  eta_seconds: number | null;
  segments: SegmentState[];
  error_message: string | null;
}

export type FilterView =
  | "all"
  | "downloading"
  | "completed"
  | "paused"
  | "failed"
  | `cat:${Category}`;
