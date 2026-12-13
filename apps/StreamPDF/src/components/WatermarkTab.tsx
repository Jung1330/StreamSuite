import { useEffect, useState } from "react";
import { FileText, Hash, Loader2, RefreshCw, Stamp } from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import {
  applyWatermark,
  getPdfInfo,
  isPdfPath,
  pickPdfFiles,
  pickSavePdfPath,
  stripExtension,
} from "../lib/tauri";
import { OperationResult, PdfFileInfo, WatermarkOptions } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface WatermarkTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

const COLOR_PRESETS: {
  id: "gray" | "red" | "blue" | "dark";
  rgb: [number, number, number];
  swatch: string;
}[] = [
  { id: "gray", rgb: [0.45, 0.48, 0.54], swatch: "bg-slate-400" },
  { id: "red", rgb: [0.88, 0.14, 0.25], swatch: "bg-rose-500" },
  { id: "blue", rgb: [0.16, 0.42, 0.88], swatch: "bg-blue-500" },
  { id: "dark", rgb: [0.12, 0.14, 0.18], swatch: "bg-slate-800 border border-slate-500" },
];

const POSITIONS: WatermarkOptions["pageNumberPosition"][] = [
  "top-left",
  "top-center",
  "top-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

export function WatermarkTab({
  t,
  isDragging,
  registerDropHandler,
}: WatermarkTabProps) {
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [enableWatermark, setEnableWatermark] = useState(true);
  const [watermarkText, setWatermarkText] = useState("CONFIDENTIAL");
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.25);
  const [watermarkAngle, setWatermarkAngle] = useState(45);
  const [watermarkFontSize, setWatermarkFontSize] = useState(52);
  const [colorId, setColorId] = useState<"gray" | "red" | "blue" | "dark">("gray");

  const [enablePageNumbers, setEnablePageNumbers] = useState(true);
  const [pageNumberPosition, setPageNumberPosition] =
    useState<WatermarkOptions["pageNumberPosition"]>("bottom-center");
  const [pageNumberFormat, setPageNumberFormat] = useState<"x_of_n" | "x">("x_of_n");
  const [pageNumberFontSize, setPageNumberFontSize] = useState(11);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OperationResult | null>(null);

  const loadFile = async (paths: string[]) => {
    setError(null);
    const first = paths.find(isPdfPath);
    if (!first) {
      setError(t.common.onlyPdfAllowed);
      return;
    }
    try {
      const info = await getPdfInfo(first);
      setFile(info);
      setResult(null);
    } catch (err) {
      setError(String(err));
    }
  };

  useEffect(() => {
    registerDropHandler((paths) => {
      void loadFile(paths);
    });
  });

  const handleBrowse = async () => {
    const picked = await pickPdfFiles(false);
    if (picked.length > 0) {
      await loadFile(picked);
    }
  };

  const handleApply = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    if (!enableWatermark && !enablePageNumbers) {
      setError(t.watermark.needOne);
      return;
    }

    const defaultName = `${stripExtension(file.name)}_stamped.pdf`;
    const outPath = await pickSavePdfPath(defaultName);
    if (!outPath) return;

    const chosenColor =
      COLOR_PRESETS.find((c) => c.id === colorId)?.rgb ?? [0.45, 0.48, 0.54];

    setBusy(true);
    try {
      const res = await applyWatermark(
        file.path,
        {
          enableWatermark,
          watermarkText,
          watermarkOpacity,
          watermarkAngle,
          watermarkFontSize,
          watermarkColor: chosenColor,
          enablePageNumbers,
          pageNumberPosition,
          pageNumberFormat,
          pageNumberFontSize,
          pageNumberOpacity: 0.85,
        },
        outPath
      );
      setResult(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const colorLabel = (id: "gray" | "red" | "blue" | "dark") => {
    if (id === "gray") return t.watermark.colorGray;
    if (id === "red") return t.watermark.colorRed;
    if (id === "blue") return t.watermark.colorBlue;
    return t.watermark.colorDark;
  };

  return (
    <div className="space-y-5">
      {!file ? (
        <DropZone
          title={t.common.dropPdfSingle}
          subtitle={t.common.orClickBrowse}
          releaseLabel={t.common.releaseToDrop}
          isDragging={isDragging}
          onClick={handleBrowse}
        />
      ) : (
        <>
          {/* File Card */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate" title={file.path}>
                  {file.name}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">
                  {file.pageCount} {t.common.pages} • {formatBytes(file.sizeBytes)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleBrowse}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-200 transition-colors shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t.common.changeFile}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Text Watermark Card */}
            <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Stamp className="w-4 h-4 text-rose-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t.watermark.watermarkSection}
                  </h3>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableWatermark}
                    onChange={(e) => setEnableWatermark(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-surface-700 rounded-full peer peer-checked:bg-rose-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
                </label>
              </div>

              <div className={`space-y-3.5 ${!enableWatermark ? "opacity-40 pointer-events-none" : ""}`}>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">
                    {t.watermark.textLabel}
                  </label>
                  <input
                    type="text"
                    value={watermarkText}
                    onChange={(e) => setWatermarkText(e.target.value)}
                    placeholder={t.watermark.textPlaceholder}
                    className="w-full rounded-xl bg-surface-950 border border-surface-700 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>{t.watermark.opacityLabel}</span>
                      <span className="text-slate-200 font-semibold">
                        {Math.round(watermarkOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.05}
                      max={0.9}
                      step={0.05}
                      value={watermarkOpacity}
                      onChange={(e) => setWatermarkOpacity(parseFloat(e.target.value))}
                      className="w-full accent-rose-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>{t.watermark.angleLabel}</span>
                      <span className="text-slate-200 font-semibold">{watermarkAngle}°</span>
                    </div>
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={5}
                      value={watermarkAngle}
                      onChange={(e) => setWatermarkAngle(parseInt(e.target.value, 10))}
                      className="w-full accent-rose-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                      <span>{t.watermark.fontSizeLabel}</span>
                      <span className="text-slate-200 font-semibold">{watermarkFontSize}pt</span>
                    </div>
                    <input
                      type="range"
                      min={16}
                      max={110}
                      step={2}
                      value={watermarkFontSize}
                      onChange={(e) => setWatermarkFontSize(parseInt(e.target.value, 10))}
                      className="w-full accent-rose-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    {t.watermark.colorLabel}
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setColorId(c.id)}
                        className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium border transition-all ${
                          colorId === c.id
                            ? "bg-surface-800 border-rose-500 text-white"
                            : "bg-surface-950 border-surface-700 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${c.swatch}`} />
                        {colorLabel(c.id)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Page Numbers Card */}
            <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Hash className="w-4 h-4 text-rose-400" />
                  <h3 className="text-sm font-semibold text-white">
                    {t.watermark.pageNumbersSection}
                  </h3>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enablePageNumbers}
                    onChange={(e) => setEnablePageNumbers(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-surface-700 rounded-full peer peer-checked:bg-rose-500 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:after:translate-x-4" />
                </label>
              </div>

              <div className={`space-y-3.5 ${!enablePageNumbers ? "opacity-40 pointer-events-none" : ""}`}>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5">
                    {t.watermark.positionLabel}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {POSITIONS.map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => setPageNumberPosition(pos)}
                        className={`py-2 px-2 rounded-lg text-[11px] font-semibold border transition-all ${
                          pageNumberPosition === pos
                            ? "bg-rose-500/15 border-rose-500 text-rose-300"
                            : "bg-surface-950 border-surface-700 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {t.watermark.positions[pos]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-400 mb-1.5">
                      {t.watermark.formatLabel}
                    </label>
                    <div className="grid grid-cols-2 gap-1 bg-surface-950 p-1 rounded-xl border border-surface-700">
                      <button
                        type="button"
                        onClick={() => setPageNumberFormat("x_of_n")}
                        className={`py-1.5 rounded-lg text-xs font-semibold transition-all ${
                          pageNumberFormat === "x_of_n"
                            ? "bg-surface-800 text-white"
                            : "text-slate-400"
                        }`}
                      >
                        {t.watermark.formatXofN}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPageNumberFormat("x")}
                        className={`py-1.5 rounded-lg text-xs font-semibold transition-all ${
                          pageNumberFormat === "x"
                            ? "bg-surface-800 text-white"
                            : "text-slate-400"
                        }`}
                      >
                        {t.watermark.formatX}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-slate-400 mb-2">
                      <span>{t.watermark.fontSizeLabel}</span>
                      <span className="text-slate-200 font-semibold">{pageNumberFontSize}pt</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={24}
                      step={1}
                      value={pageNumberFontSize}
                      onChange={(e) => setPageNumberFontSize(parseInt(e.target.value, 10))}
                      className="w-full accent-rose-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || (!enableWatermark && !enablePageNumbers)}
              onClick={handleApply}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Stamp className="w-4 h-4" />
              )}
              {busy ? t.common.processing : t.watermark.action}
            </button>
          </div>
        </>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          <span className="font-semibold">{t.common.errorPrefix}</span> {error}
        </div>
      )}

      {result && (
        <ResultBanner
          outputPath={result.outputPath}
          sizeBytes={result.sizeBytes}
          subtitle={`${result.pageCount} ${t.common.pages}`}
          t={t}
        />
      )}
    </div>
  );
}
