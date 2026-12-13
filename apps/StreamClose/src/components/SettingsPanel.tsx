import { Activity, BatteryWarning, Clock, Power, Sliders } from "lucide-react";
import { SessionConfig, SessionEvent } from "../types";
import { Translations } from "../i18n/translations";

interface SettingsPanelProps {
  config: SessionConfig;
  autostartEnabled: boolean;
  events: SessionEvent[];
  t: Translations;
  onTogglePowerPlan: () => void;
  onToggleAutoStartBattery: () => void;
  onToggleAutostartWindows: () => void;
  onChangePollInterval: (secs: number) => void;
}

export function SettingsPanel({
  config,
  autostartEnabled,
  events,
  t,
  onTogglePowerPlan,
  onToggleAutoStartBattery,
  onToggleAutostartWindows,
  onChangePollInterval,
}: SettingsPanelProps) {
  const formatEventKind = (kind: string) => {
    switch (kind) {
      case "closed":
        return { label: t.evClosed, cls: "text-rose-300 bg-rose-500/15" };
      case "blocked":
        return { label: t.evBlocked, cls: "text-amber-300 bg-amber-500/15" };
      case "eco_on":
        return { label: t.evEcoOn, cls: "text-cyan-300 bg-cyan-500/15" };
      case "eco_off":
        return { label: t.evEcoOff, cls: "text-zinc-300 bg-zinc-800" };
      case "power_plan":
        return { label: t.evPowerPlan, cls: "text-emerald-300 bg-emerald-500/15" };
      case "auto_start":
        return { label: t.evAutoStart, cls: "text-emerald-300 bg-emerald-500/15" };
      default:
        return { label: kind, cls: "text-zinc-300 bg-zinc-800" };
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4">
      {/* Settings Section */}
      <div>
        <div className="mb-3 flex items-center gap-2">
          <Sliders className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-zinc-100">
            {t.settingsTitle}
          </h3>
        </div>

        <div className="space-y-2.5">
          <ToggleRow
            icon={<Power className="h-4 w-4 text-emerald-400" />}
            title={t.switchPowerPlan}
            desc={t.switchPowerPlanDesc}
            checked={config.switchPowerPlan}
            onChange={onTogglePowerPlan}
          />
          <ToggleRow
            icon={<BatteryWarning className="h-4 w-4 text-amber-400" />}
            title={t.autoStartOnBattery}
            desc={t.autoStartOnBatteryDesc}
            checked={config.autoStartOnBattery}
            onChange={onToggleAutoStartBattery}
          />
          <ToggleRow
            icon={<Clock className="h-4 w-4 text-sky-400" />}
            title={t.autostartWindows}
            desc={t.autostartWindowsDesc}
            checked={autostartEnabled}
            onChange={onToggleAutostartWindows}
          />

          <div className="flex items-center justify-between rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2.5">
            <span className="text-xs font-medium text-zinc-300">
              {t.pollInterval}
            </span>
            <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
              {[3, 4, 5].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onChangePollInterval(sec)}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs transition-colors cursor-pointer ${
                    config.pollIntervalSecs === sec
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {sec} {t.seconds}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Live Activity Log */}
      <div className="border-t border-zinc-800/80 pt-3.5">
        <div className="mb-2 flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" />
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            {t.activityLog}
          </h4>
        </div>

        <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-zinc-800/60 bg-zinc-950/60 p-2.5">
          {events.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              {t.noEvents}
            </p>
          ) : (
            events.map((ev, idx) => {
              const badge = formatEventKind(ev.kind);
              const timeStr = new Date(ev.timestampUnix * 1000).toLocaleTimeString(
                [],
                { hour: "2-digit", minute: "2-digit", second: "2-digit" }
              );
              return (
                <div
                  key={`${ev.timestampUnix}-${ev.appName}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg bg-zinc-900/60 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[10px] text-zinc-500">
                      {timeStr}
                    </span>
                    <span className="truncate font-mono font-medium text-zinc-200">
                      {ev.appName}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

interface ToggleRowProps {
  icon: React.ReactNode;
  title: string;
  desc: string;
  checked: boolean;
  onChange: () => void;
}

function ToggleRow({ icon, title, desc, checked, onChange }: ToggleRowProps) {
  return (
    <button
      type="button"
      onClick={onChange}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3 py-2.5 text-left transition-colors hover:border-zinc-700 cursor-pointer"
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 shrink-0">{icon}</div>
        <div>
          <div className="text-xs font-medium text-zinc-200">{title}</div>
          <div className="text-[11px] text-zinc-500">{desc}</div>
        </div>
      </div>
      <div
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? "bg-emerald-500" : "bg-zinc-700"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-4.5" : "translate-x-0.5"
          }`}
        />
      </div>
    </button>
  );
}
