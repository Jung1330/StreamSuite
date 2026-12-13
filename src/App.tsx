import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as isAutostartEnabled,
} from "@tauri-apps/plugin-autostart";

import {
  BatteryStatus,
  Language,
  PresetProfile,
  RunningApp,
  SessionConfig,
  SessionStatus,
  SessionSummary,
} from "./types";
import { translations } from "./i18n/translations";
import { Header } from "./components/Header";
import { BatterySessionCard } from "./components/BatterySessionCard";
import { ProfileBar } from "./components/ProfileBar";
import { AppListPanel } from "./components/AppListPanel";
import { RunningAppsPicker } from "./components/RunningAppsPicker";
import { SettingsPanel } from "./components/SettingsPanel";
import { SessionSummaryModal } from "./components/SessionSummaryModal";

const DEFAULT_BATTERY: BatteryStatus = {
  percent: null,
  isCharging: false,
  onAcPower: true,
  hasBattery: false,
  remainingSeconds: null,
  powerSaverActive: false,
};

const DEFAULT_CONFIG: SessionConfig = {
  closeList: [],
  ecoList: [],
  activeProfile: "battery",
  pollIntervalSecs: 4,
  switchPowerPlan: true,
  autoStartOnBattery: false,
  language: "tr",
};

const DEFAULT_SESSION: SessionStatus = {
  active: false,
  startedAtUnix: null,
  elapsedSecs: 0,
  initialClosedCount: 0,
  relaunchBlockedCount: 0,
  ecoThrottledPids: 0,
  ecoThrottledApps: [],
  powerPlanSwitched: false,
  events: [],
};

