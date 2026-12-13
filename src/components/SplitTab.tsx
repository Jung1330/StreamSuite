import { useEffect, useState } from "react";
import { FileText, Loader2, RefreshCw, Scissors } from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import {
  getPdfInfo,
  isPdfPath,
  pickOutputFolder,
  pickPdfFiles,
  pickSavePdfPath,
  splitPdfEach,
  splitPdfRanges,
  stripExtension,
} from "../lib/tauri";
import { OperationResult, PdfFileInfo } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface SplitTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

export function SplitTab({ t, isDragging, registerDropHandler }: SplitTabProps) {
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [mode, setMode] = useState<"ranges" | "each">("ranges");
  const [ranges, setRanges] = useState("");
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
      setRanges(info.pageCount > 1 ? `1-${Math.ceil(info.pageCount / 2)}` : "1");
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

  const applyPreset = (preset: "first" | "second" | "odd" | "even") => {
    if (!file) return;
    const n = file.pageCount;
    const mid = Math.ceil(n / 2);
    if (preset === "first") {
      setRanges(mid > 1 ? `1-${mid}` : "1");
    } else if (preset === "second") {
      setRanges(mid < n ? `${mid + 1}-${n}` : `${n}`);
    } else if (preset === "odd") {
      const list = Array.from({ length: n }, (_, i) => i + 1).filter((p) => p % 2 === 1);
      setRanges(list.join(", "));
    } else {
      const list = Array.from({ length: n }, (_, i) => i + 1).filter((p) => p % 2 === 0);
      setRanges(list.length > 0 ? list.join(", ") : "1");
    }
  };

  const handleSplit = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    if (mode === "ranges") {
      const defaultName = `${stripExtension(file.name)}_extracted.pdf`;
      const outPath = await pickSavePdfPath(defaultName);
      if (!outPath) return;

      setBusy(true);
      try {
        const res = await splitPdfRanges(file.path, ranges, outPath);
        setResult(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setBusy(false);
      }
    } else {
      const folder = await pickOutputFolder();
      if (!folder) return;

      setBusy(true);
      try {
        const res = await splitPdfEach(file.path, folder);
        setResult(res);
      } catch (err) {
        setError(String(err));
      } finally {
        setBusy(false);
      }
    }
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
          {/* Selected File Card */}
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

          {/* Split Mode Selector */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-5 space-y-4">
            <div className="grid grid-cols-2 gap-2 bg-surface-950 p-1.5 rounded-xl border border-surface-700/60">
              <button
                type="button"
                onClick={() => {
                  setMode("ranges");
                  setResult(null);
                }}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
                  mode === "ranges"
                    ? "bg-rose-500 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.split.modeRanges}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("each");
                  setResult(null);
                }}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-all ${
                  mode === "each"
                    ? "bg-rose-500 text-white shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.split.modeEach}
              </button>
            </div>

            {mode === "ranges" ? (
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-slate-300">
                  {t.split.rangeLabel}
                </label>
                <input
                  type="text"
                  value={ranges}
                  onChange={(e) => setRanges(e.target.value)}
                  placeholder={t.split.rangePlaceholder}
                  className="w-full rounded-xl bg-surface-950 border border-surface-700 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500 transition-colors"
                />
                <p className="text-xs text-slate-400">
                  {t.split.rangeHint(file.pageCount)}
                </p>

                {file.pageCount > 1 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => applyPreset("first")}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-300 transition-colors"
                    >
                      {t.split.presetFirstHalf}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset("second")}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-300 transition-colors"
                    >
                      {t.split.presetSecondHalf}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset("odd")}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-300 transition-colors"
                    >
                      {t.split.presetOdd}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset("even")}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-300 transition-colors"
                    >
                      {t.split.presetEven}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-300 bg-surface-850 rounded-xl p-4 border border-surface-700/50">
                {t.split.eachHint(file.pageCount)}
              </p>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || (mode === "ranges" && ranges.trim().length === 0)}
              onClick={handleSplit}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Scissors className="w-4 h-4" />
              )}
              {busy
                ? t.common.processing
                : mode === "ranges"
                ? t.split.actionRanges
                : t.split.actionEach}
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
          isFolderOnly={mode === "each"}
          subtitle={
            mode === "each"
              ? t.split.filesCreated(result.outputFiles.length)
              : `${result.pageCount} ${t.common.pages}`
          }
          t={t}
        />
      )}
    </div>
  );
}
