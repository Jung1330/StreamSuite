import React, { useEffect, useState } from "react";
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
  Link2,
  ShieldCheck,
  Copy,
} from "lucide-react";
import type { DownloadItem } from "../types/download";
import { api } from "../lib/tauri";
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
  const [speedHistory, setSpeedHistory] = useState<number[]>([]);
  const [hashOpen, setHashOpen] = useState(false);
  const [hashLoading, setHashLoading] = useState(false);
  const [sha256, setSha256] = useState<string | null>(null);
  const [expectedHash, setExpectedHash] = useState("");
  const [hashCopied, setHashCopied] = useState(false);

  useEffect(() => {
    if (item.status === "downloading") {
      setSpeedHistory((prev) => [...prev.slice(-27), item.speed_bps]);
    }
  }, [item.speed_bps, item.status]);

  const handleComputeHash = async () => {
    setHashOpen((v) => !v);
    if (sha256 || hashLoading) return;
    setHashLoading(true);
    try {
      const digest = await api.computeFileHash(item.save_path);
      setSha256(digest);
    } catch {
      setSha256("Error");
    } finally {
      setHashLoading(false);
    }
  };

  const percent =
    item.status === "completed"
      ? 100
      : calcPercent(item.downloaded_size, item.total_size);

  const statusLabel = t(`status_${item.status}` as Parameters<typeof t>[0]);
  const catLabel = t(`cat_${item.category}` as Parameters<typeof t>[0]);

  const handleSaveLimit = () => {
    const kb = Math.max(0, Number(limitKbInput) || 0);
    onSetSpeedLimit(item.id, Math.round(kb * 1024));
    setEditingLimit(false);
  };

  return (
    <div className="rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] hover:border-[#383838] transition-colors px-4 py-3.5 space-y-2.5">
      {/* Top Row */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3
              className="text-[13px] font-semibold text-white truncate max-w-xl"
              title={item.filename}
            >
              {item.filename}
            </h3>
            <span
              className={`text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                item.status === "downloading"
                  ? "bg-white text-black border-white font-bold"
                  : item.status === "completed"
                  ? "bg-[#141414] text-white border-[#333333]"
                  : item.status === "failed"
                  ? "bg-[#1a1010] text-neutral-300 border-[#402222]"
                  : "bg-[#121212] text-neutral-400 border-[#262626]"
              }`}
            >
              {statusLabel}
            </span>
            <span className="text-[11px] text-neutral-500 font-mono">
              {catLabel}
            </span>
            {item.segment_count > 1 && (
              <span className="text-[11px] text-neutral-500 font-mono">
                · {item.segment_count} {t("segments")}
              </span>
            )}
            {item.speed_limit_bps > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#141414] border border-[#2a2a2a] text-neutral-300 font-mono">
                {formatSpeed(item.speed_limit_bps)}
              </span>
            )}
          </div>
          <p className="text-[11px] text-neutral-500 font-mono truncate mt-1" title={item.url}>
            {extractHost(item.url)} · {formatBytes(item.downloaded_size)}
            {item.total_size > 0 ? ` / ${formatBytes(item.total_size)}` : ""}
            {item.total_size > 0 ? ` · ${percent.toFixed(1)}%` : ""}
          </p>
        </div>

        {/* Right Speed + Actions */}
        <div className="flex items-center gap-3 shrink-0">
          {item.status === "downloading" && (
            <div className="text-right font-mono pr-1">
              <div className="text-xs font-semibold text-white">
                {formatSpeed(item.speed_bps)}
              </div>
              <div className="text-[10px] text-neutral-500">
                {formatEta(item.eta_seconds)}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1">
            {item.status === "downloading" && (
              <button
                onClick={() => onPause(item.id)}
                title={t("pause")}
                className="p-1.5 rounded-md bg-[#121212] hover:bg-[#222222] border border-[#242424] text-neutral-300 hover:text-white transition cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
              </button>
            )}
            {(item.status === "paused" || item.status === "queued") && (
              <button
                onClick={() => onResume(item.id)}
                title={t("resume")}
                className="p-1.5 rounded-md bg-[#121212] hover:bg-white border border-[#242424] text-neutral-300 hover:text-black transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
            )}
            {item.status === "failed" && (
              <button
                onClick={() => onRetry(item.id)}
                title={t("retry")}
                className="p-1.5 rounded-md bg-[#121212] hover:bg-white border border-[#242424] text-neutral-300 hover:text-black transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
            {(item.status === "failed" || item.status === "paused") && (
              <button
                onClick={() => onRefreshLink(item.id)}
                title={t("refreshLink")}
                className="p-1.5 rounded-md bg-[#121212] hover:bg-[#222222] border border-[#242424] text-neutral-300 hover:text-white transition cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>
            )}
            {item.status === "completed" && (
              <>
                <button
                  onClick={() => void handleComputeHash()}
                  title={t("verifySha256")}
                  className={`p-1.5 rounded-md border transition cursor-pointer ${
                    hashOpen
                      ? "bg-white text-black border-white"
                      : "bg-[#121212] hover:bg-[#222222] border-[#242424] text-neutral-300 hover:text-white"
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onOpenFile(item.save_path)}
                  title={t("openFile")}
                  className="p-1.5 rounded-md bg-[#121212] hover:bg-white border border-[#242424] text-neutral-300 hover:text-black transition cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button
              onClick={() => api.openDownloadWindow(item.id)}
              title={lang === "en" ? "Open compact window" : "Kompakt pencerede aç"}
              className="p-1.5 rounded-md bg-[#121212] hover:bg-[#222222] border border-[#242424] text-neutral-300 hover:text-white transition cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => onOpenFolder(item.save_path)}
              title={t("openFolder")}
              className="p-1.5 rounded-md bg-[#121212] hover:bg-[#222222] border border-[#242424] text-neutral-300 hover:text-white transition cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            {item.status !== "completed" && (
              <button
                onClick={() => {
                  setLimitKbInput(String(Math.round(item.speed_limit_bps / 1024)));
                  setEditingLimit((v) => !v);
                }}
                title={t("speedLimit")}
                className={`p-1.5 rounded-md border transition cursor-pointer ${
                  editingLimit || item.speed_limit_bps > 0
                    ? "bg-white text-black border-white"
                    : "bg-[#121212] hover:bg-[#222222] border-[#242424] text-neutral-300 hover:text-white"
                }`}
              >
                <Gauge className="w-3.5 h-3.5" />
              </button>
            )}
            {item.segments.length > 1 && (
              <button
                onClick={() => setExpanded((v) => !v)}
                title={expanded ? t("hideSegments") : t("showSegments")}
                className="p-1.5 rounded-md bg-[#121212] hover:bg-[#222222] border border-[#242424] text-neutral-400 hover:text-white transition cursor-pointer"
              >
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            <button
              onClick={() => onRemove(item.id, false)}
              title={t("remove")}
              className="p-1.5 rounded-md bg-[#121212] hover:bg-[#222222] border border-[#242424] text-neutral-500 hover:text-white transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline speed limit editor */}
      {editingLimit && (
        <div className="flex items-center gap-2 bg-black border border-[#262626] rounded-md px-3 py-2 text-xs">
          <span className="text-neutral-400">{t("setLimitPrompt")}</span>
          <input
            type="number"
            min={0}
            step={128}
            value={limitKbInput}
            onChange={(e) => setLimitKbInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSaveLimit()}
            className="w-28 px-2.5 py-1 rounded bg-[#0a0a0a] border border-[#333333] text-white font-mono focus:outline-none focus:border-white"
          />
          <button
            onClick={handleSaveLimit}
            className="px-2.5 py-1 rounded bg-white hover:bg-neutral-200 text-black font-semibold cursor-pointer"
          >
            {t("apply")}
          </button>
        </div>
      )}

      {/* Monochrome Multi-Segment Progress Bar */}
      <div className="flex gap-1 h-1.5 w-full">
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
              item.status === "paused"
                ? "bg-neutral-600"
                : item.status === "failed"
                ? "bg-neutral-500"
                : "bg-white";

            return (
              <div
                key={seg.index}
                title={`#${seg.index + 1}: ${segPct.toFixed(1)}% (${formatBytes(
                  seg.downloaded
                )})`}
                className="flex-1 bg-[#1a1a1a] rounded-[2px] overflow-hidden"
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
          <div className="flex-1 bg-[#1a1a1a] rounded-[2px] overflow-hidden">
            <div
              className="h-full bg-white transition-all duration-150"
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
      </div>

      {/* Error Message */}
      {item.error_message && (
        <p className="text-[11px] font-mono text-neutral-300 bg-[#140e0e] border border-[#3a2020] rounded-md px-2.5 py-1.5">
          {item.error_message}
        </p>
      )}

      {/* SHA-256 Checksum Verifier */}
      {hashOpen && item.status === "completed" && (
        <div className="rounded-md bg-black border border-[#242424] p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-neutral-400 font-mono text-[11px]">SHA-256</span>
            {hashLoading ? (
              <span className="text-white font-mono text-[11px]">{t("computingHash")}</span>
            ) : (
              <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                <code className="text-[11px] font-mono text-white truncate">
                  {sha256}
                </code>
                {sha256 && sha256 !== "Error" && (
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(sha256);
                      setHashCopied(true);
                      setTimeout(() => setHashCopied(false), 1500);
                    }}
                    className="px-2 py-0.5 rounded bg-[#181818] hover:bg-white hover:text-black border border-[#2a2a2a] text-[10px] text-neutral-200 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    {hashCopied ? t("hashCopied") : "Copy"}
                  </button>
                )}
              </div>
            )}
          </div>
          {sha256 && sha256 !== "Error" && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={expectedHash}
                onChange={(e) => setExpectedHash(e.target.value)}
                placeholder={t("expectedHashPlaceholder")}
                className="flex-1 px-2.5 py-1 rounded bg-[#0a0a0a] border border-[#262626] text-[11px] font-mono text-white placeholder:text-neutral-600 focus:outline-none focus:border-white"
              />
              {expectedHash.trim().length > 0 && (
                <span
                  className={`text-[11px] font-mono font-semibold px-2 py-1 rounded shrink-0 ${
                    expectedHash.trim().toLowerCase() === sha256.toLowerCase()
                      ? "bg-white text-black"
                      : "bg-[#222222] text-neutral-300 border border-[#444444]"
                  }`}
                >
                  {expectedHash.trim().toLowerCase() === sha256.toLowerCase()
                    ? t("hashMatch")
                    : t("hashMismatch")}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Monochrome Live Speed Sparkline */}
      {item.status === "downloading" && speedHistory.length >= 2 && (
        <div>
          {(() => {
            const max = Math.max(...speedHistory, 1);
            const w = 320;
            const h = 24;
            const pts = speedHistory
              .map((v, idx) => {
                const x = (idx / (speedHistory.length - 1)) * w;
                const y = h - (v / max) * (h - 4) - 2;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(" ");
            const area = `0,${h} ${pts} ${w},${h}`;
            return (
              <svg
                viewBox={`0 0 ${w} ${h}`}
                preserveAspectRatio="none"
                className="w-full h-6 rounded bg-black border border-[#1a1a1a]"
              >
                <polygon points={area} fill="rgba(255, 255, 255, 0.08)" />
                <polyline
                  points={pts}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
              </svg>
            );
          })()}
        </div>
      )}

      {/* Expandable Segment Breakdown */}
      {expanded && item.segments.length > 1 && (
        <div className="pt-1 grid grid-cols-4 sm:grid-cols-8 gap-1.5">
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
                className="rounded bg-black border border-[#1f1f1f] px-2 py-1.5 text-[10px]"
              >
                <div className="flex items-center justify-between text-neutral-500 font-mono mb-1">
                  <span>#{seg.index + 1}</span>
                  <span className="text-white">{segPct.toFixed(0)}%</span>
                </div>
                <div className="h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white"
                    style={{ width: `${segPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
