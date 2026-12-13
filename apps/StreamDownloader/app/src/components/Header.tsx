import React from "react";
import {
  Plus,
  Search,
  Pause,
  Play,
  Settings,
  Globe,
} from "lucide-react";
import { useT, type Language } from "../i18n";

interface HeaderProps {
  search: string;
  onSearchChange: (val: string) => void;
  onOpenAdd: () => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onOpenSettings: () => void;
  lang: Language;
  onToggleLang: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  search,
  onSearchChange,
  onOpenAdd,
  onPauseAll,
  onResumeAll,
  onOpenSettings,
  lang,
  onToggleLang,
}) => {
  const t = useT(lang);

  return (
    <header className="h-16 shrink-0 px-5 border-b border-white/[0.06] bg-[#0b0e14]/90 backdrop-blur flex items-center justify-between gap-4">
      {/* Search */}
      <div className="relative flex-1 max-w-md">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t("searchPlaceholder")}
          className="w-full pl-10 pr-4 py-2 rounded-xl bg-white/[0.04] border border-white/[0.07] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60 focus:bg-white/[0.06] transition"
        />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenAdd}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm shadow-lg shadow-sky-500/20 transition cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>{t("addUrl")}</span>
        </button>

        <div className="h-5 w-px bg-white/[0.08] mx-1" />

        <button
          onClick={onResumeAll}
          title={t("resumeAll")}
          className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-slate-300 hover:text-emerald-400 transition cursor-pointer"
        >
          <Play className="w-4 h-4" />
        </button>

        <button
          onClick={onPauseAll}
          title={t("pauseAll")}
          className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-slate-300 hover:text-amber-400 transition cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>

        <button
          onClick={onToggleLang}
          title="TR / EN"
          className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5 text-sky-400" />
          <span>{lang.toUpperCase()}</span>
        </button>

        <button
          onClick={onOpenSettings}
          title={t("settings")}
          className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.06] text-slate-300 hover:text-white transition cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
