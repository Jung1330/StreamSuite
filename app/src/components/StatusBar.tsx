import React from "react";
import { Gauge, Power } from "lucide-react";
import type { PostAction } from "../types/download";
import { formatSpeed } from "../lib/format";
import { useT, type Language } from "../i18n";

interface StatusBarProps {
  activeCount: number;
  totalSpeedBps: number;
  globalSpeedLimitBps: number;
  apiPort: number;
  postAction: PostAction;
  onChangePostAction: (action: PostAction) => void;
  onOpenSettings: () => void;
  lang: Language;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  activeCount,
  totalSpeedBps,
  globalSpeedLimitBps,
  apiPort,
  postAction,
  onChangePostAction,
  onOpenSettings,
  lang,
}) => {
  const t = useT(lang);

  return (
    <footer className="h-8 shrink-0 px-7 border-t border-[#1f1f1f] bg-black flex items-center justify-between text-[11px] font-mono text-neutral-500 gap-4">
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-neutral-400">
          <span className="w-1.5 h-1.5 rounded-full bg-white" />
          127.0.0.1:{apiPort}
        </span>
        <span>·</span>
        <span>
          <span className="text-white">{activeCount}</span> {t("activeCount")}
        </span>
        <span>·</span>
        <span className="text-white">{formatSpeed(totalSpeedBps)}</span>
      </div>

      <div className="flex items-center gap-4">
        <label className="flex items-center gap-1.5 text-neutral-500">
          <Power className={`w-3 h-3 ${postAction !== "none" ? "text-white" : "text-neutral-600"}`} />
          <span>{t("postActionLabel")}:</span>
          <select
            value={postAction}
            onChange={(e) => onChangePostAction(e.target.value as PostAction)}
            className="bg-black text-white focus:outline-none cursor-pointer"
          >
            <option value="none">{t("postAction_none")}</option>
            <option value="sleep">{t("postAction_sleep")}</option>
            <option value="shutdown">{t("postAction_shutdown")}</option>
          </select>
        </label>

        <span className="text-neutral-800">|</span>

        <button
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 hover:text-white transition cursor-pointer"
        >
          <Gauge className="w-3 h-3" />
          <span>
            {t("globalLimitShort")}:{" "}
            <span className="text-white">
              {globalSpeedLimitBps > 0
                ? formatSpeed(globalSpeedLimitBps)
                : t("unlimited")}
            </span>
          </span>
        </button>
      </div>
    </footer>
  );
};
