import React, { useState } from "react";
import {
  Pause,
  Play,
  RotateCcw,
  FolderOpen,
  ExternalLink,
  Trash2,
  ChevronDown,
  ChevronUp,
  Gauge,
  AppWindow,
  Film,
  Archive,
  FileText,
  Music,
  Folder,
  Layers,
  Link2,
} from "lucide-react";
import type { Category, DownloadItem } from "../types/download";
import {
  calcPercent,
  extractHost,
  formatBytes,
  formatEta,
  formatSpeed,
} from "../lib/format";
import { useT, type Language } from "../i18n";

interface DownloadCardProps {
  item: DownloadItem;
  lang: Language;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string, deleteFile: boolean) => void;
  onOpenFile: (path: string) => void;
  onOpenFolder: (path: string) => void;
  onSetSpeedLimit: (id: string, limitBps: number) => void;
  onRefreshLink: (id: string) => void;
}

const CategoryIcon: React.FC<{ category: Category }> = ({ category }) => {
  const cls = "w-5 h-5";
  switch (category) {
    case "programs":
      return <AppWindow className={`${cls} text-violet-400`} />;
    case "videos":
      return <Film className={`${cls} text-sky-400`} />;
    case "archives":
      return <Archive className={`${cls} text-amber-400`} />;
    case "documents":
      return <FileText className={`${cls} text-emerald-400`} />;
    case "music":
      return <Music className={`${cls} text-pink-400`} />;
    default:
      return <Folder className={`${cls} text-slate-400`} />;
  }
};

