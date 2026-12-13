import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ScanText } from "lucide-react";
import { AppSettings, OcrOverlayPayload, UiLang } from "../types";
import { t } from "../i18n";

interface Point {
  x: number;
  y: number;
}

export const OcrOverlayView: React.FC = () => {
  const [uiLang, setUiLang] = useState<UiLang>("tr");
  const [origin, setOrigin] = useState<{ vx: number; vy: number }>({
    vx: 0,
    vy: 0,
  });
  const [start, setStart] = useState<Point | null>(null);
  const [current, setCurrent] = useState<Point | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    invoke<AppSettings>("get_settings")
      .then((s) => setUiLang(s.ui_lang === "en" ? "en" : "tr"))
      .catch(() => {});

    let unlistenStart: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;

    listen<OcrOverlayPayload>("ocr-start", (event) => {
      setOrigin({ vx: event.payload.vx, vy: event.payload.vy });
      setStart(null);
      setCurrent(null);
      setIsDragging(false);
    }).then((fn) => {
      unlistenStart = fn;
    });

    listen<AppSettings>("settings-updated", (event) => {
      setUiLang(event.payload.ui_lang === "en" ? "en" : "tr");
    }).then((fn) => {
      unlistenSettings = fn;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsDragging(false);
        setStart(null);
        setCurrent(null);
        invoke("hide_ocr_overlay").catch(() => {});
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      unlistenStart?.();
      unlistenSettings?.();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const cancelOverlay = () => {
    setIsDragging(false);
    setStart(null);
    setCurrent(null);
    invoke("hide_ocr_overlay").catch(() => {});
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      cancelOverlay();
      return;
    }
    if (e.button !== 0) return;
    setStart({ x: e.clientX, y: e.clientY });
    setCurrent({ x: e.clientX, y: e.clientY });
    setIsDragging(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setCurrent({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging || !start) return;
    setIsDragging(false);

    const endX = e.clientX;
    const endY = e.clientY;
    const left = Math.min(start.x, endX);
    const top = Math.min(start.y, endY);
    const width = Math.abs(endX - start.x);
    const height = Math.abs(endY - start.y);

    setStart(null);
    setCurrent(null);

    if (width < 8 || height < 8) {
      invoke("hide_ocr_overlay").catch(() => {});
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const physX = Math.round(origin.vx + left * dpr);
    const physY = Math.round(origin.vy + top * dpr);
    const physW = Math.round(width * dpr);
    const physH = Math.round(height * dpr);

    invoke("ocr_region_and_translate", {
      x: physX,
      y: physY,
      width: physW,
      height: physH,
    }).catch(() => {});
  };

  const rect =
    start && current
      ? {
          left: Math.min(start.x, current.x),
          top: Math.min(start.y, current.y),
          width: Math.abs(current.x - start.x),
          height: Math.abs(current.y - start.y),
        }
      : null;

  return (
    <div
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onContextMenu={(e) => {
        e.preventDefault();
        cancelOverlay();
      }}
      className="fixed inset-0 w-screen h-screen bg-slate-950/35 cursor-crosshair select-none overflow-hidden"
    >
      {/* Top Floating Hint Pill */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 pointer-events-none flex items-center gap-2.5 px-4 py-2 rounded-full bg-[#0D111A]/90 border border-sky-400/35 shadow-2xl backdrop-blur-md text-xs text-slate-100">
        <ScanText className="w-4 h-4 text-sky-400" />
        <span className="font-medium">{t(uiLang, "ocrOverlayHint")}</span>
        <span className="text-slate-400 text-[11px] pl-1 border-l border-white/15">
          {t(uiLang, "ocrOverlayCancel")}
        </span>
      </div>

      {/* Live Selection Rectangle */}
      {rect && rect.width > 2 && rect.height > 2 && (
        <div
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }}
          className="fixed border-2 border-sky-400 bg-sky-400/10 shadow-[0_0_0_9999px_rgba(2,6,23,0.35)] pointer-events-none"
        >
          <div className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-sky-500 text-slate-950 font-mono text-[10px] font-bold shadow">
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </div>
        </div>
      )}
    </div>
  );
};
