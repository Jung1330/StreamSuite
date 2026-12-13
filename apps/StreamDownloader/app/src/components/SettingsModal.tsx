import React, { useState, useEffect } from "react";
import { X, FolderOpen } from "lucide-react";
import type { AppSettings } from "../types/download";
import { api } from "../lib/tauri";
import { useT, type Language } from "../i18n";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  lang: Language;
  onClose: () => void;
  onSave: (settings: AppSettings) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  lang,
  onClose,
  onSave,
}) => {
  const t = useT(lang);
  const [form, setForm] = useState<AppSettings>(settings);
  const [limitKb, setLimitKb] = useState(
    String(Math.round(settings.global_speed_limit_bps / 1024))
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(settings);
    setLimitKb(String(Math.round(settings.global_speed_limit_bps / 1024)));
  }, [settings, open]);

  if (!open) return null;

  const handleBrowse = async () => {
    const dir = await api.pickDirectory();
    if (dir) {
      setForm((prev) => ({ ...prev, download_dir: dir }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const bps = Math.max(0, Math.round((Number(limitKb) || 0) * 1024));
      await onSave({
        ...form,
        global_speed_limit_bps: bps,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#111520] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">
            {t("settingsTitle")}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Download Directory */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">
              {t("downloadDirLabel")}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={form.download_dir}
                onChange={(e) =>
                  setForm({ ...form, download_dir: e.target.value })
                }
                className="flex-1 px-3 py-2 rounded-xl bg-[#090b10] border border-white/10 text-xs text-slate-200 font-mono focus:outline-none focus:border-sky-500"
              />
              <button
                type="button"
                onClick={handleBrowse}
                className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {t("browse")}
              </button>
            </div>
          </div>

          {/* Segments & Global Speed Limit */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300 flex justify-between">
                <span>{t("defaultSegmentsLabel")}</span>
                <span className="font-mono text-sky-400 font-semibold">
                  {form.default_segments}
                </span>
              </label>
              <input
                type="range"
                min={1}
                max={16}
                value={form.default_segments}
                onChange={(e) =>
                  setForm({ ...form, default_segments: Number(e.target.value) })
                }
                className="w-full accent-sky-500 mt-1"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                {t("globalSpeedLimitLabel")}
              </label>
              <input
                type="number"
                min={0}
                step={256}
                value={limitKb}
                onChange={(e) => setLimitKb(e.target.value)}
                className="w-full px-3 py-1.5 rounded-xl bg-[#090b10] border border-white/10 text-sm text-white font-mono focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5">
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#0b0e14] border border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-xs font-medium text-slate-200">
                  {t("autoCategorizeLabel")}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t("autoCategorizeDesc")}
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.auto_categorize}
                onChange={(e) =>
                  setForm({ ...form, auto_categorize: e.target.checked })
                }
                className="mt-1 accent-sky-500 w-4 h-4"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#0b0e14] border border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-xs font-medium text-slate-200">
                  {t("minimizeToTrayLabel")}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t("minimizeToTrayDesc")}
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.minimize_to_tray}
                onChange={(e) =>
                  setForm({ ...form, minimize_to_tray: e.target.checked })
                }
                className="mt-1 accent-sky-500 w-4 h-4"
              />
            </label>

            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#0b0e14] border border-white/[0.06] cursor-pointer">
              <div>
                <p className="text-xs font-medium text-slate-200">
                  {t("confirmBrowserLabel")}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t("confirmBrowserDesc")}
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.confirm_browser_downloads}
                onChange={(e) =>
                  setForm({
                    ...form,
                    confirm_browser_downloads: e.target.checked,
                  })
                }
                className="mt-1 accent-sky-500 w-4 h-4"
              />
            </label>
          </div>

          {/* Language & Local API info */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                {t("languageLabel")}
              </label>
              <select
                value={form.language}
                onChange={(e) =>
                  setForm({
                    ...form,
                    language: e.target.value as "tr" | "en",
                  })
                }
                className="w-full px-3 py-2 rounded-xl bg-[#090b10] border border-white/10 text-xs text-white focus:outline-none focus:border-sky-500"
              >
                <option value="tr">Türkçe (TR)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                {t("apiInfoLabel")}
              </label>
              <div className="px-3 py-2 rounded-xl bg-[#090b10] border border-white/[0.06] text-xs font-mono text-emerald-400">
                http://127.0.0.1:{form.api_port}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-sm text-slate-300 cursor-pointer"
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm shadow-lg shadow-sky-500/20 cursor-pointer"
            >
              {t("save")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