export const DownloadCard: React.FC<DownloadCardProps> = ({
  item,
  lang,
  onPause,
  onResume,
  onRetry,
  onRemove,
  onOpenFile,
  onOpenFolder,
  onSetSpeedLimit,
  onRefreshLink,
}) => {
  const t = useT(lang);
  const [expanded, setExpanded] = useState(false);
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitKbInput, setLimitKbInput] = useState(
    String(Math.round(item.speed_limit_bps / 1024))
  );

  const percent =
    item.status === "completed"
      ? 100
      : calcPercent(item.downloaded_size, item.total_size);

  const statusStyles: Record<DownloadItem["status"], string> = {
    queued: "bg-slate-500/15 text-slate-300 border-slate-500/25",
    downloading: "bg-sky-500/15 text-sky-300 border-sky-500/30",
    paused: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    failed: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  };

  const statusLabel = t(`status_${item.status}` as Parameters<typeof t>[0]);
  const catLabel = t(`cat_${item.category}` as Parameters<typeof t>[0]);

  const handleSaveLimit = () => {
    const kb = Math.max(0, Number(limitKbInput) || 0);
    onSetSpeedLimit(item.id, Math.round(kb * 1024));
    setEditingLimit(false);
  };

  return (
    <div className="rounded-2xl bg-[#111520] border border-white/[0.06] hover:border-white/[0.11] transition-colors p-4 space-y-3">
      {/* Top Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center shrink-0 mt-0.5">
            <CategoryIcon category={item.category} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3
                className="text-sm font-semibold text-white truncate max-w-md"
                title={item.filename}
              >
                {item.filename}
              </h3>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${statusStyles[item.status]}`}
              >
                {statusLabel}
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.04] text-slate-400 border border-white/[0.05]">
                {catLabel}
              </span>
              {item.segment_count > 1 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20 flex items-center gap-1">
                  <Layers className="w-3 h-3" />
                  {item.segment_count} {t("segments")}
                </span>
              )}
              {item.speed_limit_bps > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 font-mono">
                  {formatSpeed(item.speed_limit_bps)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 truncate mt-0.5" title={item.url}>
              {extractHost(item.url)} • {item.save_path}
            </p>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {item.status === "downloading" && (
            <button
              onClick={() => onPause(item.id)}
              title={t("pause")}
              className="p-2 rounded-lg bg-white/[0.04] hover:bg-amber-500/15 text-slate-300 hover:text-amber-300 transition cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          )}
          {(item.status === "paused" || item.status === "queued") && (
            <button
              onClick={() => onResume(item.id)}
              title={t("resume")}
              className="p-2 rounded-lg bg-white/[0.04] hover:bg-emerald-500/15 text-slate-300 hover:text-emerald-300 transition cursor-pointer"
            >
              <Play className="w-4 h-4" />
            </button>
          )}
          {item.status === "failed" && (
            <button
              onClick={() => onRetry(item.id)}
              title={t("retry")}
              className="p-2 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 text-slate-300 hover:text-sky-300 transition cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          {(item.status === "failed" || item.status === "paused") && (
            <button
              onClick={() => onRefreshLink(item.id)}
              title={t("refreshLink")}
              className="p-2 rounded-lg bg-white/[0.04] hover:bg-violet-500/15 text-slate-300 hover:text-violet-300 transition cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
            </button>
          )}
          {item.status === "completed" && (
            <button
              onClick={() => onOpenFile(item.save_path)}
              title={t("openFile")}
              className="p-2 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 text-slate-300 hover:text-sky-300 transition cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => onOpenFolder(item.save_path)}
            title={t("openFolder")}
            className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 hover:text-white transition cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
          </button>
          {item.status !== "completed" && (
            <button
              onClick={() => {
                setLimitKbInput(String(Math.round(item.speed_limit_bps / 1024)));
                setEditingLimit((v) => !v);
              }}
              title={t("speedLimit")}
              className={`p-2 rounded-lg transition cursor-pointer ${
                editingLimit || item.speed_limit_bps > 0
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 hover:text-white"
              }`}
            >
              <Gauge className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => onRemove(item.id, false)}
            title={t("remove")}
            className="p-2 rounded-lg bg-white/[0.04] hover:bg-rose-500/15 text-slate-400 hover:text-rose-400 transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Inline per-download speed limit editor */}
      {editingLimit && (
        <div className="flex items-center gap-2 bg-white/[0.03] border border-white/[0.07] rounded-xl px-3 py-2 text-xs">
          <span className="text-slate-400">{t("setLimitPrompt")}</span>
          <input
            type="number"
            min={0}
            step={128}
            value={limitKbInput}
            onChange={(e) => setLimitKbInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveLimit()}
            className="w-28 px-2.5 py-1 rounded-lg bg-[#090b10] border border-white/10 text-white font-mono focus:outline-none focus:border-sky-500"
          />
          <button
            onClick={handleSaveLimit}
            className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
          >
            {t("apply")}
          </button>
        </div>
      )}

      {/* Multi-Segment Live Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex gap-1 h-2.5 w-full">
          {item.segments.length > 0 ? (
            item.segments.map((seg) => {
              const segTotal =
                seg.end >= seg.start && item.total_size > 0
                  ? seg.end - seg.start + 1
                  : 0;
              const segPct =
                item.status === "completed" || seg.completed
                  ? 100
                  : segTotal > 0
                  ? Math.min(100, (seg.downloaded / segTotal) * 100)
                  : item.status === "downloading"
                  ? 100
                  : 0;

              const fillClass =
                item.status === "completed"
                  ? "bg-emerald-400"
                  : item.status === "failed"
                  ? "bg-rose-500"
                  : item.status === "paused"
                  ? "bg-amber-400/80"
                  : "bg-gradient-to-r from-sky-500 to-cyan-300";

              return (
                <div
                  key={seg.index}
                  title={`#${seg.index + 1}: ${segPct.toFixed(1)}% (${formatBytes(
                    seg.downloaded
                  )})`}
                  className="flex-1 bg-white/[0.06] rounded-full overflow-hidden"
                >
                  <div
                    className={`h-full transition-all duration-150 ${fillClass} ${
                      item.status === "downloading" && segTotal === 0
                        ? "animate-pulse opacity-60"
                        : ""
                    }`}
                    style={{ width: `${segPct}%` }}
                  />
                </div>
              );
            })
          ) : (
            <div className="flex-1 bg-white/[0.06] rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all duration-150"
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
        </div>

        {/* Stats Row */}
        <div className="flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-3 font-mono">
            <span className="text-slate-200">
              {formatBytes(item.downloaded_size)}
              {item.total_size > 0 ? ` / ${formatBytes(item.total_size)}` : ""}
            </span>
            {item.total_size > 0 && (
              <span className="text-sky-400 font-semibold">
                {percent.toFixed(1)}%
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {item.status === "downloading" && (
              <>
                <span className="font-mono text-emerald-300 font-medium">
                  {formatSpeed(item.speed_bps)}
                </span>
                <span className="text-slate-500">•</span>
                <span className="font-mono text-slate-300">
                  {t("eta")}: {formatEta(item.eta_seconds)}
                </span>
              </>
            )}
            {item.segments.length > 1 && (
              <button
                onClick={() => setExpanded((v) => !v)}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-sky-300 transition cursor-pointer"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    {t("hideSegments")}
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    {t("showSegments")}
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Error Message */}
        {item.error_message && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-2.5 py-1.5">
            {item.error_message}
          </p>
        )}

        {/* Expandable Segment Breakdown */}
        {expanded && item.segments.length > 1 && (
          <div className="pt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {item.segments.map((seg) => {
              const segTotal =
                seg.end >= seg.start ? seg.end - seg.start + 1 : 0;
              const segPct =
                seg.completed || item.status === "completed"
                  ? 100
                  : calcPercent(seg.downloaded, segTotal);
              return (
                <div
                  key={seg.index}
                  className="rounded-lg bg-[#0b0e14] border border-white/[0.05] px-2.5 py-1.5 text-[11px]"
                >
                  <div className="flex items-center justify-between text-slate-400 mb-1">
                    <span className="font-mono">#{seg.index + 1}</span>
                    <span className="font-mono text-sky-300">
                      {segPct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-1 bg-white/[0.06] rounded-full overflow-hidden">
                    <div
                      className={`h-full ${
                        seg.completed ? "bg-emerald-400" : "bg-sky-400"
                      }`}
                      style={{ width: `${segPct}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 font-mono mt-1 truncate">
                    {formatBytes(seg.downloaded)} / {formatBytes(segTotal)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