export default function App() {
  const [config, setConfig] = useState<SessionConfig>(DEFAULT_CONFIG);
  const [battery, setBattery] = useState<BatteryStatus>(DEFAULT_BATTERY);
  const [session, setSession] = useState<SessionStatus>(DEFAULT_SESSION);
  const [runningApps, setRunningApps] = useState<RunningApp[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [busySession, setBusySession] = useState(false);
  const [autostart, setAutostart] = useState(false);
  const [summary, setSummary] = useState<SessionSummary | null>(null);

  const lang: Language = config.language === "en" ? "en" : "tr";
  const t = translations[lang];

  const refreshApps = useCallback(async () => {
    setLoadingApps(true);
    try {
      const apps = await invoke<RunningApp[]>("cmd_get_running_apps");
      setRunningApps(apps);
    } catch {
      // Running outside Tauri preview
    } finally {
      setLoadingApps(false);
    }
  }, []);

  const refreshBattery = useCallback(async () => {
    try {
      const status = await invoke<BatteryStatus>("cmd_get_battery_status");
      setBattery(status);
    } catch {
      // ignore in browser preview
    }
  }, []);

  const persistConfig = useCallback(async (next: SessionConfig) => {
    setConfig(next);
    try {
      const saved = await invoke<SessionConfig>("cmd_update_config", {
        config: next,
      });
      setConfig(saved);
    } catch {
      // ignore in browser preview
    }
  }, []);

  // Initial load + Tauri backend event listeners
  useEffect(() => {
    (async () => {
      try {
        const [cfg, st, bat] = await Promise.all([
          invoke<SessionConfig>("cmd_get_config"),
          invoke<SessionStatus>("cmd_get_session_status"),
          invoke<BatteryStatus>("cmd_get_battery_status"),
        ]);
        setConfig(cfg);
        setSession(st);
        setBattery(bat);
      } catch {
        // ignore in browser preview
      }
      try {
        const enabled = await isAutostartEnabled();
        setAutostart(enabled);
      } catch {
        // ignore
      }
      refreshApps();
    })();

    let unlistenUpdate: (() => void) | undefined;
    let unlistenStop: (() => void) | undefined;

    listen<SessionStatus>("session-updated", (event) => {
      setSession(event.payload);
    }).then((fn) => {
      unlistenUpdate = fn;
    });

    listen<SessionSummary>("session-stopped", (event) => {
      setSummary(event.payload);
    }).then((fn) => {
      unlistenStop = fn;
    });

    return () => {
      unlistenUpdate?.();
      unlistenStop?.();
    };
  }, [refreshApps]);

  // Poll battery status every 10s
  useEffect(() => {
    const id = window.setInterval(refreshBattery, 10_000);
    return () => window.clearInterval(id);
  }, [refreshBattery]);

  // Smooth 1s elapsed timer while session is active
  useEffect(() => {
    if (!session.active) return;
    const id = window.setInterval(() => {
      setSession((prev) =>
        prev.active ? { ...prev, elapsedSecs: prev.elapsedSecs + 1 } : prev
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [session.active]);

  const handleStartSession = async () => {
    setBusySession(true);
    try {
      const st = await invoke<SessionStatus>("cmd_start_session");
      setSession(st);
      refreshApps();
      refreshBattery();
    } finally {
      setBusySession(false);
    }
  };

  const handleStopSession = async () => {
    setBusySession(true);
    try {
      const sum = await invoke<SessionSummary>("cmd_stop_session");
      setSummary(sum);
      const st = await invoke<SessionStatus>("cmd_get_session_status");
      setSession(st);
      refreshApps();
      refreshBattery();
    } finally {
      setBusySession(false);
    }
  };

  const handleSelectProfile = (profile: PresetProfile) => {
    persistConfig({
      ...config,
      activeProfile: profile.id,
      closeList: [...profile.closeList],
      ecoList: [...profile.ecoList],
    });
  };

  const handleAddClose = (exeName: string) => {
    const norm = exeName.trim().toLowerCase();
    if (!norm || config.closeList.includes(norm)) return;
    persistConfig({
      ...config,
      activeProfile: null,
      closeList: [...config.closeList, norm],
      ecoList: config.ecoList.filter((e) => e !== norm),
    });
  };

  const handleRemoveClose = (exeName: string) => {
    persistConfig({
      ...config,
      activeProfile: null,
      closeList: config.closeList.filter((e) => e !== exeName),
    });
  };

  const handleAddEco = (exeName: string) => {
    const norm = exeName.trim().toLowerCase();
    if (!norm || config.ecoList.includes(norm)) return;
    persistConfig({
      ...config,
      activeProfile: null,
      ecoList: [...config.ecoList, norm],
      closeList: config.closeList.filter((e) => e !== norm),
    });
  };

  const handleRemoveEco = (exeName: string) => {
    persistConfig({
      ...config,
      activeProfile: null,
      ecoList: config.ecoList.filter((e) => e !== exeName),
    });
  };

  const handleToggleAutostartWindows = async () => {
    try {
      if (autostart) {
        await disableAutostart();
        setAutostart(false);
      } else {
        await enableAutostart();
        setAutostart(true);
      }
    } catch {
      // ignore if outside desktop runtime
    }
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
        <Header
          lang={lang}
          t={t}
          sessionActive={session.active}
          onChangeLang={(nextLang) =>
            persistConfig({ ...config, language: nextLang })
          }
        />

        <BatterySessionCard
          battery={battery}
          session={session}
          lang={lang}
          t={t}
          busy={busySession}
          onStart={handleStartSession}
          onStop={handleStopSession}
        />

        <ProfileBar
          activeProfile={config.activeProfile}
          t={t}
          onSelectProfile={handleSelectProfile}
        />

        {/* Dual Lists: Keep Closed + EcoQoS */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <AppListPanel
            variant="close"
            items={config.closeList}
            t={t}
            onAdd={handleAddClose}
            onRemove={handleRemoveClose}
          />
          <AppListPanel
            variant="eco"
            items={config.ecoList}
            activeHighlighted={session.ecoThrottledApps}
            t={t}
            onAdd={handleAddEco}
            onRemove={handleRemoveEco}
          />
        </div>

        {/* Bottom Grid: Running Apps Picker + Power Settings & Activity Log */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <RunningAppsPicker
            apps={runningApps}
            closeList={config.closeList}
            ecoList={config.ecoList}
            loading={loadingApps}
            t={t}
            onRefresh={refreshApps}
            onAddClose={handleAddClose}
            onAddEco={handleAddEco}
          />

          <SettingsPanel
            config={config}
            autostartEnabled={autostart}
            events={session.events}
            t={t}
            onTogglePowerPlan={() =>
              persistConfig({
                ...config,
                switchPowerPlan: !config.switchPowerPlan,
              })
            }
            onToggleAutoStartBattery={() =>
              persistConfig({
                ...config,
                autoStartOnBattery: !config.autoStartOnBattery,
              })
            }
            onToggleAutostartWindows={handleToggleAutostartWindows}
            onChangePollInterval={(secs) =>
              persistConfig({ ...config, pollIntervalSecs: secs })
            }
          />
        </div>

        <footer className="pb-2 text-center text-[11px] text-zinc-500">
          {t.trayHint}
        </footer>
      </div>

      <SessionSummaryModal
        summary={summary}
        t={t}
        onClose={() => setSummary(null)}
      />
    </div>
  );
}
