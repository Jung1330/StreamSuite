import { useMemo, useState } from "react";
import { Ban, Leaf, RefreshCw, Search } from "lucide-react";
import { RunningApp } from "../types";
import { Translations } from "../i18n/translations";

interface RunningAppsPickerProps {
  apps: RunningApp[];
  closeList: string[];
  ecoList: string[];
  loading: boolean;
  t: Translations;
  onRefresh: () => void;
  onAddClose: (exeName: string) => void;
  onAddEco: (exeName: string) => void;
}

export function RunningAppsPicker({
  apps,
  closeList,
  ecoList,
  loading,
  t,
  onRefresh,
  onAddClose,
  onAddEco,
}: RunningAppsPickerProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) || a.exeName.toLowerCase().includes(q)
    );
  }, [apps, query]);

  return (
    <div className="flex flex-col rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">
            {t.runningAppsTitle}
          </h3>
          <p className="text-xs text-zinc-400">{t.runningAppsSubtitle}</p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{t.refresh}</span>
        </button>
      </div>

      <div className="relative mb-3">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchApps}
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950/90 py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-zinc-600"
        />
      </div>

      <div className="max-h-64 divide-y divide-zinc-800/60 overflow-y-auto rounded-xl border border-zinc-800/60 bg-zinc-950/60">
        {filtered.map((app) => {
          const inClose = closeList.includes(app.exeName);
          const inEco = ecoList.includes(app.exeName);

          return (
            <div
              key={app.exeName}
              className="flex items-center justify-between gap-3 px-3 py-2 transition-colors hover:bg-zinc-900/70"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-mono text-xs font-medium text-zinc-200">
                    {app.name}
                  </span>
                  {app.ecoQosActive && (
                    <span className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
                      <Leaf className="h-2.5 w-2.5" />
                      EcoQoS
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  <span>{app.memoryMb.toFixed(0)} MB</span>
                  <span>•</span>
                  <span>
                    {app.pidCount} {t.pids}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {inClose ? (
                  <span className="rounded-md bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-300">
                    {t.inCloseList}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAddClose(app.exeName)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
                  >
                    <Ban className="h-3 w-3" />
                    <span>{t.addToClose}</span>
                  </button>
                )}

                {inEco ? (
                  <span className="rounded-md bg-cyan-500/15 px-2 py-1 text-[11px] font-medium text-cyan-300">
                    {t.inEcoList}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAddEco(app.exeName)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-cyan-500/40 hover:bg-cyan-500/15 hover:text-cyan-200 cursor-pointer"
                  >
                    <Leaf className="h-3 w-3" />
                    <span>{t.addToEco}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
