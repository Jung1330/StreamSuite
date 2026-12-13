import React, { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Link2, X } from "lucide-react";
import type {
  AddDownloadRequest,
  AppSettings,
  DownloadItem,
  DownloadPromptPayload,
  FilterView,
} from "./types/download";
import { api } from "./lib/tauri";
import { useT, type Language } from "./i18n";
import { Sidebar } from "./components/Sidebar";
import { Header } from "./components/Header";
import { DownloadCard } from "./components/DownloadCard";
import { AddDownloadModal } from "./components/AddDownloadModal";
import { DownloadPromptModal } from "./components/DownloadPromptModal";
import { SettingsModal } from "./components/SettingsModal";
import { StatusBar } from "./components/StatusBar";

const DEFAULT_SETTINGS: AppSettings = {
  download_dir: "",
  default_segments: 8,
  global_speed_limit_bps: 0,
  auto_categorize: true,
  max_concurrent_downloads: 4,
  language: "tr",
  minimize_to_tray: true,
  api_port: 45990,
  confirm_browser_downloads: true,
};

export const App: React.FC = () => {
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [activeView, setActiveView] = useState<FilterView>("all");
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [promptQueue, setPromptQueue] = useState<DownloadPromptPayload[]>([]);
  const [refreshWaiting, setRefreshWaiting] = useState<{
    id: string;
    filename: string;
    page_url: string;
  } | null>(null);

  const lang: Language = settings.language === "en" ? "en" : "tr";
  const t = useT(lang);

  useEffect(() => {
    let mounted = true;
    const unlisteners: Array<() => void> = [];

    (async () => {
      try {
        // Attach ALL event listeners FIRST before draining pending prompts so no prompt can fall in the gap!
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
        ]);
        unlisteners.push(...listeners);

        const [initialDownloads, initialSettings, pendingPrompts] =
          await Promise.all([
            api.getDownloads(),
            api.getSettings(),
            api.takePendingPrompts(),
          ]);
        if (!mounted) return;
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
      } else if (activeView.startsWith("cat:")) {
        const cat = activeView.slice(4);
        if (d.category !== cat) return false;
      }

      if (q) {
        return (
          d.filename.toLowerCase().includes(q) ||
          d.url.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [downloads, activeView, search]);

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

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await api.updateSettings(next);
    setSettings(saved);
  };

  const handleToggleLang = async () => {
    const nextLang: Language = lang === "tr" ? "en" : "tr";
    const saved = await api.updateSettings({ ...settings, language: nextLang });
    setSettings(saved);
  };

  return (
    <div className="h-screen w-screen flex bg-[#090b10] text-slate-100 overflow-hidden">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        downloads={downloads}
        lang={lang}
        apiPort={settings.api_port}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full">
        <Header
          search={search}
          onSearchChange={setSearch}
          onOpenAdd={() => setAddOpen(true)}
          onPauseAll={() => void api.pauseAll()}
          onResumeAll={() => void api.resumeAll()}
          onOpenSettings={() => setSettingsOpen(true)}
          lang={lang}
          onToggleLang={() => void handleToggleLang()}
        />

        <main className="flex-1 overflow-y-auto p-5 space-y-3">
          {refreshWaiting && (
            <div className="rounded-2xl bg-violet-500/15 border border-violet-400/35 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-violet-500/25 flex items-center justify-center shrink-0">
                  <Link2 className="w-4 h-4 text-violet-300 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {t("refreshWaitingTitle")}:{" "}
                    <span className="text-violet-300">
                      {refreshWaiting.filename}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {t("refreshWaitingDesc")}
                  </p>
                </div>
              </div>
              <button
                onClick={() => void api.cancelLinkRefresh()}
                className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white cursor-pointer shrink-0"
                title={t("cancel")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {filteredDownloads.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
              <div className="w-14 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center mb-4">
                <ArrowDownToLine className="w-7 h-7 text-sky-400" />
              </div>
              <h2 className="text-base font-semibold text-white">
                {t("emptyTitle")}
              </h2>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t("emptyDesc")}
              </p>
              <button
                onClick={() => setAddOpen(true)}
                className="mt-5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm shadow-lg shadow-sky-500/20 transition cursor-pointer"
              >
                {t("addUrl")}
              </button>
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
          onOpenSettings={() => setSettingsOpen(true)}
          lang={lang}
        />
      </div>

      <AddDownloadModal
        open={addOpen}
        defaultSegments={settings.default_segments}
        lang={lang}
        onClose={() => setAddOpen(false)}
        onAdd={handleAddDownload}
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
