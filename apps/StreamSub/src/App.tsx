import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FolderOpen,
  Globe,
  Headphones,
  Languages,
  Layers,
  Lock,
  Mic,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Unlock,
  Volume2,
} from "lucide-react";
import { getDict, SOURCE_LANGUAGES, TARGET_LANGUAGES } from "./i18n";
import {
  AudioDeviceInfo,
  AudioLevelPayload,
  CaptureConfig,
  CaptureStatusPayload,
  DisplayMode,
  DownloadProgress,
  EngineStatus,
  OverlayConfig,
  TranscriptEntry,
  UiLang,
} from "./types";

type TabId = "live" | "overlay" | "models";

const COLOR_PRESETS = [
  "#f8fafc",
  "#38bdf8",
  "#fde047",
  "#4ade80",
  "#f472b6",
  "#fb923c",
];

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export default function App() {
  const [uiLang, setUiLang] = useState<UiLang>("tr");
  const t = useMemo(() => getDict(uiLang), [uiLang]);

  const [activeTab, setActiveTab] = useState<TabId>("live");
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [downloads, setDownloads] = useState<Record<string, DownloadProgress>>({});

  const [captureConfig, setCaptureConfig] = useState<CaptureConfig>({
    sourceKind: "loopback",
    deviceId: null,
    sourceLang: "auto",
    translateEnabled: true,
    targetLang: "tr",
    vadThreshold: 0.015,
    windowSeconds: 3.0,
    modelId: "base",
  });

  const [overlayConfig, setOverlayConfig] = useState<OverlayConfig>({
    displayMode: "dual",
    fontSize: 24,
    bgOpacity: 0.72,
    textColor: "#f8fafc",
    translationColor: "#38bdf8",
    maxLines: 2,
    visible: true,
    locked: true,
  });

  const [isCapturing, setIsCapturing] = useState(false);
  const [audioLevel, setAudioLevel] = useState<AudioLevelPayload>({
    rms: 0,
    speaking: false,
  });
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [toast, setToast] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const showToast = (text: string, kind: "info" | "error" = "info") => {
    setToast({ text, kind });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  };

  const refreshDevices = async () => {
    try {
      const list = await invoke<AudioDeviceInfo[]>("list_audio_devices");
      setDevices(list);
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const refreshEngine = async () => {
    try {
      const status = await invoke<EngineStatus>("get_engine_status");
      setEngineStatus(status);
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  useEffect(() => {
    refreshDevices();
    refreshEngine();

    invoke<CaptureConfig>("get_capture_config")
      .then(setCaptureConfig)
      .catch(() => {});
    invoke<OverlayConfig>("get_overlay_config")
      .then(setOverlayConfig)
      .catch(() => {});
    invoke<boolean>("is_capturing")
      .then(setIsCapturing)
      .catch(() => {});
    invoke<TranscriptEntry[]>("get_transcripts")
      .then(setTranscripts)
      .catch(() => {});

    const unlistenLevel = listen<AudioLevelPayload>("audio-level", (e) => {
      setAudioLevel(e.payload);
    });
    const unlistenStatus = listen<CaptureStatusPayload>("capture-status", (e) => {
      setIsCapturing(e.payload.running);
      if (e.payload.message && e.payload.message.startsWith("Audio error")) {
        showToast(e.payload.message, "error");
      }
    });
    const unlistenSub = listen<TranscriptEntry>("subtitle-update", (e) => {
      setTranscripts((prev) => [...prev, e.payload].slice(-1000));
    });
    const unlistenClear = listen("transcripts-cleared", () => {
      setTranscripts([]);
    });
    const unlistenOverlay = listen<OverlayConfig>("overlay-config", (e) => {
      setOverlayConfig(e.payload);
    });
    const unlistenDownload = listen<DownloadProgress>("download-progress", (e) => {
      const p = e.payload;
      setDownloads((prev) => ({ ...prev, [p.id]: p }));
      if (p.status === "done") {
        refreshEngine();
      } else if (p.status === "error") {
        showToast(p.message, "error");
      }
    });
    const unlistenWhisperErr = listen<string>("whisper-error", (e) => {
      showToast(e.payload, "error");
    });

    return () => {
      unlistenLevel.then((f) => f());
      unlistenStatus.then((f) => f());
      unlistenSub.then((f) => f());
      unlistenClear.then((f) => f());
      unlistenOverlay.then((f) => f());
      unlistenDownload.then((f) => f());
      unlistenWhisperErr.then((f) => f());
    };
  }, []);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcripts]);

  const patchCaptureConfig = async (patch: Partial<CaptureConfig>) => {
    const next = { ...captureConfig, ...patch };
    setCaptureConfig(next);
    try {
      await invoke("update_capture_config", { config: next });
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const patchOverlayConfig = async (patch: Partial<OverlayConfig>) => {
    const next = { ...overlayConfig, ...patch };
    setOverlayConfig(next);
    try {
      await invoke("update_overlay_config", { config: next });
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const handleStartStop = async () => {
    if (isCapturing) {
      await invoke("stop_capture");
      setIsCapturing(false);
    } else {
      try {
        await invoke("start_capture");
        setIsCapturing(true);
      } catch (e) {
        const msg = String(e);
        if (msg.includes("ENGINE_NOT_INSTALLED")) {
          showToast(t.errEngineMissing, "error");
          setActiveTab("models");
        } else if (msg.includes("MODEL_NOT_INSTALLED")) {
          showToast(t.errModelMissing, "error");
          setActiveTab("models");
        } else {
          showToast(msg, "error");
        }
      }
    }
  };

  const handleToggleOverlay = async () => {
    try {
      const visible = await invoke<boolean>("toggle_overlay_visibility");
      setOverlayConfig((prev) => ({ ...prev, visible }));
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const handleToggleLock = async () => {
    try {
      const locked = await invoke<boolean>("set_overlay_locked", {
        locked: !overlayConfig.locked,
      });
      setOverlayConfig((prev) => ({
        ...prev,
        locked,
        visible: !locked ? true : prev.visible,
      }));
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const handleDownloadEngine = async () => {
    try {
      await invoke("download_engine");
      await refreshEngine();
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const handleDownloadModel = async (modelId: string) => {
    try {
      await invoke("download_model", { modelId });
      await refreshEngine();
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    try {
      await invoke("delete_model", { modelId });
      await refreshEngine();
    } catch (e) {
      showToast(String(e), "error");
    }
  };

  const handleExport = async (format: "txt" | "srt") => {
    try {
      const savedPath = await invoke<string | null>("export_transcripts", { format });
      if (savedPath) {
        showToast(`${t.savedTo} ${savedPath}`, "info");
      }
    } catch (e) {
      const msg = String(e);
      if (msg.includes("NO_TRANSCRIPTS")) {
        showToast(t.errNoTranscripts, "error");
      } else {
        showToast(msg, "error");
      }
    }
  };

  const handleCopyAll = async () => {
    if (transcripts.length === 0) return;
    const text = transcripts
      .map((item) =>
        item.translated
          ? `[${item.timeLabel}] ${item.original}\n  -> ${item.translated}`
          : `[${item.timeLabel}] ${item.original}`
      )
      .join("\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSendTestSubtitle = async () => {
    await invoke("send_test_subtitle", {
      original: "Hello everyone! Welcome back to the live stream.",
      translated: "Herkese merhaba! Canlı yayına tekrar hoş geldiniz.",
    });
  };

  const filteredDevices = devices.filter((d) => d.kind === captureConfig.sourceKind);
  const activeModelReady =
    engineStatus?.engineInstalled &&
    engineStatus.models.some((m) => m.id === captureConfig.modelId && m.installed);

  // Convert RMS (0..0.25 typical) to 0..100% bar
  const vuPercent = Math.min(100, Math.round((audioLevel.rms / 0.15) * 100));
  const vadPercent = Math.min(100, Math.round((captureConfig.vadThreshold / 0.15) * 100));

  return (
    <div className="h-screen flex flex-col bg-[#090d16] text-slate-100 overflow-hidden">
      {/* Top Header */}
      <header className="shrink-0 border-b border-[#1e293b] bg-[#0d1322]/90 backdrop-blur px-5 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 flex items-center justify-center shadow-lg shadow-sky-500/20">
            <Subtitles className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white">StreamSub</h1>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  isCapturing
                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                    : "bg-slate-800 text-slate-400 border border-slate-700"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isCapturing ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                  }`}
                />
                {isCapturing ? t.listening : t.idle}
              </span>
            </div>
            <p className="text-xs text-slate-400">{t.appSubtitle}</p>
          </div>
        </div>

        {/* Right Quick Actions */}
        <div className="flex items-center gap-2">
          {/* Start/Stop Capture */}
          <button
            onClick={handleStartStop}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-semibold text-xs transition-all shadow-md ${
              isCapturing
                ? "bg-rose-500 hover:bg-rose-400 text-white shadow-rose-500/20"
                : "bg-gradient-to-r from-sky-500 to-indigo-500 hover:from-sky-400 hover:to-indigo-400 text-slate-950 shadow-sky-500/20"
            }`}
          >
            {isCapturing ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{t.stopCapture}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{t.startCapture}</span>
              </>
            )}
          </button>

          {/* Toggle Overlay Visibility */}
          <button
            onClick={handleToggleOverlay}
            title={t.shortcutHint}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
              overlayConfig.visible
                ? "bg-sky-500/15 border-sky-500/40 text-sky-300 hover:bg-sky-500/25"
                : "bg-slate-800/80 border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            {overlayConfig.visible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {overlayConfig.visible ? t.overlayShown : t.overlayHidden}
            </span>
          </button>

          {/* Toggle Overlay Click-Through Lock */}
          <button
            onClick={handleToggleLock}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
              overlayConfig.locked
                ? "bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800"
                : "bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25"
            }`}
          >
            {overlayConfig.locked ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <Unlock className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {overlayConfig.locked ? t.locked : t.unlocked}
            </span>
          </button>

          {/* TR / EN Language Switch */}
          <button
            onClick={() => setUiLang((l) => (l === "tr" ? "en" : "tr"))}
            className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-800/80 border border-slate-700 text-slate-300 hover:text-white hover:border-sky-500/50 transition-colors"
            title="Switch UI Language (TR / EN)"
          >
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            <span>{uiLang.toUpperCase()}</span>
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="shrink-0 border-b border-[#1e293b] bg-[#0b101d] px-5 flex items-center justify-between">
        <div className="flex items-center gap-1">
          {[
            { id: "live" as TabId, label: t.tabLive, icon: Activity },
            { id: "overlay" as TabId, label: t.tabOverlay, icon: Layers },
            { id: "models" as TabId, label: t.tabModels, icon: Cpu },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex items-center gap-2 px-4 py-3 text-xs font-semibold transition-colors ${
                  active ? "text-sky-400" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {tab.id === "models" && !activeModelReady && (
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                )}
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-sky-400" />
                )}
              </button>
            );
          })}
        </div>
        <div className="text-[11px] text-slate-500 hidden sm:block">{t.shortcutHint}</div>
      </nav>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`mx-5 mt-3 px-4 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between border ${
            toast.kind === "error"
              ? "bg-rose-500/15 border-rose-500/40 text-rose-200"
              : "bg-sky-500/15 border-sky-500/40 text-sky-200"
          }`}
        >
          <span>{toast.text}</span>
          <button
            onClick={() => setToast(null)}
            className="ml-4 text-xs opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* Missing Engine/Model Setup Banner */}
      {engineStatus && !activeModelReady && activeTab !== "models" && (
        <div className="mx-5 mt-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
            <div>
              <div className="text-xs font-semibold text-amber-200">
                {t.setupBannerTitle}
              </div>
              <div className="text-[11px] text-amber-200/75">{t.setupBannerDesc}</div>
            </div>
          </div>
          <button
            onClick={() => setActiveTab("models")}
            className="shrink-0 px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition-colors"
          >
            {t.goToModels}
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 overflow-hidden p-5">
        {/* ================= TAB 1: LIVE FEED ================= */}
        {activeTab === "live" && (
          <div className="h-full grid grid-cols-1 lg:grid-cols-12 gap-5 overflow-hidden">
            {/* Left Settings Column */}
            <div className="lg:col-span-5 flex flex-col gap-4 overflow-y-auto pr-1">
              {/* Audio Source Card */}
              <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Volume2 className="w-4 h-4 text-sky-400" />
                    <span>{t.audioSource}</span>
                  </div>
                  <button
                    onClick={refreshDevices}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-sky-400 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t.refreshDevices}</span>
                  </button>
                </div>

                {/* Loopback vs Microphone Toggle */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    disabled={isCapturing}
                    onClick={() =>
                      patchCaptureConfig({ sourceKind: "loopback", deviceId: null })
                    }
                    className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border transition-all disabled:opacity-60 ${
                      captureConfig.sourceKind === "loopback"
                        ? "bg-sky-500/15 border-sky-500/50 text-sky-300"
                        : "bg-[#0d1322] border-[#1e293b] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{t.systemLoopback}</span>
                  </button>
                  <button
                    disabled={isCapturing}
                    onClick={() =>
                      patchCaptureConfig({ sourceKind: "microphone", deviceId: null })
                    }
                    className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-semibold border transition-all disabled:opacity-60 ${
                      captureConfig.sourceKind === "microphone"
                        ? "bg-sky-500/15 border-sky-500/50 text-sky-300"
                        : "bg-[#0d1322] border-[#1e293b] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{t.microphone}</span>
                  </button>
                </div>

                {/* Device Selector */}
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1.5">
                    {t.device}
                  </label>
                  <select
                    disabled={isCapturing}
                    value={captureConfig.deviceId ?? ""}
                    onChange={(e) =>
                      patchCaptureConfig({
                        deviceId: e.target.value === "" ? null : e.target.value,
                      })
                    }
                    className="w-full rounded-xl bg-[#0b101d] border border-[#23304a] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500 disabled:opacity-60"
                  >
                    <option value="">{t.systemDefault}</option>
                    {filteredDevices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} {d.isDefault ? "★" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Audio Level & VAD Meter */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">{t.audioLevel}</span>
                    <span
                      className={`font-semibold ${
                        audioLevel.speaking ? "text-emerald-400" : "text-slate-500"
                      }`}
                    >
                      {audioLevel.speaking ? t.speaking : t.silence}
                    </span>
                  </div>
                  <div className="relative h-2.5 rounded-full bg-[#090d16] border border-[#1e293b] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 ${
                        audioLevel.speaking
                          ? "bg-gradient-to-r from-sky-400 to-emerald-400"
                          : "bg-slate-600"
                      }`}
                      style={{ width: `${vuPercent}%` }}
                    />
                    {/* VAD threshold marker */}
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow"
                      style={{ left: `${vadPercent}%` }}
                    />
                  </div>

                  {/* VAD Threshold Slider */}
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>{t.vadThreshold}</span>
                        <span className="text-amber-300 font-mono">
                          {(captureConfig.vadThreshold * 1000).toFixed(0)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.002}
                        max={0.08}
                        step={0.001}
                        value={captureConfig.vadThreshold}
                        onChange={(e) =>
                          patchCaptureConfig({
                            vadThreshold: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-sky-400"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                        <span>{t.slidingWindow}</span>
                        <span className="text-sky-300 font-mono">
                          {captureConfig.windowSeconds.toFixed(1)} {t.seconds}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={2.0}
                        max={4.0}
                        step={0.5}
                        value={captureConfig.windowSeconds}
                        onChange={(e) =>
                          patchCaptureConfig({
                            windowSeconds: parseFloat(e.target.value),
                          })
                        }
                        className="w-full accent-sky-400"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* Language & Translation Card */}
              <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-4 space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Languages className="w-4 h-4 text-indigo-400" />
                  <span>{t.languageAndTranslation}</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1.5">
                      {t.sourceLang}
                    </label>
                    <select
                      value={captureConfig.sourceLang}
                      onChange={(e) =>
                        patchCaptureConfig({ sourceLang: e.target.value })
                      }
                      className="w-full rounded-xl bg-[#0b101d] border border-[#23304a] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                    >
                      {SOURCE_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {uiLang === "tr" ? l.tr : l.en}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1.5">
                      {t.whisperModel}
                    </label>
                    <select
                      value={captureConfig.modelId}
                      onChange={(e) =>
                        patchCaptureConfig({ modelId: e.target.value })
                      }
                      className="w-full rounded-xl bg-[#0b101d] border border-[#23304a] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                    >
                      {(engineStatus?.models ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id.toUpperCase()} ({m.sizeMb} MB){" "}
                          {m.installed ? "✓" : "⬇"}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Instant Translation Toggle + Target Language */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#0b101d] border border-[#1e293b]">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-sky-400" />
                    <span className="text-xs font-medium text-slate-200">
                      {t.instantTranslation}
                    </span>
                  </div>
                  <button
                    onClick={() =>
                      patchCaptureConfig({
                        translateEnabled: !captureConfig.translateEnabled,
                      })
                    }
                    className={`w-10 h-5 rounded-full transition-colors relative ${
                      captureConfig.translateEnabled ? "bg-sky-500" : "bg-slate-700"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${
                        captureConfig.translateEnabled ? "left-5" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                {captureConfig.translateEnabled && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1.5">
                      {t.targetLang}
                    </label>
                    <select
                      value={captureConfig.targetLang}
                      onChange={(e) =>
                        patchCaptureConfig({ targetLang: e.target.value })
                      }
                      className="w-full rounded-xl bg-[#0b101d] border border-[#23304a] px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                    >
                      {TARGET_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {uiLang === "tr" ? l.tr : l.en}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Display Mode */}
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1.5">
                    {t.overlayViewMode}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: "dual", label: t.modeDual },
                        { id: "translated", label: t.modeTranslated },
                        { id: "original", label: t.modeOriginal },
                      ] as { id: DisplayMode; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        onClick={() => patchOverlayConfig({ displayMode: m.id })}
                        className={`px-2 py-2 rounded-xl text-[11px] font-medium border text-center transition-all ${
                          overlayConfig.displayMode === m.id
                            ? "bg-indigo-500/20 border-indigo-400/60 text-indigo-200"
                            : "bg-[#0b101d] border-[#1e293b] text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </div>

            {/* Right Column: Live Transcript Feed */}
            <section className="lg:col-span-7 flex flex-col rounded-2xl bg-[#111827] border border-[#1e293b] overflow-hidden">
              <div className="shrink-0 px-4 py-3 border-b border-[#1e293b] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Subtitles className="w-4 h-4 text-sky-400" />
                  <span className="text-xs font-semibold text-slate-200">
                    {t.liveTranscript}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-800 text-slate-400">
                    {transcripts.length} {t.entriesCount}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleCopyAll}
                    disabled={transcripts.length === 0}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40 transition-colors"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copied ? t.copied : t.copyAll}</span>
                  </button>
                  <button
                    onClick={() => handleExport("txt")}
                    disabled={transcripts.length === 0}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-40 transition-colors"
                  >
                    <FileDown className="w-3.5 h-3.5 text-sky-400" />
                    <span>{t.exportTxt}</span>
                  </button>
                  <button
                    onClick={() => handleExport("srt")}
                    disabled={transcripts.length === 0}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 disabled:opacity-40 transition-colors"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>{t.exportSrt}</span>
                  </button>
                  <button
                    onClick={() => invoke("clear_transcripts")}
                    disabled={transcripts.length === 0}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 transition-colors"
                    title={t.clear}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {transcripts.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 text-slate-500">
                    <div className="w-12 h-12 rounded-2xl bg-slate-800/70 border border-slate-700/60 flex items-center justify-center mb-3">
                      <Subtitles className="w-6 h-6 text-slate-500" />
                    </div>
                    <p className="text-sm font-medium text-slate-300">
                      {t.emptyTranscriptTitle}
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mt-1">
                      {t.emptyTranscriptDesc}
                    </p>
                  </div>
                ) : (
                  transcripts.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-xl bg-[#0b101d] border border-[#1e293b] hover:border-sky-500/30 transition-colors"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-mono text-slate-500">
                          {entry.timeLabel}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">
                          {entry.sourceLang}
                          {entry.translated ? ` → ${entry.targetLang}` : ""}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">
                        {entry.original}
                      </p>
                      {entry.translated && (
                        <p className="text-xs text-sky-400 font-medium mt-1 leading-relaxed">
                          {entry.translated}
                        </p>
                      )}
                    </div>
                  ))
                )}
                <div ref={feedEndRef} />
              </div>
            </section>
          </div>
        )}

        {/* ================= TAB 2: OVERLAY SETTINGS ================= */}
        {activeTab === "overlay" && (
          <div className="h-full overflow-y-auto pr-1 space-y-5">
            {/* Live Visual Preview */}
            <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-slate-200">
                  {t.livePreview}
                </span>
                <button
                  onClick={handleSendTestSubtitle}
                  className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold transition-colors"
                >
                  {t.sendTestSub}
                </button>
              </div>
              <div className="relative h-36 rounded-xl overflow-hidden bg-gradient-to-br from-indigo-950 via-slate-900 to-sky-950 border border-[#23304a] flex items-end justify-center p-4">
                <div
                  className="px-5 py-2.5 rounded-xl text-center overlay-text-shadow max-w-[90%]"
                  style={{
                    backgroundColor: `rgba(9, 13, 22, ${overlayConfig.bgOpacity})`,
                  }}
                >
                  {(overlayConfig.displayMode === "dual" ||
                    overlayConfig.displayMode === "original") && (
                    <div
                      className="font-semibold"
                      style={{
                        fontSize: `${
                          overlayConfig.displayMode === "dual"
                            ? Math.max(13, Math.round(overlayConfig.fontSize * 0.82))
                            : overlayConfig.fontSize
                        }px`,
                        color: overlayConfig.textColor,
                      }}
                    >
                      Hello everyone! Welcome back to the stream.
                    </div>
                  )}
                  {(overlayConfig.displayMode === "dual" ||
                    overlayConfig.displayMode === "translated") && (
                    <div
                      className="font-bold"
                      style={{
                        fontSize: `${overlayConfig.fontSize}px`,
                        color: overlayConfig.translationColor,
                      }}
                    >
                      Herkese merhaba! Yayına tekrar hoş geldiniz.
                    </div>
                  )}
                </div>
              </div>
            </section>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Overlay Window Control */}
              <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-4 space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Layers className="w-4 h-4 text-sky-400" />
                  <span>{t.overlayControl}</span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-[#0b101d] border border-[#1e293b]">
                  <div>
                    <div className="text-xs font-semibold text-slate-200">
                      {t.showHideOverlay}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.shortcutHint}</div>
                  </div>
                  <button
                    onClick={handleToggleOverlay}
                    className={`w-11 h-6 rounded-full transition-colors relative ${
                      overlayConfig.visible ? "bg-sky-500" : "bg-slate-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${
                        overlayConfig.visible ? "left-6" : "left-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#0b101d] border border-[#1e293b] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-200">
                      {t.clickThroughMode}
                    </div>
                    <button
                      onClick={handleToggleLock}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        overlayConfig.locked
                          ? "bg-slate-800 text-slate-200 hover:bg-slate-700"
                          : "bg-amber-400 text-slate-950 hover:bg-amber-300"
                      }`}
                    >
                      {overlayConfig.locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                      <span>{overlayConfig.locked ? t.locked : t.unlocked}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {t.clickThroughDesc}
                  </p>
                </div>

                {/* Max Lines */}
                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-slate-300">{t.maxLines}</span>
                    <span className="font-mono text-sky-400">
                      {overlayConfig.maxLines}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 2, 3].map((n) => (
                      <button
                        key={n}
                        onClick={() => patchOverlayConfig({ maxLines: n })}
                        className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                          overlayConfig.maxLines === n
                            ? "bg-sky-500/20 border-sky-400 text-sky-300"
                            : "bg-[#0b101d] border-[#1e293b] text-slate-400 hover:text-white"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Appearance Customization */}
              <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-4 space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Sliders className="w-4 h-4 text-indigo-400" />
                  <span>{t.appearance}</span>
                </div>

                {/* Font Size */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-slate-300">{t.fontSize}</span>
                    <span className="font-mono text-sky-400">
                      {overlayConfig.fontSize}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={48}
                    step={1}
                    value={overlayConfig.fontSize}
                    onChange={(e) =>
                      patchOverlayConfig({ fontSize: parseInt(e.target.value, 10) })
                    }
                    className="w-full accent-sky-400"
                  />
                </div>

                {/* Background Opacity */}
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-slate-300">{t.bgOpacity}</span>
                    <span className="font-mono text-sky-400">
                      {Math.round(overlayConfig.bgOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.95}
                    step={0.05}
                    value={overlayConfig.bgOpacity}
                    onChange={(e) =>
                      patchOverlayConfig({ bgOpacity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-sky-400"
                  />
                </div>

                {/* Original Text Color */}
                <div>
                  <label className="block text-xs text-slate-300 mb-2">
                    {t.originalColor}
                  </label>
                  <div className="flex items-center gap-2">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        onClick={() => patchOverlayConfig({ textColor: c })}
                        className={`w-6 h-6 rounded-full border-2 transition-transform ${
                          overlayConfig.textColor === c
                            ? "border-white scale-110"
                            : "border-slate-700"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={overlayConfig.textColor}
                      onChange={(e) =>
                        patchOverlayConfig({ textColor: e.target.value })
                      }
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </div>

                {/* Translation Text Color */}
                <div>
                  <label className="block text-xs text-slate-300 mb-2">
                    {t.translationColor}
                  </label>
                  <div className="flex items-center gap-2">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        onClick={() => patchOverlayConfig({ translationColor: c })}
                        className={`w-6 h-6 rounded-full border-2 transition-transform ${
                          overlayConfig.translationColor === c
                            ? "border-white scale-110"
                            : "border-slate-700"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                    <input
                      type="color"
                      value={overlayConfig.translationColor}
                      onChange={(e) =>
                        patchOverlayConfig({ translationColor: e.target.value })
                      }
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ================= TAB 3: MODEL MANAGER ================= */}
        {activeTab === "models" && (
          <div className="h-full overflow-y-auto pr-1 space-y-5">
            {/* Whisper.cpp Engine Card */}
            <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <Cpu className="w-5 h-5 text-sky-400" />
                    <h2 className="text-sm font-bold text-white">
                      {t.whisperEngineTitle}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        engineStatus?.engineInstalled
                          ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                          : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {engineStatus?.engineInstalled ? t.installed : t.notInstalled}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{t.whisperEngineDesc}</p>
                  {engineStatus?.enginePath && (
                    <p className="text-[11px] font-mono text-slate-500">
                      {engineStatus.enginePath}
                    </p>
                  )}
                </div>

                <button
                  onClick={handleDownloadEngine}
                  disabled={
                    downloads["engine"]?.status === "downloading" ||
                    downloads["engine"]?.status === "extracting"
                  }
                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 disabled:opacity-50 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {downloads["engine"]?.status === "downloading"
                      ? t.downloading
                      : downloads["engine"]?.status === "extracting"
                      ? t.extracting
                      : engineStatus?.engineInstalled
                      ? t.reinstallEngine
                      : t.downloadEngine}
                  </span>
                </button>
              </div>

              {downloads["engine"] &&
                (downloads["engine"].status === "downloading" ||
                  downloads["engine"].status === "extracting") && (
                  <div className="mt-4 space-y-1.5">
                    <div className="flex justify-between text-[11px] text-slate-400">
                      <span>{downloads["engine"].message}</span>
                      <span className="font-mono text-sky-300">
                        {downloads["engine"].percent.toFixed(0)}% (
                        {formatBytes(downloads["engine"].downloaded)})
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#090d16] overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all"
                        style={{ width: `${downloads["engine"].percent}%` }}
                      />
                    </div>
                  </div>
                )}
            </section>

            {/* GGML Models Card */}
            <section className="rounded-2xl bg-[#111827] border border-[#1e293b] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">{t.modelsTitle}</h2>
                  <p className="text-xs text-slate-400">{t.modelsDesc}</p>
                </div>
                <button
                  onClick={() => invoke("open_models_folder")}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                  <span>{t.openFolder}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(engineStatus?.models ?? []).map((m) => {
                  const dl = downloads[m.id];
                  const isBusy =
                    dl?.status === "downloading" || dl?.status === "extracting";
                  const isSelected = captureConfig.modelId === m.id;
                  const desc =
                    m.id === "tiny"
                      ? t.tinyDesc
                      : m.id === "base"
                      ? t.baseDesc
                      : t.smallDesc;

                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl p-4 border flex flex-col justify-between gap-4 transition-all ${
                        isSelected
                          ? "bg-sky-500/10 border-sky-500/50"
                          : "bg-[#0b101d] border-[#1e293b]"
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-white uppercase">
                            {m.id}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400">
                            ~{m.sizeMb} MB
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {m.filename}
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed pt-1">
                          {desc}
                        </p>
                      </div>

                      {isBusy && dl && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-mono text-sky-300">
                            <span>{dl.percent.toFixed(0)}%</span>
                            <span>{formatBytes(dl.downloaded)}</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-900 overflow-hidden">
                            <div
                              className="h-full bg-sky-400 transition-all"
                              style={{ width: `${dl.percent}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-2">
                        {m.installed ? (
                          <>
                            <button
                              onClick={() => patchCaptureConfig({ modelId: m.id })}
                              className={`flex-1 py-2 rounded-lg text-xs font-semibold transition-colors ${
                                isSelected
                                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                  : "bg-sky-500 hover:bg-sky-400 text-slate-950"
                              }`}
                            >
                              {isSelected ? t.activeModel : t.useModel}
                            </button>
                            <button
                              onClick={() => handleDeleteModel(m.id)}
                              className="p-2 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors"
                              title={t.deleteModel}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            disabled={isBusy}
                            onClick={() => handleDownloadModel(m.id)}
                            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white disabled:opacity-50 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isBusy ? t.downloading : t.download}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
