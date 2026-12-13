export type WallpaperKind = "video" | "image" | "html" | "builtin";

export type Language = "tr" | "en";

export type FitMode = "cover" | "contain" | "fill";

export type PauseReason = "none" | "manual" | "fullscreen" | "maximized" | "battery";

export interface WallpaperItem {
  id: string;
  name: string;
  kind: WallpaperKind;
  source: string;
  mediaUrl: string | null;
  favorite: boolean;
  builtin: boolean;
  addedAt: number;
  extension: string | null;
}

export interface MonitorInfo {
  id: string;
  index: number;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isPrimary: boolean;
}

export interface PlaybackSettings {
  speed: number;
  volume: number;
  muted: boolean;
  fit: FitMode;
}

export interface AppSettings {
  language: Language;
  pauseOnFullscreen: boolean;
  pauseOnMaximized: boolean;
  pauseOnBattery: boolean;
  playback: PlaybackSettings;
  minimizeToTray: boolean;
}

export interface LibraryData {
  version: number;
  wallpapers: WallpaperItem[];
  assignments: Record<string, string>;
  settings: AppSettings;
}

export interface EngineStatus {
  activeMonitors: string[];
  isRunning: boolean;
  isPaused: boolean;
  manualPaused: boolean;
  pauseReason: PauseReason;
  onBattery: boolean;
  fullscreenDetected: boolean;
  maximizedDetected: boolean;
  desktopMode: string;
}

export interface BootstrapState {
  library: LibraryData;
  monitors: MonitorInfo[];
  status: EngineStatus;
}

export interface MonitorRenderPayload {
  monitorId: string;
  wallpaper: WallpaperItem | null;
  playback: PlaybackSettings;
  paused: boolean;
  language: Language;
}

export interface PauseStateEvent {
  paused: boolean;
  reason: PauseReason;
}
