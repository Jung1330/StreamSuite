import {
  Battery,
  BatteryCharging,
  Leaf,
  Play,
  Plug,
  ShieldAlert,
  Square,
  Timer,
  Zap,
} from "lucide-react";
import { BatteryStatus, Language, SessionStatus } from "../types";
import {
  Translations,
  formatDuration,
  formatRemaining,
} from "../i18n/translations";

interface BatterySessionCardProps {
  battery: BatteryStatus;
  session: SessionStatus;
  lang: Language;
  t: Translations;
  busy: boolean;
  onStart: () => void;
  onStop: () => void;
}

export function BatterySessionCard({
  battery,
  session,
  lang,
  t,
  busy,
  onStart,
  onStop,
}: BatterySessionCardProps) {
  const pct = battery.percent ?? 100;
  const barColor =
    pct <= 20
      ? "bg-rose-500"
      : pct <= 45
      ? "bg-amber-400"
      : "bg-emerald-400";

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border p-5 transition-all duration-300 ${
        session.active
          ? "border-emerald-500/35 bg-gradient-to-br from-emerald-950/30 via-zinc-900/95 to-zinc-950 shadow-[0_0_40px_-15px_rgba(16,185,129,0.35)]"
          : "border-zinc-800/90 bg-gradient-to-br from-zinc-900/90 via-zinc-900/70 to-zinc-950"
      }`}
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        {/* Battery Telemetry */}
        <div className="flex flex-1 flex-col gap-3">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-400">
            {battery.isCharging ? (
              <BatteryCharging className="h-4 w-4 text-emerald-400" />
            ) : battery.hasBattery ? (
              <Battery className="h-4 w-4 text-emerald-400" />
            ) : (
              <Plug className="h-4 w-4 text-sky-400" />
            )}
            <span>{t.batteryTitle}</span>
            {(battery.powerSaverActive || session.powerPlanSwitched) && (
              <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-emerald-300 ring-1 ring-emerald-500/30">
                <Leaf className="h-3 w-3" />
                {t.powerSaverOn}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-4xl font-bold tracking-tight text-zinc-50 tabular-nums">
                {battery.hasBattery && battery.percent !== null
                  ? `${battery.percent}%`
                  : "AC"}
              </span>
              <span className="text-sm font-medium text-zinc-400">
                {!battery.hasBattery
                  ? t.desktopPc
                  : battery.isCharging
                  ? t.charging
                  : battery.onAcPower
                  ? t.acPower
                  : t.onBattery}
              </span>
            </div>

            {battery.hasBattery && !battery.onAcPower && (
              <div className="flex items-center gap-1.5 text-sm text-zinc-400">
                <Timer className="h-4 w-4 text-zinc-500" />
                <span>{t.remainingTime}:</span>
                <span className="font-medium text-zinc-200">
                  {formatRemaining(battery.remainingSeconds, lang)}
                </span>
              </div>
            )}
          </div>

          {battery.hasBattery && (
            <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-zinc-800/90">
              <div
                className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
              />
            </div>
          )}
        </div>

        {/* Primary Session CTA */}
        <div className="flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center lg:flex-col lg:items-end">
          <button
            type="button"
            disabled={busy}
            onClick={session.active ? onStop : onStart}
            className={`inline-flex items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-sm font-semibold transition-all duration-200 cursor-pointer disabled:opacity-60 ${
              session.active
                ? "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/25"
                : "bg-emerald-500 text-zinc-950 shadow-[0_0_25px_rgba(16,185,129,0.3)] hover:bg-emerald-400"
            }`}
          >
            {session.active ? (
              <>
                <Square className="h-4 w-4 fill-current" />
                <span>{busy ? t.stopping : t.stopSession}</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>{busy ? t.starting : t.startSession}</span>
              </>
            )}
          </button>

          {session.active && (
            <div className="flex items-center justify-center gap-2 text-xs text-zinc-400 lg:justify-end">
              <Timer className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t.elapsed}:</span>
              <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                {formatDuration(session.elapsedSecs)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Live Session Telemetry Strip */}
      {session.active && (
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-zinc-800/80 pt-4 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-emerald-400" />
            <span className="text-xs font-medium text-emerald-200">
              {t.blockedBanner(session.relaunchBlockedCount)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/60 px-3.5 py-2.5">
            <span className="text-xs text-zinc-400">{t.initialClosed}</span>
            <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
              {session.initialClosedCount}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/60 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Zap className="h-3.5 w-3.5 text-cyan-400" />
              <span>{t.ecoThrottled}</span>
            </div>
            <span className="font-mono text-sm font-semibold text-cyan-300 tabular-nums">
              {session.ecoThrottledPids}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
