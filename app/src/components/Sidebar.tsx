import React from "react";
import {
  Download,
  CheckCircle2,
  PauseCircle,
  AlertCircle,
  Layers,
  AppWindow,
  Film,
  Archive,
  FileText,
  Music,
  Folder,
  Radio,
} from "lucide-react";
import type { Category, DownloadItem, FilterView } from "../types/download";
import { useT, type Language } from "../i18n";

interface SidebarProps {
  activeView: FilterView;
  onSelectView: (view: FilterView) => void;
  downloads: DownloadItem[];
  lang: Language;
  apiPort: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  downloads,
  lang,
  apiPort,
}) => {
  const t = useT(lang);

  const countByStatus = {
    all: downloads.length,
    downloading: downloads.filter(
      (d) => d.status === "downloading" || d.status === "queued"
    ).length,
    completed: downloads.filter((d) => d.status === "completed").length,
    paused: downloads.filter((d) => d.status === "paused").length,
    failed: downloads.filter((d) => d.status === "failed").length,
  };

  const countByCategory = (cat: Category) =>
    downloads.filter((d) => d.category === cat).length;

  const views: {
    id: FilterView;
    label: string;
    icon: React.ReactNode;
    count: number;
    accent?: string;
  }[] = [
    {
      id: "all",
      label: t("allDownloads"),
      icon: <Layers className="w-4 h-4" />,
      count: countByStatus.all,
    },
    {
      id: "downloading",
      label: t("downloading"),
      icon: <Download className="w-4 h-4" />,
      count: countByStatus.downloading,
      accent: "text-sky-400",
    },
    {
      id: "completed",
      label: t("completed"),
      icon: <CheckCircle2 className="w-4 h-4" />,
      count: countByStatus.completed,
      accent: "text-emerald-400",
    },
    {
      id: "paused",
      label: t("paused"),
      icon: <PauseCircle className="w-4 h-4" />,
      count: countByStatus.paused,
      accent: "text-amber-400",
    },
    {
      id: "failed",
      label: t("failed"),
      icon: <AlertCircle className="w-4 h-4" />,
      count: countByStatus.failed,
      accent: "text-rose-400",
    },
  ];

  const categories: {
    id: Category;
    label: string;
    icon: React.ReactNode;
    dot: string;
  }[] = [
    { id: "programs", label: t("cat_programs"), icon: <AppWindow className="w-4 h-4" />, dot: "bg-violet-400" },
    { id: "videos", label: t("cat_videos"), icon: <Film className="w-4 h-4" />, dot: "bg-sky-400" },
    { id: "archives", label: t("cat_archives"), icon: <Archive className="w-4 h-4" />, dot: "bg-amber-400" },
    { id: "documents", label: t("cat_documents"), icon: <FileText className="w-4 h-4" />, dot: "bg-emerald-400" },
    { id: "music", label: t("cat_music"), icon: <Music className="w-4 h-4" />, dot: "bg-pink-400" },
    { id: "other", label: t("cat_other"), icon: <Folder className="w-4 h-4" />, dot: "bg-slate-400" },
  ];

  return (
    <aside className="w-64 shrink-0 bg-[#0a0d15]/90 backdrop-blur-xl border-r border-white/[0.07] flex flex-col justify-between h-full">
      <div className="p-4 space-y-6 overflow-y-auto">
        {/* Brand Header */}
        <div className="flex items-center justify-between px-1.5 pt-0.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#171d33] to-[#0a0e1a] border border-white/15 flex items-center justify-center shadow-[0_6px_24px_rgba(56,189,248,0.22)] shrink-0">
              <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none">
                <defs>
                  <linearGradient id="sdTop" x1="6" y1="6" x2="26" y2="16" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#8b5cf6" />
                    <stop offset="1" stopColor="#38bdf8" />
                  </linearGradient>
                  <linearGradient id="sdMid" x1="16" y1="13" x2="16" y2="23" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#38bdf8" />
                    <stop offset="1" stopColor="#e0f7ff" />
                  </linearGradient>
                  <linearGradient id="sdBar" x1="7" y1="26" x2="25" y2="26" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#38bdf8" />
                    <stop offset="1" stopColor="#34d399" />
                  </linearGradient>
                </defs>
                <path d="M9 8.5L16 15.2L23 8.5" stroke="url(#sdTop)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M8 14.5L16 22L24 14.5" stroke="url(#sdMid)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M8.5 26.2H23.5" stroke="url(#sdBar)" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="text-[14px] font-bold tracking-tight text-white truncate">
                {t("appName")}
              </h1>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-violet-500/20 text-violet-300 border border-violet-400/25">
                  v1.1
                </span>
                <span className="text-[10px] text-slate-500 truncate">
                  Multi-Stream
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Status Views */}
        <div>
          <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            {t("views")}
          </p>
          <nav className="space-y-1">
            {views.map((v) => {
              const active = activeView === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => onSelectView(v.id)}
                  className={`relative w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[13px] transition-all cursor-pointer ${
                    active
                      ? "bg-gradient-to-r from-sky-500/18 via-violet-500/10 to-transparent text-white font-semibold border border-sky-400/25 shadow-sm"
                      : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100 border border-transparent"
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-gradient-to-b from-violet-400 to-sky-400" />
                  )}
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={active ? "text-sky-400" : v.accent || "text-slate-500"}>
                      {v.icon}
                    </span>
                    <span className="truncate">{v.label}</span>
                  </span>
                  {v.count > 0 && (
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-full font-mono font-semibold ${
                        active
                          ? "bg-sky-400/20 text-sky-300"
                          : "bg-white/[0.05] text-slate-400"
                      }`}
                    >
                      {v.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Categories */}
        <div>
          <p className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            {t("categories")}
          </p>
          <nav className="space-y-0.5">
            {categories.map((c) => {
              const viewKey: FilterView = `cat:${c.id}`;
              const active = activeView === viewKey;
              const cnt = countByCategory(c.id);
              return (
                <button
                  key={c.id}
                  onClick={() => onSelectView(viewKey)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[13px] transition-all cursor-pointer ${
                    active
                      ? "bg-white/[0.08] text-white font-medium border border-white/10"
                      : "text-slate-400 hover:bg-white/[0.035] hover:text-slate-100 border border-transparent"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={`w-2 h-2 rounded-full ${c.dot} opacity-80`} />
                    <span className="truncate">{c.label}</span>
                  </span>
                  {cnt > 0 && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-white/[0.05] text-slate-400 font-mono">
                      {cnt}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Bottom Engine Telemetry Card */}
      <div className="p-3.5 border-t border-white/[0.06]">
        <div className="rounded-2xl bg-gradient-to-br from-emerald-500/[0.08] to-sky-500/[0.04] border border-emerald-400/20 px-3.5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-emerald-300 truncate">
                {t("apiOnline")}
              </p>
              <p className="text-[10px] text-slate-400 font-mono">
                127.0.0.1:{apiPort}
              </p>
            </div>
          </div>
          <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)] animate-pulse shrink-0" />
        </div>
      </div>
    </aside>
  );
};
