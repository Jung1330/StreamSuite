import React, { useState } from "react";
import { X, Search, ChevronDown, ChevronUp, Layers, CheckCircle2, Info } from "lucide-react";
import type { AddDownloadRequest, ProbeResult } from "../types/download";
import { api } from "../lib/tauri";
import { formatBytes } from "../lib/format";
import { useT, type Language } from "../i18n";

interface AddDownloadModalProps {
  open: boolean;
  defaultSegments: number;
  lang: Language;
  onClose: () => void;
  onAdd: (req: AddDownloadRequest) => Promise<void>;
}

export const AddDownloadModal: React.FC<AddDownloadModalProps> = ({
  open,
  defaultSegments,
  lang,
  onClose,
  onAdd,
}) => {
  const t = useT(lang);
  const [url, setUrl] = useState("");
  const [filename, setFilename] = useState("");
  const [segments, setSegments] = useState(defaultSegments);
  const [speedLimitKb, setSpeedLimitKb] = useState("0");
  const [showHeaders, setShowHeaders] = useState(false);
  const [cookie, setCookie] = useState("");
  const [referer, setReferer] = useState("");
  const [userAgent, setUserAgent] = useState("");
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<ProbeResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleProbe = async () => {
    if (!url.trim()) return;
    setProbing(true);
    setError(null);
    try {
      const res = await api.probeUrl(url.trim(), {
        cookie: cookie.trim() || undefined,
        referer: referer.trim() || undefined,
        user_agent: userAgent.trim() || undefined,
      });
      setProbe(res);
      if (!filename.trim()) {
        setFilename(res.filename);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setProbing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const limitBps = Math.max(0, Math.round((Number(speedLimitKb) || 0) * 1024));
      await onAdd({
        url: url.trim(),
        filename: filename.trim() || undefined,
        segments,
        speed_limit_bps: limitBps,
        cookie: cookie.trim() || undefined,
        referer: referer.trim() || undefined,
        user_agent: userAgent.trim() || undefined,
        auto_start: true,
      });
      setUrl("");
      setFilename("");
      setProbe(null);
      setCookie("");
      setReferer("");
      setUserAgent("");
      setSpeedLimitKb("0");
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#111520] border border-white/10 shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">
            {t("addModalTitle")}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* URL + Probe */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">
              {t("urlLabel")}
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                required
                autoFocus
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t("urlPlaceholder")}
                className="flex-1 px-3.5 py-2 rounded-xl bg-[#090b10] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={handleProbe}
                disabled={probing || !url.trim()}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] disabled:opacity-40 text-xs font-medium text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                {probing ? t("probing") : t("probeBtn")}
              </button>
            </div>
          </div>

          {/* Probe Result Badge */}
          {probe && (
            <div className="rounded-xl bg-sky-500/10 border border-sky-500/20 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {probe.accept_ranges ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Info className="w-4 h-4 text-amber-400 shrink-0" />
                )}
                <span className="text-slate-200 truncate">
                  {probe.accept_ranges
                    ? t("rangeSupported")
                    : t("rangeNotSupported")}
                </span>
              </div>
              <span className="font-mono text-sky-300 shrink-0">
                {probe.total_size > 0
                  ? formatBytes(probe.total_size)
                  : t("unknownSize")}
              </span>
            </div>
          )}

          {/* Filename */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">
              {t("filenameLabel")}
            </label>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder={t("filenamePlaceholder")}
              className="w-full px-3.5 py-2 rounded-xl bg-[#090b10] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* Segments & Speed Limit */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  {t("segmentsLabel")}
                </span>
                <span className="font-mono text-sky-400 font-semibold">
                  {segments}
                </span>
              </label>
              <input
                type="range"
                min={1}
                max={16}
                value={segments}
                onChange={(e) => setSegments(Number(e.target.value))}
                className="w-full accent-sky-500 mt-1"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                {t("speedLimitLabel")}
              </label>
              <input
                type="number"
                min={0}
                step={128}
                value={speedLimitKb}
                onChange={(e) => setSpeedLimitKb(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl bg-[#090b10] border border-white/10 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Collapsible Custom Headers */}
          <div className="rounded-xl border border-white/[0.06] bg-[#0b0e14]">
            <button
              type="button"
              onClick={() => setShowHeaders((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              <span>{t("advancedHeaders")}</span>
              {showHeaders ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            {showHeaders && (
              <div className="px-3.5 pb-3.5 space-y-2.5 border-t border-white/[0.06] pt-3">
                <input
                  type="text"
                  value={referer}
                  onChange={(e) => setReferer(e.target.value)}
                  placeholder={t("refererLabel")}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#090b10] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
                <input
                  type="text"
                  value={cookie}
                  onChange={(e) => setCookie(e.target.value)}
                  placeholder={t("cookieLabel")}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#090b10] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
                <input
                  type="text"
                  value={userAgent}
                  onChange={(e) => setUserAgent(e.target.value)}
                  placeholder={t("userAgentLabel")}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#090b10] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-sm text-slate-300 transition cursor-pointer"
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting || !url.trim()}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-semibold text-sm shadow-lg shadow-sky-500/20 transition cursor-pointer"
            >
              {t("startDownload")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
