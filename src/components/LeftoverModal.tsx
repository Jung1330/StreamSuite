import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FolderOpen,
  FolderSearch,
  HardDrive,
  Loader2,
  RotateCcw,
  ShieldCheck,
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

type ModalMode = "uninstall" | "scan";
type Stage =
  | "confirm"
  | "uninstalling"
  | "scanning"
  | "review"
  | "deleting"
  | "done";

interface LeftoverModalProps {
  program: InstalledProgram;
  mode: ModalMode;
  t: TranslationDict;
  onClose: (shouldRefresh: boolean) => void;
}

export const LeftoverModal: React.FC<LeftoverModalProps> = ({
  program,
  mode,
  t,
  onClose,
}) => {
  const [stage, setStage] = useState<Stage>(mode === "scan" ? "scanning" : "confirm");
  const [useQuiet, setUseQuiet] = useState(false);
  const [uninstallResult, setUninstallResult] = useState<UninstallResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [leftovers, setLeftovers] = useState<LeftoverItem[]>([]);
  const [regLeftovers, setRegLeftovers] = useState<RegistryLeftoverItem[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [selectedReg, setSelectedReg] = useState<Set<string>>(new Set());
  const [permanentDelete, setPermanentDelete] = useState(false);
  const [deleteResult, setDeleteResult] = useState<DeleteResult | null>(null);
  const [didModify, setDidModify] = useState(false);

  const runLeftoverScan = async () => {
    setErrorMsg(null);
    setStage("scanning");
    try {
      const res = await invoke<DeepScanResult>("deep_scan_leftovers", {
        programName: program.name,
        publisher: program.publisher,
        installLocation: program.installLocation,
        includeProgramFiles: false,
      });
      setLeftovers(res.files);
      setRegLeftovers(res.registryKeys);
      setSelectedPaths(new Set(res.files.map((i) => i.path)));
      setSelectedReg(new Set(res.registryKeys.map((r) => r.fullPath)));
      setStage("review");
    } catch (err) {
      setErrorMsg(String(err));
      setStage("review");
    }
  };

  useEffect(() => {
    if (mode === "scan") {
      runLeftoverScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, program.id]);

  const handleStartUninstall = async () => {
    setErrorMsg(null);
    setStage("uninstalling");
    try {
      const res = await invoke<UninstallResult>("run_uninstaller", {
        uninstallString: program.uninstallString,
        quietUninstallString: program.quietUninstallString || null,
        useQuiet,
      });
      setUninstallResult(res);
      setDidModify(true);
      await runLeftoverScan();
    } catch (err) {
      setErrorMsg(String(err));
      setStage("confirm");
    }
  };

  const handleInspect = async (path: string) => {
    try {
      await invoke("reveal_in_explorer", { path });
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleOpenRegedit = async (fullPath: string) => {
    try {
      await invoke("open_in_regedit", { fullPath });
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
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

  const selectedBytes = useMemo(() => {
    return leftovers
      .filter((item) => selectedPaths.has(item.path))
      .reduce((acc, item) => acc + item.sizeBytes, 0);
  }, [leftovers, selectedPaths]);

  const totalFound = leftovers.length + regLeftovers.length;
  const totalSelected = selectedPaths.size + selectedReg.size;

  const handleDeleteSelected = async () => {
    if (totalSelected === 0) return;

    setErrorMsg(null);
    setStage("deleting");
    try {
      const deleted: string[] = [];
      const failed: DeleteErrorItem[] = [];
      let freedBytes = 0;

      const paths = Array.from(selectedPaths);
      if (paths.length > 0) {
        const res = await invoke<DeleteResult>("delete_leftovers", {
          paths,
          permanent: permanentDelete,
        });
        deleted.push(...res.deleted);
        failed.push(...res.failed);
        freedBytes += res.freedBytes;
      }

      const regTuples: [string, string][] = regLeftovers
        .filter((r) => selectedReg.has(r.fullPath))
        .map((r) => [r.hive, r.subkey]);

      let backupDir: string | null = null;
      if (regTuples.length > 0) {
        const regRes = await invoke<DeleteResult>("delete_registry_keys", {
          keys: regTuples,
          createBackup: true,
        });
        deleted.push(...regRes.deleted);
        failed.push(...regRes.failed);
        backupDir = regRes.backupDir;
      }

      setDeleteResult({ deleted, failed, freedBytes, backupDir });
      setDidModify(true);
      setStage("done");
    } catch (err) {
      setErrorMsg(String(err));
      setStage("review");
    }
  };

  const canClose = stage !== "uninstalling" && stage !== "deleting";

  const step1State =
    mode === "scan"
      ? "skipped"
      : stage === "confirm" || stage === "uninstalling"
      ? "active"
      : "done";

  const step2State =
    stage === "scanning" || stage === "review" || stage === "deleting"
      ? "active"
      : stage === "done"
      ? "done"
      : "pending";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-stream-border bg-stream-surface shadow-2xl shadow-black/60 flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-stream-border bg-stream-card/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-medium text-cyan-400 mb-1">
              {mode === "uninstall" ? (
                <Trash2 className="w-3.5 h-3.5" />
              ) : (
                <FolderSearch className="w-3.5 h-3.5" />
              )}
              <span>{mode === "uninstall" ? t.modalTitleUninstall : t.modalTitleScan}</span>
            </div>
            <h2 className="text-lg font-semibold text-white truncate">{program.name}</h2>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {program.publisher || t.unknown} {program.version ? `• v${program.version}` : ""}
            </p>
          </div>
          {canClose && (
            <button
              onClick={() => onClose(didModify)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-stream-elevated transition-colors"
              aria-label={t.close}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Two-Stage Stepper */}
        <div className="grid grid-cols-2 gap-3 px-6 py-3 border-b border-stream-border/70 bg-stream-bg/50">
          <div
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 border text-xs font-medium ${
              step1State === "active"
                ? "border-blue-500/60 bg-blue-500/10 text-blue-300"
                : step1State === "done"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-stream-border/50 bg-stream-card/40 text-slate-500"
            }`}
          >
            <span className="w-5 h-5 rounded-full flex items-center justify-center bg-black/30 text-[11px] font-bold">
              1
            </span>
            <span className="truncate">{t.step1Label}</span>
          </div>
          <div
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 border text-xs font-medium ${
              step2State === "active"
                ? "border-cyan-500/60 bg-cyan-500/10 text-cyan-300"
                : step2State === "done"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-stream-border/50 bg-stream-card/40 text-slate-500"
            }`}
          >
            <span className="w-5 h-5 rounded-full flex items-center justify-center bg-black/30 text-[11px] font-bold">
              2
            </span>
            <span className="truncate">{t.step2Label}</span>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span className="break-all">{errorMsg}</span>
            </div>
          )}

          {/* Stage: Confirm Step 1 */}
          {stage === "confirm" && (
            <div className="space-y-4">
              <p className="text-sm text-slate-300 leading-relaxed">
                {t.confirmUninstallDesc}
              </p>

              <div className="rounded-xl border border-stream-border bg-stream-bg/80 p-3.5 space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                  UninstallString
                </div>
                <code className="block text-xs font-mono text-cyan-300 break-all">
                  {useQuiet && program.quietUninstallString
                    ? program.quietUninstallString
                    : program.uninstallString}
                </code>
              </div>

              {program.quietUninstallString && (
                <label className="flex items-center gap-2.5 cursor-pointer select-none text-sm text-slate-200">
                  <input
                    type="checkbox"
                    checked={useQuiet}
                    onChange={(e) => setUseQuiet(e.target.checked)}
                    className="w-4 h-4 rounded border-stream-border bg-stream-bg text-blue-500 focus:ring-blue-500/40"
                  />
                  <span>{t.useQuietUninstall}</span>
                </label>
              )}

              <div className="flex items-center gap-2 text-xs text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3.5 py-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t.safetyFooter}</span>
              </div>
            </div>
          )}

          {/* Stage: Uninstalling */}
          {stage === "uninstalling" && (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
              <Loader2 className="w-10 h-10 text-blue-400 animate-spin" />
              <div className="text-base font-medium text-white">{t.runningUninstaller}</div>
              <p className="text-xs text-slate-400 max-w-md">{t.waitingForExit}</p>
            </div>
          )}

          {/* Stage: Scanning */}
          {stage === "scanning" && (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
              <Loader2 className="w-10 h-10 text-cyan-400 animate-spin" />
              <div className="text-base font-medium text-white">{t.scanningLeftovers}</div>
            </div>
          )}

          {/* Stage: Review Leftovers */}
          {stage === "review" && (
            <div className="space-y-4">
              {uninstallResult && (
                <div
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                    uninstallResult.success
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {uninstallResult.success ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    )}
                    <span>
                      {uninstallResult.success ? t.uninstallerFinished : t.uninstallerWarning}
                      {uninstallResult.exitCode !== null
                        ? ` (${t.exitCode}: ${uninstallResult.exitCode})`
                        : ""}
                    </span>
                  </div>
                </div>
              )}

              {totalFound === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center space-y-2.5 rounded-xl border border-stream-border bg-stream-bg/50">
                  <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                  <p className="text-sm text-slate-200 max-w-md">{t.noLeftoversFound}</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        {t.leftoversFoundTitle} ({totalFound})
                      </h3>
                      <p className="text-xs text-slate-400">{t.leftoversFoundHint}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setSelectedPaths(new Set(leftovers.map((i) => i.path)));
                          setSelectedReg(new Set(regLeftovers.map((r) => r.fullPath)));
                        }}
                        className="text-xs px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200 transition-colors"
                      >
                        {t.selectAll}
                      </button>
                      <button
                        onClick={() => {
                          setSelectedPaths(new Set());
                          setSelectedReg(new Set());
                        }}
                        className="text-xs px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300 transition-colors"
                      >
                        {t.deselectAll}
                      </button>
                    </div>
                  </div>

                  {/* Disk + Registry leftovers list */}
                  <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                    {leftovers.map((item) => {
                      const checked = selectedPaths.has(item.path);
                      return (
                        <div
                          key={item.path}
                          className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                            checked
                              ? "border-blue-500/50 bg-blue-500/5"
                              : "border-stream-border bg-stream-card/50 hover:border-slate-600"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePath(item.path)}
                            className="mt-1 w-4 h-4 rounded border-stream-border bg-stream-bg text-blue-500 focus:ring-blue-500/40 cursor-pointer"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                                {item.category}
                              </span>
                              <span className="text-xs font-semibold text-white">
                                {formatBytes(item.sizeBytes)}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                ({item.fileCount} {t.filesCount})
                              </span>
                            </div>
                            <div
                              className="text-xs font-mono text-slate-200 break-all"
                              title={item.path}
                            >
                              {item.path}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {item.matchReason}
                            </div>
                          </div>
                          <button
                            onClick={() => handleInspect(item.path)}
                            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border/80 transition-colors"
                            title={t.inspectInExplorer}
                          >
                            <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                            <span>{t.inspectInExplorer}</span>
                          </button>
                        </div>
                      );
                    })}

                    {regLeftovers.map((item) => {
                      const checked = selectedReg.has(item.fullPath);
                      return (
                        <div
                          key={item.fullPath}
                          className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                            checked
                              ? "border-purple-500/50 bg-purple-500/5"
                              : "border-stream-border bg-stream-card/50 hover:border-slate-600"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleReg(item.fullPath)}
                            className="mt-1 w-4 h-4 rounded border-stream-border bg-stream-bg text-purple-500 focus:ring-purple-500/40 cursor-pointer"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-purple-500/15 text-purple-300 border border-purple-500/25">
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
                            onClick={() => handleOpenRegedit(item.fullPath)}
                            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border/80 transition-colors"
                          >
                            <Database className="w-3.5 h-3.5 text-purple-400" />
                            <span>{t.openInRegedit}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Delete mode selector (applies to disk leftovers) */}
                  {leftovers.length > 0 && (
                    <div className="rounded-xl border border-stream-border bg-stream-bg/70 p-3.5 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-300">
                        {t.deleteModeLabel}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <label
                          className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 cursor-pointer text-xs transition-colors ${
                            !permanentDelete
                              ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-200"
                              : "border-stream-border bg-stream-card/50 text-slate-400"
                          }`}
                        >
                          <input
                            type="radio"
                            name="deleteMode"
                            checked={!permanentDelete}
                            onChange={() => setPermanentDelete(false)}
                            className="text-emerald-500 focus:ring-emerald-500/40"
                          />
                          <span>{t.modeRecycleBin}</span>
                        </label>
                        <label
                          className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 cursor-pointer text-xs transition-colors ${
                            permanentDelete
                              ? "border-red-500/60 bg-red-500/10 text-red-200"
                              : "border-stream-border bg-stream-card/50 text-slate-400"
                          }`}
                        >
                          <input
                            type="radio"
                            name="deleteMode"
                            checked={permanentDelete}
                            onChange={() => setPermanentDelete(true)}
                            className="text-red-500 focus:ring-red-500/40"
                          />
                          <span>{t.modePermanent}</span>
                        </label>
                      </div>
                      {permanentDelete && (
                        <div className="flex items-start gap-2 text-xs text-red-300 pt-1">
                          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          <span>{t.permanentWarning}</span>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Stage: Deleting */}
          {stage === "deleting" && (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
              <Loader2 className="w-10 h-10 text-red-400 animate-spin" />
              <div className="text-base font-medium text-white">{t.deleting}</div>
            </div>
          )}

          {/* Stage: Done */}
          {stage === "done" && deleteResult && (
            <div className="space-y-4">
              <div className="flex flex-col items-center justify-center py-6 text-center space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
                <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                <h3 className="text-base font-semibold text-white">{t.cleanupDoneTitle}</h3>
                <div className="flex items-center gap-4 text-xs text-emerald-200">
                  <span>
                    <strong>{deleteResult.deleted.length}</strong> {t.cleanedCount}
                  </span>
                  {deleteResult.freedBytes > 0 && (
                    <span className="flex items-center gap-1">
                      <HardDrive className="w-3.5 h-3.5" />
                      <strong>{formatBytes(deleteResult.freedBytes)}</strong> {t.freedSpace}
                    </span>
                  )}
                </div>
              </div>

              {deleteResult.failed.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-amber-300">
                    {deleteResult.failed.length} {t.failedCount}
                  </div>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {deleteResult.failed.map((f) => (
                      <div key={f.path} className="text-xs text-amber-100/90 font-mono break-all">
                        <div>{f.path}</div>
                        <div className="text-[11px] text-amber-300/80">{f.error}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-stream-border bg-stream-card/70">
          {stage === "confirm" && (
            <>
              <button
                onClick={runLeftoverScan}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 transition-colors"
              >
                <FolderSearch className="w-4 h-4 text-cyan-400" />
                <span>{t.skipToScan}</span>
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => onClose(didModify)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-stream-elevated transition-colors"
                >
                  {t.cancel}
                </button>
                <button
                  onClick={handleStartUninstall}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/25 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.startUninstall}</span>
                </button>
              </div>
            </>
          )}

          {stage === "review" && (
            <>
              <button
                onClick={runLeftoverScan}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.rescan}</span>
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => onClose(didModify)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:bg-stream-elevated transition-colors"
                >
                  {t.close}
                </button>
                {totalFound > 0 && (
                  <button
                    disabled={totalSelected === 0}
                    onClick={handleDeleteSelected}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                      permanentDelete
                        ? "bg-red-600 hover:bg-red-500 shadow-lg shadow-red-600/25"
                        : "bg-blue-600 hover:bg-blue-500 shadow-lg shadow-blue-600/25"
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>
                      {t.deleteSelected} ({totalSelected} {t.selectedSummary}
                      {selectedBytes > 0 ? ` • ${formatBytes(selectedBytes)}` : ""})
                    </span>
                  </button>
                )}
              </div>
            </>
          )}

          {stage === "done" && (
            <div className="w-full flex justify-end">
              <button
                onClick={() => onClose(true)}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors"
              >
                {t.close}
              </button>
            </div>
          )}

          {(stage === "uninstalling" || stage === "scanning" || stage === "deleting") && (
            <div className="w-full flex justify-end text-xs text-slate-500">
              StreamUninstall
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
