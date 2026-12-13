import { FormEvent, useState } from "react";
import { Ban, Leaf, Plus, X } from "lucide-react";
import { Translations } from "../i18n/translations";

interface AppListPanelProps {
  variant: "close" | "eco";
  items: string[];
  activeHighlighted?: string[];
  t: Translations;
  onAdd: (exeName: string) => void;
  onRemove: (exeName: string) => void;
}

export function AppListPanel({
  variant,
  items,
  activeHighlighted = [],
  t,
  onAdd,
  onRemove,
}: AppListPanelProps) {
  const [input, setInput] = useState("");
  const isClose = variant === "close";

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim().toLowerCase();
    if (!cleaned) return;
    const withExe = cleaned.endsWith(".exe") ? cleaned : `${cleaned}.exe`;
    onAdd(withExe);
    setInput("");
  };

  return (
    <div className="flex flex-col rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-4">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
              isClose
                ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                : "border-cyan-500/30 bg-cyan-500/10 text-cyan-400"
            }`}
          >
            {isClose ? <Ban className="h-4 w-4" /> : <Leaf className="h-4 w-4" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                {isClose ? t.closeListTitle : t.ecoListTitle}
              </h3>
              <span className="rounded-full bg-zinc-800 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                {items.length}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              {isClose ? t.closeListSubtitle : t.ecoListSubtitle}
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mb-3 flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t.addPlaceholder}
          className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition-colors focus:border-zinc-600"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t.addBtn}</span>
        </button>
      </form>

      <div className="flex max-h-48 min-h-[112px] flex-wrap content-start gap-2 overflow-y-auto rounded-xl border border-zinc-800/60 bg-zinc-950/60 p-3">
        {items.length === 0 ? (
          <p className="m-auto text-center text-xs text-zinc-500">
            {isClose ? t.emptyCloseList : t.emptyEcoList}
          </p>
        ) : (
          items.map((exe) => {
            const isHighlighted = activeHighlighted.includes(exe);
            return (
              <span
                key={exe}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors ${
                  isHighlighted
                    ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-200"
                    : isClose
                    ? "border-rose-500/20 bg-rose-500/10 text-rose-200"
                    : "border-cyan-500/20 bg-cyan-500/10 text-cyan-200"
                }`}
              >
                <span>{exe}</span>
                <button
                  type="button"
                  onClick={() => onRemove(exe)}
                  className="rounded p-0.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
                  aria-label={`Remove ${exe}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })
        )}
      </div>
    </div>
  );
}
