import { useEffect, useState } from "react";
import {
  ArrowRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Loader2,
  Minimize2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import {
  compressPdf,
  getPdfInfo,
  isPdfPath,
  openPath,
  pickPdfFiles,
  pickSavePdfPath,
  revealInFolder,
  stripExtension,
} from "../lib/tauri";
import { CompressResult, PdfFileInfo } from "../types";
import { DropZone } from "./DropZone";

interface CompressTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

export function CompressTab({
  t,
  isDragging,
  registerDropHandler,
}: CompressTabProps) {
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CompressResult | null>(null);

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

  const handleCompress = async () => {
    if (!file) return;
    setError(null);
    const defaultName = `${stripExtension(file.name)}_compressed.pdf`;
    const outPath = await pickSavePdfPath(defaultName);
    if (!outPath) return;

    setBusy(true);
    setResult(null);
    try {
      const res = await compressPdf(file.path, outPath);
      setResult(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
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

          <div className="rounded-2xl bg-surface-900/70 border border-surface-700/60 p-4 flex items-center justify-between gap-4">
            <p className="text-xs text-slate-400 leading-relaxed">{t.compress.hint}</p>
            <button
              type="button"
              disabled={busy}
              onClick={handleCompress}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all shrink-0"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Minimize2 className="w-4 h-4" />
              )}
              {busy ? t.common.processing : t.compress.action}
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
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-emerald-300">
                  {t.common.successTitle}
                </p>
                <p className="text-xs text-slate-300 truncate max-w-md" title={result.outputPath}>
                  {result.outputPath.split(/[\\/]/).pop()}
                </p>
              </div>
            </div>

            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              {t.compress.savedLabel(result.savedPercent.toFixed(1))}
            </span>
          </div>

          {/* Size Comparison Highlight */}
          <div className="rounded-xl bg-surface-950/70 border border-surface-700/60 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                  {t.compress.beforeLabel}
                </p>
                <p className="text-lg font-bold text-slate-300 mt-0.5">
                  {formatBytes(result.originalSize)}
                </p>
              </div>
              <ArrowRight className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <p className="text-[11px] uppercase tracking-wider text-emerald-400/80 font-semibold">
                  {t.compress.afterLabel}
                </p>
                <p className="text-lg font-bold text-emerald-300 mt-0.5">
                  {formatBytes(result.newSize)}
                </p>
              </div>
            </div>

            {result.savedBytes === 0 && (
              <p className="text-xs text-slate-400">{t.compress.alreadyOptimal}</p>
            )}
          </div>

          {/* Visual Progress Bar */}
          <div className="w-full h-2 rounded-full bg-surface-950 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
              style={{
                width: `${Math.max(
                  4,
                  Math.min(100, result.originalSize > 0 ? (result.newSize / result.originalSize) * 100 : 100)
                )}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => openPath(result.outputPath)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {t.common.openFile}
            </button>
            <button
              type="button"
              onClick={() => revealInFolder(result.outputPath)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface-800 hover:bg-surface-700 text-slate-100 border border-surface-700 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {t.common.showInFolder}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
