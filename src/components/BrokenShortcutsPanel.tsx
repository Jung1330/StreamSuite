import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Link2Off,
  Loader2,
  Trash2,
} from "lucide-react";
import { BrokenShortcutItem, DeleteResult } from "../types";
import { TranslationDict } from "../i18n";

interface BrokenShortcutsPanelProps {
  t: TranslationDict;
}

export const BrokenShortcutsPanel: React.FC<BrokenShortcutsPanelProps> = ({ t }) => {
  const [items, setItems] = useState<BrokenShortcutItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cleanedCount, setCleanedCount] = useState<number | null>(null);

  const handleScan = async () => {
    setErrorMsg(null);
    setCleanedCount(null);
    setScanning(true);
    try {
      const list = await invoke<BrokenShortcutItem[]>("scan_broken_shortcuts");
      setItems(list);
      setSelected(new Set(list.map((i) => i.shortcutPath)));
      setHasScanned(true);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setScanning(false);
    }
  };

  const handleDelete = async () => {
    const paths = Array.from(selected);
    if (paths.length === 0) return;
    setErrorMsg(null);
    setDeleting(true);
    try {
      // Always send broken shortcuts safely to Recycle Bin (`permanent: false`)
      const res = await invoke<DeleteResult>("delete_leftovers", {
        paths,
        permanent: false,
      });
      const removed = new Set(res.deleted);
      setItems((prev) => prev.filter((i) => !removed.has(i.shortcutPath)));
      setSelected((prev) => {
        const next = new Set(prev);
        res.deleted.forEach((p) => next.delete(p));
        return next;
      });
      setCleanedCount(res.deleted.length);
      if (res.failed.length > 0) {
        setErrorMsg(res.failed.map((f) => `${f.path}: ${f.error}`).join(" | "));
      }
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
      <div className="rounded-2xl border border-stream-border bg-stream-surface/80 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-base font-semibold text-white flex items-center gap-2">
            <Link2Off className="w-4 h-4 text-rose-400" />
            <span>{t.shortcutsTitle}</span>
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">{t.shortcutsSubtitle}</p>
        </div>

        <button
          onClick={handleScan}
          disabled={scanning || deleting}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 disabled:opacity-50 text-white shadow-lg shadow-rose-600/20"
        >
          {scanning ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Link2Off className="w-4 h-4" />
          )}
          <span>{t.shortcutsScanBtn}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="break-all">{errorMsg}</span>
        </div>
      )}

      {cleanedCount !== null && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            <strong>{cleanedCount}</strong> {t.cleanedCount} ({t.modeRecycleBin})
          </span>
        </div>
      )}

      {scanning ? (
        <div className="flex flex-col items-center justify-center py-16 space-y-3 rounded-2xl border border-stream-border bg-stream-surface/50">
          <Loader2 className="w-9 h-9 text-rose-400 animate-spin" />
          <div className="text-sm text-slate-200">{t.shortcutsScanning}</div>
        </div>
      ) : !hasScanned ? (
        <div className="flex flex-col items-center justify-center py-16 space-y-2 rounded-2xl border border-dashed border-stream-border bg-stream-surface/30 text-slate-500">
          <Link2Off className="w-9 h-9 opacity-40" />
          <p className="text-xs max-w-md text-center">{t.shortcutsIdleHint}</p>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 space-y-2.5 rounded-2xl border border-stream-border bg-stream-surface/50">
          <CheckCircle2 className="w-10 h-10 text-emerald-400" />
          <p className="text-sm text-slate-200">{t.shortcutsNoneFound}</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stream-border bg-stream-card/80 px-4 py-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-semibold text-white">({items.length})</span>
              <button
                onClick={() => setSelected(new Set(items.map((i) => i.shortcutPath)))}
                className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200"
              >
                {t.selectAll}
              </button>
              <button
                onClick={() => setSelected(new Set())}
                className="px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300"
              >
                {t.deselectAll}
              </button>
            </div>

            <button
              disabled={deleting || selected.size === 0}
              onClick={handleDelete}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white"
            >
              {deleting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
              <span>
                {t.shortcutsDeleteBtn} ({selected.size})
              </span>
            </button>
          </div>

          <div className="space-y-2">
            {items.map((item) => {
              const checked = selected.has(item.shortcutPath);
              return (
                <div
                  key={item.shortcutPath}
                  className={`flex items-start gap-3 rounded-xl border p-3 transition-colors ${
                    checked
                      ? "border-rose-500/50 bg-rose-500/5"
                      : "border-stream-border bg-stream-card/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (next.has(item.shortcutPath)) next.delete(item.shortcutPath);
                        else next.add(item.shortcutPath);
                        return next;
                      })
                    }
                    className="mt-1 w-4 h-4 rounded border-stream-border bg-stream-bg text-rose-500 cursor-pointer"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase bg-rose-500/15 text-rose-300 border border-rose-500/25">
                        {item.location}
                      </span>
                      <span className="text-xs font-semibold text-white">{item.name}</span>
                    </div>
                    <div className="text-xs font-mono text-slate-300 break-all">
                      {item.shortcutPath}
                    </div>
                    <div className="text-[11px] font-mono text-rose-300/80 break-all mt-0.5">
                      {t.shortcutsMissingTarget} {item.targetPath}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      invoke("reveal_in_explorer", { path: item.shortcutPath }).catch((e) =>
                        setErrorMsg(String(e))
                      )
                    }
                    className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{t.inspectInExplorer}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
