import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AddDownloadRequest,
  AppSettings,
  BatchLinkItem,
  DownloadItem,
  DownloadProgressEvent,
  DownloadPromptPayload,
  PostAction,
  ProbeResult,
} from "../types/download";

export const api = {
  getDownloads: () => invoke<DownloadItem[]>("get_downloads"),
  probeUrl: (
    url: string,
    headers?: { cookie?: string; referer?: string; user_agent?: string }
  ) =>
    invoke<ProbeResult>("probe_url", {
      url,
      cookie: headers?.cookie || null,
      referer: headers?.referer || null,
      userAgent: headers?.user_agent || null,
    }),
  addDownload: (request: AddDownloadRequest) =>
    invoke<DownloadItem>("add_download", { request }),
  pauseDownload: (id: string) => invoke<void>("pause_download", { id }),
  resumeDownload: (id: string) => invoke<void>("resume_download", { id }),
  retryDownload: (id: string) => invoke<void>("retry_download", { id }),
  removeDownload: (id: string, deleteFile: boolean) =>
    invoke<void>("remove_download", { id, deleteFile }),
  pauseAll: () => invoke<void>("pause_all"),
  resumeAll: () => invoke<void>("resume_all"),
  setDownloadSpeedLimit: (id: string, limitBps: number) =>
    invoke<void>("set_download_speed_limit", { id, limitBps }),
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),
  openFile: (path: string) => invoke<void>("open_file", { path }),
  openFolder: (path: string) => invoke<void>("open_folder", { path }),
  pickDirectory: () => invoke<string | null>("pick_directory"),
  pickTorrentFile: () => invoke<string | null>("pick_torrent_file"),
  computeFileHash: (path: string) => invoke<string>("compute_file_hash", { path }),
  cancelShutdown: () => invoke<void>("cancel_shutdown"),
  takePendingPrompts: () =>
    invoke<DownloadPromptPayload[]>("take_pending_prompts"),
  takePromptSession: (key: string) =>
    invoke<DownloadPromptPayload | null>("take_prompt_session", { key }),
  openDownloadWindow: (id: string) =>
    invoke<void>("open_download_window", { id }),
  startLinkRefresh: (id: string) => invoke<string>("start_link_refresh", { id }),
  cancelLinkRefresh: () => invoke<void>("cancel_link_refresh"),

  onDownloadAdded: (cb: (item: DownloadItem) => void): Promise<UnlistenFn> =>
    listen<DownloadItem>("download-added", (e) => cb(e.payload)),
  onDownloadUpdated: (cb: (item: DownloadItem) => void): Promise<UnlistenFn> =>
    listen<DownloadItem>("download-updated", (e) => cb(e.payload)),
  onDownloadProgress: (
    cb: (evt: DownloadProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<DownloadProgressEvent>("download-progress", (e) => cb(e.payload)),
  onDownloadRemoved: (cb: (id: string) => void): Promise<UnlistenFn> =>
    listen<{ id: string }>("download-removed", (e) => cb(e.payload.id)),
  onSettingsUpdated: (cb: (s: AppSettings) => void): Promise<UnlistenFn> =>
    listen<AppSettings>("settings-updated", (e) => cb(e.payload)),
  onDownloadPrompt: (
    cb: (p: DownloadPromptPayload) => void
  ): Promise<UnlistenFn> =>
    listen<DownloadPromptPayload>("download-prompt", (e) => cb(e.payload)),
  onRefreshWaiting: (
    cb: (p: { id: string; filename: string; page_url: string }) => void
  ): Promise<UnlistenFn> =>
    listen<{ id: string; filename: string; page_url: string }>(
      "refresh-waiting",
      (e) => cb(e.payload)
    ),
  onRefreshCompleted: (cb: (item: DownloadItem) => void): Promise<UnlistenFn> =>
    listen<DownloadItem>("refresh-completed", (e) => cb(e.payload)),
  onRefreshCancelled: (cb: () => void): Promise<UnlistenFn> =>
    listen("refresh-cancelled", () => cb()),
  onBatchLinks: (cb: (links: BatchLinkItem[]) => void): Promise<UnlistenFn> =>
    listen<BatchLinkItem[]>("batch-links", (e) => cb(e.payload)),
  onPostActionTriggered: (cb: (action: PostAction) => void): Promise<UnlistenFn> =>
    listen<PostAction>("post-action-triggered", (e) => cb(e.payload)),
};
