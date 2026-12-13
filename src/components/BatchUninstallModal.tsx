import React, { useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FolderOpen,
  HardDrive,
  Layers,
  Loader2,
  Save,
  Trash2,
  X,
} from "lucide-react";
import {
  DeepScanResult,
  DeleteErrorItem,
  DeleteResult,
  InstalledProgram,
  LeftoverItem,
  RegistryLeftoverItem,
  UninstallResult,
} from "../types";
import { TranslationDict } from "../i18n";
import { formatBytes } from "../utils/format";

type BatchStage = "confirm" | "running" | "scanning" | "review" | "deleting" | "done";
type ItemState = "pending" | "running" | "done" | "warn" | "error";

interface BatchUninstallModalProps {
  programs: InstalledProgram[];
  t: TranslationDict;
  onClose: (shouldRefresh: boolean) => void;
}

export const BatchUninstallModal: React.FC<BatchUninstallModalProps> = ({
  programs,
  t,
  onClose,
}) => {
  const [stage, setStage] = useState<BatchStage>("confirm");
  const [useQuiet, setUseQuiet] = useState(true);
  const [itemStates, setItemStates] = useState<Record<string, ItemState>>(() =>
    Object.fromEntries(programs.map((p) => [p.id, "pending"]))
  );

  const [files, setFiles] = useState<LeftoverItem[]>([]);
  const [regKeys, setRegKeys] = useState<RegistryLeftoverItem[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [selectedReg, setSelectedReg] = useState<Set<string>>(new Set());
  const [permanentDelete, setPermanentDelete] = useState(false);
  const [createRegBackup, setCreateRegBackup] = useState(true);
  const [deleteResult, setDeleteResult] = useState<DeleteResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [didModify, setDidModify] = useState(false);

  const handleStartBatch = async () => {
    setErrorMsg(null);
    setStage("running");
    setDidModify(true);

    for (const prog of programs) {
      setItemStates((prev) => ({ ...prev, [prog.id]: "running" }));
      try {
        const res = await invoke<UninstallResult>("run_uninstaller", {
          uninstallString: prog.uninstallString,
          quietUninstallString: prog.quietUninstallString || null,
          useQuiet,
        });
        setItemStates((prev) => ({
          ...prev,
          [prog.id]: res.success ? "done" : "warn",
        }));
      } catch {
        setItemStates((prev) => ({ ...prev, [prog.id]: "error" }));
      }
    }

    // Combined leftover scan across all selected programs
    setStage("scanning");
    const fileMap = new Map<string, LeftoverItem>();
    const regMap = new Map<string, RegistryLeftoverItem>();

    for (const prog of programs) {
      try {
        const scan = await invoke<DeepScanResult>("deep_scan_leftovers", {
          programName: prog.name,
          publisher: prog.publisher,
          installLocation: prog.installLocation,
          includeProgramFiles: false,
        });
        for (const f of scan.files) {
          fileMap.set(f.path.toLowerCase(), f);
        }
        for (const r of scan.registryKeys) {
          regMap.set(r.fullPath.toLowerCase(), r);
        }
      } catch {
        // continue scanning remaining programs
      }
    }

    const mergedFiles = Array.from(fileMap.values()).sort(
      (a, b) => b.sizeBytes - a.sizeBytes
    );
    const mergedReg = Array.from(regMap.values());
    setFiles(mergedFiles);
    setRegKeys(mergedReg);
    setSelectedFiles(new Set(mergedFiles.map((f) => f.path)));
    setSelectedReg(new Set(mergedReg.map((r) => r.fullPath)));
    setStage("review");
  };

  const totalFound = files.length + regKeys.length;
  const totalSelected = selectedFiles.size + selectedReg.size;
  const selectedBytes = useMemo(
    () =>
      files
        .filter((f) => selectedFiles.has(f.path))
        .reduce((acc, f) => acc + f.sizeBytes, 0),
    [files, selectedFiles]
  );

  const handleCleanSelected = async () => {
    if (totalSelected === 0) return;
    setStage("deleting");
    try {
      const deleted: string[] = [];
      const failed: DeleteErrorItem[] = [];
      let freedBytes = 0;
      let backupDir: string | null = null;

      const filePaths = Array.from(selectedFiles);
      if (filePaths.length > 0) {
        const res = await invoke<DeleteResult>("delete_leftovers", {
          paths: filePaths,
          permanent: permanentDelete,
        });
        deleted.push(...res.deleted);
        failed.push(...res.failed);
        freedBytes += res.freedBytes;
      }

      const regTuples: [string, string][] = regKeys
        .filter((r) => selectedReg.has(r.fullPath))
        .map((r) => [r.hive, r.subkey]);

      if (regTuples.length > 0) {
        const regRes = await invoke<DeleteResult>("delete_registry_keys", {
          keys: regTuples,
          createBackup: createRegBackup,
        });
        deleted.push(...regRes.deleted);
        failed.push(...regRes.failed);
        backupDir = regRes.backupDir;
      }

      setDeleteResult({ deleted, failed, freedBytes, backupDir });
      setStage("done");
    } catch (err) {
      setErrorMsg(String(err));
      setStage("review");
    }
  };

  const canClose = stage !== "running" && stage !== "scanning" && stage !== "deleting";

  const statusLabel = (s: ItemState) => {
    switch (s) {
      case "pending":
        return t.batchStatusPending;
      case "running":
        return t.batchStatusRunning;
      case "done":
        return t.batchStatusDone;
      case "warn":
        return t.batchStatusWarn;
      case "error":
        return t.batchStatusError;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-stream-border bg-stream-surface shadow-2xl flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-stream-border bg-stream-card/70">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-blue-400" />
            <div>
              <h2 className="text-base font-semibold text-white">
                {t.batchTitle} ({programs.length})
              </h2>
              <p className="text-xs text-slate-400">{t.batchDesc}</p>
            </div>
          </div>
          {canClose && (
            <button
              onClick={() => onClose(didModify)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-stream-elevated"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {(stage === "confirm" || stage === "running") && (
            <div className="space-y-3">
              {stage === "confirm" && (
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useQuiet}
                    onChange={(e) => setUseQuiet(e.target.checked)}
                    className="rounded border-stream-border bg-stream-bg text-blue-500"
                  />
                  <span>{t.batchUseQuiet}</span>
                </label>
              )}

              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                {programs.map((p) => {
                  const st = itemStates[p.id] ?? "pending";
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-stream-border bg-stream-card/60 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">{p.name}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {p.publisher || t.unknown}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          st === "running"
                            ? "bg-blue-500/20 text-blue-300"
                            : st === "done"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : st === "warn"
                            ? "bg-amber-500/20 text-amber-300"
                            : st === "error"
                            ? "bg-red-500/20 text-red-300"
                            : "bg-stream-elevated text-slate-400"
                        }`}
                      >
                        {st === "running" && <Loader2 className="w-3 h-3 animate-spin" />}
                        {statusLabel(st)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {stage === "scanning" && (
            <div className="flex flex-col items-center justify-center py-12 space-y-3">
              <Loader2 className="w-9 h-9 text-cyan-400 animate-spin" />
              <div className="text-sm text-white">{t.scanningLeftovers}</div>
            </div>
          )}

          {stage === "review" && (
            <div className="space-y-4">
              {totalFound === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 space-y-2.5 rounded-xl border border-stream-border bg-stream-bg/50">
                  <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                  <p className="text-sm text-slate-200">{t.noLeftoversFound}</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">
                      {t.leftoversFoundTitle} ({totalFound})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setSelectedFiles(new Set(files.map((f) => f.path)));
                          setSelectedReg(new Set(regKeys.map((r) => r.fullPath)));
                        }}
                        className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200"
                      >
                        {t.selectAll}
                      </button>
                      <button
                        onClick={() => {
                          setSelectedFiles(new Set());
                          setSelectedReg(new Set());
                        }}
                        className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300"
                      >
                        {t.deselectAll}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                    {files.map((item) => (
                      <div
                        key={item.path}
                        className="flex items-start gap-3 rounded-xl border border-stream-border bg-stream-card/50 p-3 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={selectedFiles.has(item.path)}
                          onChange={() =>
                            setSelectedFiles((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.path)) next.delete(item.path);
                              else next.add(item.path);
                              return next;
                            })
                          }
                          className="mt-1 rounded border-stream-border bg-stream-bg text-blue-500"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-cyan-500/15 text-cyan-300">
                              {item.category}
                            </span>
                            <span className="font-semibold text-white">
                              {formatBytes(item.sizeBytes)}
                            </span>
                          </div>
                          <div className="font-mono text-slate-200 break-all">{item.path}</div>
                        </div>
                        <button
                          onClick={() =>
                            invoke("reveal_in_explorer", { path: item.path }).catch(() => {})
                          }
                          className="p-1.5 rounded-lg bg-stream-elevated text-cyan-400"
                          title={t.inspectInExplorer}
                        >
                          <FolderOpen className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}

                    {regKeys.map((item) => (
                      <div
                        key={item.fullPath}
                        className="flex items-start gap-3 rounded-xl border border-stream-border bg-stream-card/50 p-3 text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={selectedReg.has(item.fullPath)}
                          onChange={() =>
                            setSelectedReg((prev) => {
                              const next = new Set(prev);
                              if (next.has(item.fullPath)) next.delete(item.fullPath);
                              else next.add(item.fullPath);
                              return next;
                            })
                          }
                          className="mt-1 rounded border-stream-border bg-stream-bg text-purple-500"
                        />
                        <div className="flex-1 min-w-0">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-500/15 text-purple-300">
                            {item.category}
                          </span>
                          <div className="font-mono text-slate-200 break-all mt-1">
                            {item.fullPath}
                          </div>
                        </div>
                        <button
                          onClick={() =>
                            invoke("open_in_regedit", { fullPath: item.fullPath }).catch(() => {})
                          }
                          className="p-1.5 rounded-lg bg-stream-elevated text-purple-400"
                          title={t.openInRegedit}
                        >
                          <Database className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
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
                </>
              )}
            </div>
          )}

          {stage === "deleting" && (
            <div className="flex flex-col items-center justify-center py-12 space-y-3">
              <Loader2 className="w-9 h-9 text-red-400 animate-spin" />
              <div className="text-sm text-white">{t.deleting}</div>
            </div>
          )}

          {stage === "done" && deleteResult && (
            <div className="flex flex-col items-center justify-center py-6 space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-200">
              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
              <div className="text-base font-semibold text-white">{t.cleanupDoneTitle}</div>
              <div className="flex items-center gap-4">
                <span>
                  <strong>{deleteResult.deleted.length}</strong> {t.cleanedCount}
                </span>
                {deleteResult.freedBytes > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <HardDrive className="w-3.5 h-3.5" />
                    <strong>{formatBytes(deleteResult.freedBytes)}</strong> {t.freedSpace}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-stream-border bg-stream-card/70">
          {stage === "confirm" && (
            <>
              <button
                onClick={() => onClose(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-stream-elevated"
              >
                {t.cancel}
              </button>
              <button
                onClick={handleStartBatch}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white"
              >
                <Trash2 className="w-4 h-4" />
                <span>{t.batchStartBtn}</span>
              </button>
            </>
          )}

          {stage === "review" && (
            <>
              <button
                onClick={() => onClose(true)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-stream-elevated"
              >
                {t.close}
              </button>
              {totalFound > 0 && (
                <button
                  disabled={totalSelected === 0}
                  onClick={handleCleanSelected}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>
                    {t.deleteSelected} ({totalSelected}
                    {selectedBytes > 0 ? ` • ${formatBytes(selectedBytes)}` : ""})
                  </span>
                </button>
              )}
            </>
          )}

          {stage === "done" && (
            <button
              onClick={() => onClose(true)}
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
            >
              {t.close}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
