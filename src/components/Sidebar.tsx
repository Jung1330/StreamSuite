import {
  Layers,
  Scissors,
  RotateCw,
  Minimize2,
  Image as ImageIcon,
  FileImage,
  Stamp,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { Translations } from "../i18n";
import { Lang, TabId } from "../types";

interface SidebarProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  t: Translations;
}

const NAV_ITEMS: { id: TabId; icon: typeof Layers }[] = [
  { id: "merge", icon: Layers },
  { id: "split", icon: Scissors },
  { id: "organize", icon: RotateCw },
  { id: "compress", icon: Minimize2 },
  { id: "images", icon: ImageIcon },
  { id: "pdfToImages", icon: FileImage },
  { id: "watermark", icon: Stamp },
  { id: "protect", icon: Lock },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  lang,
  onChangeLang,
  t,
}: SidebarProps) {
  return (
    <aside className="w-64 shrink-0 bg-surface-900 border-r border-surface-700/70 flex flex-col justify-between p-4 select-none">
      <div className="min-h-0 flex flex-col">
        {/* Brand Header */}
        <div className="flex items-center gap-3 px-2 pt-1 pb-5 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center shadow-lg shadow-rose-500/20 shrink-0">
            <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none">
              <path
                d="M6 3h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"
                fill="currentColor"
                fillOpacity="0.22"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="M14 3v4h4"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="M8.5 11.5h5M8.5 14.8h7M8.5 18h4"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold tracking-tight text-white leading-tight">
              Stream<span className="text-rose-400">PDF</span>
            </h1>
            <p className="text-[11px] font-medium text-emerald-400/90 flex items-center gap-1 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.appTagline}</span>
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="space-y-1 overflow-y-auto pr-0.5">
          {NAV_ITEMS.map(({ id, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => onSelectTab(id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                  active
                    ? "bg-rose-500/15 text-rose-300 border border-rose-500/30 shadow-sm"
                    : "text-slate-400 hover:text-slate-100 hover:bg-surface-800/80 border border-transparent"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? "text-rose-400" : "text-slate-500"
                  }`}
                />
                <span className="truncate">{t.tabs[id].label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Controls */}
      <div className="space-y-3 pt-4 border-t border-surface-700/60 shrink-0">
        {/* TR / EN Language Switcher */}
        <div className="bg-surface-950 p-1 rounded-xl border border-surface-700/70 grid grid-cols-2 gap-1">
          <button
            onClick={() => onChangeLang("tr")}
            className={`py-1.5 text-xs font-semibold rounded-lg transition-all ${
              lang === "tr"
                ? "bg-surface-800 text-white shadow"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            Türkçe
          </button>
          <button
            onClick={() => onChangeLang("en")}
            className={`py-1.5 text-xs font-semibold rounded-lg transition-all ${
              lang === "en"
                ? "bg-surface-800 text-white shadow"
                : "text-slate-500 hover:text-slate-300"
            }`}
          >
            English
          </button>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500 px-1">
          {t.privacyNote}
        </p>
      </div>
    </aside>
  );
}
