export type Language = "tr" | "en";

export interface RunningApp {
  name: string;
  exeName: string;
  pidCount: number;
  memoryMb: number;
  cpuPercent: number;
  ecoQosActive: boolean;
}

export interface BatteryStatus {
  percent: number | null;
  isCharging: boolean;
  onAcPower: boolean;
  hasBattery: boolean;
  remainingSeconds: number | null;
  powerSaverActive: boolean;
}

export interface SessionConfig {
  closeList: string[];
  ecoList: string[];
  activeProfile: string | null;
  pollIntervalSecs: number;
  switchPowerPlan: boolean;
  autoStartOnBattery: boolean;
  language: Language;
}

export interface SessionEvent {
  timestampUnix: number;
  appName: string;
  kind: "closed" | "blocked" | "eco_on" | "eco_off" | "power_plan" | "auto_start" | string;
}

export interface SessionStatus {
  active: boolean;
  startedAtUnix: number | null;
  elapsedSecs: number;
  initialClosedCount: number;
  relaunchBlockedCount: number;
  ecoThrottledPids: number;
  ecoThrottledApps: string[];
  powerPlanSwitched: boolean;
  events: SessionEvent[];
}

export interface SessionSummary {
  durationSecs: number;
  initialClosedCount: number;
  relaunchBlockedCount: number;
  ecoRestoredPids: number;
  ecoAppsCount: number;
  powerPlanRestored: boolean;
}

export interface PresetProfile {
  id: "battery" | "focus" | "gaming";
  closeList: string[];
  ecoList: string[];
}
