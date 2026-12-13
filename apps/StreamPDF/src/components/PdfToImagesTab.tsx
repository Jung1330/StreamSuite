import { useEffect, useState } from "react";
import { FileImage, FileText, Loader2, RefreshCw } from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import { destroyPdfDocument, loadPdfDocument, renderPageToImageBytes } from "../lib/pdfRenderer";
import {
  getPdfInfo,
  isPdfPath,
  parsePageRanges,
  pickOutputFolder,
  pickPdfFiles,
  readFileBytes,
  saveExportedImage,
  stripExtension,
} from "../lib/tauri";
import { PdfFileInfo } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface PdfToImagesTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

const DPI_OPTIONS = [72, 150, 200, 300];

export function PdfToImagesTab({
  t,
  isDragging,
  registerDropHandler,
}: PdfToImagesTabProps) {
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [scope, setScope] = useState<"all" | "range">("all");
  const [ranges, setRanges] = useState("");
  const [format, setFormat] = useState<"png" | "jpeg">("png");
  const [dpi, setDpi] = useState(150);
  const [jpegQuality, setJpegQuality] = useState(90);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    outputDir: string;
    count: number;
    totalBytes: number;
    format: "png" | "jpeg";
  } | null>(null);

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
      setRanges(info.pageCount > 1 ? `1-${Math.min(info.pageCount, 3)}` : "1");
      setResult(null);
      if (info.isEncrypted) {
        setError(t.pdfToImages.encryptedWarning);
      }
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

  const handleExport = async () => {
    if (!file) return;
    setError(null);
    setResult(null);

    if (file.isEncrypted) {
      setError(t.pdfToImages.encryptedWarning);
      return;
    }

    let targetPages: number[] = [];
    try {
      if (scope === "all") {
        targetPages = Array.from({ length: file.pageCount }, (_, i) => i + 1);
      } else {
        targetPages = await parsePageRanges(ranges, file.pageCount);
      }
    } catch (err) {
      setError(String(err));
      return;
    }

    const folder = await pickOutputFolder();
    if (!folder) return;

    setBusy(true);
    setProgress({ current: 0, total: targetPages.length });

    try {
      const pdfBytes = await readFileBytes(file.path);
      const pdfDoc = await loadPdfDocument(pdfBytes);

      const stem = stripExtension(file.name);
      const ext = format === "png" ? "png" : "jpg";
      const pad = Math.max(2, String(file.pageCount).length);
      let totalBytes = 0;

      try {
        for (let i = 0; i < targetPages.length; i++) {
          const pageNum = targetPages[i];
          setProgress({ current: i + 1, total: targetPages.length });
          const imgBytes = await renderPageToImageBytes(
            pdfDoc,
            pageNum,
            dpi,
            format,
            jpegQuality
          );
          const fileName = `${stem}_page_${String(pageNum).padStart(pad, "0")}.${ext}`;
          await saveExportedImage(folder, fileName, imgBytes);
          totalBytes += imgBytes.byteLength;
        }
      } finally {
        await destroyPdfDocument(pdfDoc);
      }

      setResult({
        outputDir: folder,
        count: targetPages.length,
        totalBytes,
        format,
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
      setProgress(null);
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

          {/* Export Options */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-5 space-y-5">
            {/* Scope */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 bg-surface-950 p-1.5 rounded-xl border border-surface-700/60">
                <button
                  type="button"
                  onClick={() => setScope("all")}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                    scope === "all"
                      ? "bg-rose-500 text-white shadow"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.pdfToImages.scopeAll} ({file.pageCount})
                </button>
                <button
                  type="button"
                  onClick={() => setScope("range")}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                    scope === "range"
                      ? "bg-rose-500 text-white shadow"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.pdfToImages.scopeRange}
                </button>
              </div>

              {scope === "range" && (
                <input
                  type="text"
                  value={ranges}
                  onChange={(e) => setRanges(e.target.value)}
                  placeholder={t.pdfToImages.rangePlaceholder}
                  className="w-full rounded-xl bg-surface-950 border border-surface-700 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-rose-500"
                />
              )}
            </div>

            {/* Format + DPI + Quality */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  {t.pdfToImages.formatLabel}
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-surface-950 p-1 rounded-xl border border-surface-700">
                  <button
                    type="button"
                    onClick={() => setFormat("png")}
                    className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                      format === "png"
                        ? "bg-surface-800 text-white shadow"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat("jpeg")}
                    className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                      format === "jpeg"
                        ? "bg-surface-800 text-white shadow"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    JPG
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  {t.pdfToImages.dpiLabel}
                </label>
                <div className="grid grid-cols-4 gap-1 bg-surface-950 p-1 rounded-xl border border-surface-700">
                  {DPI_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setDpi(opt)}
                      className={`py-2 rounded-lg text-xs font-semibold transition-all ${
                        dpi === opt
                          ? "bg-surface-800 text-white shadow"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className={format === "png" ? "opacity-40 pointer-events-none" : ""}>
                <div className="flex justify-between text-xs font-semibold text-slate-300 mb-2">
                  <span>{t.pdfToImages.qualityLabel}</span>
                  <span className="text-rose-300">{jpegQuality}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={100}
                  step={5}
                  value={jpegQuality}
                  onChange={(e) => setJpegQuality(parseInt(e.target.value, 10))}
                  className="w-full accent-rose-500 mt-1.5"
                />
              </div>
            </div>

            {progress && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>
                    {t.pdfToImages.exportingProgress(progress.current, progress.total)}
                  </span>
                  <span>
                    {Math.round((progress.current / Math.max(progress.total, 1)) * 100)}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-950 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-rose-500 to-rose-400 transition-all duration-150"
                    style={{
                      width: `${(progress.current / Math.max(progress.total, 1)) * 100}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || file.isEncrypted || (scope === "range" && !ranges.trim())}
              onClick={handleExport}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileImage className="w-4 h-4" />
              )}
              {busy ? t.common.processing : t.pdfToImages.exportAction}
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
          outputPath={result.outputDir}
          sizeBytes={result.totalBytes}
          isFolderOnly
          subtitle={t.pdfToImages.exportedCount(result.count, result.format)}
          t={t}
        />
      )}
    </div>
  );
}
