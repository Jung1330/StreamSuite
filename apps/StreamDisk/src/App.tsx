import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Clock,
  CopyCheck,
  Files,
  Filter,
  FolderOpen,
  FolderSearch,
  HardDrive,
  History,
  LayoutGrid,
  ListOrdered,
  PieChart,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  ActiveTab,
  DriveInfo,
  ExtensionFilterKey,
  Lang,
  NodeView,
  ScanProgress,
  ScanSummary,
  TrashResult,
} from "./types";
import {
  EXTENSION_PRESETS,
  formatBytes,
  formatDuration,
  formatNumber,
  translations,
} from "./i18n";
import { FolderTree } from "./components/FolderTree";
import { TreemapView } from "./components/TreemapView";
import { TopFilesView } from "./components/TopFilesView";
import { TypeDistributionView } from "./components/TypeDistributionView";
import { DuplicateFinderView } from "./components/DuplicateFinderView";
import { SnapshotDiffView } from "./components/SnapshotDiffView";
import {
  TrashConfirmModal,
  TrashTarget,
} from "./components/TrashConfirmModal";

const EXT_KEYS: ExtensionFilterKey[] = ["all", "video", "archive", "iso", "exec"];

export function App() {
  const [lang, setLang] = useState<Lang>("tr");
  const t = translations[lang];

  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [loadingDrives, setLoadingDrives] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [scanTarget, setScanTarget] = useState("");
  const [progress, setProgress] = useState<ScanProgress | null>(null);

  const [summary, setSummary] = useState<ScanSummary | null>(null);
  const [nodeView, setNodeView] = useState<NodeView | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("treemap");

  const [extFilter, setExtFilter] = useState<ExtensionFilterKey>("all");
  const [extMode, setExtMode] = useState<"highlight" | "filter">("highlight");

  const [trashTarget, setTrashTarget] = useState<TrashTarget | null>(null);
  const [trashing, setTrashing] = useState(false);

  const [toast, setToast] = useState<{
    message: string;
    tone: "info" | "success" | "error";
  } | null>(null);

  const showToast = useCallback(
    (message: string, tone: "info" | "success" | "error" = "info") => {
      setToast({ message, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const loadDrives = useCallback(async () => {
    setLoadingDrives(true);
    try {
      const list = await invoke<DriveInfo[]>("get_drives");
      setDrives(list);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setLoadingDrives(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadDrives();
  }, [loadDrives]);

  useEffect(() => {
    const unlistenPromise = listen<ScanProgress>("scan-progress", (event) => {
      setProgress(event.payload);
    });
    return () => {
      unlistenPromise.then((unlisten) => unlisten());
    };
  }, []);

  const loadNodeView = useCallback(
    async (nodeId: number, filterKey: ExtensionFilterKey = extFilter) => {
      try {
        const exts = EXTENSION_PRESETS[filterKey].extensions;
        const view = await invoke<NodeView>("get_node_view", {
          nodeId,
          limit: 250,
          extensions: exts.length > 0 ? exts : null,
        });
        setNodeView(view);
      } catch (err) {
        showToast(String(err), "error");
      }
    },
    [extFilter, showToast]
  );

  const handleChangeExtFilter = useCallback(
    (nextKey: ExtensionFilterKey) => {
      setExtFilter(nextKey);
      if (nodeView) {
        loadNodeView(nodeView.node.id, nextKey);
      }
    },
    [loadNodeView, nodeView]
  );

  const runScan = useCallback(
    async (path: string) => {
      if (!path) return;
      setScanning(true);
      setCancelling(false);
      setScanTarget(path);
      setExtFilter("all");
      setProgress({
        scanned_files: 0,
        scanned_dirs: 0,
        scanned_bytes: 0,
        skipped_count: 0,
        current_path: path,
        elapsed_ms: 0,
      });

      try {
        const res = await invoke<ScanSummary>("start_scan", { path });
        setSummary(res);
        setActiveTab("treemap");
        await loadNodeView(res.root_id, "all");
        if (res.cancelled) {
          showToast(translations[lang].scanCancelledNotice, "info");
        }
      } catch (err) {
        showToast(String(err), "error");
      } finally {
        setScanning(false);
        setCancelling(false);
      }
    },
    [lang, loadNodeView, showToast]
  );

  const handleCancelScan = useCallback(async () => {
    setCancelling(true);
    try {
      await invoke("cancel_scan");
    } catch {
      // ignore
    }
  }, []);

  const handlePickFolder = useCallback(async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
      });
      if (typeof selected === "string" && selected.length > 0) {
        await runScan(selected);
      }
    } catch (err) {
      showToast(String(err), "error");
    }
  }, [runScan, showToast]);

  const handleReveal = useCallback(
    async (path: string) => {
      try {
        await invoke("reveal_in_explorer", { path });
      } catch (err) {
        showToast(String(err), "error");
      }
    },
    [showToast]
  );

  const handleCopyPath = useCallback(
    async (path: string) => {
      try {
        await navigator.clipboard.writeText(path);
        showToast(t.copiedToast, "success");
      } catch (err) {
        showToast(String(err), "error");
      }
    },
    [showToast, t.copiedToast]
  );

  const handleConfirmTrash = useCallback(async () => {
    if (!trashTarget) return;
    setTrashing(true);
    try {
      const res = await invoke<TrashResult>("trash_item", {
        nodeId: trashTarget.id ?? null,
        path: trashTarget.path,
      });
      if (res.summary) {
        setSummary(res.summary);
      }
      if (nodeView) {
        const targetId =
          nodeView.node.id === trashTarget.id
            ? nodeView.breadcrumbs.length >= 2
              ? nodeView.breadcrumbs[nodeView.breadcrumbs.length - 2].id
              : 0
            : nodeView.node.id;
        await loadNodeView(targetId, extFilter);
      }
      loadDrives();
      showToast(
        `${t.trashedToast} (${formatBytes(res.freed_bytes || trashTarget.size)} ${t.freedLabel})`,
        "success"
      );
      setTrashTarget(null);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setTrashing(false);
    }
  }, [
    extFilter,
    loadDrives,
    loadNodeView,
    nodeView,
    showToast,
    t.freedLabel,
    t.trashedToast,
    trashTarget,
  ]);

  const handleGoUp = useCallback(() => {
    if (!nodeView || nodeView.breadcrumbs.length < 2) return;
    const parent = nodeView.breadcrumbs[nodeView.breadcrumbs.length - 2];
    loadNodeView(parent.id, extFilter);
  }, [extFilter, loadNodeView, nodeView]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#090b10] text-slate-100 overflow-hidden">
      {/* Top Header */}
      <header className="h-14 px-4 border-b border-slate-800/80 bg-[#0c1018]/90 backdrop-blur flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => {
              if (!scanning) {
                setSummary(null);
                setNodeView(null);
                loadDrives();
              }
            }}
            className="flex items-center gap-2.5 group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500/20 to-indigo-600/30 border border-sky-400/30 flex items-center justify-center shadow-inner">
              <svg viewBox="0 0 32 32" className="w-6 h-6">
                <rect x="3" y="3" width="14" height="12" rx="2.5" fill="#38bdf8" />
                <rect x="19" y="3" width="10" height="16" rx="2.5" fill="#818cf8" />
                <rect x="3" y="17" width="10" height="12" rx="2.5" fill="#10b981" />
                <rect x="15" y="21" width="14" height="8" rx="2.5" fill="#f43f5e" />
                <circle cx="16" cy="16" r="4.8" fill="#0b1120" stroke="#e2e8f0" strokeWidth="1.5" />
                <circle cx="16" cy="16" r="1.6" fill="#38bdf8" />
              </svg>
            </div>
            <div className="text-left leading-tight">
              <div className="text-sm font-bold tracking-tight bg-gradient-to-r from-sky-300 via-blue-200 to-indigo-300 bg-clip-text text-transparent">
                StreamDisk
              </div>
              <div className="text-[10px] text-slate-400 font-medium">
                {t.appSubtitle}
              </div>
            </div>
          </button>

          {summary && !scanning && (
            <>
              <div className="h-5 w-px bg-slate-800 mx-1" />
              <button
                onClick={() => {
                  setSummary(null);
                  setNodeView(null);
                  loadDrives();
                }}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.drives}</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            disabled={scanning}
            onClick={handlePickFolder}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <FolderSearch className="w-3.5 h-3.5" />
            <span>{t.selectFolder}</span>
          </button>

          {summary && !scanning && (
            <button
              onClick={() => runScan(summary.root_path)}
              title={t.rescan}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#141b29] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.rescan}</span>
            </button>
          )}

          <div className="flex items-center rounded-lg bg-[#111725] border border-slate-800 p-0.5 text-[11px] font-semibold">
            <button
              onClick={() => setLang("tr")}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                lang === "tr"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              TR
            </button>
            <button
              onClick={() => setLang("en")}
              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                lang === "en"
                  ? "bg-sky-500 text-slate-950"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 overflow-hidden flex flex-col p-4 gap-3 relative">
        {scanning ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-full max-w-xl rounded-2xl bg-[#0e131e] border border-slate-800 shadow-2xl p-6 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                    <HardDrive className="w-5 h-5 text-sky-400 animate-pulse" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-slate-100">
                      {t.scanningTitle}
                    </h2>
                    <p className="text-xs text-sky-300 font-mono truncate">
                      {scanTarget}
                    </p>
                  </div>
                </div>
                <button
                  onClick={handleCancelScan}
                  disabled={cancelling}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 disabled:opacity-50 flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{cancelling ? t.cancelling : t.cancelScan}</span>
                </button>
              </div>

              <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
                <div className="h-full w-2/5 rounded-full bg-gradient-to-r from-sky-500 via-indigo-400 to-cyan-400 animate-pulse-glow" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-[#090c13] border border-slate-800/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    {t.scanningSize}
                  </div>
                  <div className="text-sm font-bold text-sky-300 tabular-nums mt-1">
                    {formatBytes(progress?.scanned_bytes ?? 0)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#090c13] border border-slate-800/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    {t.scanningFiles}
                  </div>
                  <div className="text-sm font-bold text-slate-100 tabular-nums mt-1">
                    {formatNumber(progress?.scanned_files ?? 0, lang)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#090c13] border border-slate-800/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    {t.scanningDirs}
                  </div>
                  <div className="text-sm font-bold text-slate-100 tabular-nums mt-1">
                    {formatNumber(progress?.scanned_dirs ?? 0, lang)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#090c13] border border-slate-800/80 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">
                    {t.elapsed}
                  </div>
                  <div className="text-sm font-bold text-slate-100 tabular-nums mt-1">
                    {formatDuration(progress?.elapsed_ms ?? 0)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500">
                <span className="font-mono truncate">
                  {progress?.current_path}
                </span>
                {(progress?.skipped_count ?? 0) > 0 && (
                  <span className="shrink-0 text-amber-400/80">
                    {t.scanningSkipped}: {progress?.skipped_count}
                  </span>
                )}
              </div>
            </div>
          </div>
        ) : !summary ? (
          <div className="flex-1 overflow-y-auto max-w-5xl w-full mx-auto py-4 space-y-6">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-bold text-slate-100">{t.drives}</h1>
              <button
                onClick={loadDrives}
                disabled={loadingDrives}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#121826] hover:bg-slate-800 text-slate-300 border border-slate-800 transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingDrives ? "animate-spin" : ""}`}
                />
                <span>{t.refreshDrives}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {drives.map((drive) => {
                const barColor =
                  drive.used_percent >= 90
                    ? "from-rose-500 to-red-500"
                    : drive.used_percent >= 78
                    ? "from-amber-500 to-orange-500"
                    : "from-sky-500 to-indigo-500";
                return (
                  <div
                    key={drive.mount_point}
                    onClick={() => runScan(drive.mount_point)}
                    className="group rounded-2xl bg-[#0e131e] hover:bg-[#131a29] border border-slate-800/90 hover:border-sky-500/40 p-5 transition-all cursor-pointer flex flex-col justify-between gap-4 shadow-lg"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-sky-500/10 border border-sky-500/20 group-hover:border-sky-400/40 flex items-center justify-center shrink-0 transition-colors">
                          <HardDrive className="w-5 h-5 text-sky-400" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-base font-bold text-slate-100">
                              {drive.mount_point}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase rounded bg-slate-800 text-slate-300">
                              {drive.kind}
                            </span>
                          </div>
                          <div className="text-xs text-slate-400 truncate mt-0.5">
                            {drive.name ||
                              (drive.is_removable ? t.removable : t.localDisk)}{" "}
                            • {drive.file_system || "NTFS"}
                          </div>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-500/15 text-sky-300 group-hover:bg-sky-500 group-hover:text-slate-950 transition-colors shrink-0">
                        {t.scanDrive}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div className="h-2.5 rounded-full bg-slate-800/90 overflow-hidden">
                        <div
                          className={`h-full rounded-full bg-gradient-to-r ${barColor} transition-all duration-500`}
                          style={{
                            width: `${Math.min(100, drive.used_percent)}%`,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="text-slate-300 font-medium">
                          {formatBytes(drive.used_space)}{" "}
                          <span className="text-slate-500 font-normal">
                            {t.used}
                          </span>
                        </span>
                        <span className="text-slate-400">
                          {formatBytes(drive.available_space)}{" "}
                          <span className="text-slate-500">{t.free}</span>
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                        <span>
                          {t.total}: {formatBytes(drive.total_space)}
                        </span>
                        <span>{drive.used_percent.toFixed(1)}%</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl bg-gradient-to-r from-[#0e1525] to-[#111526] border border-dashed border-slate-700/90 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-6 h-6 text-indigo-300" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    {t.customFolderTitle}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {t.customFolderDesc}
                  </p>
                </div>
              </div>
              <button
                onClick={handlePickFolder}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-slate-950 shadow-lg shadow-sky-500/15 transition-all shrink-0 cursor-pointer"
              >
                {t.chooseFolderBtn}
              </button>
            </div>
          </div>
        ) : (
          /* Active Scan Results */
          <>
            {/* Top Summary & 5 Tabs Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0e131e] border border-slate-800/80 flex-wrap">
                <button
                  onClick={() => setActiveTab("treemap")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "treemap"
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{t.tabTreemap}</span>
                </button>
                <button
                  onClick={() => setActiveTab("top_files")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "top_files"
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                  <span>{t.tabTopFiles}</span>
                </button>
                <button
                  onClick={() => setActiveTab("types")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "types"
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <PieChart className="w-3.5 h-3.5" />
                  <span>{t.tabTypes}</span>
                </button>
                <button
                  onClick={() => setActiveTab("duplicates")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "duplicates"
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <CopyCheck className="w-3.5 h-3.5" />
                  <span>{t.tabDuplicates}</span>
                </button>
                <button
                  onClick={() => setActiveTab("diff")}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === "diff"
                      ? "bg-sky-500/20 text-sky-300 border border-sky-500/30"
                      : "text-slate-400 hover:text-slate-200 border border-transparent"
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>{t.tabDiff}</span>
                </button>
              </div>

              {/* Compact Scan Metrics */}
              <div className="flex items-center gap-3.5 text-xs text-slate-400 bg-[#0e131e] border border-slate-800/80 rounded-xl px-3.5 py-2">
                <span className="font-bold text-sky-300 tabular-nums">
                  {formatBytes(summary.total_size)}
                </span>
                <span className="flex items-center gap-1 tabular-nums">
                  <Files className="w-3.5 h-3.5 text-slate-500" />
                  {formatNumber(summary.total_files, lang)} {t.files}
                </span>
                <span className="hidden xl:flex items-center gap-1 tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-slate-500" />
                  {formatDuration(summary.duration_ms)}
                </span>
                {summary.skipped_count > 0 && (
                  <span
                    title={t.scanningSkipped}
                    className="hidden xl:flex items-center gap-1 text-amber-400/80 tabular-nums"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {summary.skipped_count}
                  </span>
                )}
              </div>
            </div>

            {/* Tab 1: Folder Tree & Treemap + Extension Filter Bar */}
            {activeTab === "treemap" && nodeView && (
              <div className="flex-1 flex flex-col gap-2.5 overflow-hidden">
                {/* Breadcrumb + Extension Filter Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0e131e] border border-slate-800/80 shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto">
                    <button
                      onClick={handleGoUp}
                      disabled={nodeView.breadcrumbs.length < 2}
                      title={t.upOneLevel}
                      className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 disabled:opacity-30 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center gap-1 text-xs min-w-0 overflow-x-auto">
                      {nodeView.breadcrumbs.map((crumb, idx) => {
                        const isLast = idx === nodeView.breadcrumbs.length - 1;
                        return (
                          <React.Fragment key={crumb.id}>
                            {idx > 0 && (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            )}
                            <button
                              onClick={() => loadNodeView(crumb.id, extFilter)}
                              className={`px-2 py-1 rounded-md truncate max-w-[180px] transition-colors shrink-0 cursor-pointer ${
                                isLast
                                  ? "bg-sky-500/15 text-sky-300 font-semibold"
                                  : "text-slate-300 hover:bg-slate-800 hover:text-white"
                              }`}
                              title={crumb.path}
                            >
                              {crumb.name}
                            </button>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </div>

                  {/* Extension Filter Controls */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <Filter className="w-3.5 h-3.5 text-slate-500" />
                    {EXT_KEYS.map((key) => {
                      const active = extFilter === key;
                      const preset = EXTENSION_PRESETS[key];
                      return (
                        <button
                          key={key}
                          onClick={() => handleChangeExtFilter(key)}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? "bg-sky-500/20 text-sky-200 border-sky-400/50"
                              : "bg-[#090c13] text-slate-400 border-slate-800 hover:text-slate-200"
                          }`}
                        >
                          {key === "all" ? t.extAll : preset.badge}
                        </button>
                      );
                    })}

                    {extFilter !== "all" && (
                      <>
                        <div className="flex items-center rounded-md bg-[#090c13] border border-slate-800 p-0.5 text-[10px] font-semibold">
                          <button
                            onClick={() => setExtMode("highlight")}
                            className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                              extMode === "highlight"
                                ? "bg-sky-500/30 text-sky-200"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {t.extModeHighlight}
                          </button>
                          <button
                            onClick={() => setExtMode("filter")}
                            className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                              extMode === "filter"
                                ? "bg-sky-500/30 text-sky-200"
                                : "text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {t.extModeFilter}
                          </button>
                        </div>
                        <span className="text-[11px] font-bold text-sky-300 tabular-nums pl-1">
                          {formatBytes(nodeView.node.matched_size)}
                        </span>
                      </>
                    )}

                    {extFilter === "all" && (
                      <span className="text-xs font-semibold text-slate-300 tabular-nums pl-2 border-l border-slate-800">
                        {formatBytes(nodeView.node.size)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Split Pane: Left Folder Tree + Right Treemap */}
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-3 overflow-hidden min-h-0">
                  <FolderTree
                    items={nodeView.children}
                    selectedNodeId={nodeView.node.id}
                    lang={lang}
                    extFilter={extFilter}
                    extMode={extMode}
                    onSelectFolder={(id) => loadNodeView(id, extFilter)}
                    onReveal={handleReveal}
                    onCopyPath={handleCopyPath}
                    onRequestTrash={setTrashTarget}
                  />
                  <TreemapView
                    childrenItems={nodeView.children}
                    lang={lang}
                    extFilter={extFilter}
                    extMode={extMode}
                    onDrillDown={(id) => loadNodeView(id, extFilter)}
                    onReveal={handleReveal}
                    onCopyPath={handleCopyPath}
                    onRequestTrash={setTrashTarget}
                  />
                </div>
              </div>
            )}

            {/* Tab 2: Top 100 Largest Files + Forgotten Giant Files */}
            {activeTab === "top_files" && (
              <div className="flex-1 overflow-hidden min-h-0">
                <TopFilesView
                  files={summary.top_files}
                  lang={lang}
                  onReveal={handleReveal}
                  onCopyPath={handleCopyPath}
                  onRequestTrash={setTrashTarget}
                />
              </div>
            )}

            {/* Tab 3: Type Distribution */}
            {activeTab === "types" && (
              <div className="flex-1 overflow-hidden min-h-0">
                <TypeDistributionView
                  categories={summary.categories}
                  totalSize={summary.total_size}
                  lang={lang}
                />
              </div>
            )}

            {/* Tab 4: Duplicate Finder */}
            {activeTab === "duplicates" && (
              <div className="flex-1 overflow-hidden min-h-0">
                <DuplicateFinderView
                  lang={lang}
                  onReveal={handleReveal}
                  onCopyPath={handleCopyPath}
                  onRequestTrash={setTrashTarget}
                  onSummaryUpdated={(nextSummary) => {
                    setSummary(nextSummary);
                    if (nodeView) {
                      loadNodeView(nodeView.node.id, extFilter);
                    }
                    loadDrives();
                  }}
                  onToast={showToast}
                />
              </div>
            )}

            {/* Tab 5: Snapshot Diff (Disk Growth) */}
            {activeTab === "diff" && (
              <div className="flex-1 overflow-hidden min-h-0">
                <SnapshotDiffView
                  rootPath={summary.root_path}
                  lang={lang}
                  onReveal={handleReveal}
                  onCopyPath={handleCopyPath}
                  onToast={showToast}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* Trash Confirmation Modal */}
      <TrashConfirmModal
        target={trashTarget}
        lang={lang}
        busy={trashing}
        onCancel={() => setTrashTarget(null)}
        onConfirm={handleConfirmTrash}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl text-xs font-medium shadow-2xl border backdrop-blur-md transition-all ${
            toast.tone === "error"
              ? "bg-rose-950/90 border-rose-500/40 text-rose-200"
              : toast.tone === "success"
              ? "bg-emerald-950/90 border-emerald-500/40 text-emerald-200"
              : "bg-slate-900/95 border-slate-700 text-slate-200"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}

export default App;
