import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import {
  getImageInfo,
  imagesToPdf,
  isImagePath,
  pickImageFiles,
  pickSavePdfPath,
} from "../lib/tauri";
import { ImageFileInfo, OperationResult } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface ImagesToPdfTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

export function ImagesToPdfTab({
  t,
  isDragging,
  registerDropHandler,
}: ImagesToPdfTabProps) {
  const [images, setImages] = useState<ImageFileInfo[]>([]);
  const [pageSize, setPageSize] = useState<"a4" | "fit">("a4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OperationResult | null>(null);

  const addPaths = async (paths: string[]) => {
    setError(null);
    const valid = paths.filter(isImagePath);
    if (valid.length === 0) {
      setError(t.common.onlyImagesAllowed);
      return;
    }
    setResult(null);
    const loaded: ImageFileInfo[] = [];
    for (const p of valid) {
      try {
        const info = await getImageInfo(p);
        loaded.push(info);
      } catch (err) {
        setError(String(err));
      }
    }
    if (loaded.length > 0) {
      setImages((prev) => [...prev, ...loaded]);
    }
  };

  useEffect(() => {
    registerDropHandler((paths) => {
      void addPaths(paths);
    });
  });

  const handleBrowse = async () => {
    const picked = await pickImageFiles();
    if (picked.length > 0) {
      await addPaths(picked);
    }
  };

  const moveItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeItem = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
    setResult(null);
  };

  const handleConvert = async () => {
    if (images.length === 0) return;
    setError(null);
    const outPath = await pickSavePdfPath("StreamPDF_images.pdf");
    if (!outPath) return;

    setBusy(true);
    setResult(null);
    try {
      const res = await imagesToPdf(
        images.map((i) => i.path),
        pageSize,
        outPath
      );
      setResult(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const totalBytes = images.reduce((acc, i) => acc + i.sizeBytes, 0);

  return (
    <div className="space-y-5">
      <DropZone
        title={t.common.dropImages}
        subtitle={t.common.orClickBrowse}
        releaseLabel={t.common.releaseToDrop}
        isDragging={isDragging}
        compact={images.length > 0}
        onClick={handleBrowse}
      />

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          <span className="font-semibold">{t.common.errorPrefix}</span> {error}
        </div>
      )}

      {images.length > 0 && (
        <>
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 overflow-hidden">
            <div className="px-4 py-3 border-b border-surface-700/60 flex items-center justify-between gap-2 bg-surface-850/60">
              <span className="text-xs font-medium text-slate-300">
                {t.images.totalSummary(images.length, formatBytes(totalBytes))}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleBrowse}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-200 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.common.addMore}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImages([]);
                    setResult(null);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.common.clearAll}
                </button>
              </div>
            </div>

            <ul className="divide-y divide-surface-700/50 max-h-60 overflow-y-auto">
              {images.map((img, idx) => (
                <li
                  key={`${img.path}-${idx}`}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface-850/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-surface-800 text-xs font-semibold text-slate-400 flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <ImageIcon className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 truncate" title={img.path}>
                        {img.name}
                      </p>
                      <p className="text-xs text-slate-400">
                        {img.width} × {img.height} px • {formatBytes(img.sizeBytes)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, -1)}
                      title={t.common.moveUp}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === images.length - 1}
                      onClick={() => moveItem(idx, 1)}
                      title={t.common.moveDown}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      title={t.common.remove}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors ml-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Page Size + Convert Action */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-300">
                {t.images.pageSizeLabel}:
              </span>
              <div className="inline-flex bg-surface-950 p-1 rounded-xl border border-surface-700/60 gap-1">
                <button
                  type="button"
                  onClick={() => setPageSize("a4")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    pageSize === "a4"
                      ? "bg-surface-800 text-white shadow"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.images.sizeA4}
                </button>
                <button
                  type="button"
                  onClick={() => setPageSize("fit")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    pageSize === "fit"
                      ? "bg-surface-800 text-white shadow"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.images.sizeFit}
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={busy || images.length === 0}
              onClick={handleConvert}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ImageIcon className="w-4 h-4" />
              )}
              {busy ? t.common.processing : t.images.action}
            </button>
          </div>
        </>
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
