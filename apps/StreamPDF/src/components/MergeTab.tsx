import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  FileText,
  Layers,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import {
  getPdfInfo,
  isPdfPath,
  mergePdfs,
  pickPdfFiles,
  pickSavePdfPath,
} from "../lib/tauri";
import { OperationResult, PdfFileInfo } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface MergeTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

export function MergeTab({ t, isDragging, registerDropHandler }: MergeTabProps) {
  const [files, setFiles] = useState<PdfFileInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OperationResult | null>(null);

  const addPaths = async (paths: string[]) => {
    setError(null);
    const pdfPaths = paths.filter(isPdfPath);
    if (pdfPaths.length === 0) {
      setError(t.common.onlyPdfAllowed);
      return;
    }
    setResult(null);
    const loaded: PdfFileInfo[] = [];
    for (const p of pdfPaths) {
      try {
        const info = await getPdfInfo(p);
        loaded.push(info);
      } catch (err) {
        setError(String(err));
      }
    }
    if (loaded.length > 0) {
      setFiles((prev) => [...prev, ...loaded]);
    }
  };

  useEffect(() => {
    registerDropHandler((paths) => {
      void addPaths(paths);
    });
  });

  const handleBrowse = async () => {
    const picked = await pickPdfFiles(true);
    if (picked.length > 0) {
      await addPaths(picked);
    }
  };

  const moveItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= files.length) return;
    setFiles((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeItem = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setResult(null);
  };

  const handleMerge = async () => {
    if (files.length < 2) {
      setError(t.merge.needTwo);
      return;
    }
    setError(null);
    const outPath = await pickSavePdfPath("StreamPDF_merged.pdf");
    if (!outPath) return;

    setBusy(true);
    setResult(null);
    try {
      const res = await mergePdfs(
        files.map((f) => f.path),
        outPath
      );
      setResult(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const totalPages = files.reduce((acc, f) => acc + f.pageCount, 0);
  const totalBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);

  return (
    <div className="space-y-5">
      <DropZone
        title={t.common.dropPdfMulti}
        subtitle={t.common.orClickBrowse}
        releaseLabel={t.common.releaseToDrop}
        isDragging={isDragging}
        compact={files.length > 0}
        onClick={handleBrowse}
      />

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-300">
          <span className="font-semibold">{t.common.errorPrefix}</span> {error}
        </div>
      )}

      {files.length > 0 && (
        <div className="rounded-2xl bg-surface-900 border border-surface-700/70 overflow-hidden">
          <div className="px-4 py-3 border-b border-surface-700/60 flex items-center justify-between gap-2 bg-surface-850/60">
            <span className="text-xs font-medium text-slate-300">
              {t.merge.totalSummary(files.length, totalPages, formatBytes(totalBytes))}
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
                  setFiles([]);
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

          <ul className="divide-y divide-surface-700/50 max-h-72 overflow-y-auto">
            {files.map((file, idx) => (
              <li
                key={`${file.path}-${idx}`}
                className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-surface-850/60 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-surface-800 text-xs font-semibold text-slate-400 flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>
                  <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate" title={file.path}>
                      {file.name}
                    </p>
                    <p className="text-xs text-slate-400">
                      {file.pageCount} {t.common.pages} • {formatBytes(file.sizeBytes)}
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
                    disabled={idx === files.length - 1}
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
      )}

      {files.length > 0 && (
        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-slate-500">
            {files.length < 2 ? t.merge.needTwo : ""}
          </p>
          <button
            type="button"
            disabled={busy || files.length < 2}
            onClick={handleMerge}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Layers className="w-4 h-4" />
            )}
            {busy ? t.common.processing : t.merge.action}
          </button>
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
