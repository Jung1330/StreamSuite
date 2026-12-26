import React, { useEffect, useState } from "react";
import {
  X,
  FolderOpen,
  Layers,
  CheckCircle2,
  Info,
  Download,
  Clock,
  ArrowDownToLine,
} from "lucide-react";
import type {
  AddDownloadRequest,
  DownloadPromptPayload,
} from "../types/download";
import { api } from "../lib/tauri";
import { extractHost, formatBytes } from "../lib/format";
import { useT, type Language } from "../i18n";

interface DownloadPromptModalProps {
  prompt: DownloadPromptPayload | null;
  defaultSegments: number;
  lang: Language;
  onClose: () => void;
  onConfirm: (req: AddDownloadRequest) => Promise<void>;
}

export const DownloadPromptModal: React.FC<DownloadPromptModalProps> = ({
  prompt,
  defaultSegments,
  lang,
  onClose,
  onConfirm,
}) => {
  const t = useT(lang);
  const [filename, setFilename] = useState("");
  const [saveDir, setSaveDir] = useState("");
  const [segments, setSegments] = useState(defaultSegments);
  const [selectedFormatIdx, setSelectedFormatIdx] = useState(0);
  const [busy, setBusy] = useState(false);

  const formats = prompt?.formats ?? [];
  const selectedFormat = formats.length > 0 ? formats[selectedFormatIdx] ?? formats[0] : null;

  useEffect(() => {
    if (prompt) {
      setFilename(prompt.filename);
      setSaveDir(prompt.save_dir);
      setSegments(defaultSegments);
      setSelectedFormatIdx(0);
    }
  }, [prompt, defaultSegments]);

  if (!prompt) return null;

  const handleBrowse = async () => {
    const dir = await api.pickDirectory();
    if (dir) setSaveDir(dir);
  };

  const handleSelectFormat = (idx: number) => {
    setSelectedFormatIdx(idx);
    const fmt = formats[idx];
    if (!fmt) return;
    // Update extension (.mp4 vs .mp3) automatically
    setFilename((prev) => {
      const base = prev.replace(/\.(mp4|mp3|webm|mkv|m4a)$/i, "");
      return `${base}.${fmt.ext}`;
    });
  };

  const submit = async (autoStart: boolean) => {
    setBusy(true);
    try {
      await onConfirm({
        url: prompt.url,
        filename: filename.trim() || prompt.filename,
        save_dir: saveDir.trim() || undefined,
        segments,
        cookie: prompt.cookie || undefined,
        referer: prompt.referer || undefined,
        user_agent: prompt.user_agent || undefined,
        auto_start: autoStart,
        format_id: selectedFormat?.format_id ?? prompt.format_id ?? undefined,
        is_audio_only: selectedFormat
          ? selectedFormat.is_audio_only
          : prompt.is_audio_only ?? false,
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const displaySize = selectedFormat
    ? selectedFormat.filesize
    : prompt.total_size;

  const catLabel = t(`cat_${prompt.category}` as Parameters<typeof t>[0]);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-xl bg-black border border-[#2c2c2c] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#0a0a0a] border-b border-[#1f1f1f] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-white text-black flex items-center justify-center">
              <ArrowDownToLine className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                {t("promptTitle")}
              </h2>
              <p className="text-[11px] text-neutral-500">{t("promptSubtitle")}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-500 hover:text-white hover:bg-[#171717] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* File Size & Info Card */}
          <div className="rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-white text-black font-bold">
                  {catLabel}
                </span>
                <span className="text-[11px] text-neutral-400 flex items-center gap-1">
                  {prompt.accept_ranges ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                      {t("rangeSupported")}
                    </>
                  ) : (
                    <>
                      <Info className="w-3.5 h-3.5 text-neutral-400" />
                      {t("rangeNotSupported")}
                    </>
                  )}
                </span>
              </div>
              <p
                className="text-[11px] text-neutral-500 font-mono truncate"
                title={prompt.url}
              >
                {extractHost(prompt.url)} — {prompt.url}
              </p>
            </div>

            <div className="text-right shrink-0 pl-3 border-l border-[#1f1f1f]">
              <p className="text-base font-bold font-mono text-white">
                {displaySize > 0
                  ? formatBytes(displaySize)
                  : t("unknownSize")}
              </p>
            </div>
          </div>

          {formats.length > 0 && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-neutral-300">
                {lang === "en" ? "Video Quality / Format" : "Video Kalitesi / Format"}
              </label>
              <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-1">
                {formats.map((fmt, idx) => {
                  const active = idx === selectedFormatIdx;
                  return (
                    <button
                      key={`${fmt.format_id}-${idx}`}
                      type="button"
                      onClick={() => handleSelectFormat(idx)}
                      className={`px-3 py-2 rounded-md border text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? "bg-white border-white text-black"
                          : "bg-[#0a0a0a] border-[#242424] text-neutral-300 hover:border-[#444444]"
                      }`}
                    >
                      <span className="text-xs font-semibold truncate">
                        {fmt.label}
                      </span>
                      <span className={`text-[10px] font-mono shrink-0 ${active ? "text-black" : "text-neutral-400"}`}>
                        {fmt.filesize > 0 ? formatBytes(fmt.filesize) : fmt.ext.toUpperCase()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Filename */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-neutral-300">
              {t("filenameLabel")}
            </label>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              className="w-full px-3 py-2 rounded-md bg-[#0a0a0a] border border-[#262626] text-xs text-white focus:outline-none focus:border-white"
            />
          </div>

          {/* Save Directory */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-neutral-300">
              {t("promptSaveTo")}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                className="flex-1 px-3 py-2 rounded-md bg-[#0a0a0a] border border-[#262626] text-xs text-neutral-200 font-mono focus:outline-none focus:border-white"
              />
              <button
                type="button"
                onClick={handleBrowse}
                className="px-3 py-2 rounded-md bg-[#161616] hover:bg-white hover:text-black border border-[#2c2c2c] text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer transition"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {t("browse")}
              </button>
            </div>
          </div>

          {/* Segments */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-neutral-300 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-neutral-400" />
                {t("segmentsLabel")}
              </span>
              <span className="font-mono text-white font-bold">
                {segments}
              </span>
            </label>
            <input
              type="range"
              min={1}
              max={16}
              value={segments}
              onChange={(e) => setSegments(Number(e.target.value))}
              className="w-full accent-white"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#1f1f1f]">
            <button
              type="button"
              onClick={() => void submit(false)}
              disabled={busy}
              className="px-3.5 py-2 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-xs font-medium text-neutral-200 flex items-center gap-1.5 transition cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              {t("promptDownloadLater")}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="px-3.5 py-2 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-xs font-medium text-neutral-400 hover:text-white transition cursor-pointer"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => void submit(true)}
                disabled={busy}
                className="px-4 py-2 rounded-md bg-white hover:bg-neutral-200 disabled:opacity-40 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                {t("promptStartNow")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
