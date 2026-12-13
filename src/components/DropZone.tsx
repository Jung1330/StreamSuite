import { UploadCloud } from "lucide-react";

interface DropZoneProps {
  title: string;
  subtitle: string;
  releaseLabel: string;
  isDragging: boolean;
  compact?: boolean;
  onClick: () => void;
}

export function DropZone({
  title,
  subtitle,
  releaseLabel,
  isDragging,
  compact = false,
  onClick,
}: DropZoneProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-2xl border-2 border-dashed transition-all duration-150 flex flex-col items-center justify-center text-center group cursor-pointer ${
        compact ? "py-6 px-5" : "py-14 px-8"
      } ${
        isDragging
          ? "border-rose-400 bg-rose-500/10 scale-[1.005] shadow-lg shadow-rose-500/10"
          : "border-surface-700 bg-surface-900/70 hover:border-rose-500/50 hover:bg-surface-850/80"
      }`}
    >
      <div
        className={`rounded-2xl flex items-center justify-center transition-colors ${
          compact ? "w-11 h-11 mb-2.5" : "w-14 h-14 mb-4"
        } ${
          isDragging
            ? "bg-rose-500/20 text-rose-300"
            : "bg-surface-800 text-rose-400 group-hover:bg-rose-500/15"
        }`}
      >
        <UploadCloud className={compact ? "w-5 h-5" : "w-7 h-7"} />
      </div>
      <p className={`font-semibold text-slate-100 ${compact ? "text-sm" : "text-base"}`}>
        {isDragging ? releaseLabel : title}
      </p>
      <p className="text-xs text-slate-400 mt-1">{subtitle}</p>
    </button>
  );
}
