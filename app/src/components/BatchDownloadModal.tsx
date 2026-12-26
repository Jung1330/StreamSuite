import React, { useEffect, useMemo, useState } from "react";
import { X, ListPlus, CheckSquare, Square, Download, AlertTriangle, Loader2 } from "lucide-react";
import type {
  AddDownloadRequest,
  BatchAddFailure,
  BatchAddResult,
  BatchLinkItem,
} from "../types/download";
import { useT, type Language } from "../i18n";

interface BatchDownloadModalProps {
  open: boolean;
  initialLinks?: BatchLinkItem[];
  defaultSegments: number;
  lang: Language;
  onClose: () => void;
  onStartBatch: (
    requests: AddDownloadRequest[],
    onProgress?: (done: number, total: number) => void
  ) => Promise<BatchAddResult>;
}

function expandWildcardLine(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
    return [];
  }
  // Support [01-20] or [1-10] numeric ranges
  const match = trimmed.match(/\[(\d+)-(\d+)\]/);
  if (!match) return [trimmed];

  const startStr = match[1];
  const endStr = match[2];
  const start = parseInt(startStr, 10);
  const end = parseInt(endStr, 10);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 500) {
    return [trimmed];
  }
  const padLen = startStr.length;
  const out: string[] = [];
  for (let n = start; n <= end; n++) {
    const num = String(n).padStart(padLen, "0");
    out.push(trimmed.replace(match[0], num));
  }
  return out;
}

function getExt(url: string): string {
  try {
    const clean = url.split("?")[0].split("#")[0];
    const last = clean.split("/").pop() || "";
    const parts = last.split(".");
    if (parts.length < 2) return "other";
    return "." + parts[parts.length - 1].toLowerCase().slice(0, 8);
  } catch {
    return "other";
  }
}

