import React, { useState, useEffect } from "react";
import {
  X,
  FolderOpen,
  Sliders,
  Power,
  Network,
  Check,
  Monitor,
  EyeOff,
} from "lucide-react";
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

type SettingsTab = "general" | "startup" | "network";

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (val: boolean) => void;
}> = ({ checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer focus:outline-none border ${
      checked
        ? "bg-white border-white"
        : "bg-[#141414] border-[#2e2e2e]"
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform duration-150 ${
        checked ? "translate-x-5 bg-black" : "translate-x-1 bg-neutral-400"
      }`}
    />
  </button>
);

const SettingRow: React.FC<{
  title: string;
  description?: string;
  control: React.ReactNode;
}> = ({ title, description, control }) => (
  <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] hover:border-[#303030] transition-colors">
    <div className="min-w-0">
      <p className="text-[13px] font-medium text-white">{title}</p>
      {description && (
        <p className="text-[11px] text-neutral-500 mt-0.5 leading-relaxed">
          {description}
        </p>
      )}
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  lang,
  onClose,
  onSave,
}) => {
  const t = useT(lang);
  const [tab, setTab] = useState<SettingsTab>("general");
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
    if (dir) setForm((prev) => ({ ...prev, download_dir: dir }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const bps = Math.max(0, Math.round((Number(limitKb) || 0) * 1024));
      await onSave({ ...form, global_speed_limit_bps: bps });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const navItems: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: "general", label: t("tabGeneral"), icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: "startup", label: t("tabStartup"), icon: <Power className="w-3.5 h-3.5" /> },
    { id: "network", label: t("tabNetwork"), icon: <Network className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl h-[550px] max-h-[88vh] rounded-xl bg-black border border-[#262626] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1f1f1f] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold tracking-tight text-white">
            {t("settingsTitle")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-500 hover:text-white hover:bg-[#171717] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Rail */}
          <aside className="w-48 shrink-0 bg-[#050505] border-r border-[#1f1f1f] p-3 flex flex-col gap-1">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium transition cursor-pointer ${
                    active
                      ? "bg-white text-black font-bold"
                      : "text-neutral-400 hover:text-white hover:bg-[#141414]"
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </aside>

          {/* Right Pane */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            <div className="flex-1 overflow-y-auto p-6 space-y-3.5">
              {tab === "general" && (
                <>
                  <div className="p-4 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] space-y-2">
                    <label className="text-xs font-medium text-neutral-200">
                      {t("downloadDirLabel")}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={form.download_dir}
                        onChange={(e) =>
                          setForm({ ...form, download_dir: e.target.value })
                        }
                        className="flex-1 px-3 py-2 rounded-md bg-black border border-[#262626] text-xs text-white font-mono focus:outline-none focus:border-white"
                      />
                      <button
                        type="button"
                        onClick={handleBrowse}
                        className="px-3 py-2 rounded-md bg-[#161616] hover:bg-white hover:text-black border border-[#2c2c2c] text-xs font-medium text-white flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        {t("browse")}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f]">
                    <p className="text-[13px] font-medium text-white">
                      {t("languageLabel")}
                    </p>
                    <div className="inline-flex p-0.5 rounded-md bg-black border border-[#242424]">
                      {(["tr", "en"] as const).map((code) => {
                        const active = form.language === code;
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setForm({ ...form, language: code })}
                            className={`px-3 py-1 rounded text-xs font-semibold transition cursor-pointer ${
                              active
                                ? "bg-white text-black"
                                : "text-neutral-500 hover:text-white"
                            }`}
                          >
                            {code === "tr" ? "Türkçe" : "English"}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <SettingRow
                    title={t("autoCategorizeLabel")}
                    description={t("autoCategorizeDesc")}
                    control={
                      <ToggleSwitch
                        checked={form.auto_categorize}
                        onChange={(v) => setForm({ ...form, auto_categorize: v })}
                      />
                    }
                  />

                  <SettingRow
                    title={t("playSoundLabel")}
                    control={
                      <ToggleSwitch
                        checked={form.play_sound_on_complete}
                        onChange={(v) =>
                          setForm({ ...form, play_sound_on_complete: v })
                        }
                      />
                    }
                  />
                </>
              )}

              {tab === "startup" && (
                <>
                  <div className="rounded-lg bg-[#0a0a0a] border border-[#2c2c2c] p-4 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-[13px] font-semibold text-white">
                          {t("startupCardTitle")}
                        </h3>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          {t("startWithWindowsDesc")}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                          form.start_with_windows
                            ? "bg-white text-black border-white font-bold"
                            : "bg-black text-neutral-500 border-[#262626]"
                        }`}
                      >
                        {form.start_with_windows
                          ? t("startupStatusActive")
                          : t("startupStatusInactive")}
                      </span>
                    </div>

                    <div className="h-px bg-[#1f1f1f]" />

                    <div className="flex items-center justify-between gap-4">
                      <span className="text-xs font-medium text-neutral-200">
                        {t("startWithWindowsLabel")}
                      </span>
                      <ToggleSwitch
                        checked={form.start_with_windows}
                        onChange={(v) =>
                          setForm({ ...form, start_with_windows: v })
                        }
                      />
                    </div>

                    <div
                      className={`flex items-center justify-between gap-4 transition-opacity ${
                        form.start_with_windows
                          ? "opacity-100"
                          : "opacity-40 pointer-events-none"
                      }`}
                    >
                      <span className="text-xs font-medium text-neutral-300">
                        {t("startupModeLabel")}
                      </span>
                      <div className="inline-flex p-0.5 rounded-md bg-black border border-[#242424]">
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, start_minimized: true })}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                            form.start_minimized
                              ? "bg-white text-black"
                              : "text-neutral-500 hover:text-white"
                          }`}
                        >
                          <EyeOff className="w-3 h-3" />
                          {t("startupModeTray")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, start_minimized: false })}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                            !form.start_minimized
                              ? "bg-white text-black"
                              : "text-neutral-500 hover:text-white"
                          }`}
                        >
                          <Monitor className="w-3 h-3" />
                          {t("startupModeWindow")}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-neutral-200">
                          {t("autoResumeStartupLabel")}
                        </p>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          {t("autoResumeStartupDesc")}
                        </p>
                      </div>
                      <ToggleSwitch
                        checked={form.auto_resume_on_startup}
                        onChange={(v) =>
                          setForm({ ...form, auto_resume_on_startup: v })
                        }
                      />
                    </div>
                  </div>

                  <p className="text-[10px] font-mono uppercase tracking-widest text-neutral-600 px-1 pt-1">
                    {t("behaviorSection")}
                  </p>

                  <SettingRow
                    title={t("minimizeToTrayLabel")}
                    description={t("minimizeToTrayDesc")}
                    control={
                      <ToggleSwitch
                        checked={form.minimize_to_tray}
                        onChange={(v) => setForm({ ...form, minimize_to_tray: v })}
                      />
                    }
                  />

                  <SettingRow
                    title={t("confirmBrowserLabel")}
                    description={t("confirmBrowserDesc")}
                    control={
                      <ToggleSwitch
                        checked={form.confirm_browser_downloads}
                        onChange={(v) =>
                          setForm({ ...form, confirm_browser_downloads: v })
                        }
                      />
                    }
                  />

                  <SettingRow
                    title={t("clipboardMonitorLabel")}
                    description={t("clipboardMonitorDesc")}
                    control={
                      <ToggleSwitch
                        checked={form.clipboard_monitor}
                        onChange={(v) => setForm({ ...form, clipboard_monitor: v })}
                      />
                    }
                  />
                </>
              )}

              {tab === "network" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-4 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-neutral-200">
                          {t("defaultSegmentsLabel")}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white text-black font-mono text-xs font-bold">
                          {form.default_segments}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={16}
                        value={form.default_segments}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            default_segments: Number(e.target.value),
                          })
                        }
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>

                    <div className="p-4 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-neutral-200">
                          {t("maxConcurrentLabel")}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white text-black font-mono text-xs font-bold">
                          {form.max_concurrent_downloads}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={16}
                        value={form.max_concurrent_downloads}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            max_concurrent_downloads: Number(e.target.value),
                          })
                        }
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>

                    <div className="p-4 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-neutral-200">
                          {t("maxRetriesLabel")}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white text-black font-mono text-xs font-bold">
                          {form.max_retries}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        value={form.max_retries}
                        onChange={(e) =>
                          setForm({ ...form, max_retries: Number(e.target.value) })
                        }
                        className="w-full accent-white cursor-pointer"
                      />
                    </div>

                    <div className="p-4 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] space-y-2">
                      <label className="text-xs font-medium text-neutral-200 block">
                        {t("globalSpeedLimitLabel")}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={256}
                        value={limitKb}
                        onChange={(e) => setLimitKb(e.target.value)}
                        className="w-full px-3 py-1.5 rounded bg-black border border-[#262626] text-xs text-white font-mono focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f] space-y-2">
                    <label className="text-xs font-medium text-neutral-200">
                      {t("proxyUrlLabel")}
                    </label>
                    <input
                      type="text"
                      value={form.proxy_url}
                      onChange={(e) => setForm({ ...form, proxy_url: e.target.value })}
                      placeholder={t("proxyPlaceholder")}
                      className="w-full px-3 py-2 rounded-md bg-black border border-[#262626] text-xs text-white font-mono placeholder:text-neutral-600 focus:outline-none focus:border-white"
                    />
                  </div>

                  <div className="flex items-center justify-between px-4 py-3 rounded-lg bg-[#0a0a0a] border border-[#1f1f1f]">
                    <span className="text-xs font-medium text-neutral-400">
                      {t("apiInfoLabel")}
                    </span>
                    <code className="text-xs font-mono text-white">
                      http://127.0.0.1:{form.api_port}
                    </code>
                  </div>
                </>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-[#1f1f1f] bg-black flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-1.5 rounded-md bg-[#0a0a0a] hover:bg-[#171717] border border-[#262626] text-xs font-medium text-neutral-300 transition cursor-pointer"
              >
                {t("cancel")}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded-md bg-white hover:bg-neutral-200 disabled:opacity-50 text-black font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                {t("save")}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
