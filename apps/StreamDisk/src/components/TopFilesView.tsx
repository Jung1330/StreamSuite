import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Clock,
  Copy,
  File,
  Filter,
  FolderOpen,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { ExtensionFilterKey, FileCategory, FileItem, Lang } from "../types";
import {
  CATEGORY_COLORS,
  EXTENSION_PRESETS,
  formatBytes,
  formatEpochDate,
  translations,
} from "../i18n";

interface TopFilesViewProps {
  files: FileItem[];
  lang: Lang;
  onReveal: (path: string) => void;
  onCopyPath: (path: string) => void;
  onRequestTrash: (item: {
    id?: number;
    name: string;
    path: string;
    size: number;
    isDir: boolean;
    protection: FileItem["protection"];
  }) => void;
}

const ALL_CATEGORIES: FileCategory[] = [
  "video",
  "games_binaries",
  "archives",
  "images",
  "documents",
  "audio",
  "code_dev",
  "other",
];

const EXT_KEYS: ExtensionFilterKey[] = ["all", "video", "archive", "iso", "exec"];

export const TopFilesView: React.FC<TopFilesViewProps> = ({
  files,
  lang,
  onReveal,
  onCopyPath,
  onRequestTrash,
}) => {
  const t = translations[lang];
  const [query, setQuery] = useState("");
  const [selectedCat, setSelectedCat] = useState<FileCategory | "all">("all");
  const [extFilter, setExtFilter] = useState<ExtensionFilterKey>("all");
  const [forgottenMode, setForgottenMode] = useState(false);
  const [forgottenFiles, setForgottenFiles] = useState<FileItem[]>([]);
  const [loadingForgotten, setLoadingForgotten] = useState(false);

  useEffect(() => {
    if (!forgottenMode) return;
    let cancelled = false;
    setLoadingForgotten(true);
    invoke<FileItem[]>("get_forgotten_files", {
      minSizeMb: 500,
      olderThanDays: 180,
    })
      .then((res) => {
        if (!cancelled) setForgottenFiles(res);
      })
      .catch(() => {
        if (!cancelled) setForgottenFiles([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingForgotten(false);
      });
    return () => {
      cancelled = true;
    };
  }, [forgottenMode, files]);

  const sourceList = forgottenMode ? forgottenFiles : files;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allowedExts = EXTENSION_PRESETS[extFilter].extensions;
    return sourceList.filter((f) => {
      if (selectedCat !== "all" && f.category !== selectedCat) return false;
      if (
        allowedExts.length > 0 &&
        !allowedExts.includes(f.extension.toLowerCase())
      ) {
        return false;
      }
      if (q) {
        return (
          f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sourceList, query, selectedCat, extFilter]);

  const maxSize = filtered.length > 0 ? filtered[0].size : 1;
  const forgottenTotalBytes = useMemo(
    () => filtered.reduce((acc, f) => acc + f.size, 0),
    [filtered]
  );

  return (
    <div className="flex flex-col h-full gap-2.5 overflow-hidden">
      {/* Row 1: Search + Forgotten Giant Files One-Click Filter + Extension Presets */}
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchFilesPlaceholder}
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-[#111725] border border-slate-800 text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
          />
        </div>

        {/* One-Click Forgotten Giant Files Toggle */}
        <button
          onClick={() => setForgottenMode((v) => !v)}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${
            forgottenMode
              ? "bg-amber-500/20 text-amber-200 border-amber-400/50 shadow-sm shadow-amber-500/15"
              : "bg-[#111725] text-slate-300 border-slate-800 hover:border-amber-500/40 hover:text-amber-200"
          }`}
        >
          <Clock className="w-3.5 h-3.5 text-amber-400" />
          <span>{t.forgottenToggle}</span>
        </button>

        {/* Extension Filter Pills */}
        <div className="flex items-center gap-1 flex-wrap ml-auto">
          <Filter className="w-3.5 h-3.5 text-slate-500 mr-0.5" />
          {EXT_KEYS.map((key) => {
            const active = extFilter === key;
            const preset = EXTENSION_PRESETS[key];
            return (
              <button
                key={key}
                onClick={() => setExtFilter(key)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                  active
                    ? "bg-sky-500/20 text-sky-200 border-sky-400/50"
                    : "bg-[#111725] text-slate-400 border-slate-800 hover:text-slate-200"
                }`}
              >
                {key === "all" ? t.extAll : preset.badge}
              </button>
            );
          })}
        </div>
      </div>

      {/* Forgotten Mode Banner */}
      {forgottenMode && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200 shrink-0">
          <span className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{t.forgottenBanner}</span>
          </span>
          <span className="font-bold tabular-nums text-amber-300">
            {filtered.length} {t.files} • {t.forgottenTotal}:{" "}
            {formatBytes(forgottenTotalBytes)}
          </span>
        </div>
      )}

      {/* Row 2: Category Chips */}
      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
        <button
          onClick={() => setSelectedCat("all")}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
            selectedCat === "all"
              ? "bg-sky-500/20 text-sky-300 border-sky-500/40"
              : "bg-[#111725] text-slate-400 border-slate-800 hover:text-slate-200"
          }`}
        >
          {t.allCategories}
        </button>
        {ALL_CATEGORIES.map((cat) => {
          const active = selectedCat === cat;
          return (
            <button
              key={cat}
              onClick={() => setSelectedCat(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 transition-colors cursor-pointer ${
                active
                  ? CATEGORY_COLORS[cat].badge
                  : "bg-[#111725] text-slate-400 border-slate-800 hover:text-slate-200"
              }`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: CATEGORY_COLORS[cat].hex }}
              />
              {t.categories[cat]}
            </button>
          );
        })}
      </div>

      {/* Table */}
      <div className="flex-1 rounded-xl bg-[#0e131e] border border-slate-800/80 overflow-hidden flex flex-col">
        <div className="grid grid-cols-[40px_minmax(200px,1.5fr)_120px_100px_140px_104px] gap-3 px-4 py-2.5 border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
          <span>{t.rank}</span>
          <span>{t.fileName}</span>
          <span>{t.category}</span>
          <span>{t.lastTouched}</span>
          <span className="text-right">{t.size}</span>
          <span className="text-right">{t.actions}</span>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
          {loadingForgotten ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-400">
              ...
            </div>
          ) : filtered.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-sm text-slate-500 p-6 text-center">
              {forgottenMode ? t.noForgottenFiles : t.noMatchingFiles}
            </div>
          ) : (
            filtered.map((file, idx) => {
              const catInfo = CATEGORY_COLORS[file.category];
              const pct = Math.max(2, (file.size / maxSize) * 100);
              return (
                <div
                  key={file.id}
                  className="grid grid-cols-[40px_minmax(200px,1.5fr)_120px_100px_140px_104px] gap-3 px-4 py-2.5 items-center hover:bg-slate-800/40 transition-colors text-xs"
                >
                  <span className="text-slate-500 font-mono text-[11px]">
                    {idx + 1}
                  </span>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <File
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: catInfo.hex }}
                      />
                      <span
                        className="font-medium text-slate-100 truncate"
                        title={file.name}
                      >
                        {file.name}
                      </span>
                      {file.extension && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase rounded bg-slate-800 text-slate-400 shrink-0">
                          .{file.extension}
                        </span>
                      )}
                    </div>
                    <div
                      className="text-[11px] text-slate-500 truncate font-mono mt-0.5"
                      title={file.path}
                    >
                      {file.path}
                    </div>
                  </div>

                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] border ${catInfo.badge}`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: catInfo.hex }}
                      />
                      {t.categories[file.category]}
                    </span>
                  </div>

                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {formatEpochDate(file.last_touched, lang)}
                  </span>

                  <div className="text-right">
                    <div className="font-semibold text-slate-100 tabular-nums">
                      {formatBytes(file.size)}
                    </div>
                    <div className="mt-1 h-1 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: catInfo.hex,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    <button
                      title={t.revealInExplorer}
                      onClick={() => onReveal(file.path)}
                      className="p-1.5 rounded-lg hover:bg-slate-700/70 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title={t.copyPath}
                      onClick={() => onCopyPath(file.path)}
                      className="p-1.5 rounded-lg hover:bg-slate-700/70 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {file.protection === "protected" ? (
                      <span
                        title={t.protectedTooltip}
                        className="p-1.5 text-amber-500/60 cursor-not-allowed"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                      </span>
                    ) : (
                      <button
                        title={
                          file.protection === "warn"
                            ? t.warnTooltip
                            : t.moveToTrash
                        }
                        onClick={() =>
                          onRequestTrash({
                            id: file.id,
                            name: file.name,
                            path: file.path,
                            size: file.size,
                            isDir: false,
                            protection: file.protection,
                          })
                        }
                        className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