export const BatchDownloadModal: React.FC<BatchDownloadModalProps> = ({
  open,
  initialLinks,
  defaultSegments,
  lang,
  onClose,
  onStartBatch,
}) => {
  const t = useT(lang);
  const [rawText, setRawText] = useState("");
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  const [extFilter, setExtFilter] = useState<string>("all");
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<BatchAddFailure[]>([]);

  const refererMap = useMemo(() => {
    const map = new Map<string, string>();
    (initialLinks ?? []).forEach((l) => {
      if (l.referer) map.set(l.url, l.referer);
    });
    return map;
  }, [initialLinks]);

  useEffect(() => {
    setErrors([]);
    setProgress(null);
    if (open && initialLinks && initialLinks.length > 0) {
      const urls = Array.from(new Set(initialLinks.map((l) => l.url)));
      setRawText(urls.join("\n"));
      setSelectedUrls(new Set(urls));
      setExtFilter("all");
    } else if (open && (!initialLinks || initialLinks.length === 0)) {
      setRawText("");
      setSelectedUrls(new Set());
      setExtFilter("all");
    }
  }, [open, initialLinks]);

  const parsedUrls = useMemo(() => {
    const set = new Set<string>();
    rawText.split(/\r?\n/).forEach((line) => {
      expandWildcardLine(line).forEach((u) => set.add(u));
    });
    return Array.from(set);
  }, [rawText]);

  // Auto-select newly typed/expanded URLs
  useEffect(() => {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      parsedUrls.forEach((u) => {
        if (!prev.has(u)) next.add(u);
      });
      // Remove URLs no longer in parsed list
      Array.from(next).forEach((u) => {
        if (!parsedUrls.includes(u)) next.delete(u);
      });
      return next;
    });
  }, [parsedUrls]);

  const extensions = useMemo(() => {
    const counts = new Map<string, number>();
    parsedUrls.forEach((u) => {
      const e = getExt(u);
      counts.set(e, (counts.get(e) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [parsedUrls]);

  const visibleUrls = useMemo(() => {
    if (extFilter === "all") return parsedUrls;
    return parsedUrls.filter((u) => getExt(u) === extFilter);
  }, [parsedUrls, extFilter]);

  if (!open) return null;

  const toggleUrl = (u: string) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(u)) next.delete(u);
      else next.add(u);
      return next;
    });
  };

  const toggleAllVisible = () => {
    const allSelected = visibleUrls.every((u) => selectedUrls.has(u));
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      visibleUrls.forEach((u) => {
        if (allSelected) next.delete(u);
        else next.add(u);
      });
      return next;
    });
  };

  const chosenCount = visibleUrls.filter((u) => selectedUrls.has(u)).length;

  const handleSubmit = async () => {
    const toDownload = visibleUrls.filter((u) => selectedUrls.has(u));
    if (toDownload.length === 0 || submitting) return;
    setSubmitting(true);
    setErrors([]);
    setProgress({ done: 0, total: toDownload.length });
    try {
      const requests: AddDownloadRequest[] = toDownload.map((url) => ({
        url,
        segments: defaultSegments,
        referer: refererMap.get(url),
        auto_start: true,
      }));
      const result = await onStartBatch(requests, (done, total) =>
        setProgress({ done, total })
      );
      if (result.failed.length > 0) {
        // Keep only the failed links in the box so pressing start again retries them.
        const failedUrls = Array.from(new Set(result.failed.map((f) => f.url)));
        setErrors(result.failed);
        setRawText(failedUrls.join("\n"));
        setSelectedUrls(new Set(failedUrls));
        setExtFilter("all");
      } else {
        onClose();
      }
    } catch (err) {
      setErrors([{ url: "", error: String(err) }]);
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-xl bg-black border border-[#262626] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-4 border-b border-[#1f1f1f] bg-[#0a0a0a] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ListPlus className="w-4 h-4 text-white" />
            <div>
              <h2 className="text-sm font-bold text-white">
                {t("batchTitle")}
              </h2>
              <p className="text-[11px] text-neutral-500">{t("batchSubtitle")}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-500 hover:text-white hover:bg-[#171717] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={t("batchPlaceholder")}
            className="w-full px-3.5 py-2.5 rounded-md bg-[#0a0a0a] border border-[#262626] text-xs text-white font-mono placeholder:text-neutral-600 focus:outline-none focus:border-white resize-y"
          />

          {parsedUrls.length > 0 && (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setExtFilter("all")}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer transition border ${
                      extFilter === "all"
                        ? "bg-white text-black border-white font-bold"
                        : "bg-[#0a0a0a] text-neutral-400 border-[#242424] hover:text-white"
                    }`}
                  >
                    {t("allDownloads")} ({parsedUrls.length})
                  </button>
                  {extensions.map(([ext, count]) => (
                    <button
                      key={ext}
                      type="button"
                      onClick={() => setExtFilter(ext)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer transition border ${
                        extFilter === ext
                          ? "bg-white text-black border-white font-bold"
                          : "bg-[#0a0a0a] text-neutral-400 border-[#242424] hover:text-white"
                      }`}
                    >
                      {ext} ({count})
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={toggleAllVisible}
                  className="text-xs text-white underline underline-offset-4 hover:text-neutral-300 cursor-pointer"
                >
                  {t("toggleSelectAll")}
                </button>
              </div>

              <div className="rounded-md bg-[#0a0a0a] border border-[#1f1f1f] max-h-56 overflow-y-auto divide-y divide-[#171717]">
                {visibleUrls.map((u) => {
                  const checked = selectedUrls.has(u);
                  return (
                    <button
                      key={u}
                      type="button"
                      onClick={() => toggleUrl(u)}
                      className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-[#141414] cursor-pointer"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-white shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-neutral-600 shrink-0" />
                      )}
                      <span className="text-xs font-mono text-neutral-300 truncate flex-1">
                        {u}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {errors.length > 0 && (
            <div className="rounded-md border border-[#3a2020] bg-[#140e0e] p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {t("batchSomeFailed")} ({errors.length})
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {errors.map((e, i) => (
                  <div key={`${i}-${e.url}`} className="text-[11px] font-mono text-neutral-300 break-all">
                    <span className="text-red-300">{e.error}</span>
                    {e.url && <span className="text-neutral-500"> — {e.url}</span>}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-neutral-500">{t("batchRetryHint")}</p>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#1f1f1f] bg-black flex items-center justify-between">
          <span className="text-xs font-mono text-neutral-500">
            {submitting && progress
              ? `${t("batchProcessing")} ${progress.done}/${progress.total}`
              : `${chosenCount} ${t("selectedLinks")}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-xs text-neutral-300 cursor-pointer"
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting || chosenCount === 0}
              className="px-4 py-1.5 rounded-md bg-white hover:bg-neutral-200 disabled:opacity-40 text-black font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {t("startBatchBtn")} ({chosenCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
