import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  FolderOpen,
  FolderSearch,
  Globe,
  HardDrive,
  Layers,
  Link2Off,
  Loader2,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import {
  InstalledProgram,
  Language,
  SortDirection,
  SortField,
} from "./types";
import { translations } from "./i18n";
import { formatKb } from "./utils/format";
import { LeftoverModal } from "./components/LeftoverModal";
import { BatchUninstallModal } from "./components/BatchUninstallModal";
import { ForcedTracePanel } from "./components/ForcedTracePanel";
import { OrphanScannerPanel } from "./components/OrphanScannerPanel";
import { InstallMonitorPanel } from "./components/InstallMonitorPanel";
import { UwpAppsPanel } from "./components/UwpAppsPanel";
import { BrokenShortcutsPanel } from "./components/BrokenShortcutsPanel";

type ActiveTab = "programs" | "uwp" | "monitor" | "trace" | "orphan" | "shortcuts";

export function App() {
  const [lang, setLang] = useState<Language>("tr");
  const t = translations[lang];

  const [activeTab, setActiveTab] = useState<ActiveTab>("programs");
  const [programs, setPrograms] = useState<InstalledProgram[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [hiveFilter, setHiveFilter] = useState<string>("ALL");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [selectedProgram, setSelectedProgram] = useState<InstalledProgram | null>(null);

  // Batch multi-select state
  const [batchSelectedIds, setBatchSelectedIds] = useState<Set<string>>(new Set());
  const [showBatchModal, setShowBatchModal] = useState(false);

  const [modalState, setModalState] = useState<{
    program: InstalledProgram;
    mode: "uninstall" | "scan";
  } | null>(null);

  const loadPrograms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await invoke<InstalledProgram[]>("list_installed_programs");
      setPrograms(list);
      setSelectedProgram((prev) =>
        prev ? list.find((p) => p.id === prev.id) ?? null : null
      );
      setBatchSelectedIds((prev) => {
        const valid = new Set(list.map((p) => p.id));
        const next = new Set<string>();
        prev.forEach((id) => {
          if (valid.has(id)) next.add(id);
        });
        return next;
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPrograms();
  }, [loadPrograms]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "name" ? "asc" : "desc");
    }
  };

  const filteredPrograms = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = programs.filter((p) => {
      if (hiveFilter !== "ALL" && p.registryHive !== hiveFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.publisher.toLowerCase().includes(q) ||
        p.version.toLowerCase().includes(q)
      );
    });

    const mult = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortField === "name") {
        return a.name.localeCompare(b.name) * mult;
      }
      if (sortField === "size") {
        return (a.estimatedSizeKb - b.estimatedSizeKb) * mult;
      }
      return a.installDateRaw.localeCompare(b.installDateRaw) * mult;
    });
  }, [programs, search, hiveFilter, sortField, sortDir]);

  const totalEstimatedKb = useMemo(
    () => filteredPrograms.reduce((acc, p) => acc + p.estimatedSizeKb, 0),
    [filteredPrograms]
  );

  const batchSelectedPrograms = useMemo(
    () => programs.filter((p) => batchSelectedIds.has(p.id)),
    [programs, batchSelectedIds]
  );

  const toggleBatchId = (id: string) => {
    setBatchSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisibleBatch = () => {
    const allVisibleSelected =
      filteredPrograms.length > 0 &&
      filteredPrograms.every((p) => batchSelectedIds.has(p.id));
    if (allVisibleSelected) {
      setBatchSelectedIds((prev) => {
        const next = new Set(prev);
        filteredPrograms.forEach((p) => next.delete(p.id));
        return next;
      });
    } else {
      setBatchSelectedIds((prev) => {
        const next = new Set(prev);
        filteredPrograms.forEach((p) => next.add(p.id));
        return next;
      });
    }
  };

  const openInstallFolder = async (path: string) => {
    if (!path) return;
    try {
      await invoke("reveal_in_explorer", { path });
    } catch (err) {
      setError(String(err));
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="w-3.5 h-3.5 text-cyan-400" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-cyan-400" />
    );
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-stream-bg text-slate-100 select-none overflow-hidden">
      {/* Top Header */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-stream-border bg-stream-surface/90 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-400 p-[1px] shadow-lg shadow-blue-500/20">
            <div className="w-full h-full rounded-[11px] bg-[#0B1220] flex items-center justify-center">
              <Trash2 className="w-4 h-4 text-cyan-400" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-bold tracking-tight text-white">
                Stream<span className="text-cyan-400">Uninstall</span>
              </h1>
              <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-blue-500/15 text-blue-300 border border-blue-500/25">
                v1.3
              </span>
            </div>
          </div>
        </div>

        {/* 6-Tab Navigation */}
        <nav className="flex flex-wrap items-center gap-1 rounded-xl bg-stream-bg border border-stream-border p-1">
          <button
            onClick={() => setActiveTab("programs")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              activeTab === "programs"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>{t.tabPrograms}</span>
          </button>
          <button
            onClick={() => setActiveTab("uwp")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              activeTab === "uwp"
                ? "bg-indigo-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{t.tabUwp}</span>
          </button>
          <button
            onClick={() => setActiveTab("monitor")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              activeTab === "monitor"
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{t.tabMonitor}</span>
          </button>
          <button
            onClick={() => setActiveTab("trace")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              activeTab === "trace"
                ? "bg-gradient-to-r from-blue-600 to-cyan-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>{t.tabForcedTrace}</span>
          </button>
          <button
            onClick={() => setActiveTab("orphan")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              activeTab === "orphan"
                ? "bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <FolderSearch className="w-3.5 h-3.5" />
            <span>{t.tabOrphanScanner}</span>
          </button>
          <button
            onClick={() => setActiveTab("shortcuts")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              activeTab === "shortcuts"
                ? "bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <Link2Off className="w-3.5 h-3.5" />
            <span>{t.tabShortcuts}</span>
          </button>
        </nav>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setLang((prev) => (prev === "tr" ? "en" : "tr"))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-stream-card hover:bg-stream-elevated border border-stream-border text-slate-200 transition-colors"
            title="TR / EN"
          >
            <Globe className="w-3.5 h-3.5 text-cyan-400" />
            <span>{lang.toUpperCase()}</span>
          </button>

          {activeTab === "programs" && (
            <button
              onClick={loadPrograms}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white shadow-md shadow-blue-600/20 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden xl:inline">{loading ? t.refreshing : t.refresh}</span>
            </button>
          )}
        </div>
      </header>

      {activeTab === "uwp" ? (
        <UwpAppsPanel t={t} />
      ) : activeTab === "monitor" ? (
        <InstallMonitorPanel t={t} onCleanupDone={loadPrograms} />
      ) : activeTab === "trace" ? (
        <ForcedTracePanel t={t} onCleanupDone={loadPrograms} />
      ) : activeTab === "orphan" ? (
        <OrphanScannerPanel t={t} onCleanupDone={loadPrograms} />
      ) : activeTab === "shortcuts" ? (
        <BrokenShortcutsPanel t={t} />
      ) : (
        <>
          {/* Toolbar: Search, Hive Filter, Sort, Stats */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-stream-border/70 bg-stream-surface/50">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-stream-bg border border-stream-border focus:border-blue-500 focus:outline-none text-xs text-slate-100 placeholder:text-slate-500 transition-colors"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-stream-card border border-stream-border text-xs">
                <Package className="w-3.5 h-3.5 text-blue-400" />
                <span className="font-semibold text-white">{filteredPrograms.length}</span>
                <span className="text-stream-border">|</span>
                <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                <span className="font-semibold text-white">{formatKb(totalEstimatedKb)}</span>
              </div>

              <select
                value={hiveFilter}
                onChange={(e) => setHiveFilter(e.target.value)}
                className="px-3 py-2 rounded-xl bg-stream-bg border border-stream-border text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="ALL">{t.allHives}</option>
                <option value="HKLM">HKLM (64-bit)</option>
                <option value="HKLM (WOW6432)">HKLM (32-bit)</option>
                <option value="HKCU">HKCU (User)</option>
              </select>

              <div className="flex items-center gap-1 rounded-xl bg-stream-bg border border-stream-border p-1">
                <span className="text-[11px] text-slate-500 px-2">{t.sortBy}</span>
                {(
                  [
                    ["name", t.sortName],
                    ["size", t.sortSize],
                    ["date", t.sortDate],
                  ] as [SortField, string][]
                ).map(([field, label]) => (
                  <button
                    key={field}
                    onClick={() => handleSort(field)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                      sortField === field
                        ? "bg-stream-elevated text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <span>{label}</span>
                    {renderSortIcon(field)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Batch Selection Bar */}
          {batchSelectedIds.size > 0 && (
            <div className="shrink-0 mx-5 mt-3 px-4 py-2.5 rounded-xl border border-blue-500/40 bg-blue-500/10 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-blue-200 font-medium">
                <Layers className="w-4 h-4 text-blue-400" />
                <span>
                  <strong>{batchSelectedIds.size}</strong> {t.batchSelectedCount}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setBatchSelectedIds(new Set())}
                  className="px-3 py-1.5 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-300"
                >
                  {t.batchClearSelection}
                </button>
                <button
                  onClick={() => setShowBatchModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-red-600 hover:bg-red-500 text-white shadow-md shadow-red-600/20"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {t.batchUninstallBtn} ({batchSelectedIds.size})
                  </span>
                </button>
              </div>
            </div>
          )}

          {error && (
            <div className="shrink-0 mx-5 mt-3 px-4 py-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-xs text-red-200">
              {error}
            </div>
          )}

          {/* Program Table */}
          <main className="flex-1 overflow-y-auto px-5 py-3">
            {loading ? (
              <div className="h-full flex flex-col items-center justify-center gap-3 text-slate-400">
                <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
                <span className="text-sm">{t.loadingPrograms}</span>
              </div>
            ) : filteredPrograms.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-500">
                <Package className="w-10 h-10 opacity-40" />
                <span className="text-sm">{t.noProgramsFound}</span>
              </div>
            ) : (
              <div className="rounded-2xl border border-stream-border bg-stream-surface/60 overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-stream-border bg-stream-card/80 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 pl-4 pr-2 w-8">
                        <input
                          type="checkbox"
                          checked={
                            filteredPrograms.length > 0 &&
                            filteredPrograms.every((p) => batchSelectedIds.has(p.id))
                          }
                          onChange={toggleAllVisibleBatch}
                          className="w-3.5 h-3.5 rounded border-stream-border bg-stream-bg text-blue-500 cursor-pointer"
                        />
                      </th>
                      <th
                        className="py-2.5 px-3 cursor-pointer hover:text-white"
                        onClick={() => handleSort("name")}
                      >
                        <div className="inline-flex items-center gap-1">
                          {t.colName}
                          {renderSortIcon("name")}
                        </div>
                      </th>
                      <th className="py-2.5 px-3 hidden lg:table-cell">{t.colPublisher}</th>
                      <th className="py-2.5 px-3 hidden sm:table-cell">{t.colVersion}</th>
                      <th
                        className="py-2.5 px-3 cursor-pointer hover:text-white hidden md:table-cell"
                        onClick={() => handleSort("date")}
                      >
                        <div className="inline-flex items-center gap-1">
                          {t.colDate}
                          {renderSortIcon("date")}
                        </div>
                      </th>
                      <th
                        className="py-2.5 px-3 cursor-pointer hover:text-white text-right"
                        onClick={() => handleSort("size")}
                      >
                        <div className="inline-flex items-center justify-end gap-1">
                          {t.colSize}
                          {renderSortIcon("size")}
                        </div>
                      </th>
                      <th className="py-2.5 px-4 text-right">{t.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stream-border/50 text-xs">
                    {filteredPrograms.map((prog) => {
                      const isSelected = selectedProgram?.id === prog.id;
                      const isBatchChecked = batchSelectedIds.has(prog.id);
                      return (
                        <tr
                          key={prog.id}
                          onClick={() => setSelectedProgram(prog)}
                          className={`transition-colors cursor-pointer ${
                            isBatchChecked
                              ? "bg-blue-500/15"
                              : isSelected
                              ? "bg-blue-500/10"
                              : "hover:bg-stream-card/70"
                          }`}
                        >
                          <td
                            className="py-2.5 pl-4 pr-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isBatchChecked}
                              onChange={() => toggleBatchId(prog.id)}
                              className="w-3.5 h-3.5 rounded border-stream-border bg-stream-bg text-blue-500 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3 max-w-[280px]">
                            <div
                              className="font-medium text-slate-100 truncate"
                              title={prog.name}
                            >
                              {prog.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate lg:hidden">
                              {prog.publisher || t.unknown}
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-3 text-slate-400 max-w-[190px] truncate hidden lg:table-cell"
                            title={prog.publisher}
                          >
                            {prog.publisher || t.unknown}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px] max-w-[100px] truncate hidden sm:table-cell">
                            {prog.version || t.unknown}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px] hidden md:table-cell">
                            {prog.installDate || t.unknown}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[11px] text-slate-200 whitespace-nowrap">
                            {formatKb(prog.estimatedSizeKb)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div
                              className="inline-flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                onClick={() =>
                                  setModalState({ program: prog, mode: "scan" })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-stream-elevated hover:bg-stream-border text-cyan-300 border border-stream-border transition-colors"
                                title={t.scanLeftoversBtn}
                              >
                                <FolderSearch className="w-3.5 h-3.5" />
                                <span className="hidden xl:inline">
                                  {t.scanLeftoversBtn}
                                </span>
                              </button>
                              <button
                                onClick={() =>
                                  setModalState({ program: prog, mode: "uninstall" })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{t.uninstallBtn}</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </main>

          {/* Selected Program Detail Strip */}
          {selectedProgram && (
            <div className="shrink-0 px-5 py-2.5 border-t border-stream-border bg-stream-card/90 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="px-2 py-0.5 rounded bg-stream-elevated text-[10px] font-mono text-slate-300 border border-stream-border shrink-0">
                  {selectedProgram.registryHive}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="text-slate-400 mr-1.5">{t.installDir}:</span>
                  <span
                    className="font-mono text-slate-200 truncate inline-block max-w-full align-bottom"
                    title={selectedProgram.installLocation}
                  >
                    {selectedProgram.installLocation || t.unknown}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {selectedProgram.quietUninstallString && (
                  <span className="text-[11px] text-emerald-400/90 hidden sm:inline">
                    • {t.quietAvailable}
                  </span>
                )}
                {selectedProgram.installLocation && (
                  <button
                    onClick={() => openInstallFolder(selectedProgram.installLocation)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stream-elevated hover:bg-stream-border text-slate-200 border border-stream-border transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{t.openFolder}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Safety Footer */}
      <footer className="shrink-0 px-5 py-2 border-t border-stream-border/70 bg-stream-bg flex items-center justify-between gap-3 text-[11px] text-slate-400">
        <div className="flex items-center gap-2 truncate">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">{t.safetyFooter}</span>
        </div>
        <span className="shrink-0 text-slate-500 font-mono">StreamUninstall</span>
      </footer>

      {/* Single Uninstall & Leftover Modal */}
      {modalState && (
        <LeftoverModal
          program={modalState.program}
          mode={modalState.mode}
          t={t}
          onClose={(shouldRefresh) => {
            setModalState(null);
            if (shouldRefresh) {
              loadPrograms();
            }
          }}
        />
      )}

      {/* Batch Uninstall Modal */}
      {showBatchModal && batchSelectedPrograms.length > 0 && (
        <BatchUninstallModal
          programs={batchSelectedPrograms}
          t={t}
          onClose={(shouldRefresh) => {
            setShowBatchModal(false);
            if (shouldRefresh) {
              setBatchSelectedIds(new Set());
              loadPrograms();
            }
          }}
        />
      )}
    </div>
  );
}

export default App;
