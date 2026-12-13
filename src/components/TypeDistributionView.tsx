import React, { useState } from "react";
import { CategoryStat, FileCategory, Lang } from "../types";
import {
  CATEGORY_COLORS,
  formatBytes,
  formatNumber,
  translations,
} from "../i18n";

interface TypeDistributionViewProps {
  categories: CategoryStat[];
  totalSize: number;
  lang: Lang;
}

export const TypeDistributionView: React.FC<TypeDistributionViewProps> = ({
  categories,
  totalSize,
  lang,
}) => {
  const t = translations[lang];
  const [hoveredCat, setHoveredCat] = useState<FileCategory | null>(null);

  // Build SVG donut chart segments
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  let cumulativePct = 0;

  const nonZero = categories.filter((c) => c.size > 0);
  const activeStat =
    categories.find((c) => c.category === hoveredCat) ?? null;

  return (
    <div className="flex flex-col h-full gap-4 overflow-y-auto pr-1">
      {/* Header + Stacked Horizontal Bar */}
      <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 p-5">
        <div className="flex items-baseline justify-between mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {t.typeDistTitle}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">{t.typeDistSubtitle}</p>
          </div>
          <div className="text-right">
            <span className="text-lg font-bold text-sky-300 tabular-nums">
              {formatBytes(totalSize)}
            </span>
          </div>
        </div>

        {/* Stacked bar */}
        <div className="h-4 w-full rounded-full bg-slate-800/90 overflow-hidden flex gap-0.5 p-0.5">
          {nonZero.map((cat) => (
            <div
              key={cat.category}
              onMouseEnter={() => setHoveredCat(cat.category)}
              onMouseLeave={() => setHoveredCat(null)}
              title={`${t.categories[cat.category]}: ${formatBytes(
                cat.size
              )} (${cat.percent.toFixed(1)}%)`}
              style={{
                width: `${Math.max(0.6, cat.percent)}%`,
                backgroundColor: CATEGORY_COLORS[cat.category].hex,
                opacity:
                  hoveredCat && hoveredCat !== cat.category ? 0.35 : 1,
              }}
              className="h-full rounded-full transition-opacity duration-150 cursor-pointer"
            />
          ))}
        </div>
      </div>

      {/* Main Content: Donut Chart + Category Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4 flex-1">
        {/* Donut Card */}
        <div className="rounded-xl bg-[#0e131e] border border-slate-800/80 p-5 flex flex-col items-center justify-center">
          <div className="relative w-52 h-52 flex items-center justify-center">
            <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
              <circle
                cx="100"
                cy="100"
                r={radius}
                fill="none"
                stroke="#1e293b"
                strokeWidth="22"
              />
              {nonZero.map((cat) => {
                const segLen = (cat.percent / 100) * circumference;
                const dashOffset = -(cumulativePct / 100) * circumference;
                cumulativePct += cat.percent;
                const isHov = hoveredCat === cat.category;
                return (
                  <circle
                    key={cat.category}
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke={CATEGORY_COLORS[cat.category].hex}
                    strokeWidth={isHov ? "26" : "22"}
                    strokeDasharray={`${Math.max(0, segLen - 1.5)} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    opacity={hoveredCat && !isHov ? 0.35 : 1}
                    className="transition-all duration-150 cursor-pointer"
                    onMouseEnter={() => setHoveredCat(cat.category)}
                    onMouseLeave={() => setHoveredCat(null)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-6">
              {activeStat ? (
                <>
                  <span className="text-[11px] font-medium text-slate-400">
                    {t.categories[activeStat.category]}
                  </span>
                  <span className="text-lg font-bold text-slate-100 tabular-nums mt-0.5">
                    {activeStat.percent.toFixed(1)}%
                  </span>
                  <span className="text-xs text-sky-300 tabular-nums">
                    {formatBytes(activeStat.size)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[11px] uppercase tracking-wider text-slate-500">
                    {t.total}
                  </span>
                  <span className="text-lg font-bold text-slate-100 tabular-nums mt-0.5">
                    {formatBytes(totalSize)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Category Breakdown Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
          {categories.map((cat) => {
            const color = CATEGORY_COLORS[cat.category].hex;
            const isHov = hoveredCat === cat.category;
            return (
              <div
                key={cat.category}
                onMouseEnter={() => setHoveredCat(cat.category)}
                onMouseLeave={() => setHoveredCat(null)}
                className={`rounded-xl bg-[#0e131e] border p-4 transition-all ${
                  isHov
                    ? "border-slate-600 bg-[#131a29]"
                    : "border-slate-800/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="text-sm font-semibold text-slate-100">
                      {t.categories[cat.category]}
                    </span>
                  </div>
                  <span className="text-sm font-bold text-slate-100 tabular-nums">
                    {cat.percent.toFixed(1)}%
                  </span>
                </div>

                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-2.5">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, cat.percent)}%`,
                      backgroundColor: color,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-medium text-slate-300 tabular-nums">
                    {formatBytes(cat.size)}
                  </span>
                  <span className="tabular-nums">
                    {formatNumber(cat.file_count, lang)} {t.files}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
