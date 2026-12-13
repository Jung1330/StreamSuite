import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  FileText,
  GripVertical,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Trash2,
  Undo2,
} from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import { destroyPdfDocument, loadPdfDocument, renderPageThumbnail } from "../lib/pdfRenderer";
import {
  getPdfInfo,
  getPdfPagesDetail,
  isPdfPath,
  organizePdf,
  pickPdfFiles,
  pickSavePdfPath,
  readFileBytes,
  stripExtension,
} from "../lib/tauri";
import { OperationResult, PageDetail, PdfFileInfo } from "../types";
import { DropZone } from "./DropZone";
import { ResultBanner } from "./ResultBanner";

interface OrganizeTabProps {
  t: Translations;
  isDragging: boolean;
  registerDropHandler: (handler: (paths: string[]) => void) => void;
}

interface EditablePage extends PageDetail {
  addedRotation: number;
  deleted: boolean;
  thumbnail?: string;
}

export function OrganizeTab({
  t,
  isDragging,
  registerDropHandler,
}: OrganizeTabProps) {
  const [file, setFile] = useState<PdfFileInfo | null>(null);
  const [pages, setPages] = useState<EditablePage[]>([]);
  const [initialPages, setInitialPages] = useState<EditablePage[]>([]);
  const [loadingThumbs, setLoadingThumbs] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OperationResult | null>(null);

  const renderSessionRef = useRef(0);

  const loadFile = async (paths: string[]) => {
    setError(null);
    const first = paths.find(isPdfPath);
    if (!first) {
      setError(t.common.onlyPdfAllowed);
      return;
    }
    try {
      const [info, details] = await Promise.all([
        getPdfInfo(first),
        getPdfPagesDetail(first),
      ]);
      const basePages: EditablePage[] = details.map((d) => ({
        ...d,
        addedRotation: 0,
        deleted: false,
      }));
      setFile(info);
      setPages(basePages);
      setInitialPages(basePages);
      setResult(null);

      // Render real page thumbnails asynchronously via offline pdf.js
      if (!info.isEncrypted && basePages.length > 0) {
        const sessionId = ++renderSessionRef.current;
        setLoadingThumbs(true);
        try {
          const bytes = await readFileBytes(first);
          const pdfDoc = await loadPdfDocument(bytes);
          try {
            for (const p of basePages) {
              if (renderSessionRef.current !== sessionId) break;
              try {
                const thumb = await renderPageThumbnail(pdfDoc, p.pageNumber, 200);
                if (renderSessionRef.current !== sessionId) break;
                setPages((prev) =>
                  prev.map((item) =>
                    item.pageNumber === p.pageNumber
                      ? { ...item, thumbnail: thumb }
                      : item
                  )
                );
                setInitialPages((prev) =>
                  prev.map((item) =>
                    item.pageNumber === p.pageNumber
                      ? { ...item, thumbnail: thumb }
                      : item
                  )
                );
              } catch {
                // Keep fallback silhouette for any unreadable page
              }
            }
          } finally {
            await destroyPdfDocument(pdfDoc);
          }
        } catch {
          // Graceful fallback to page silhouettes
        } finally {
          if (renderSessionRef.current === sessionId) {
            setLoadingThumbs(false);
          }
        }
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

  useEffect(() => {
    return () => {
      renderSessionRef.current += 1;
    };
  }, []);

  const handleBrowse = async () => {
    const picked = await pickPdfFiles(false);
    if (picked.length > 0) {
      await loadFile(picked);
    }
  };

  const rotatePage = (pageNumber: number) => {
    setPages((prev) =>
      prev.map((p) =>
        p.pageNumber === pageNumber
          ? { ...p, addedRotation: (p.addedRotation + 90) % 360 }
          : p
      )
    );
    setResult(null);
  };

  const toggleDelete = (pageNumber: number) => {
    setPages((prev) =>
      prev.map((p) =>
        p.pageNumber === pageNumber ? { ...p, deleted: !p.deleted } : p
      )
    );
    setResult(null);
  };

  const movePage = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= pages.length ||
      toIndex >= pages.length
    ) {
      return;
    }
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
    setResult(null);
  };

  const rotateAll = () => {
    setPages((prev) =>
      prev.map((p) =>
        p.deleted ? p : { ...p, addedRotation: (p.addedRotation + 90) % 360 }
      )
    );
    setResult(null);
  };

  const resetAll = () => {
    setPages(initialPages.map((p) => ({ ...p, addedRotation: 0, deleted: false })));
    setResult(null);
  };

  const keptCount = pages.filter((p) => !p.deleted).length;
  const rotatedCount = pages.filter((p) => !p.deleted && p.addedRotation !== 0).length;

  const handleSave = async () => {
    if (!file) return;
    if (keptCount === 0) {
      setError(t.organize.atLeastOne);
      return;
    }
    setError(null);
    const defaultName = `${stripExtension(file.name)}_edited.pdf`;
    const outPath = await pickSavePdfPath(defaultName);
    if (!outPath) return;

    setBusy(true);
    setResult(null);
    try {
      const res = await organizePdf(
        file.path,
        pages.map((p) => ({
          pageNumber: p.pageNumber,
          rotation: p.addedRotation,
          deleted: p.deleted,
        })),
        outPath
      );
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
          {/* File Header + Bulk Actions */}
          <div className="rounded-2xl bg-surface-900 border border-surface-700/70 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white truncate" title={file.path}>
                  {file.name}
                </p>
                <p className="text-xs text-slate-400">
                  {t.organize.summary(keptCount, pages.length, rotatedCount)} •{" "}
                  {formatBytes(file.sizeBytes)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={rotateAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-200 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                {t.organize.rotateAll}
              </button>
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-300 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t.organize.resetAll}
              </button>
              <button
                type="button"
                onClick={handleBrowse}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-surface-800 hover:bg-surface-700 text-slate-300 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t.common.changeFile}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400 px-1">
            <span>{t.organize.dragHint}</span>
            {loadingThumbs && (
              <span className="inline-flex items-center gap-1.5 text-rose-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t.organize.loadingPreviews}
              </span>
            )}
          </div>

          {/* Draggable Thumbnail Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 max-h-[390px] overflow-y-auto pr-1">
            {pages.map((p, idx) => {
              const isDropTarget = dragOverIndex === idx && dragIndex !== null && dragIndex !== idx;
              return (
                <div
                  key={p.pageNumber}
                  draggable
                  onDragStart={(e) => {
                    setDragIndex(idx);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(idx));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverIndex !== idx) setDragOverIndex(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === idx) setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null && dragIndex !== idx) {
                      movePage(dragIndex, idx);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`rounded-2xl border p-3 flex flex-col items-center justify-between gap-2.5 transition-all cursor-grab active:cursor-grabbing ${
                    isDropTarget
                      ? "border-rose-400 bg-rose-500/10 ring-2 ring-rose-500/40 scale-[1.02]"
                      : p.deleted
                      ? "bg-surface-950/60 border-rose-500/30 opacity-55"
                      : "bg-surface-900 border-surface-700/70 hover:border-surface-600"
                  }`}
                >
                  {/* Card Top Header */}
                  <div className="w-full flex items-center justify-between text-[11px] gap-1">
                    <div className="flex items-center gap-1 text-slate-300 font-semibold min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="truncate">{t.organize.pageLabel(p.pageNumber)}</span>
                    </div>
                    {p.deleted ? (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-semibold shrink-0">
                        {t.organize.deletedBadge}
                      </span>
                    ) : p.addedRotation !== 0 ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold shrink-0">
                        +{p.addedRotation}°
                      </span>
                    ) : (
                      <span className="text-[10px] text-slate-500 font-medium">#{idx + 1}</span>
                    )}
                  </div>

                  {/* Real Page Thumbnail Preview */}
                  <div className="w-full h-36 rounded-xl bg-surface-950/80 border border-surface-800 flex items-center justify-center overflow-hidden p-2">
                    {p.thumbnail ? (
                      <img
                        src={p.thumbnail}
                        alt={t.organize.pageLabel(p.pageNumber)}
                        draggable={false}
                        style={{ transform: `rotate(${p.addedRotation}deg)` }}
                        className="max-h-32 max-w-full object-contain rounded shadow transition-transform duration-200 select-none"
                      />
                    ) : (
                      <div
                        style={{ transform: `rotate(${p.addedRotation}deg)` }}
                        className="w-16 h-20 rounded-md border border-slate-600/70 bg-surface-800 flex flex-col justify-center gap-1.5 p-2 transition-transform duration-200"
                      >
                        <div className="h-1 w-3/4 rounded bg-slate-500/50" />
                        <div className="h-1 w-full rounded bg-slate-500/40" />
                        <div className="h-1 w-2/3 rounded bg-slate-500/40" />
                      </div>
                    )}
                  </div>

                  {/* Quick Move + Rotate + Delete Controls */}
                  <div className="w-full space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePage(idx, idx - 1)}
                        className="inline-flex items-center justify-center py-1 rounded-lg text-[11px] bg-surface-800 hover:bg-surface-700 text-slate-300 disabled:opacity-25 transition-colors"
                        title="←"
                      >
                        <ArrowLeft className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pages.length - 1}
                        onClick={() => movePage(idx, idx + 1)}
                        className="inline-flex items-center justify-center py-1 rounded-lg text-[11px] bg-surface-800 hover:bg-surface-700 text-slate-300 disabled:opacity-25 transition-colors"
                        title="→"
                      >
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={p.deleted}
                        onClick={() => rotatePage(p.pageNumber)}
                        className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold bg-surface-800 hover:bg-surface-700 text-slate-200 disabled:opacity-30 transition-colors"
                      >
                        <RotateCw className="w-3 h-3" />
                        {t.organize.rotate90}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleDelete(p.pageNumber)}
                        className={`inline-flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                          p.deleted
                            ? "bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300"
                            : "bg-surface-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300"
                        }`}
                      >
                        {p.deleted ? (
                          <>
                            <Undo2 className="w-3 h-3" />
                            {t.organize.restore}
                          </>
                        ) : (
                          <>
                            <Trash2 className="w-3 h-3" />
                            {t.organize.delete}
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy || keptCount === 0}
              onClick={handleSave}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 disabled:pointer-events-none text-white shadow-lg shadow-rose-500/20 transition-all"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {busy ? t.common.processing : t.organize.action}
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
