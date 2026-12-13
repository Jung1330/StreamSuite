import { ShieldCheck, Power } from "lucide-react";
import { Language } from "../types";
import { Translations } from "../i18n/translations";

interface HeaderProps {
  lang: Language;
  t: Translations;
  onChangeLang: (lang: Language) => void;
  sessionActive: boolean;
}

export function Header({ lang, t, onChangeLang, sessionActive }: HeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-4">
      <div className="flex items-center gap-3">
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-all duration-300 ${
            sessionActive
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.2)]"
              : "border-zinc-800 bg-zinc-900 text-emerald-400"
          }`}
        >
          <Power className="h-5 w-5" />
        </div>
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-zinc-50">
              Stream<span className="text-emerald-400">Close</span>
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                sessionActive
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                  : "bg-zinc-800/80 text-zinc-400 ring-1 ring-zinc-700/60"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sessionActive ? "animate-pulse bg-emerald-400" : "bg-zinc-500"
                }`}
              />
              {sessionActive ? t.sessionActive : t.sessionIdle}
            </span>
          </div>
          <p className="text-xs text-zinc-400">{t.appTagline}</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden items-center gap-1.5 rounded-lg border border-zinc-800/90 bg-zinc-900/70 px-2.5 py-1.5 text-[11px] text-zinc-400 sm:flex">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          <span>{t.safetyBadge}</span>
        </div>

        <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => onChangeLang("tr")}
            className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
              lang === "tr"
                ? "bg-zinc-800 text-zinc-100 shadow-sm"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            TR
          </button>
          <button
            type="button"
            onClick={() => onChangeLang("en")}
            className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
              lang === "en"
                ? "bg-zinc-800 text-zinc-100 shadow-sm"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            EN
          </button>
        </div>
      </div>
    </header>
  );
}
