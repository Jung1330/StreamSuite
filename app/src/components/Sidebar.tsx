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
  ArrowDownToLine,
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
  }[] = [
    { id: "programs", label: t("cat_programs"), icon: <AppWindow className="w-4 h-4" /> },
    { id: "videos", label: t("cat_videos"), icon: <Film className="w-4 h-4" /> },
    { id: "archives", label: t("cat_archives"), icon: <Archive className="w-4 h-4" /> },
    { id: "documents", label: t("cat_documents"), icon: <FileText className="w-4 h-4" /> },
    { id: "music", label: t("cat_music"), icon: <Music className="w-4 h-4" /> },
    { id: "other", label: t("cat_other"), icon: <Folder className="w-4 h-4" /> },
  ];

  return (
    <aside className="w-60 shrink-0 bg-[#0d1017] border-r border-white/[0.06] flex flex-col justify-between h-full">
      <div className="p-4 space-y-6 overflow-y-auto">
        {/* Brand */}
        <div className="flex items-center gap-3 px-1">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 flex items-center justify-center shadow-lg shadow-sky-500/20">
            <ArrowDownToLine className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold tracking-tight text-white truncate">
              {t("appName")}
            </h1>
            <p className="text-[11px] text-slate-400 truncate">Stream* Engine</p>
          </div>
        </div>

        {/* Status Views */}
        <div>
          <p className="px-2.5 mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            {t("views")}
          </p>
          <nav className="space-y-0.5">
            {views.map((v) => {
              const active = activeView === v.id;
              return (
                <button
                  key={v.id}
                  onClick={() => onSelectView(v.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                    active
                      ? "bg-sky-500/15 text-sky-300 font-medium"
                      : "text-slate-300 hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={active ? "text-sky-400" : v.accent || "text-slate-400"}>
                      {v.icon}
                    </span>
                    <span className="truncate">{v.label}</span>
                  </span>
                  {v.count > 0 && (
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded-md font-medium ${
                        active
                          ? "bg-sky-500/20 text-sky-300"
                          : "bg-white/[0.06] text-slate-400"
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
          <p className="px-2.5 mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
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
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                    active
                      ? "bg-sky-500/15 text-sky-300 font-medium"
                      : "text-slate-300 hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <span className={active ? "text-sky-400" : "text-slate-400"}>
                      {c.icon}
                    </span>
                    <span className="truncate">{c.label}</span>
                  </span>
                  {cnt > 0 && (
                    <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-white/[0.06] text-slate-400">
                      {cnt}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Extension API Badge */}
      <div className="p-3.5 border-t border-white/[0.06]">
        <div className="rounded-xl bg-white/[0.03] border border-white/[0.05] px-3 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-200 truncate">
                {t("apiOnline")}
              </p>
              <p className="text-[10px] text-slate-500 font-mono">
                127.0.0.1:{apiPort}
              </p>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
