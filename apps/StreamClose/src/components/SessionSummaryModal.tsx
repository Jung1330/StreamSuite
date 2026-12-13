import { CheckCircle2, Leaf, Power, ShieldCheck, Timer, X } from "lucide-react";
import { SessionSummary } from "../types";
import { Translations, formatDuration } from "../i18n/translations";

interface SessionSummaryModalProps {
  summary: SessionSummary | null;
  t: Translations;
  onClose: () => void;
}

export function SessionSummaryModal({
  summary,
  t,
  onClose,
}: SessionSummaryModalProps) {
  if (!summary) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-100">
                {t.summaryTitle}
              </h3>
              <p className="text-xs text-zinc-400">{t.summarySubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-2.5">
          <StatRow
            icon={<Timer className="h-4 w-4 text-zinc-400" />}
            label={t.summaryDuration}
            value={formatDuration(summary.durationSecs)}
          />
          <StatRow
            icon={<Power className="h-4 w-4 text-rose-400" />}
            label={t.summaryClosed}
            value={String(summary.initialClosedCount)}
          />
          <StatRow
            icon={<ShieldCheck className="h-4 w-4 text-emerald-400" />}
            label={t.summaryBlocked}
            value={String(summary.relaunchBlockedCount)}
            highlight
          />
          <StatRow
            icon={<Leaf className="h-4 w-4 text-cyan-400" />}
            label={t.summaryEcoRestored}
            value={String(summary.ecoRestoredPids)}
          />
          <StatRow
            icon={<Power className="h-4 w-4 text-amber-400" />}
            label={t.summaryPowerRestored}
            value={summary.powerPlanRestored ? t.yes : t.no}
          />
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-xl bg-emerald-500 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 cursor-pointer"
        >
          {t.closeModal}
        </button>
      </div>
    </div>
  );
}

function StatRow({
  icon,
  label,
  value,
  highlight = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
        highlight
          ? "border-emerald-500/30 bg-emerald-500/10"
          : "border-zinc-800/80 bg-zinc-900/60"
      }`}
    >
      <div className="flex items-center gap-2 text-xs text-zinc-300">
        {icon}
        <span>{label}</span>
      </div>
      <span
        className={`font-mono text-sm font-semibold tabular-nums ${
          highlight ? "text-emerald-300" : "text-zinc-100"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
