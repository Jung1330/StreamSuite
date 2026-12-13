import React from "react";
import { AlertTriangle, File, Folder, Trash2, X } from "lucide-react";
import { Lang, ProtectionLevel } from "../types";
import { formatBytes, translations } from "../i18n";

export interface TrashTarget {
  id?: number;
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  protection: ProtectionLevel;
}

interface TrashConfirmModalProps {
  target: TrashTarget | null;
  lang: Lang;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const TrashConfirmModal: React.FC<TrashConfirmModalProps> = ({
  target,
  lang,
  busy,
  onCancel,
  onConfirm,
}) => {
  if (!target) return null;
  const t = translations[lang];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-[#111724] border border-slate-700/80 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
              <Trash2 className="w-4 h-4 text-rose-400" />
            </div>
            <h3 className="text-sm font-semibold text-slate-100">
              {t.trashConfirmTitle}
            </h3>
          </div>
          <button
            onClick={onCancel}
            disabled={busy}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-300 leading-relaxed">
            {t.trashConfirmDesc}
          </p>

          <div className="rounded-xl bg-[#0b0f17] border border-slate-800 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {target.isDir ? (
                  <Folder className="w-4 h-4 text-sky-400 shrink-0" />
                ) : (
                  <File className="w-4 h-4 text-slate-300 shrink-0" />
                )}
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {target.name}
                </span>
              </div>
              <span className="text-xs font-bold text-rose-300 tabular-nums shrink-0">
                {formatBytes(target.size)}
              </span>
            </div>
            <p className="text-[11px] font-mono text-slate-400 break-all">
              {target.path}
            </p>
          </div>

          {target.protection === "warn" && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{t.trashWarnBanner}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#0c101a] border-t border-slate-800 flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={busy}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {t.cancel}
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{busy ? t.deleting : t.confirmTrash}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
