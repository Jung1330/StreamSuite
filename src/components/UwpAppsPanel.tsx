import React, { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { UwpApp } from "../types";
import { TranslationDict } from "../i18n";

interface UwpAppsPanelProps {
  t: TranslationDict;
}

export const UwpAppsPanel: React.FC<UwpAppsPanelProps> = ({ t }) => {
  const [apps, setApps] = useState<UwpApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [removableOnly, setRemovableOnly] = useState(true);
  const [confirmPkg, setConfirmPkg] = useState<string | null>(null);
  const [removingPkg, setRemovingPkg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadApps = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await invoke<UwpApp[]>("list_uwp_apps");
      setApps(list);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apps.filter((a) => {
      if (removableOnly && a.isProtected) return false;
      if (!q) return true;
      return (
        a.displayName.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.publisher.toLowerCase().includes(q)
      );
    });
  }, [apps, search, removableOnly]);

  const handleUninstall = async (app: UwpApp) => {
    if (app.isProtected) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setRemovingPkg(app.packageFullName);
    setConfirmPkg(null);
    try {
      await invoke<string>("uninstall_uwp_app", {
        packageFullName: app.packageFullName,
      });
      setApps((prev) =>
        prev.filter((a) => a.packageFullName !== app.packageFullName)
      );
      setSuccessMsg(`${app.displayName} — ${t.uwpRemovedSuccess}`);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setRemovingPkg(null);
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Top Card / Controls */}
      <div className="shrink-0 px-5 py-3.5 border-b border-stream-border/70 bg-stream-surface/60 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-blue-400" />
              <span>{t.uwpTitle}</span>
              <span className="text-xs font-normal text-slate-400">({filtered.length})</span>
            </h2>
            <p className="text-xs text-slate-400">{t.uwpSubtitle}</p>
          </div>
          <button
            onClick={loadApps}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{t.refresh}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.uwpSearchPlaceholder}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-stream-bg border border-stream-border focus:border-blue-500 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-stream-bg border border-stream-border p-1 text-xs">
            <button
              onClick={() => setRemovableOnly(true)}
              className={`px-3 py-1 rounded-lg font-medium ${
                removableOnly ? "bg-blue-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.uwpFilterRemovable}
            </button>
            <button
              onClick={() => setRemovableOnly(false)}
              className={`px-3 py-1 rounded-lg font-medium ${
                !removableOnly ? "bg-blue-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t.uwpFilterAll} ({apps.length})
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="shrink-0 mx-5 mt-3 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span className="break-all">{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="shrink-0 mx-5 mt-3 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* List */}
      <div className="flex-1 overflow-y-auto px-5 py-3">
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-400">
            <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
            <span className="text-sm">{t.uwpLoading}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-500">
            <ShoppingBag className="w-10 h-10 opacity-40" />
            <span className="text-sm">{t.uwpNoApps}</span>
          </div>
        ) : (
          <div className="rounded-2xl border border-stream-border bg-stream-surface/60 overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stream-border bg-stream-card/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-4">{t.colName}</th>
                  <th className="py-2.5 px-3 hidden lg:table-cell">{t.colPublisher}</th>
                  <th className="py-2.5 px-3 hidden sm:table-cell">{t.colVersion}</th>
                  <th className="py-2.5 px-4 text-right">{t.colActions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stream-border/50 text-xs">
                {filtered.map((app) => {
                  const isRemoving = removingPkg === app.packageFullName;
                  const isConfirming = confirmPkg === app.packageFullName;
                  return (
                    <tr key={app.packageFullName} className="hover:bg-stream-card/60">
                      <td className="py-2.5 px-4 max-w-[340px]">
                        <div className="font-medium text-slate-100 truncate">
                          {app.displayName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">
                          {app.name}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 max-w-[200px] truncate hidden lg:table-cell">
                        {app.publisher || t.unknown}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400 hidden sm:table-cell">
                        {app.version || t.unknown}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {app.isProtected ? (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-stream-elevated text-slate-400 border border-stream-border"
                            title={app.protectionReason}
                          >
                            <Lock className="w-3 h-3 text-emerald-400" />
                            <span>{t.uwpProtectedBadge}</span>
                          </span>
                        ) : isRemoving ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-blue-300">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>{t.uwpRemoving}</span>
                          </span>
                        ) : isConfirming ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-[11px] text-amber-300 mr-1">
                              {t.uwpConfirmPrompt}
                            </span>
                            <button
                              onClick={() => handleUninstall(app)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-red-600 hover:bg-red-500 text-white"
                            >
                              {t.uwpConfirmYes}
                            </button>
                            <button
                              onClick={() => setConfirmPkg(null)}
                              className="px-2 py-1 rounded-lg text-[11px] bg-stream-elevated text-slate-300"
                            >
                              {t.cancel}
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmPkg(app.packageFullName)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t.uninstallBtn}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
