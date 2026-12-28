import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Globe,
  Link2,
  ListPlus,
  Pause,
  Play,
  Plus,
  Power,
  Search,
  Settings,
  X,
} from "lucide-react";
import type {
  AddDownloadRequest,
  AppSettings,
  BatchAddFailure,
  BatchAddResult,
  BatchLinkItem,
  Category,
  DownloadItem,
  DownloadPromptPayload,
  FilterView,
  PostAction,
} from "./types/download";
import { api } from "./lib/tauri";
import { formatSpeed } from "./lib/format";
import { playCompletionChime } from "./lib/sound";
import { useT, type Language } from "./i18n";
import { DownloadCard } from "./components/DownloadCard";
import { AddDownloadModal } from "./components/AddDownloadModal";
import { BatchDownloadModal } from "./components/BatchDownloadModal";
import { DownloadPromptModal } from "./components/DownloadPromptModal";
import { SettingsModal } from "./components/SettingsModal";
import { StatusBar } from "./components/StatusBar";

const DEFAULT_SETTINGS: AppSettings = {
  download_dir: "",
  default_segments: 8,
  global_speed_limit_bps: 0,
  auto_categorize: true,
  max_concurrent_downloads: 3,
  language: "tr",
  minimize_to_tray: true,
  api_port: 45990,
  confirm_browser_downloads: true,
  start_with_windows: false,
  start_minimized: true,
  auto_resume_on_startup: false,
  clipboard_monitor: false,
  play_sound_on_complete: true,
  max_retries: 4,
  proxy_url: "",
  post_action: "none",
};

const OrigamiSLogo: React.FC<{ className?: string }> = ({ className = "w-7 h-7" }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className}>
    <rect width="64" height="64" rx="14" fill="#0f0f12" />
    <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" stroke="#26262e" strokeWidth="2" />
    <path d="M44 16H24L18 28H38L44 16Z" fill="#ffffff" />
    <path d="M46 36H26L20 48H40L46 36Z" fill="#a1a1aa" />
  </svg>
);

