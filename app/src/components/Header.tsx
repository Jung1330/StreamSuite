import React from "react";
import {
  Plus,
  ListPlus,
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
  onOpenBatch: () => void;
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
  onOpenBatch,
  onPauseAll,
  onResumeAll,
  onOpenSettings,
  lang,
  onToggleLang,
}) => {
  const t = useT(lang);

  return (
    <header className="h-[68px] shrink-0 px-6 border-b border-white/[0.06] bg-[#090c14]/75 backdrop-blur-xl flex items-center justify-between gap-4">
      {/* Command-style Search */}
      <div className="relative flex-1 max-w-md">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t("searchPlaceholder")}
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.08] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60 focus:bg-white/[0.06] transition"
        />
      </div>

      {/* Action Controls */}
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenAdd}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 via-cyan-400 to-sky-400 hover:brightness-110 text-slate-950 font-bold text-xs shadow-[0_6px_22px_rgba(56,189,248,0.28)] transition cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.7]" />
          <span>{t("addUrl")}</span>
        </button>

        <button
          onClick={onOpenBatch}
          title={t("batchBtn")}
          className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 hover:text-white text-xs font-semibold transition cursor-pointer"
        >
          <ListPlus className="w-4 h-4 text-violet-400" />
          <span>{t("batchBtn")}</span>
        </button>

        <div className="flex items-center rounded-xl bg-white/[0.04] border border-white/[0.07] p-0.5 ml-1">
          <button
            onClick={onResumeAll}
            title={t("resumeAll")}
            className="p-2 rounded-lg hover:bg-emerald-500/15 text-slate-400 hover:text-emerald-300 transition cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onPauseAll}
            title={t("pauseAll")}
            className="p-2 rounded-lg hover:bg-amber-500/15 text-slate-400 hover:text-amber-300 transition cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={onToggleLang}
          title="TR / EN"
          className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-xs font-semibold text-slate-300 hover:text-white transition cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5 text-sky-400" />
          <span>{lang.toUpperCase()}</span>
        </button>

        <button
          onClick={onOpenSettings}
          title={t("settings")}
          className="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] text-slate-300 hover:text-white transition cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
