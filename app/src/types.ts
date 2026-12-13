export type Lang = "tr" | "en";

export const EQ_FREQUENCIES = [
  31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
] as const;

export const EQ_LABELS = [
  "31",
  "62",
  "125",
  "250",
  "500",
  "1k",
  "2k",
  "4k",
  "8k",
  "16k",
] as const;

export interface AudioSettings {
  boostPercent: number;
  bypassed: boolean;
  bassBoostDb: number;
  voiceClarity: boolean;
  eqBands: number[];
  activePresetId: string;
  clippingGuard: boolean;
  safeCeilingDb: number;
}

export interface AudioPreset {
  id: string;
  name: string;
  builtin: boolean;
  boostPercent: number;
  bassBoostDb: number;
  voiceClarity: boolean;
  eqBands: number[];
}

export interface AudioDevice {
  id: string;
  name: string;
  isDefault: boolean;
  kind: "headphones" | "speaker" | "monitor" | "bluetooth" | "audio" | string;
}

export interface ApoStatus {
  installed: boolean;
  configPath: string;
  streamampPath: string;
  includeActive: boolean;
  writable: boolean;
  lastWriteMs: number;
  effectivePreampDb: number;
  guardReductionDb: number;
  error: string | null;
}

export interface PeakData {
  left: number;
  right: number;
  master: number;
  clipping: boolean;
  endpointVolume: number;
  muted: boolean;
}

export interface AppSnapshot {
  settings: AudioSettings;
  language: Lang;
  perDeviceProfiles: boolean;
  activeDeviceId: string | null;
  activeDeviceName: string | null;
  devices: AudioDevice[];
  builtinPresets: AudioPreset[];
  customPresets: AudioPreset[];
  deviceProfileIds: string[];
  apoStatus: ApoStatus;
}

export function boostPercentToDb(percent: number): number {
  const clamped = Math.max(100, Math.min(500, percent));
  return ((clamped - 100) / 400) * 24;
}
