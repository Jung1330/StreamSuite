import React from "react";
import { Activity, Gauge } from "lucide-react";
import { formatSpeed } from "../lib/format";
import { useT, type Language } from "../i18n";

interface StatusBarProps {
  activeCount: number;
  totalSpeedBps: number;
  globalSpeedLimitBps: number;
  onOpenSettings: () => void;
  lang: Language;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  activeCount,
  totalSpeedBps,
  globalSpeedLimitBps,
  onOpenSettings,
  lang,
}) => {
  const t = useT(lang);

  return (
    <footer className="h-9 shrink-0 px-5 border-t border-white/[0.06] bg-[#0b0e14] flex items-center justify-between text-xs text-slate-400">
      <div className="flex items-center gap-4">
        <span className="flex items-center gap-1.5">
          <Activity
            className={`w-3.5 h-3.5 ${
              activeCount > 0 ? "text-sky-400 animate-pulse" : "text-slate-500"
            }`}
          />
          <span className="text-slate-300 font-medium">{activeCount}</span>{" "}
          {t("activeCount")}
        </span>
        <span className="text-slate-600">•</span>
        <span>
          {t("totalSpeed")}:{" "}
          <span className="text-sky-300 font-mono font-medium">
            {formatSpeed(totalSpeedBps)}
          </span>
        </span>
      </div>

      <button
        onClick={onOpenSettings}
        className="flex items-center gap-1.5 hover:text-white transition cursor-pointer"
      >
        <Gauge className="w-3.5 h-3.5 text-slate-400" />
        <span>
          {t("globalLimitShort")}:{" "}
          <span
            className={
              globalSpeedLimitBps > 0
                ? "text-amber-300 font-mono"
                : "text-slate-300"
            }
          >
            {globalSpeedLimitBps > 0
              ? formatSpeed(globalSpeedLimitBps)
              : t("unlimited")}
          </span>
        </span>
      </button>
    </footer>
  );
};
