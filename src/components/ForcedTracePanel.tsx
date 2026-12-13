import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Database,
  FolderOpen,
  HardDrive,
  Loader2,
  Save,
  Search,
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

interface ForcedTracePanelProps {
  t: TranslationDict;
  onCleanupDone: () => void;
}

const SCANNED_LOCATIONS = [
  "%APPDATA%",
  "%LOCALAPPDATA%",
  "AppData\\LocalLow",
  "ProgramData",
  "Documents / My Games",
  "Saved Games",
  "HKCU\\Software",
  "HKLM\\Software",
];

export const ForcedTracePanel: React.FC<ForcedTracePanelProps> = ({
  t,
  onCleanupDone,
}) => {
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [files, setFiles] = useState<LeftoverItem[]>([]);
  const [regKeys, setRegKeys] = useState<RegistryLeftoverItem[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [selectedReg, setSelectedReg] = useState<Set<string>>(new Set());
  const [permanentDelete, setPermanentDelete] = useState(false);
  const [createRegBackup, setCreateRegBackup] = useState(true);

  const [lastSummary, setLastSummary] = useState<{
    deletedCount: number;
    freedBytes: number;
    backupDir: string | null;
    failed: DeleteErrorItem[];
  } | null>(null);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    setErrorMsg(null);
    setLastSummary(null);
    setScanning(true);
    try {
      const res = await invoke<DeepScanResult>("deep_scan_leftovers", {
        programName: trimmed,
        publisher: "",
        installLocation: "",
        includeProgramFiles: true,
      });
      setFiles(res.files);
      setRegKeys(res.registryKeys);
      // Start unchecked so user explicitly reviews & approves before deleting
      setSelectedFiles(new Set());
      setSelectedReg(new Set());
      setHasScanned(true);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setScanning(false);
    }
  };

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

  const selectAll = () => {
    setSelectedFiles(new Set(files.map((f) => f.path)));
    setSelectedReg(new Set(regKeys.map((r) => r.fullPath)));
  };

  const deselectAll = () => {
    setSelectedFiles(new Set());
    setSelectedReg(new Set());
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
      {/* Search Card */}
      <div className="rounded-2xl border border-stream-border bg-stream-surface/80 p-5 space-y-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Search className="w-4 h-4 text-cyan-400" />
            <span>{t.traceTitle}</span>
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">{t.traceSubtitle}</p>
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.tracePlaceholder}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-stream-bg border border-stream-border focus:border-cyan-500 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>
          <button
            type="submit"
            disabled={scanning || deleting || query.trim().length < 2}
            className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-40 text-white shadow-lg shadow-blue-600/20 transition-all"
          >
            {scanning ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>{t.traceSearchBtn}</span>
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {SCANNED_LOCATIONS.map((loc) => (
            <span
              key={loc}
              className="px-2 py-0.5 rounded-md bg-stream-bg border border-stream-border/80 text-[10px] font-mono text-slate-400"
            >
              {loc}
            </span>
          ))}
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
          <Loader2 className="w-9 h-9 text-cyan-400 animate-spin" />
          <div className="text-sm text-slate-200">{t.scanningLeftovers}</div>
        </div>
      ) : !hasScanned ? (
        <div className="flex flex-col items-center justify-center py-16 text-center space-y-2 rounded-2xl border border-dashed border-stream-border bg-stream-surface/30 text-slate-500">
          <Search className="w-9 h-9 opacity-40" />
          <p className="text-xs max-w-md">{t.traceIdleHint}</p>
        </div>
      ) : files.length === 0 && regKeys.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center space-y-2.5 rounded-2xl border border-stream-border bg-stream-surface/50">
          <CheckCircle2 className="w-10 h-10 text-emerald-400" />
          <p className="text-sm text-slate-200 max-w-md">{t.traceNoResults}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Action bar */}
          <div className="rounded-xl border border-stream-border bg-stream-card/80 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="font-semibold text-white">
                  {files.length} {t.diskItemsLabel} • {regKeys.length} {t.regKeysLabel}
                </span>
                <button
                  onClick={selectAll}
                  className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200"
                >
                  {t.selectAll}
                </button>
                <button
                  onClick={deselectAll}
                  className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300"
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

          {/* Group 1: Disk Leftovers */}
          {files.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-2">
                <HardDrive className="w-3.5 h-3.5" />
                <span>
                  {t.diskLeftoversSection} ({files.length})
                </span>
              </h3>
              <div className="space-y-2">
                {files.map((item) => {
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
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.matchReason}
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

          {/* Group 2: Registry Leftovers */}
          {regKeys.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-purple-300 flex items-center gap-2">
                <Database className="w-3.5 h-3.5" />
                <span>
                  {t.registryLeftoversSection} ({regKeys.length})
                </span>
              </h3>
              <div className="space-y-2">
                {regKeys.map((item) => {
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
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {item.matchReason}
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
