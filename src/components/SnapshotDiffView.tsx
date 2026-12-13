import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Camera,
  Copy,
  Folder,
  FolderOpen,
  History,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Lang, SnapshotDiffReport, SnapshotMeta } from "../types";
import {
  formatBytes,
  formatEpochDateTime,
  formatNumber,
  formatSignedBytes,
  translations,
} from "../i18n";

interface SnapshotDiffViewProps {
  rootPath: string;
  lang: Lang;
  onReveal: (path: string) => void;
  onCopyPath: (path: string) => void;
  onToast: (message: string, tone?: "info" | "success" | "error") => void;
}

export const SnapshotDiffView: React.FC<SnapshotDiffViewProps> = ({
  rootPath,
  lang,
  onReveal,
  onCopyPath,
  onToast,
}) => {
  const t = translations[lang];
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [diff, setDiff] = useState<SnapshotDiffReport | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSnapshots = useCallback(
    async (preferSelectId?: string) => {
      try {
        const list = await invoke<SnapshotMeta[]>("list_snapshots", {
          rootPath,
        });
        setSnapshots(list);
        if (list.length > 0) {
          const nextId =
            preferSelectId && list.some((s) => s.id === preferSelectId)
              ? preferSelectId
              : list[0].id;
          setSelectedId(nextId);
        } else {
          setSelectedId("");
          setDiff(null);
        }
      } catch (err) {
        onToast(String(err), "error");
      }
    },
    [onToast, rootPath]
  );

  useEffect(() => {
    loadSnapshots();
  }, [loadSnapshots]);

  useEffect(() => {
    if (!selectedId) {
      setDiff(null);
      return;
    }
    let cancelled = false;
    invoke<SnapshotDiffReport>("diff_with_snapshot", {
      snapshotId: selectedId,
    })
      .then((res) => {
        if (!cancelled) setDiff(res);
      })
      .catch((err) => {
        if (!cancelled) onToast(String(err), "error");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, onToast]);

  const handleSaveSnapshot = async () => {
    setSaving(true);
    try {
      const meta = await invoke<SnapshotMeta>("save_snapshot");
      onToast(
        `${t.diffSavedToast} (${formatBytes(meta.total_size)})`,
        "success"
      );
      await loadSnapshots(selectedId || meta.id);
    } catch (err) {
      onToast(String(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSnapshot = async () => {
    if (!selectedId) return;
    try {
      await invoke("delete_snapshot", { snapshotId: selectedId });
      onToast(t.diffDeletedSnapToast, "info");
      await loadSnapshots();
    } catch (err) {
      onToast(String(err), "error");
    }
  };

  const maxAbsDelta =
    diff && diff.entries.length > 0
      ? Math.max(...diff.entries.map((e) => Math.abs(e.delta_bytes)), 1)
      : 1;

  return (
    <div className="flex flex-col h-full gap-3 overflow-hidden">
      {/* Header & Controls */}
      <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 p-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400" />
            <span>{t.diffTitle}</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">{t.diffSubtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {snapshots.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-slate-400 hidden sm:inline">
                {t.diffSelectSnapshot}
              </span>
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg text-xs bg-[#090c13] border border-slate-700 text-slate-200 focus:outline-none focus:border-sky-500"
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatEpochDateTime(s.created_at_epoch, lang)} —{" "}
                    {formatBytes(s.total_size)}
                  </option>
                ))}
              </select>
              <button
                onClick={handleDeleteSnapshot}
                title={t.diffDeleteSnap}
                className="p-1.5 rounded-lg bg-[#090c13] border border-slate-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            onClick={handleSaveSnapshot}
            disabled={saving}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 disabled:opacity-50 text-slate-950 flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{t.diffSaveBtn}</span>
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      {diff && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
          <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 px-4 py-3">
            <div className="text-[11px] text-slate-400">{t.diffNetChange}</div>
            <div
              className={`text-base font-bold tabular-nums mt-0.5 ${
                diff.total_delta > 0
                  ? "text-rose-400"
                  : diff.total_delta < 0
                  ? "text-emerald-400"
                  : "text-slate-200"
              }`}
            >
              {formatSignedBytes(diff.total_delta)}
            </div>
          </div>
          <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 px-4 py-3">
            <div className="text-[11px] text-slate-400">
              {t.diffPrevious} → {t.diffCurrent}
            </div>
            <div className="text-sm font-semibold text-slate-200 tabular-nums mt-1">
              {formatBytes(diff.previous_total)} →{" "}
              {formatBytes(diff.current_total)}
            </div>
          </div>
          <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400">
                {t.diffGrownFolders}
              </div>
              <div className="text-base font-bold text-rose-300 tabular-nums mt-0.5">
                {formatNumber(diff.grown_count, lang)}
              </div>
            </div>
            <TrendingUp className="w-5 h-5 text-rose-400/70" />
          </div>
          <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[11px] text-slate-400">
                {t.diffShrunkFolders}
              </div>
              <div className="text-base font-bold text-emerald-300 tabular-nums mt-0.5">
                {formatNumber(diff.shrunk_count, lang)}
              </div>
            </div>
            <TrendingDown className="w-5 h-5 text-emerald-400/70" />
          </div>
        </div>
      )}

      {/* Table or Empty State */}
      <div className="flex-1 rounded-xl bg-[#0e131e] border border-slate-800/80 overflow-hidden flex flex-col">
        {snapshots.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-3 p-8 text-center">
            <Camera className="w-10 h-10 text-sky-400/50" />
            <p className="text-sm max-w-md">{t.diffNoSnapshots}</p>
          </div>
        ) : diff && diff.entries.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-2 p-8 text-center">
            <History className="w-9 h-9 text-slate-500" />
            <p className="text-sm">{t.diffNoChanges}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(220px,1.8fr)_120px_120px_160px_84px] gap-3 px-4 py-2.5 border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
              <span>{t.diffFolderCol}</span>
              <span className="text-right">{t.diffPrevious}</span>
              <span className="text-right">{t.diffCurrent}</span>
              <span className="text-right">{t.diffDeltaCol}</span>
              <span className="text-right">{t.actions}</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
              {diff?.entries.map((entry) => {
                const isGrowth = entry.delta_bytes > 0;
                const barPct = Math.max(
                  3,
                  (Math.abs(entry.delta_bytes) / maxAbsDelta) * 100
                );
                const statusBadge =
                  entry.status === "new"
                    ? {
                        label: t.diffStatusNew,
                        cls: "bg-sky-500/15 text-sky-300 border-sky-500/30",
                      }
                    : entry.status === "grew"
                    ? {
                        label: t.diffStatusGrew,
                        cls: "bg-rose-500/15 text-rose-300 border-rose-500/30",
                      }
                    : entry.status === "removed"
                    ? {
                        label: t.diffStatusRemoved,
                        cls: "bg-slate-600/20 text-slate-400 border-slate-600/30",
                      }
                    : {
                        label: t.diffStatusShrunk,
                        cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
                      };

                return (
                  <div
                    key={entry.path}
                    className="grid grid-cols-[minmax(220px,1.8fr)_120px_120px_160px_84px] gap-3 px-4 py-2.5 items-center hover:bg-slate-800/40 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Folder
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isGrowth ? "text-rose-400" : "text-emerald-400"
                          }`}
                        />
                        <span className="font-medium text-slate-100 truncate">
                          {entry.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${statusBadge.cls}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                      <div
                        className="text-[11px] text-slate-500 font-mono truncate mt-0.5"
                        title={entry.path}
                      >
                        {entry.path}
                      </div>
                    </div>

                    <div className="text-right text-slate-400 tabular-nums">
                      {formatBytes(entry.previous_size)}
                    </div>

                    <div className="text-right text-slate-200 font-medium tabular-nums">
                      {formatBytes(entry.current_size)}
                    </div>

                    <div className="text-right">
                      <div
                        className={`font-bold tabular-nums ${
                          isGrowth ? "text-rose-400" : "text-emerald-400"
                        }`}
                      >
                        {formatSignedBytes(entry.delta_bytes)}
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isGrowth ? "bg-rose-500" : "bg-emerald-500"
                          }`}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      {entry.status !== "removed" && (
                        <button
                          title={t.revealInExplorer}
                          onClick={() => onReveal(entry.path)}
                          className="p-1.5 rounded-lg hover:bg-slate-700/70 text-slate-400 hover:text-sky-300 cursor-pointer"
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        title={t.copyPath}
                        onClick={() => onCopyPath(entry.path)}
                        className="p-1.5 rounded-lg hover:bg-slate-700/70 text-slate-400 hover:text-slate-100 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