export const App: React.FC = () => {
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [activeView, setActiveView] = useState<FilterView>("all");
  const [categoryFilter, setCategoryFilter] = useState<Category | "all">("all");
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchLinks, setBatchLinks] = useState<BatchLinkItem[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [promptQueue, setPromptQueue] = useState<DownloadPromptPayload[]>([]);
  const [refreshWaiting, setRefreshWaiting] = useState<{
    id: string;
    filename: string;
    page_url: string;
  } | null>(null);
  const [completedToast, setCompletedToast] = useState<DownloadItem | null>(null);
  const [shutdownPending, setShutdownPending] = useState(false);
  const [draggingUrl, setDraggingUrl] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const completedIdsRef = useRef<Set<string>>(new Set());

  const lang: Language = settings.language === "en" ? "en" : "tr";
  const t = useT(lang);

  useEffect(() => {
    let mounted = true;
    const unlisteners: Array<() => void> = [];

    (async () => {
      try {
        const listeners = await Promise.all([
          api.onDownloadAdded((item) => {
            setDownloads((prev) =>
              prev.some((d) => d.id === item.id) ? prev : [item, ...prev]
            );
          }),
          api.onDownloadUpdated((updated) => {
            setDownloads((prev) =>
              prev.map((d) => (d.id === updated.id ? updated : d))
            );
            if (
              updated.status === "completed" &&
              !completedIdsRef.current.has(updated.id)
            ) {
              completedIdsRef.current.add(updated.id);
              if (settingsRef.current.play_sound_on_complete) {
                playCompletionChime();
              }
              setCompletedToast(updated);
              setTimeout(() => {
                setCompletedToast((cur) =>
                  cur?.id === updated.id ? null : cur
                );
              }, 7000);
            }
          }),
          api.onDownloadProgress((evt) => {
            setDownloads((prev) =>
              prev.map((d) =>
                d.id === evt.id
                  ? {
                      ...d,
                      status: evt.status,
                      downloaded_size: evt.downloaded_size,
                      total_size: evt.total_size || d.total_size,
                      speed_bps: evt.speed_bps,
                      eta_seconds: evt.eta_seconds,
                      segments: evt.segments,
                      error_message: evt.error_message,
                    }
                  : d
              )
            );
          }),
          api.onDownloadRemoved((id) => {
            setDownloads((prev) => prev.filter((d) => d.id !== id));
          }),
          api.onSettingsUpdated((s) => {
            setSettings(s);
          }),
          api.onDownloadPrompt((payload) => {
            setPromptQueue((prev) => [...prev, payload]);
          }),
          api.onRefreshWaiting((info) => {
            setRefreshWaiting(info);
          }),
          api.onRefreshCompleted(() => {
            setRefreshWaiting(null);
          }),
          api.onRefreshCancelled(() => {
            setRefreshWaiting(null);
          }),
          api.onBatchLinks((links) => {
            setBatchLinks(links);
            setBatchOpen(true);
          }),
          api.onPostActionTriggered((action) => {
            if (action === "shutdown") {
              setShutdownPending(true);
            }
          }),
        ]);
        unlisteners.push(...listeners);

        const [initialDownloads, initialSettings, pendingPrompts] =
          await Promise.all([
            api.getDownloads(),
            api.getSettings(),
            api.takePendingPrompts(),
          ]);
        if (!mounted) return;
        initialDownloads.forEach((d) => {
          if (d.status === "completed") completedIdsRef.current.add(d.id);
        });
        setDownloads(initialDownloads);
        setSettings(initialSettings);
        if (pendingPrompts.length > 0) {
          setPromptQueue((prev) => [...prev, ...pendingPrompts]);
        }
      } catch (err) {
        console.error("Failed to initialize StreamDownloader:", err);
      }
    })();

    return () => {
      mounted = false;
      unlisteners.forEach((u) => u());
    };
  }, []);

  const counts = useMemo(
    () => ({
      all: downloads.length,
      downloading: downloads.filter(
        (d) => d.status === "downloading" || d.status === "queued"
      ).length,
      completed: downloads.filter((d) => d.status === "completed").length,
      paused: downloads.filter((d) => d.status === "paused").length,
      failed: downloads.filter((d) => d.status === "failed").length,
    }),
    [downloads]
  );

  const filteredDownloads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return downloads.filter((d) => {
      if (activeView === "downloading") {
        if (d.status !== "downloading" && d.status !== "queued") return false;
      } else if (activeView === "completed") {
        if (d.status !== "completed") return false;
      } else if (activeView === "paused") {
        if (d.status !== "paused") return false;
      } else if (activeView === "failed") {
        if (d.status !== "failed") return false;
      }

      if (categoryFilter !== "all" && d.category !== categoryFilter) {
        return false;
      }

      if (q) {
        return (
          d.filename.toLowerCase().includes(q) ||
          d.url.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [downloads, activeView, categoryFilter, search]);

  const activeCount = useMemo(
    () => downloads.filter((d) => d.status === "downloading").length,
    [downloads]
  );

  const totalSpeedBps = useMemo(
    () =>
      downloads
        .filter((d) => d.status === "downloading")
        .reduce((acc, d) => acc + d.speed_bps, 0),
    [downloads]
  );

  const handleAddDownload = async (req: AddDownloadRequest) => {
    await api.addDownload(req);
  };

  const handleStartBatch = async (
    requests: AddDownloadRequest[],
    onProgress?: (done: number, total: number) => void
  ): Promise<BatchAddResult> => {
    let succeeded = 0;
    const failed: BatchAddFailure[] = [];
    for (let i = 0; i < requests.length; i++) {
      const req = requests[i];
      try {
        await api.addDownload(req);
        succeeded++;
      } catch (err) {
        failed.push({ url: req.url, error: String(err) });
      }
      onProgress?.(i + 1, requests.length);
    }
    return { succeeded, failed };
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await api.updateSettings(next);
    setSettings(saved);
  };

  const handleChangePostAction = async (post_action: PostAction) => {
    const saved = await api.updateSettings({ ...settings, post_action });
    setSettings(saved);
  };

  const handleToggleLang = async () => {
    const nextLang: Language = lang === "tr" ? "en" : "tr";
    const saved = await api.updateSettings({ ...settings, language: nextLang });
    setSettings(saved);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingUrl(false);
    const dropped =
      e.dataTransfer.getData("text/uri-list") ||
      e.dataTransfer.getData("text/plain") ||
      "";
    const urls = dropped
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(
        (s) =>
          s.startsWith("http://") ||
          s.startsWith("https://") ||
          s.toLowerCase().startsWith("magnet:?")
      );

    if (urls.length === 1) {
      void api.addDownload({ url: urls[0], auto_start: true });
    } else if (urls.length > 1) {
      setBatchLinks(urls.map((url) => ({ url })));
      setBatchOpen(true);
    }
  };

  const tabs: { id: FilterView; label: string; count: number }[] = [
    { id: "all", label: t("allDownloads"), count: counts.all },
    { id: "downloading", label: t("downloading"), count: counts.downloading },
    { id: "completed", label: t("completed"), count: counts.completed },
    { id: "paused", label: t("paused"), count: counts.paused },
    { id: "failed", label: t("failed"), count: counts.failed },
  ];

  return (
    <div
      className="h-screen w-screen flex flex-col bg-black text-white overflow-hidden relative"
      onDragOver={(e) => {
        e.preventDefault();
        if (!draggingUrl) setDraggingUrl(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDraggingUrl(false);
      }}
      onDrop={handleDrop}
    >
      {/* Drag & Drop Overlay */}
      {draggingUrl && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm border-2 border-dashed border-white m-4 rounded-xl flex items-center justify-center pointer-events-none">
          <div className="text-center space-y-3">
            <OrigamiSLogo className="w-12 h-12 mx-auto" />
            <p className="text-sm font-semibold text-white">
              {t("dropOverlayText")}
            </p>
          </div>
        </div>
      )}

      {/* Editorial Monochrome Top Header (No Sidebar) */}
      <header className="px-7 pt-5 pb-4 border-b border-[#1f1f1f] bg-black shrink-0 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <OrigamiSLogo className="w-9 h-9 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-[-0.03em] text-white leading-tight">
                {t("appName")}
              </h1>
              <p className="text-[11px] font-mono text-neutral-500 mt-0.5">
                {activeCount} {t("activeCount")} · {formatSpeed(totalSpeedBps)} · 127.0.0.1:{settings.api_port}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-md bg-[#0a0a0a] border border-[#242424] p-0.5">
              <button
                onClick={() => void api.resumeAll()}
                title={t("resumeAll")}
                className="p-1.5 rounded hover:bg-white hover:text-black text-neutral-400 transition cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => void api.pauseAll()}
                title={t("pauseAll")}
                className="p-1.5 rounded hover:bg-[#222222] text-neutral-400 hover:text-white transition cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={() => {
                setBatchLinks([]);
                setBatchOpen(true);
              }}
              className="px-3 py-1.5 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-neutral-200 hover:text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{t("batchBtn")}</span>
            </button>

            <button
              onClick={() => void handleToggleLang()}
              className="px-2.5 py-1.5 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-neutral-300 hover:text-white text-xs font-mono font-semibold flex items-center gap-1 transition cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang.toUpperCase()}</span>
            </button>

            <button
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-1.5 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-neutral-200 hover:text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{t("settings")}</span>
            </button>

            <button
              onClick={() => setAddOpen(true)}
              className="px-3.5 py-1.5 rounded-md bg-white hover:bg-neutral-200 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.7]" />
              <span>{t("addUrl")}</span>
            </button>
          </div>
        </div>

        {/* Sub-bar: Status Tabs + Category Select + Search */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <nav className="flex items-center gap-1">
            {tabs.map((tab) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveView(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? "bg-[#171717] text-white border border-[#2e2e2e]"
                      : "text-neutral-500 hover:text-neutral-200 border border-transparent"
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className="text-[10px] font-mono text-neutral-400">
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as Category | "all")
              }
              className="px-2.5 py-1.5 rounded-md bg-[#0a0a0a] border border-[#242424] text-xs text-neutral-300 focus:outline-none focus:border-white cursor-pointer"
            >
              <option value="all">{t("categories")}: {t("allDownloads")}</option>
              <option value="programs">{t("cat_programs")}</option>
              <option value="videos">{t("cat_videos")}</option>
              <option value="archives">{t("cat_archives")}</option>
              <option value="documents">{t("cat_documents")}</option>
              <option value="music">{t("cat_music")}</option>
              <option value="other">{t("cat_other")}</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="pl-8 pr-3 py-1.5 rounded-md bg-[#0a0a0a] border border-[#242424] text-xs text-white placeholder:text-neutral-600 focus:outline-none focus:border-white w-52 transition"
              />
            </div>
          </div>
        </div>
      </header>

      {/* Main Content List */}
      <main className="flex-1 overflow-y-auto px-7 py-5 space-y-2.5">
        {shutdownPending && (
          <div className="rounded-lg bg-[#111111] border border-white/30 px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Power className="w-4 h-4 text-white animate-pulse" />
              <p className="text-xs font-mono text-white">
                {t("postAction_shutdown")} (30s)
              </p>
            </div>
            <button
              onClick={() => {
                void api.cancelShutdown();
                setShutdownPending(false);
              }}
              className="px-3 py-1 rounded bg-white text-black font-bold text-xs cursor-pointer"
            >
              {t("cancelShutdownBtn")}
            </button>
          </div>
        )}

        {refreshWaiting && (
          <div className="rounded-lg bg-[#0d0d0d] border border-white/30 px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Link2 className="w-4 h-4 text-white animate-pulse shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {t("refreshWaitingTitle")}: {refreshWaiting.filename}
                </p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  {t("refreshWaitingDesc")}
                </p>
              </div>
            </div>
            <button
              onClick={() => void api.cancelLinkRefresh()}
              className="p-1.5 rounded bg-[#181818] hover:bg-white hover:text-black text-neutral-300 cursor-pointer shrink-0"
              title={t("cancel")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {filteredDownloads.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <OrigamiSLogo className="w-14 h-14 mb-4" />
            <h2 className="text-base font-bold tracking-tight text-white">
              {t("emptyTitle")}
            </h2>
            <p className="text-xs text-neutral-500 mt-1.5 leading-relaxed">
              {t("emptyDesc")}
            </p>
            <div className="mt-5 flex items-center gap-2">
              <button
                onClick={() => setAddOpen(true)}
                className="px-4 py-2 rounded-md bg-white hover:bg-neutral-200 text-black font-bold text-xs transition cursor-pointer"
              >
                + {t("addUrl")}
              </button>
              <button
                onClick={() => {
                  setBatchLinks([]);
                  setBatchOpen(true);
                }}
                className="px-4 py-2 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-neutral-200 font-medium text-xs transition cursor-pointer"
              >
                {t("batchBtn")}
              </button>
            </div>
          </div>
        ) : (
          filteredDownloads.map((item) => (
            <DownloadCard
              key={item.id}
              item={item}
              lang={lang}
              onPause={(id) => void api.pauseDownload(id)}
              onResume={(id) => void api.resumeDownload(id)}
              onRetry={(id) => void api.retryDownload(id)}
              onRemove={(id, del) => void api.removeDownload(id, del)}
              onOpenFile={(p) => void api.openFile(p)}
              onOpenFolder={(p) => void api.openFolder(p)}
              onSetSpeedLimit={(id, bps) =>
                void api.setDownloadSpeedLimit(id, bps)
              }
              onRefreshLink={(id) => void api.startLinkRefresh(id)}
            />
          ))
        )}
      </main>

      <StatusBar
        activeCount={activeCount}
        totalSpeedBps={totalSpeedBps}
        globalSpeedLimitBps={settings.global_speed_limit_bps}
        apiPort={settings.api_port}
        postAction={settings.post_action}
        onChangePostAction={(a) => void handleChangePostAction(a)}
        onOpenSettings={() => setSettingsOpen(true)}
        lang={lang}
      />

      {/* Completion Toast */}
      {completedToast && (
        <div className="fixed bottom-11 right-6 z-40 w-80 rounded-lg bg-[#0a0a0a] border border-white/30 shadow-2xl p-3.5 flex items-start gap-3">
          <CheckCircle2 className="w-4 h-4 text-white shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">
              {completedToast.filename}
            </p>
            <p className="text-[11px] font-mono text-neutral-400 mt-0.5">
              {t("status_completed")}
            </p>
            <div className="flex items-center gap-2 mt-2.5">
              <button
                onClick={() => void api.openFile(completedToast.save_path)}
                className="px-2.5 py-1 rounded bg-white text-black text-[11px] font-bold cursor-pointer"
              >
                {t("openFile")}
              </button>
              <button
                onClick={() => void api.openFolder(completedToast.save_path)}
                className="px-2.5 py-1 rounded bg-[#181818] hover:bg-[#262626] border border-[#2e2e2e] text-white text-[11px] font-medium cursor-pointer"
              >
                {t("openFolder")}
              </button>
            </div>
          </div>
          <button
            onClick={() => setCompletedToast(null)}
            className="text-neutral-500 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <AddDownloadModal
        open={addOpen}
        defaultSegments={settings.default_segments}
        lang={lang}
        onClose={() => setAddOpen(false)}
        onAdd={handleAddDownload}
      />

      <BatchDownloadModal
        open={batchOpen}
        initialLinks={batchLinks}
        defaultSegments={settings.default_segments}
        lang={lang}
        onClose={() => setBatchOpen(false)}
        onStartBatch={handleStartBatch}
      />

      <DownloadPromptModal
        prompt={promptQueue[0] ?? null}
        defaultSegments={settings.default_segments}
        lang={lang}
        onClose={() => setPromptQueue((prev) => prev.slice(1))}
        onConfirm={handleAddDownload}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        lang={lang}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
};

export default App;
