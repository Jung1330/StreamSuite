import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Database,
  FolderOpen,
  FolderSearch,
  HardDrive,
  Loader2,
  Save,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  DeepScanResult,
  DeleteErrorItem,
  DeleteResult,
  LeftoverItem,
  RegistryLeftoverItem,
} from "../types";
import { TranslationDict } from "../i18n";
import { formatBytes } from "../utils/format";

interface OrphanScannerPanelProps {
  t: TranslationDict;
  onCleanupDone: () => void;
}

type OrphanSortField = "size" | "date";

export const OrphanScannerPanel: React.FC<OrphanScannerPanelProps> = ({
  t,
  onCleanupDone,
}) => {
  const [scanning, setScanning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [files, setFiles] = useState<LeftoverItem[]>([]);
  const [regKeys, setRegKeys] = useState<RegistryLeftoverItem[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [selectedReg, setSelectedReg] = useState<Set<string>>(new Set());

  const [filterText, setFilterText] = useState("");
  const [sortField, setSortField] = useState<OrphanSortField>("size");
  const [sortDesc, setSortDesc] = useState(true);
  const [permanentDelete, setPermanentDelete] = useState(false);
  const [createRegBackup, setCreateRegBackup] = useState(true);

  const [lastSummary, setLastSummary] = useState<{
    deletedCount: number;
    freedBytes: number;
    backupDir: string | null;
    failed: DeleteErrorItem[];
  } | null>(null);

  const handleScanOrphans = async () => {
    setErrorMsg(null);
    setLastSummary(null);
    setScanning(true);
    try {
      const res = await invoke<DeepScanResult>("scan_orphaned_leftovers");
      setFiles(res.files);
      setRegKeys(res.registryKeys);
      // NEVER pre-select orphans — user must explicitly choose items to clean
      setSelectedFiles(new Set());
      setSelectedReg(new Set());
      setHasScanned(true);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setScanning(false);
    }
  };

  const toggleSort = (field: OrphanSortField) => {
    if (sortField === field) {
      setSortDesc((prev) => !prev);
    } else {
      setSortField(field);
      setSortDesc(true);
    }
  };

  const visibleFiles = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const filtered = q
      ? files.filter(
          (f) =>
            f.path.toLowerCase().includes(q) ||
            f.category.toLowerCase().includes(q)
        )
      : files;
    const mult = sortDesc ? -1 : 1;
    return [...filtered].sort((a, b) => {
      if (sortField === "size") {
        return (a.sizeBytes - b.sizeBytes) * mult;
      }
      return (a.lastModifiedTs - b.lastModifiedTs) * mult;
    });
  }, [files, filterText, sortField, sortDesc]);

  const visibleRegKeys = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return regKeys;
    return regKeys.filter(
      (r) =>
        r.fullPath.toLowerCase().includes(q) ||
        r.displayName.toLowerCase().includes(q)
    );
  }, [regKeys, filterText]);

  const toggleFile = (path: string) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleReg = (fullPath: string) => {
    setSelectedReg((prev) => {
      const next = new Set(prev);
      if (next.has(fullPath)) next.delete(fullPath);
      else next.add(fullPath);
      return next;
    });
  };

  const totalSelectedCount = selectedFiles.size + selectedReg.size;
  const selectedBytes = useMemo(
    () =>
      files
        .filter((f) => selectedFiles.has(f.path))
        .reduce((acc, f) => acc + f.sizeBytes, 0),
    [files, selectedFiles]
  );

  const handleCleanSelected = async () => {
    if (totalSelectedCount === 0) return;
    setErrorMsg(null);
    setDeleting(true);
    try {
      let deletedCount = 0;
      let freedBytes = 0;
      let backupDir: string | null = null;
      const failed: DeleteErrorItem[] = [];

      const filePaths = Array.from(selectedFiles);
      if (filePaths.length > 0) {
        const fileRes = await invoke<DeleteResult>("delete_leftovers", {
          paths: filePaths,
          permanent: permanentDelete,
        });
        deletedCount += fileRes.deleted.length;
        freedBytes += fileRes.freedBytes;
        failed.push(...fileRes.failed);

        const deletedSet = new Set(fileRes.deleted);
        setFiles((prev) => prev.filter((f) => !deletedSet.has(f.path)));
        setSelectedFiles((prev) => {
          const next = new Set(prev);
          fileRes.deleted.forEach((p) => next.delete(p));
          return next;
        });
      }

      const regTuples: [string, string][] = regKeys
        .filter((r) => selectedReg.has(r.fullPath))
        .map((r) => [r.hive, r.subkey]);

      if (regTuples.length > 0) {
        const regRes = await invoke<DeleteResult>("delete_registry_keys", {
          keys: regTuples,
          createBackup: createRegBackup,
        });
        deletedCount += regRes.deleted.length;
        backupDir = regRes.backupDir;
        failed.push(...regRes.failed);

        const deletedRegSet = new Set(regRes.deleted.map((d) => d.toLowerCase()));
        setRegKeys((prev) =>
          prev.filter((r) => !deletedRegSet.has(r.fullPath.toLowerCase()))
        );
        setSelectedReg((prev) => {
          const next = new Set(prev);
          prev.forEach((p) => {
            if (deletedRegSet.has(p.toLowerCase())) next.delete(p);
          });
          return next;
        });
      }

      setLastSummary({ deletedCount, freedBytes, backupDir, failed });
      onCleanupDone();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
      {/* Header / Scan Card */}
      <div className="rounded-2xl border border-stream-border bg-stream-surface/80 p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <FolderSearch className="w-4 h-4 text-amber-400" />
              <span>{t.orphanTitle}</span>
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">{t.orphanSubtitle}</p>
          </div>

          <button
            onClick={handleScanOrphans}
            disabled={scanning || deleting}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 disabled:opacity-50 text-white shadow-lg shadow-amber-600/20 transition-all"
          >
            {scanning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FolderSearch className="w-4 h-4" />
            )}
            <span>{t.orphanScanBtn}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{t.orphanSafetyNote}</span>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="break-all">{errorMsg}</span>
        </div>
      )}

      {lastSummary && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-emerald-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold">{t.deepCleanSuccess}</span>
            <span>
              <strong>{lastSummary.deletedCount}</strong> {t.cleanedCount}
            </span>
            {lastSummary.freedBytes > 0 && (
              <span className="inline-flex items-center gap-1">
                <HardDrive className="w-3.5 h-3.5" />
                <strong>{formatBytes(lastSummary.freedBytes)}</strong> {t.freedSpace}
              </span>
            )}
          </div>
          {lastSummary.backupDir && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-500/20 text-xs text-emerald-100">
              <div className="flex items-center gap-1.5 min-w-0">
                <Save className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="text-emerald-300 shrink-0">{t.backupSavedLabel}</span>
                <span className="font-mono text-[11px] truncate">{lastSummary.backupDir}</span>
              </div>
              <button
                onClick={() =>
                  invoke("reveal_in_explorer", { path: lastSummary.backupDir }).catch(() => {})
                }
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[11px] font-medium"
              >
                {t.openBackupFolder}
              </button>
            </div>
          )}
          {lastSummary.failed.length > 0 && (
            <div className="pt-2 border-t border-emerald-500/20 space-y-1 text-xs text-amber-200">
              <div className="font-semibold">
                {lastSummary.failed.length} {t.failedCount}:
              </div>
              {lastSummary.failed.map((f) => (
                <div key={f.path} className="font-mono text-[11px] break-all">
                  {f.path} — {f.error}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Results */}
      {scanning ? (
        <div className="flex flex-col items-center justify-center py-16 text-center space-y-3 rounded-2xl border border-stream-border bg-stream-surface/50">
          <Loader2 className="w-9 h-9 text-amber-400 animate-spin" />
          <div className="text-sm text-slate-200">{t.orphanScanning}</div>
        </div>
      ) : !hasScanned ? (
        <div className="flex flex-col items-center justify-center py-16 text-center space-y-2 rounded-2xl border border-dashed border-stream-border bg-stream-surface/30 text-slate-500">
          <FolderSearch className="w-9 h-9 opacity-40" />
          <p className="text-xs max-w-md">{t.orphanIdleHint}</p>
        </div>
      ) : files.length === 0 && regKeys.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center space-y-2.5 rounded-2xl border border-stream-border bg-stream-surface/50">
          <CheckCircle2 className="w-10 h-10 text-emerald-400" />
          <p className="text-sm text-slate-200 max-w-md">{t.orphanNoResults}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Filter, Sort & Clean Toolbar */}
          <div className="rounded-xl border border-stream-border bg-stream-card/80 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
                <div className="relative flex-1 max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={t.orphanFilterPlaceholder}
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-stream-bg border border-stream-border focus:border-amber-500 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
                  />
                </div>

                <div className="flex items-center gap-1 rounded-lg bg-stream-bg border border-stream-border p-0.5 text-xs">
                  <span className="text-[11px] text-slate-500 px-1.5">{t.sortBy}</span>
                  <button
                    onClick={() => toggleSort("size")}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium ${
                      sortField === "size"
                        ? "bg-stream-elevated text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <span>{t.sortSize}</span>
                    {sortField === "size" &&
                      (sortDesc ? (
                        <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUp className="w-3 h-3 text-amber-400" />
                      ))}
                  </button>
                  <button
                    onClick={() => toggleSort("date")}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium ${
                      sortField === "date"
                        ? "bg-stream-elevated text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <span>{t.sortModified}</span>
                    {sortField === "date" &&
                      (sortDesc ? (
                        <ArrowDown className="w-3 h-3 text-amber-400" />
                      ) : (
                        <ArrowUp className="w-3 h-3 text-amber-400" />
                      ))}
                  </button>
                </div>

                <button
                  onClick={() => {
                    setSelectedFiles(new Set(visibleFiles.map((f) => f.path)));
                    setSelectedReg(new Set(visibleRegKeys.map((r) => r.fullPath)));
                  }}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200"
                >
                  {t.selectAll}
                </button>
                <button
                  onClick={() => {
                    setSelectedFiles(new Set());
                    setSelectedReg(new Set());
                  }}
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300"
                >
                  {t.deselectAll}
                </button>
              </div>

              <button
                disabled={deleting || totalSelectedCount === 0}
                onClick={handleCleanSelected}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-40 transition-colors ${
                  permanentDelete
                    ? "bg-red-600 hover:bg-red-500"
                    : "bg-blue-600 hover:bg-blue-500"
                }`}
              >
                {deleting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                <span>
                  {deleting
                    ? t.deleting
                    : `${t.deleteSelected} (${totalSelectedCount} ${t.selectedSummary}${
                        selectedBytes > 0 ? ` • ${formatBytes(selectedBytes)}` : ""
                      })`}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-stream-border/60 text-xs">
              {regKeys.length > 0 && (
                <label className="inline-flex items-center gap-2 text-emerald-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createRegBackup}
                    onChange={(e) => setCreateRegBackup(e.target.checked)}
                    className="rounded border-stream-border bg-stream-bg text-emerald-500"
                  />
                  <Save className="w-3.5 h-3.5" />
                  <span>{t.backupRegCheckbox}</span>
                </label>
              )}
              {files.length > 0 && (
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permanentDelete}
                    onChange={(e) => setPermanentDelete(e.target.checked)}
                    className="rounded border-stream-border bg-stream-bg text-red-500"
                  />
                  <span className={permanentDelete ? "text-red-300 font-medium" : ""}>
                    {t.modePermanent}
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* Group 1: Disk Orphans */}
          {visibleFiles.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                <HardDrive className="w-3.5 h-3.5" />
                <span>
                  {t.diskLeftoversSection} ({visibleFiles.length})
                </span>
              </h3>
              <div className="space-y-2">
                {visibleFiles.map((item) => {
                  const checked = selectedFiles.has(item.path);
                  return (
                    <div
                      key={item.path}
                      className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                        checked
                          ? "border-blue-500/50 bg-blue-500/5"
                          : "border-stream-border bg-stream-card/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFile(item.path)}
                        className="mt-1 w-4 h-4 rounded border-stream-border bg-stream-bg text-blue-500 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-amber-500/15 text-amber-300 border border-amber-500/25">
                            {t.orphanBadge}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                            {item.category}
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {formatBytes(item.sizeBytes)}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            ({item.fileCount} {t.filesCount})
                          </span>
                          {item.lastModified && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                              <Calendar className="w-3 h-3" />
                              {t.lastModifiedLabel} {item.lastModified}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-slate-200 break-all">
                          {item.path}
                        </div>
                      </div>
                      <button
                        onClick={() =>
                          invoke("reveal_in_explorer", { path: item.path }).catch((e) =>
                            setErrorMsg(String(e))
                          )
                        }
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                        <span>{t.inspectInExplorer}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Group 2: Registry Orphans */}
          {visibleRegKeys.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-purple-300 flex items-center gap-2">
                <Database className="w-3.5 h-3.5" />
                <span>
                  {t.registryLeftoversSection} ({visibleRegKeys.length})
                </span>
              </h3>
              <div className="space-y-2">
                {visibleRegKeys.map((item) => {
                  const checked = selectedReg.has(item.fullPath);
                  return (
                    <div
                      key={item.fullPath}
                      className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                        checked
                          ? "border-purple-500/50 bg-purple-500/5"
                          : "border-stream-border bg-stream-card/50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleReg(item.fullPath)}
                        className="mt-1 w-4 h-4 rounded border-stream-border bg-stream-bg text-purple-500 cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-amber-500/15 text-amber-300 border border-amber-500/25">
                            {t.orphanBadge}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-purple-500/15 text-purple-300 border border-purple-500/25">
                            {item.category}
                          </span>
                          <span className="text-xs font-semibold text-white">
                            {item.displayName}
                          </span>
                        </div>
                        <div className="text-xs font-mono text-slate-200 break-all">
                          {item.fullPath}
                        </div>
                      </div>
                      <button
                        onClick={() =>
                          invoke("open_in_regedit", { fullPath: item.fullPath }).catch(
                            (e) => setErrorMsg(String(e))
                          )
                        }
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border"
                      >
                        <Database className="w-3.5 h-3.5 text-purple-400" />
                        <span>{t.openInRegedit}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
