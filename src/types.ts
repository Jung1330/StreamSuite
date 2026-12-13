export type UiLang = "tr" | "en";

export interface AudioDeviceInfo {
  id: string;
  name: string;
  kind: "loopback" | "microphone";
  isDefault: boolean;
}

export interface CaptureConfig {
  sourceKind: "loopback" | "microphone";
  deviceId: string | null;
  sourceLang: string;
  translateEnabled: boolean;
  targetLang: string;
  vadThreshold: number;
  windowSeconds: number;
  modelId: string;
}

export type DisplayMode = "dual" | "translated" | "original";

export interface OverlayConfig {
  displayMode: DisplayMode;
  fontSize: number;
  bgOpacity: number;
  textColor: string;
  translationColor: string;
  maxLines: number;
  visible: boolean;
  locked: boolean;
}

export interface TranscriptEntry {
  id: string;
  timestampMs: number;
  startMs: number;
  endMs: number;
  timeLabel: string;
  original: string;
  translated: string | null;
  sourceLang: string;
  targetLang: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  filename: string;
  sizeMb: number;
  installed: boolean;
  fileSizeBytes: number;
  url: string;
}

export interface EngineStatus {
  engineInstalled: boolean;
  enginePath: string;
  modelsDir: string;
  models: ModelInfo[];
}

export interface DownloadProgress {
  id: string;
  downloaded: number;
  total: number;
  percent: number;
  status: "downloading" | "extracting" | "done" | "error";
  message: string;
}

export interface AudioLevelPayload {
  rms: number;
  speaking: boolean;
}

export interface CaptureStatusPayload {
  running: boolean;
  message: string;
}
