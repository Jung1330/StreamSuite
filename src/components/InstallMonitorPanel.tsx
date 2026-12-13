import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  FolderOpen,
  HardDrive,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import {
  DeleteErrorItem,
  DeleteResult,
  MonitorStatus,
  SnapshotDiffSession,
} from "../types";
import { TranslationDict } from "../i18n";
import { formatBytes } from "../utils/format";

interface InstallMonitorPanelProps {
  t: TranslationDict;
  onCleanupDone: () => void;
}

export const InstallMonitorPanel: React.FC<InstallMonitorPanelProps> = ({
  t,
  onCleanupDone,
}) => {
  const [status, setStatus] = useState<MonitorStatus>({
    active: false,
    startedAt: "",
    diskEntriesCount: 0,
    regEntriesCount: 0,
  });
  const [sessions, setSessions] = useState<SnapshotDiffSession[]>([]);
  const [sessionName, setSessionName] = useState("");
  const [busy, setBusy] = useState<"starting" | "finishing" | "reverting" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Per-expanded-session selection
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [selectedReg, setSelectedReg] = useState<Set<string>>(new Set());
  const [createRegBackup, setCreateRegBackup] = useState(true);

  const [revertSummary, setRevertSummary] = useState<{
    deletedCount: number;
    freedBytes: number;
    backupDir: string | null;
    failed: DeleteErrorItem[];
  } | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [st, list] = await Promise.all([
        invoke<MonitorStatus>("get_install_monitor_status"),
        invoke<SnapshotDiffSession[]>("list_snapshot_sessions"),
      ]);
      setStatus(st);
      setSessions(list);
    } catch (err) {
      setErrorMsg(String(err));
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleStart = async () => {
    setErrorMsg(null);
    setRevertSummary(null);
    setBusy("starting");
    try {
      const st = await invoke<MonitorStatus>("start_install_monitor");
      setStatus(st);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async () => {
    setErrorMsg(null);
    try {
      await invoke("cancel_install_monitor");
      await refreshAll();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const openSession = (sess: SnapshotDiffSession) => {
    if (expandedId === sess.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(sess.id);
    // Pre-select newly added paths and newly added registry keys (leave modified unchecked by default for safety)
    setSelectedFiles(new Set(sess.addedPaths.map((p) => p.path)));
    setSelectedReg(new Set(sess.addedRegistryKeys.map((r) => r.fullPath)));
    setRevertSummary(null);
  };

  const handleFinish = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);
    setBusy("finishing");
    try {
      const created = await invoke<SnapshotDiffSession>("finish_install_monitor", {
        sessionName: sessionName.trim(),
      });
      setSessionName("");
      await refreshAll();
      setExpandedId(created.id);
      setSelectedFiles(new Set(created.addedPaths.map((p) => p.path)));
      setSelectedReg(new Set(created.addedRegistryKeys.map((r) => r.fullPath)));
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteLog = async (id: string) => {
    try {
      await invoke("delete_snapshot_session", { id });
      if (expandedId === id) setExpandedId(null);
      await refreshAll();
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleRevertSelected = async (sess: SnapshotDiffSession) => {
    const filePaths = Array.from(selectedFiles);
    const regTuples: [string, string][] = sess.addedRegistryKeys
      .filter((r) => selectedReg.has(r.fullPath))
      .map((r) => [r.hive, r.subkey]);

    if (filePaths.length === 0 && regTuples.length === 0) return;

    setErrorMsg(null);
    setBusy("reverting");
    try {
      let deletedCount = 0;
      let freedBytes = 0;
      let backupDir: string | null = null;
      const failed: DeleteErrorItem[] = [];

      if (filePaths.length > 0) {
        const res = await invoke<DeleteResult>("delete_leftovers", {
          paths: filePaths,
          permanent: false,
        });
        deletedCount += res.deleted.length;
        freedBytes += res.freedBytes;
        failed.push(...res.failed);
      }

      if (regTuples.length > 0) {
        const regRes = await invoke<DeleteResult>("delete_registry_keys", {
          keys: regTuples,
          createBackup: createRegBackup,
        });
        deletedCount += regRes.deleted.length;
        backupDir = regRes.backupDir;
        failed.push(...regRes.failed);
      }

      setRevertSummary({ deletedCount, freedBytes, backupDir, failed });
      onCleanupDone();
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
      {/* Control Card */}
      <div className="rounded-2xl border border-stream-border bg-stream-surface/80 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              <span>{t.monitorTitle}</span>
              {status.active && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {t.monitorActiveBadge}
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">{t.monitorSubtitle}</p>
          </div>

          {!status.active && (
            <button
              onClick={handleStart}
              disabled={busy !== null}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white shadow-lg shadow-emerald-600/20 transition-all"
            >
              {busy === "starting" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              <span>{busy === "starting" ? t.monitorTakingSnap : t.monitorStartBtn}</span>
            </button>
          )}
        </div>

        {status.active && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-200">
              <span>{t.monitorActiveInfo}</span>
              <span className="font-mono text-[11px] text-emerald-300/90">
                {status.diskEntriesCount} {t.monitorTrackedMeta} {status.regEntriesCount}{" "}
                {t.monitorTrackedReg}
              </span>
            </div>

            <form onSubmit={handleFinish} className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={sessionName}
                onChange={(e) => setSessionName(e.target.value)}
                placeholder={t.monitorSessionNamePlaceholder}
                className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl bg-stream-bg border border-emerald-500/40 focus:border-emerald-400 focus:outline-none text-xs text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={busy !== null}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white"
              >
                {busy === "finishing" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
                <span>{busy === "finishing" ? t.monitorDiffing : t.monitorFinishBtn}</span>
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={busy !== null}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-300"
              >
                {t.monitorCancelBtn}
              </button>
            </form>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="break-all">{errorMsg}</span>
        </div>
      )}

      {revertSummary && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 space-y-2 text-xs text-emerald-200">
          <div className="flex flex-wrap items-center gap-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold">{t.deepCleanSuccess}</span>
            <span>
              <strong>{revertSummary.deletedCount}</strong> {t.cleanedCount}
            </span>
            {revertSummary.freedBytes > 0 && (
              <span>
                <strong>{formatBytes(revertSummary.freedBytes)}</strong> {t.freedSpace}
              </span>
            )}
          </div>
          {revertSummary.backupDir && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-500/20">
              <span className="font-mono text-[11px] truncate">
                {t.backupSavedLabel} {revertSummary.backupDir}
              </span>
              <button
                onClick={() =>
                  invoke("reveal_in_explorer", { path: revertSummary.backupDir }).catch(() => {})
                }
                className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[11px]"
              >
                {t.openBackupFolder}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Saved Sessions */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {t.monitorSavedTitle} ({sessions.length})
        </h3>

        {sessions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stream-border bg-stream-surface/30 py-12 text-center text-xs text-slate-500">
            {t.monitorNoSessions}
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((sess) => {
              const isOpen = expandedId === sess.id;
              const totalSel = selectedFiles.size + selectedReg.size;
              return (
                <div
                  key={sess.id}
                  className="rounded-2xl border border-stream-border bg-stream-surface/70 overflow-hidden"
                >
                  <div
                    onClick={() => openSession(sess)}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-stream-card/70 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-cyan-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {sess.name}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {sess.createdAt}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                        +{sess.addedPaths.length} {t.monitorAddedDisk}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/25">
                        ~{sess.modifiedPaths.length} {t.monitorModifiedDisk}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 border border-purple-500/25">
                        +{sess.addedRegistryKeys.length} {t.monitorAddedReg}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLog(sess.id);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/10"
                        title={t.monitorDeleteLogBtn}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-stream-border bg-stream-bg/60 p-4 space-y-4">
                      {/* Revert bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            onClick={() => {
                              setSelectedFiles(
                                new Set([
                                  ...sess.addedPaths.map((p) => p.path),
                                  ...sess.modifiedPaths.map((p) => p.path),
                                ])
                              );
                              setSelectedReg(
                                new Set(sess.addedRegistryKeys.map((r) => r.fullPath))
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200 text-xs"
                          >
                            {t.selectAll}
                          </button>
                          <button
                            onClick={() => {
                              setSelectedFiles(new Set());
                              setSelectedReg(new Set());
                            }}
                            className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300 text-xs"
                          >
                            {t.deselectAll}
                          </button>
                          <label className="inline-flex items-center gap-2 text-xs text-emerald-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={createRegBackup}
                              onChange={(e) => setCreateRegBackup(e.target.checked)}
                              className="rounded border-stream-border bg-stream-bg text-emerald-500"
                            />
                            <Save className="w-3.5 h-3.5" />
                            <span>{t.backupRegCheckbox}</span>
                          </label>
                        </div>

                        <button
                          disabled={busy !== null || totalSel === 0}
                          onClick={() => handleRevertSelected(sess)}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white"
                        >
                          {busy === "reverting" ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {t.monitorRevertBtn} ({totalSel})
                          </span>
                        </button>
                      </div>

                      {/* Added Disk */}
                      {sess.addedPaths.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase text-emerald-300 flex items-center gap-1.5">
                            <HardDrive className="w-3.5 h-3.5" />
                            <span>
                              {t.monitorAddedDisk} ({sess.addedPaths.length})
                            </span>
                          </div>
                          {sess.addedPaths.map((item) => (
                            <div
                              key={item.path}
                              className="flex items-center gap-2.5 rounded-lg border border-stream-border bg-stream-card/60 px-3 py-2 text-xs"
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
                                className="rounded border-stream-border bg-stream-bg text-blue-500"
                              />
                              <span className="font-mono text-slate-200 break-all flex-1">
                                {item.path}
                              </span>
                              <span className="text-[11px] text-slate-400 shrink-0">
                                {formatBytes(item.sizeBytes)}
                              </span>
                              <button
                                onClick={() =>
                                  invoke("reveal_in_explorer", { path: item.path }).catch(() => {})
                                }
                                className="p-1 rounded hover:bg-stream-elevated text-cyan-400"
                                title={t.inspectInExplorer}
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Modified Disk */}
                      {sess.modifiedPaths.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase text-amber-300 flex items-center gap-1.5">
                            <HardDrive className="w-3.5 h-3.5" />
                            <span>
                              {t.monitorModifiedDisk} ({sess.modifiedPaths.length})
                            </span>
                          </div>
                          {sess.modifiedPaths.map((item) => (
                            <div
                              key={item.path}
                              className="flex items-center gap-2.5 rounded-lg border border-stream-border bg-stream-card/40 px-3 py-2 text-xs"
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
                                className="rounded border-stream-border bg-stream-bg text-amber-500"
                              />
                              <span className="font-mono text-slate-300 break-all flex-1">
                                {item.path}
                              </span>
                              <button
                                onClick={() =>
                                  invoke("reveal_in_explorer", { path: item.path }).catch(() => {})
                                }
                                className="p-1 rounded hover:bg-stream-elevated text-cyan-400"
                                title={t.inspectInExplorer}
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Added Registry */}
                      {sess.addedRegistryKeys.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase text-purple-300 flex items-center gap-1.5">
                            <Database className="w-3.5 h-3.5" />
                            <span>
                              {t.monitorAddedReg} ({sess.addedRegistryKeys.length})
                            </span>
                          </div>
                          {sess.addedRegistryKeys.map((item) => (
                            <div
                              key={item.fullPath}
                              className="flex items-center gap-2.5 rounded-lg border border-stream-border bg-stream-card/60 px-3 py-2 text-xs"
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
                                className="rounded border-stream-border bg-stream-bg text-purple-500"
                              />
                              <span className="font-mono text-slate-200 break-all flex-1">
                                {item.fullPath}
                              </span>
                              <button
                                onClick={() =>
                                  invoke("open_in_regedit", { fullPath: item.fullPath }).catch(
                                    () => {}
                                  )
                                }
                                className="p-1 rounded hover:bg-stream-elevated text-purple-400"
                                title={t.openInRegedit}
                              >
                                <Database className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
