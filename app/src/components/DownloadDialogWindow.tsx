import React, { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import {
  FolderOpen,
  Play,
  Pause,
  X,
  CheckCircle2,
  Info,
  Clock,
  Layers,
  ChevronsUp,
  ChevronsDown,
  Gauge,
  FileCheck2,
  ExternalLink,
  RotateCcw,
} from "lucide-react";
import type {
  AppSettings,
  DownloadItem,
  DownloadPromptPayload,
  PostAction,
} from "../types/download";
import { api } from "../lib/tauri";
import { extractHost, formatBytes, formatEta, formatSpeed } from "../lib/format";
import type { Language } from "../i18n";

type DialogTab = "status" | "limiter" | "completion";

const SPEED_PRESETS = [
  { label: "512 KB/s", bps: 512 * 1024 },
  { label: "1 MB/s", bps: 1024 * 1024 },
  { label: "2 MB/s", bps: 2 * 1024 * 1024 },
  { label: "5 MB/s", bps: 5 * 1024 * 1024 },
  { label: "10 MB/s", bps: 10 * 1024 * 1024 },
  { label: "∞", bps: 0 },
];

export const DownloadDialogWindow: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const initialDialog = params.get("dialog");
  const promptKey = params.get("key") || "";
  const initialDownloadId = params.get("id") || "";

  const [mode, setMode] = useState<"loading" | "prompt" | "progress">(
    initialDialog === "progress" ? "progress" : "loading"
  );
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const lang: Language = settings?.language === "en" ? "en" : "tr";

  // Prompt state
  const [prompt, setPrompt] = useState<DownloadPromptPayload | null>(null);
  const [filename, setFilename] = useState("");
  const [saveDir, setSaveDir] = useState("");
  const [segments, setSegments] = useState(8);
  const [selectedFormatIdx, setSelectedFormatIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // Progress state
  const [downloadId, setDownloadId] = useState(initialDownloadId);
  const [item, setItem] = useState<DownloadItem | null>(null);
  const [activeTab, setActiveTab] = useState<DialogTab>("status");
  const [showDetails, setShowDetails] = useState(true);

  // Speed limiter tab state
  const [limiterEnabled, setLimiterEnabled] = useState(false);
  const [limitKbInput, setLimitKbInput] = useState("2048");

  // Completion options tab state
  const [closeOnComplete, setCloseOnComplete] = useState(false);
  const [openFileOnComplete, setOpenFileOnComplete] = useState(false);
  const [openFolderOnComplete, setOpenFolderOnComplete] = useState(false);
  const completionHandledRef = useRef(false);

  const closeWindow = async () => {
    try {
      await getCurrentWindow().close();
    } catch {
      window.close();
    }
  };

  // Initial data load
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const s = await api.getSettings();
        if (!active) return;
        setSettings(s);
        setSegments(s.default_segments || 8);

        if (initialDialog === "prompt" && promptKey) {
          const p = await api.takePromptSession(promptKey);
          if (!active) return;
          if (p) {
            setPrompt(p);
            setFilename(p.filename);
            setSaveDir(p.save_dir);
            setMode("prompt");
          } else {
            await closeWindow();
          }
        } else if (initialDialog === "progress" && initialDownloadId) {
          const all = await api.getDownloads();
          if (!active) return;
          const found = all.find((d) => d.id === initialDownloadId) || null;
          if (found) {
            setItem(found);
            setLimiterEnabled(found.speed_limit_bps > 0);
            if (found.speed_limit_bps > 0) {
              setLimitKbInput(String(Math.round(found.speed_limit_bps / 1024)));
            }
          }
          setMode("progress");
        }
      } catch (e) {
        setErrorMsg(String(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [initialDialog, promptKey, initialDownloadId]);

  // Subscribe to live download events when in progress mode
  useEffect(() => {
    if (mode !== "progress" || !downloadId) return;
    let unsubs: Array<() => void> = [];
    let cancelled = false;

    (async () => {
      const u1 = await api.onDownloadUpdated((updated) => {
        if (updated.id === downloadId) {
          setItem(updated);
        }
      });
      const u2 = await api.onDownloadProgress((evt) => {
        if (evt.id !== downloadId) return;
        setItem((prev) =>
          prev
            ? {
                ...prev,
                status: evt.status,
                downloaded_size: evt.downloaded_size,
                total_size: evt.total_size,
                speed_bps: evt.speed_bps,
                eta_seconds: evt.eta_seconds,
                segments: evt.segments,
                error_message: evt.error_message,
              }
            : prev
        );
      });
      const u3 = await api.onDownloadRemoved((removedId) => {
        if (removedId === downloadId) {
          closeWindow();
        }
      });
      if (cancelled) {
        u1();
        u2();
        u3();
      } else {
        unsubs = [u1, u2, u3];
      }
    })();

    return () => {
      cancelled = true;
      unsubs.forEach((fn) => fn());
    };
  }, [mode, downloadId]);

  // Dynamic native window title (e.g. "24% video.mp4 — StreamDownloader")
  useEffect(() => {
    if (mode !== "progress" || !item) return;
    const pct =
      item.total_size > 0
        ? Math.min(100, Math.floor((item.downloaded_size / item.total_size) * 100))
        : item.status === "completed"
        ? 100
        : 0;
    const prefix = item.status === "completed" ? "100%" : `${pct}%`;
    const shortName =
      item.filename.length > 36 ? item.filename.slice(0, 33) + "..." : item.filename;
    getCurrentWindow()
      .setTitle(`${prefix} ${shortName} — StreamDownloader`)
      .catch(() => {});
  }, [mode, item?.downloaded_size, item?.total_size, item?.status, item?.filename]);

  // Handle completion options once when download finishes
  useEffect(() => {
    if (mode !== "progress" || !item) return;
    if (item.status === "completed" && !completionHandledRef.current) {
      completionHandledRef.current = true;
      (async () => {
        if (openFileOnComplete) {
          await api.openFile(item.save_path).catch(() => {});
        }
        if (openFolderOnComplete) {
          await api.openFolder(item.save_path).catch(() => {});
        }
        if (closeOnComplete) {
          setTimeout(() => closeWindow(), 900);
        }
      })();
    }
  }, [mode, item?.status, closeOnComplete, openFileOnComplete, openFolderOnComplete]);

  // Adjust compact window height smoothly when toggling details
  const handleToggleDetails = async () => {
    const next = !showDetails;
    setShowDetails(next);
    try {
      await getCurrentWindow().setSize(new LogicalSize(540, next ? 515 : 345));
    } catch {}
  };

  // Prompt actions
  const handleBrowse = async () => {
    const dir = await api.pickDirectory();
    if (dir) setSaveDir(dir);
  };

  const formats = prompt?.formats ?? [];
  const selectedFormat =
    formats.length > 0 ? formats[selectedFormatIdx] ?? formats[0] : null;

  const handleSelectFormat = (idx: number) => {
    setSelectedFormatIdx(idx);
    const fmt = formats[idx];
    if (!fmt) return;
    setFilename((prev) => {
      const base = prev.replace(/\.(mp4|mp3|webm|mkv|m4a)$/i, "");
      return `${base}.${fmt.ext}`;
    });
  };

  const handlePromptSubmit = async (autoStart: boolean) => {
    if (!prompt) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const created = await api.addDownload({
        url: prompt.url,
        filename: filename.trim() || prompt.filename,
        save_dir: saveDir.trim() || undefined,
        segments,
        cookie: prompt.cookie || undefined,
        referer: prompt.referer || undefined,
        user_agent: prompt.user_agent || undefined,
        auto_start: autoStart,
        format_id: selectedFormat?.format_id ?? prompt.format_id ?? undefined,
        is_audio_only: selectedFormat
          ? selectedFormat.is_audio_only
          : prompt.is_audio_only ?? false,
      });

      if (!autoStart) {
        await closeWindow();
        return;
      }

      // Seamlessly transition the same compact window into live progress mode!
      setDownloadId(created.id);
      setItem(created);
      setLimiterEnabled(created.speed_limit_bps > 0);
      setMode("progress");
      try {
        await getCurrentWindow().setSize(new LogicalSize(540, 515));
      } catch {}
    } catch (e) {
      setErrorMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  // Speed limiter helpers
  const applySpeedLimit = async (enabled: boolean, kbVal: string) => {
    if (!item) return;
    const kb = Math.max(0, Number(kbVal) || 0);
    const bps = enabled ? Math.round(kb * 1024) : 0;
    await api.setDownloadSpeedLimit(item.id, bps).catch(() => {});
    setItem((prev) => (prev ? { ...prev, speed_limit_bps: bps } : prev));
  };

  const handlePostActionChange = async (action: PostAction) => {
    if (!settings) return;
    const next = { ...settings, post_action: action };
    setSettings(next);
    await api.updateSettings(next).catch(() => {});
  };

  if (mode === "loading") {
    return (
      <div className="h-screen w-screen bg-black text-white flex items-center justify-center font-mono text-xs text-neutral-400">
        {lang === "en" ? "Preparing download..." : "İndirme hazırlanıyor..."}
      </div>
    );
  }

  // =========================================================================
  // MODE A: COMPACT PRE-DOWNLOAD SETUP (Kayıt Konumu / Dosya Adı / Başlat)
  // =========================================================================
  if (mode === "prompt" && prompt) {
    const displaySize = selectedFormat
      ? selectedFormat.filesize
      : prompt.total_size;

    return (
      <div className="h-screen w-screen bg-black text-white flex flex-col select-none overflow-hidden">
        {/* Compact Editorial Header */}
        <div className="px-4 py-3 bg-[#0a0a0a] border-b border-[#1f1f1f] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h1 className="text-[13px] font-bold tracking-tight text-white">
              {lang === "en" ? "Download File Info" : "İndirme Dosya Bilgisi"}
            </h1>
            <p className="text-[11px] font-mono text-neutral-500 truncate" title={prompt.url}>
              {extractHost(prompt.url)} · {prompt.url}
            </p>
          </div>
          <div className="shrink-0 text-right pl-3 border-l border-[#1f1f1f]">
            <div className="text-sm font-bold font-mono text-white tabular-nums">
              {displaySize > 0
                ? formatBytes(displaySize)
                : lang === "en"
                ? "Unknown"
                : "Bilinmiyor"}
            </div>
            <div className="text-[10px] font-mono text-neutral-400 flex items-center justify-end gap-1">
              {prompt.accept_ranges ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-white" />
                  {lang === "en" ? "Resume: Yes" : "Devam: Evet"}
                </>
              ) : (
                <>
                  <Info className="w-3 h-3 text-neutral-500" />
                  {lang === "en" ? "Single stream" : "Tek bağlantı"}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {formats.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
                {lang === "en" ? "Quality / Format" : "Kalite / Format"}
              </label>
              <div className="grid grid-cols-2 gap-1.5 max-h-28 overflow-y-auto pr-1">
                {formats.map((fmt, idx) => {
                  const active = idx === selectedFormatIdx;
                  return (
                    <button
                      key={`${fmt.format_id}-${idx}`}
                      type="button"
                      onClick={() => handleSelectFormat(idx)}
                      className={`px-2.5 py-1.5 rounded-md border text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? "bg-white border-white text-black"
                          : "bg-[#0a0a0a] border-[#242424] text-neutral-300 hover:border-[#444444]"
                      }`}
                    >
                      <span className="text-xs font-semibold truncate">{fmt.label}</span>
                      <span
                        className={`text-[10px] font-mono shrink-0 ${
                          active ? "text-black" : "text-neutral-500"
                        }`}
                      >
                        {fmt.filesize > 0 ? formatBytes(fmt.filesize) : fmt.ext.toUpperCase()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Save Path */}
          <div className="space-y-1">
            <label className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
              {lang === "en" ? "Save Location" : "Kayıt Konumu"}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                className="flex-1 px-3 py-2 rounded-md bg-[#0a0a0a] border border-[#262626] text-xs font-mono text-white focus:outline-none focus:border-white"
              />
              <button
                type="button"
                onClick={handleBrowse}
                className="px-3 py-2 rounded-md bg-[#121212] hover:bg-white hover:text-black border border-[#2a2a2a] text-xs font-semibold text-white flex items-center gap-1.5 transition cursor-pointer shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {lang === "en" ? "Browse" : "Gözat"}
              </button>
            </div>
          </div>

          {/* Filename */}
          <div className="space-y-1">
            <label className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
              {lang === "en" ? "File Name" : "Dosya Adı"}
            </label>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="w-full px-3 py-2 rounded-md bg-[#0a0a0a] border border-[#262626] text-xs font-mono text-white focus:outline-none focus:border-white"
            />
          </div>

          {/* Connections slider */}
          <div className="rounded-md bg-[#0a0a0a] border border-[#1f1f1f] px-3 py-2.5 flex items-center justify-between gap-4">
            <span className="text-xs text-neutral-300 flex items-center gap-1.5 shrink-0">
              <Layers className="w-3.5 h-3.5 text-neutral-400" />
              {lang === "en" ? "Connections" : "Bağlantı Sayısı"}
            </span>
            <input
              type="range"
              min={1}
              max={16}
              value={segments}
              onChange={(e) => setSegments(Number(e.target.value))}
              className="flex-1 accent-white cursor-pointer"
            />
            <span className="text-xs font-mono font-bold text-white w-6 text-right tabular-nums">
              {segments}
            </span>
          </div>

          {errorMsg && (
            <div className="px-3 py-2 rounded-md bg-[#1a0a0a] border border-red-800 text-xs text-red-400 font-mono">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="px-4 py-3 bg-[#0a0a0a] border-t border-[#1f1f1f] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => handlePromptSubmit(false)}
            className="px-3 py-2 rounded-md bg-[#141414] hover:bg-[#222222] border border-[#2a2a2a] text-xs font-medium text-neutral-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Clock className="w-3.5 h-3.5" />
            {lang === "en" ? "Download Later" : "Sonra İndir"}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={closeWindow}
              className="px-3.5 py-2 rounded-md bg-transparent hover:bg-[#171717] border border-[#262626] text-xs font-medium text-neutral-300 cursor-pointer"
            >
              {lang === "en" ? "Cancel" : "İptal"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePromptSubmit(true)}
              className="px-4 py-2 rounded-md bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5 fill-black" />
              {lang === "en" ? "Start Download" : "İndirmeyi Başlat"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MODE B: COMPACT LIVE DOWNLOAD PROGRESS DIALOG (Screenshot layout in B&W)
  // =========================================================================
  const pct =
    item && item.total_size > 0
      ? Math.min(100, (item.downloaded_size / item.total_size) * 100)
      : item?.status === "completed"
      ? 100
      : 0;

  const statusText = (() => {
    if (!item) return lang === "en" ? "Connecting..." : "Bağlanıyor...";
    switch (item.status) {
      case "downloading":
        return lang === "en" ? "Receiving data..." : "Veri alınıyor...";
      case "paused":
        return lang === "en" ? "Paused" : "Duraklatıldı";
      case "queued":
        return lang === "en" ? "Queued..." : "Sırada bekliyor...";
      case "completed":
        return lang === "en" ? "Download complete" : "İndirme tamamlandı";
      case "failed":
        return item.error_message || (lang === "en" ? "Error" : "Hata");
      default:
        return item.status;
    }
  })();

  const isRunning = item?.status === "downloading" || item?.status === "queued";
  const isPaused = item?.status === "paused";
  const isCompleted = item?.status === "completed";
  const isError = item?.status === "failed";

  const segmentStatusText = (segCompleted: boolean, segBytes: number) => {
    if (segCompleted || isCompleted) {
      return lang === "en" ? "Completed" : "Tamamlandı";
    }
    if (isPaused) {
      return lang === "en" ? "Paused" : "Duraklatıldı";
    }
    if (isError) {
      return lang === "en" ? "Disconnected" : "Bağlantı kesildi";
    }
    if (segBytes > 0) {
      return lang === "en" ? "Receiving data..." : "Veri alınıyor...";
    }
    return lang === "en" ? "Send GET..." : "GET gönderiliyor...";
  };

  return (
    <div className="h-screen w-screen bg-black text-white flex flex-col select-none overflow-hidden">
      {/* Top 3-Tab Strip (Download status | Speed Limiter | Options on completion) */}
      <div className="px-3 pt-2.5 bg-[#070707] border-b border-[#1f1f1f] flex items-center gap-1 shrink-0">
        {(
          [
            {
              id: "status" as DialogTab,
              label: lang === "en" ? "Download status" : "İndirme durumu",
            },
            {
              id: "limiter" as DialogTab,
              label: lang === "en" ? "Speed Limiter" : "Hız Sınırlayıcı",
            },
            {
              id: "completion" as DialogTab,
              label: lang === "en" ? "Options on completion" : "Tamamlandığında",
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-t-md border border-b-0 transition cursor-pointer ${
                active
                  ? "bg-black text-white border-[#2a2a2a] font-semibold -mb-px"
                  : "bg-transparent text-neutral-500 border-transparent hover:text-neutral-200"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DOWNLOAD STATUS */}
      {activeTab === "status" && item && (
        <div className="flex-1 flex flex-col p-3.5 gap-3 overflow-hidden">
          {/* Info Panel */}
          <div className="rounded-md bg-[#0a0a0a] border border-[#1f1f1f] px-3.5 py-2.5 space-y-1.5 shrink-0">
            <p
              className="text-[11px] font-mono text-neutral-400 truncate pb-1 border-b border-[#171717]"
              title={item.url}
            >
              {item.url}
            </p>
            <div className="grid grid-cols-[135px_1fr] gap-y-1 text-xs">
              <span className="text-neutral-500">
                {lang === "en" ? "Status" : "Durum"}
              </span>
              <span
                className={`font-medium truncate ${
                  isError
                    ? "text-red-400"
                    : isCompleted
                    ? "text-white font-semibold"
                    : "text-neutral-100"
                }`}
                title={statusText}
              >
                {statusText}
              </span>

              <span className="text-neutral-500">
                {lang === "en" ? "File size" : "Dosya boyutu"}
              </span>
              <span className="font-mono text-neutral-200 tabular-nums">
                {item.total_size > 0
                  ? formatBytes(item.total_size)
                  : lang === "en"
                  ? "Unknown"
                  : "Bilinmiyor"}
              </span>

              <span className="text-neutral-500">
                {lang === "en" ? "Downloaded" : "İndirilen"}
              </span>
              <span className="font-mono text-white font-semibold tabular-nums">
                {formatBytes(item.downloaded_size)}{" "}
                <span className="text-neutral-400 font-normal">
                  ({pct.toFixed(2)} %)
                </span>
              </span>

              <span className="text-neutral-500">
                {lang === "en" ? "Transfer rate" : "Aktarım hızı"}
              </span>
              <span className="font-mono text-neutral-200 tabular-nums">
                {isRunning ? formatSpeed(item.speed_bps) : "—"}
              </span>

              <span className="text-neutral-500">
                {lang === "en" ? "Time left" : "Kalan süre"}
              </span>
              <span className="font-mono text-neutral-200 tabular-nums">
                {isRunning ? formatEta(item.eta_seconds) : isCompleted ? "0 s" : "—"}
              </span>

              <span className="text-neutral-500">
                {lang === "en" ? "Resume capability" : "Devam desteği"}
              </span>
              <span className="font-mono text-neutral-200">
                {item.accept_ranges
                  ? lang === "en"
                    ? "Yes"
                    : "Evet"
                  : lang === "en"
                  ? "No"
                  : "Hayır"}
              </span>
            </div>
          </div>

          {/* Main Monochrome Progress Bar */}
          <div className="h-4 w-full rounded bg-[#111111] border border-[#262626] overflow-hidden shrink-0">
            <div
              className="h-full bg-white transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>

          {/* Action Buttons Row */}
          <div className="flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleDetails}
              className="px-3 py-1.5 rounded-md bg-[#111111] hover:bg-[#1c1c1c] border border-[#262626] text-xs font-medium text-neutral-200 flex items-center gap-1.5 cursor-pointer"
            >
              {showDetails ? (
                <>
                  <ChevronsUp className="w-3.5 h-3.5" />
                  {lang === "en" ? "Hide details" : "Detayları gizle"}
                </>
              ) : (
                <>
                  <ChevronsDown className="w-3.5 h-3.5" />
                  {lang === "en" ? "Show details" : "Detayları göster"}
                </>
              )}
            </button>

            <div className="flex items-center gap-2">
              {isCompleted ? (
                <>
                  <button
                    type="button"
                    onClick={() => api.openFile(item.save_path)}
                    className="px-3 py-1.5 rounded-md bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {lang === "en" ? "Open" : "Aç"}
                  </button>
                  <button
                    type="button"
                    onClick={() => api.openFolder(item.save_path)}
                    className="px-3 py-1.5 rounded-md bg-[#141414] hover:bg-[#222222] border border-[#2a2a2a] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {lang === "en" ? "Open Folder" : "Klasör"}
                  </button>
                  <button
                    type="button"
                    onClick={closeWindow}
                    className="px-3 py-1.5 rounded-md bg-transparent hover:bg-[#171717] border border-[#262626] text-xs font-medium text-neutral-300 cursor-pointer"
                  >
                    {lang === "en" ? "Close" : "Kapat"}
                  </button>
                </>
              ) : (
                <>
                  {isRunning && (
                    <button
                      type="button"
                      onClick={() => api.pauseDownload(item.id)}
                      className="px-3.5 py-1.5 rounded-md bg-[#141414] hover:bg-[#242424] border border-[#2e2e2e] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      {lang === "en" ? "Pause" : "Duraklat"}
                    </button>
                  )}
                  {isPaused && (
                    <button
                      type="button"
                      onClick={() => api.resumeDownload(item.id)}
                      className="px-3.5 py-1.5 rounded-md bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-black" />
                      {lang === "en" ? "Resume" : "Devam Et"}
                    </button>
                  )}
                  {isError && (
                    <button
                      type="button"
                      onClick={() => api.retryDownload(item.id)}
                      className="px-3.5 py-1.5 rounded-md bg-white hover:bg-neutral-200 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {lang === "en" ? "Retry" : "Tekrar Dene"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await api.pauseDownload(item.id).catch(() => {});
                      await closeWindow();
                    }}
                    className="px-3.5 py-1.5 rounded-md bg-transparent hover:bg-[#171717] border border-[#262626] text-xs font-medium text-neutral-300 flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    {lang === "en" ? "Cancel" : "İptal"}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Expandable Details: Segment Map + Connections Table */}
          {showDetails && (
            <div className="flex-1 flex flex-col gap-2 min-h-0">
              <div className="text-[11px] text-center text-neutral-400 font-medium shrink-0">
                {lang === "en"
                  ? "Start positions and download progress by connections"
                  : "Bağlantılara göre başlangıç konumları ve ilerleme"}
              </div>

              {/* Multi-segment visual bar */}
              <div className="h-3.5 w-full rounded bg-[#0c0c0c] border border-[#262626] flex overflow-hidden shrink-0">
                {item.segments.length > 0 ? (
                  item.segments.map((seg) => {
                    const segTotal =
                      seg.end >= seg.start ? seg.end - seg.start + 1 : 0;
                    const segPct =
                      segTotal > 0
                        ? Math.min(100, (seg.downloaded / segTotal) * 100)
                        : seg.completed
                        ? 100
                        : 0;
                    return (
                      <div
                        key={seg.index}
                        className="flex-1 h-full border-r border-[#262626] last:border-r-0 bg-[#0c0c0c] relative overflow-hidden"
                      >
                        <div
                          className="h-full bg-white transition-all duration-200"
                          style={{ width: `${segPct}%` }}
                        />
                      </div>
                    );
                  })
                ) : (
                  <div
                    className="h-full bg-white transition-all duration-200"
                    style={{ width: `${pct}%` }}
                  />
                )}
              </div>

              {/* Connections Table (N. | Downloaded | Info) */}
              <div className="flex-1 min-h-0 rounded-md bg-[#0a0a0a] border border-[#1f1f1f] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#111111] border-b border-[#1f1f1f] text-[10px] font-mono uppercase text-neutral-400">
                    <tr>
                      <th className="py-1.5 px-2.5 w-10">N.</th>
                      <th className="py-1.5 px-2.5 w-32">
                        {lang === "en" ? "Downloaded" : "İndirilen"}
                      </th>
                      <th className="py-1.5 px-2.5">
                        {lang === "en" ? "Info" : "Bilgi"}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#151515] font-mono text-[11px]">
                    {item.segments.length > 0 ? (
                      item.segments.map((seg) => (
                        <tr key={seg.index} className="hover:bg-[#121212]">
                          <td className="py-1 px-2.5 text-neutral-500 tabular-nums">
                            {seg.index + 1}
                          </td>
                          <td className="py-1 px-2.5 text-neutral-200 tabular-nums">
                            {formatBytes(seg.downloaded)}
                          </td>
                          <td className="py-1 px-2.5 text-neutral-400">
                            {segmentStatusText(seg.completed, seg.downloaded)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="py-1.5 px-2.5 text-neutral-500">1</td>
                        <td className="py-1.5 px-2.5 text-neutral-200 tabular-nums">
                          {formatBytes(item.downloaded_size)}
                        </td>
                        <td className="py-1.5 px-2.5 text-neutral-400">{statusText}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SPEED LIMITER */}
      {activeTab === "limiter" && item && (
        <div className="flex-1 p-4 space-y-4 overflow-y-auto">
          <div className="rounded-md bg-[#0a0a0a] border border-[#1f1f1f] p-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Gauge className="w-4 h-4 text-neutral-300" />
              <div>
                <div className="text-xs font-semibold text-white">
                  {lang === "en" ? "Use speed limiter" : "Hız sınırlayıcıyı kullan"}
                </div>
                <div className="text-[11px] text-neutral-500">
                  {lang === "en"
                    ? "Limit bandwidth for this download"
                    : "Bu indirme için maksimum hız sınırı uygula"}
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={limiterEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setLimiterEnabled(next);
                applySpeedLimit(next, limitKbInput);
              }}
              className="w-4 h-4 accent-white cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
              {lang === "en" ? "Maximum download speed (KB/s)" : "Maksimum indirme hızı (KB/sn)"}
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={limitKbInput}
                disabled={!limiterEnabled}
                onChange={(e) => setLimitKbInput(e.target.value)}
                className="flex-1 px-3 py-2 rounded-md bg-[#0a0a0a] border border-[#262626] text-xs font-mono text-white disabled:opacity-40 focus:outline-none focus:border-white"
              />
              <button
                type="button"
                disabled={!limiterEnabled}
                onClick={() => applySpeedLimit(limiterEnabled, limitKbInput)}
                className="px-4 py-2 rounded-md bg-white hover:bg-neutral-200 text-black text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                {lang === "en" ? "Apply" : "Uygula"}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-neutral-400">
              {lang === "en" ? "Quick Presets" : "Hızlı Seçenekler"}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {SPEED_PRESETS.map((p) => {
                const active = item.speed_limit_bps === p.bps;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      const en = p.bps > 0;
                      setLimiterEnabled(en);
                      if (en) setLimitKbInput(String(Math.round(p.bps / 1024)));
                      applySpeedLimit(en, String(Math.round(p.bps / 1024)));
                    }}
                    className={`py-2 rounded-md border text-xs font-mono font-semibold cursor-pointer transition ${
                      active
                        ? "bg-white text-black border-white"
                        : "bg-[#0a0a0a] text-neutral-300 border-[#262626] hover:border-white"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: OPTIONS ON COMPLETION */}
      {activeTab === "completion" && (
        <div className="flex-1 p-4 space-y-3 overflow-y-auto">
          <div className="rounded-md bg-[#0a0a0a] border border-[#1f1f1f] divide-y divide-[#171717]">
            <label className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs text-neutral-200 flex items-center gap-2">
                <FileCheck2 className="w-3.5 h-3.5 text-neutral-400" />
                {lang === "en"
                  ? "Close this dialog when download completes"
                  : "İndirme tamamlandığında bu pencereyi kapat"}
              </span>
              <input
                type="checkbox"
                checked={closeOnComplete}
                onChange={(e) => setCloseOnComplete(e.target.checked)}
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs text-neutral-200 flex items-center gap-2">
                <ExternalLink className="w-3.5 h-3.5 text-neutral-400" />
                {lang === "en"
                  ? "Open file when download completes"
                  : "İndirme tamamlandığında dosyayı aç"}
              </span>
              <input
                type="checkbox"
                checked={openFileOnComplete}
                onChange={(e) => setOpenFileOnComplete(e.target.checked)}
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs text-neutral-200 flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-neutral-400" />
                {lang === "en"
                  ? "Open folder when download completes"
                  : "İndirme tamamlandığında klasörü aç"}
              </span>
              <input
                type="checkbox"
                checked={openFolderOnComplete}
                onChange={(e) => setOpenFolderOnComplete(e.target.checked)}
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </label>
          </div>

          <div className="rounded-md bg-[#0a0a0a] border border-[#1f1f1f] px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-white">
                {lang === "en" ? "Power Action (All Downloads)" : "Sistem Eylemi (Tüm İndirmeler)"}
              </div>
              <div className="text-[11px] text-neutral-500">
                {lang === "en"
                  ? "Run after all active downloads finish"
                  : "Tüm aktif indirmeler bitince uygula"}
              </div>
            </div>
            <select
              value={settings?.post_action || "none"}
              onChange={(e) => handlePostActionChange(e.target.value as PostAction)}
              className="px-2.5 py-1.5 rounded-md bg-black border border-[#2e2e2e] text-xs text-white focus:outline-none focus:border-white"
            >
              <option value="none">{lang === "en" ? "Do nothing" : "Hiçbir şey yapma"}</option>
              <option value="sleep">{lang === "en" ? "Sleep PC" : "Uyku modu"}</option>
              <option value="shutdown">{lang === "en" ? "Shut down PC" : "Bilgisayarı kapat"}</option>
            </select>
          </div>
        </div>
      )}
    </div>
  );
};
