import { CheckCircle2, ExternalLink, FolderOpen } from "lucide-react";
import { formatBytes, Translations } from "../i18n";
import { openPath, revealInFolder } from "../lib/tauri";

interface ResultBannerProps {
  outputPath: string;
  subtitle: string;
  sizeBytes?: number;
  isFolderOnly?: boolean;
  t: Translations;
}

export function ResultBanner({
  outputPath,
  subtitle,
  sizeBytes,
  isFolderOnly = false,
  t,
}: ResultBannerProps) {
  const fileName = outputPath.split(/[\\/]/).pop() || outputPath;

  return (
    <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
          <CheckCircle2 className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-emerald-300">
              {t.common.successTitle}
            </span>
            {sizeBytes !== undefined && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-medium">
                {formatBytes(sizeBytes)}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-200 font-medium truncate mt-0.5" title={outputPath}>
            {fileName}
          </p>
          <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {!isFolderOnly && (
          <button
            type="button"
            onClick={() => openPath(outputPath)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {t.common.openFile}
          </button>
        )}
        <button
          type="button"
          onClick={() => revealInFolder(outputPath)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-surface-800 hover:bg-surface-700 text-slate-100 border border-surface-700 transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          {t.common.showInFolder}
        </button>
      </div>
    </div>
  );
}
