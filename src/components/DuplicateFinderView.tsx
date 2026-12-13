import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2,
  Copy,
  CopyCheck,
  File,
  FolderOpen,
  Loader2,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  DuplicateGroup,
  DuplicateReport,
  FileItem,
  Lang,
  ScanSummary,
  TrashResult,
} from "../types";
import {
  CATEGORY_COLORS,
  formatBytes,
  formatDuration,
  formatNumber,
  translations,
} from "../i18n";

interface DuplicateFinderViewProps {
  lang: Lang;
  onReveal: (path: string) => void;
  onCopyPath: (path: string) => void;
  onRequestTrash: (item: {
    id?: number;
    name: string;
    path: string;
    size: number;
    isDir: boolean;
    protection: FileItem["protection"];
  }) => void;
  onSummaryUpdated: (summary: ScanSummary) => void;
  onToast: (message: string, tone?: "info" | "success" | "error") => void;
}

const MIN_SIZE_OPTIONS = [1, 10, 50, 100];

export const DuplicateFinderView: React.FC<DuplicateFinderViewProps> = ({
  lang,
  onReveal,
  onCopyPath,
  onRequestTrash,
  onSummaryUpdated,
  onToast,
}) => {
  const t = translations[lang];
  const [minSizeMb, setMinSizeMb] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<DuplicateReport | null>(null);
  const [trashingGroupHash, setTrashingGroupHash] = useState<string | null>(
    null
  );

  const runDuplicateScan = async (sizeMb = minSizeMb) => {
    setLoading(true);
    try {
      const res = await invoke<DuplicateReport>("find_duplicates", {
        minSizeMb: sizeMb,
      });
      setReport(res);
    } catch (err) {
      onToast(String(err), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleTrashGroupExtras = async (group: DuplicateGroup) => {
    const extras = group.files
      .slice(1)
      .filter((f) => f.protection !== "protected");
    if (extras.length === 0) return;

    setTrashingGroupHash(group.hash);
    try {
      const res = await invoke<TrashResult>("trash_batch", {
        items: extras.map((f) => ({ node_id: f.id, path: f.path })),
      });
      if (res.summary) {
        onSummaryUpdated(res.summary);
      }
      onToast(
        `${res.deleted_count} ${t.dupBatchTrashed} (${formatBytes(
          res.freed_bytes
        )} ${t.freedLabel})`,
        "success"
      );
      // Remove trashed group from current report cleanly
      setReport((prev) => {
        if (!prev) return prev;
        const remaining = prev.groups.filter((g) => g.hash !== group.hash);
        return {
          ...prev,
          groups: remaining,
          total_groups: remaining.length,
          total_duplicate_files: remaining.reduce(
            (acc, g) => acc + Math.max(0, g.files.length - 1),
            0
          ),
          total_wasted_bytes: remaining.reduce(
            (acc, g) => acc + g.wasted_bytes,
            0
          ),
        };
      });
    } catch (err) {
      onToast(String(err), "error");
    } finally {
      setTrashingGroupHash(null);
    }
  };

  return (
    <div className="flex flex-col h-full gap-3 overflow-hidden">
      {/* Header & Controls */}
      <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 p-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <CopyCheck className="w-4 h-4 text-sky-400" />
            <span>{t.dupTitle}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">{t.dupSubtitle}</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>{t.dupMinSize}</span>
            <div className="flex items-center rounded-lg bg-[#090c13] border border-slate-800 p-0.5">
              {MIN_SIZE_OPTIONS.map((mb) => (
                <button
                  key={mb}
                  onClick={() => setMinSizeMb(mb)}
                  disabled={loading}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    minSizeMb === mb
                      ? "bg-sky-500/25 text-sky-300"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {mb} MB
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => runDuplicateScan(minSizeMb)}
            disabled={loading}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 disabled:opacity-50 text-slate-950 flex items-center gap-1.5 transition-all cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>{loading ? t.dupScanning : t.dupScanBtn}</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
          <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 px-4 py-3 flex items-center justify-between">
            <span className="text-xs text-slate-400">{t.dupGroups}</span>
            <span className="text-base font-bold text-slate-100 tabular-nums">
              {formatNumber(report.total_groups, lang)}
            </span>
          </div>
          <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 px-4 py-3 flex items-center justify-between">
            <span className="text-xs text-slate-400">{t.dupExtras}</span>
            <span className="text-base font-bold text-amber-300 tabular-nums">
              {formatNumber(report.total_duplicate_files, lang)}
            </span>
          </div>
          <div className="rounded-xl bg-[#0e131e] border border-rose-500/25 px-4 py-3 flex items-center justify-between">
            <span className="text-xs text-slate-400">
              {t.dupReclaimable}{" "}
              <span className="text-[10px] text-slate-500">
                ({formatDuration(report.duration_ms)})
              </span>
            </span>
            <span className="text-base font-bold text-rose-400 tabular-nums">
              {formatBytes(report.total_wasted_bytes)}
            </span>
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto space-y-3 pr-1">
        {!report && !loading && (
          <div className="h-full rounded-xl bg-[#0e131e] border border-slate-800/80 flex flex-col items-center justify-center text-slate-400 gap-3 p-8 text-center">
            <CopyCheck className="w-10 h-10 text-sky-400/50" />
            <p className="text-sm max-w-md">{t.dupPromptStart}</p>
          </div>
        )}

        {loading && (
          <div className="h-full rounded-xl bg-[#0e131e] border border-slate-800/80 flex flex-col items-center justify-center text-slate-300 gap-3 p-8">
            <Loader2 className="w-8 h-8 text-sky-400 animate-spin" />
            <p className="text-sm font-medium">{t.dupScanning}</p>
          </div>
        )}

        {report && !loading && report.groups.length === 0 && (
          <div className="h-full rounded-xl bg-[#0e131e] border border-slate-800/80 flex flex-col items-center justify-center text-slate-400 gap-2 p-8 text-center">
            <CheckCircle2 className="w-9 h-9 text-emerald-400/70" />
            <p className="text-sm">{t.dupNoResults}</p>
          </div>
        )}

        {report &&
          !loading &&
          report.groups.map((group) => {
            const extraCount = group.files.length - 1;
            const deletableExtras = group.files
              .slice(1)
              .filter((f) => f.protection !== "protected");
            const isBusy = trashingGroupHash === group.hash;

            return (
              <div
                key={group.hash}
                className="rounded-xl bg-[#0e131e] border border-slate-800/80 overflow-hidden"
              >
                {/* Group Header */}
                <div className="px-4 py-2.5 bg-[#121826] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30 tabular-nums">
                      +{formatBytes(group.wasted_bytes)}
                    </span>
                    <span className="text-xs font-semibold text-slate-200 tabular-nums">
                      {formatBytes(group.size)} × {group.files.length}
                    </span>
                    <span
                      className="text-[10px] font-mono text-slate-500 hidden md:inline"
                      title={group.hash}
                    >
                      SHA-256: {group.hash.slice(0, 14)}…
                    </span>
                  </div>

                  {deletableExtras.length > 0 && (
                    <button
                      onClick={() => handleTrashGroupExtras(group)}
                      disabled={isBusy}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-600/90 hover:bg-rose-500 disabled:opacity-50 text-white flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {t.dupTrashExtrasBtn} ({extraCount})
                      </span>
                    </button>
                  )}
                </div>

                {/* Files in group */}
                <div className="divide-y divide-slate-800/50">
                  {group.files.map((file, idx) => {
                    const isOriginal = idx === 0;
                    const catColor = CATEGORY_COLORS[file.category].hex;
                    return (
                      <div
                        key={file.id}
                        className="px-4 py-2 flex items-center justify-between gap-3 hover:bg-slate-800/35 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <File
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: catColor }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-slate-100 truncate">
                                {file.name}
                              </span>
                              {isOriginal ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                                  {t.dupKeepBadge}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                                  {t.dupCopyBadge}
                                </span>
                              )}
                            </div>
                            <div
                              className="text-[11px] text-slate-500 font-mono truncate mt-0.5"
                              title={file.path}
                            >
                              {file.path}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            title={t.revealInExplorer}
                            onClick={() => onReveal(file.path)}
                            className="p-1.5 rounded-lg hover:bg-slate-700/70 text-slate-400 hover:text-sky-300 cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title={t.copyPath}
                            onClick={() => onCopyPath(file.path)}
                            className="p-1.5 rounded-lg hover:bg-slate-700/70 text-slate-400 hover:text-slate-100 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {file.protection === "protected" ? (
                            <span
                              title={t.protectedTooltip}
                              className="p-1.5 text-amber-500/60 cursor-not-allowed"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <button
                              title={t.moveToTrash}
                              onClick={() =>
                                onRequestTrash({
                                  id: file.id,
                                  name: file.name,
                                  path: file.path,
                                  size: file.size,
                                  isDir: false,
                                  protection: file.protection,
                                })
                              }
                              className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
};
