import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Lock, Move } from "lucide-react";
import { OverlayConfig, TranscriptEntry } from "./types";

const DEFAULT_CONFIG: OverlayConfig = {
  displayMode: "dual",
  fontSize: 24,
  bgOpacity: 0.72,
  textColor: "#f8fafc",
  translationColor: "#38bdf8",
  maxLines: 2,
  visible: true,
  locked: true,
};

export default function OverlayApp() {
  const [config, setConfig] = useState<OverlayConfig>(DEFAULT_CONFIG);
  const [lines, setLines] = useState<TranscriptEntry[]>([]);

  useEffect(() => {
    invoke<OverlayConfig>("get_overlay_config")
      .then((cfg) => setConfig(cfg))
      .catch(() => {});

    const unlistenCfg = listen<OverlayConfig>("overlay-config", (e) => {
      setConfig(e.payload);
    });

    const unlistenSub = listen<TranscriptEntry>("subtitle-update", (e) => {
      setLines((prev) => {
        const next = [...prev, e.payload];
        return next.slice(-6);
      });
    });

    const unlistenClear = listen("transcripts-cleared", () => {
      setLines([]);
    });

    return () => {
      unlistenCfg.then((f) => f());
      unlistenSub.then((f) => f());
      unlistenClear.then((f) => f());
    };
  }, []);

  const visibleEntries = lines.slice(-Math.max(1, Math.min(3, config.maxLines)));

  const handleLock = async () => {
    try {
      await invoke("set_overlay_locked", { locked: true });
    } catch {
      // ignore
    }
  };

  return (
    <div
      className={`w-screen h-screen flex flex-col justify-end items-center p-3 select-none overflow-hidden transition-all ${
        config.locked
          ? "pointer-events-none border-none"
          : "border-2 border-dashed border-sky-400/80 rounded-2xl bg-slate-950/35"
      }`}
    >
      {/* Positioning Mode Drag Handle Bar */}
      {!config.locked && (
        <div
          data-tauri-drag-region
          className="w-full flex items-center justify-between px-3 py-1.5 mb-auto rounded-xl bg-slate-900/90 border border-sky-500/40 cursor-move shadow-lg"
        >
          <div
            data-tauri-drag-region
            className="flex items-center gap-2 text-xs font-medium text-sky-300"
          >
            <Move className="w-3.5 h-3.5" />
            <span data-tauri-drag-region>
              StreamSub — Konumlandırma Modu / Positioning Mode
            </span>
          </div>
          <button
            onClick={handleLock}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            <Lock className="w-3 h-3" />
            <span>Kilitle / Lock</span>
          </button>
        </div>
      )}

      {/* Subtitle Container */}
      <div className="w-full flex flex-col items-center justify-end gap-1.5">
        {visibleEntries.length === 0 && !config.locked && (
          <div
            className="px-5 py-2.5 rounded-xl text-center overlay-text-shadow max-w-[95%]"
            style={{
              backgroundColor: `rgba(9, 13, 22, ${config.bgOpacity})`,
              fontSize: `${config.fontSize}px`,
              color: config.textColor,
              lineHeight: 1.35,
            }}
          >
            <div>StreamSub Live Overlay</div>
            {config.displayMode === "dual" && (
              <div
                style={{
                  color: config.translationColor,
                  fontSize: `${Math.max(14, Math.round(config.fontSize * 0.92))}px`,
                }}
              >
                Canlı altyazı burada görünecek...
              </div>
            )}
          </div>
        )}

        {visibleEntries.map((entry) => {
          const showOrig =
            config.displayMode === "original" ||
            config.displayMode === "dual" ||
            (config.displayMode === "translated" && !entry.translated);
          const showTrans =
            (config.displayMode === "translated" || config.displayMode === "dual") &&
            Boolean(entry.translated);

          return (
            <div
              key={entry.id}
              className="px-5 py-2 rounded-xl text-center overlay-text-shadow max-w-[96%] transition-all"
              style={{
                backgroundColor: `rgba(9, 13, 22, ${config.bgOpacity})`,
                lineHeight: 1.35,
              }}
            >
              {showOrig && (
                <div
                  className="font-semibold tracking-tight break-words"
                  style={{
                    fontSize: `${
                      config.displayMode === "dual" && showTrans
                        ? Math.max(13, Math.round(config.fontSize * 0.82))
                        : config.fontSize
                    }px`,
                    color: config.textColor,
                    opacity: config.displayMode === "dual" && showTrans ? 0.88 : 1,
                  }}
                >
                  {entry.original}
                </div>
              )}

              {showTrans && entry.translated && (
                <div
                  className="font-bold tracking-tight break-words"
                  style={{
                    fontSize: `${config.fontSize}px`,
                    color: config.translationColor,
                  }}
                >
                  {entry.translated}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
