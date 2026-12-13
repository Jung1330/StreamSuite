import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Folder,
  FolderOpen,
  File,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { ExtensionFilterKey, Lang, NodeItem } from "../types";
import {
  CATEGORY_COLORS,
  EXTENSION_PRESETS,
  FOLDER_PALETTE,
  formatBytes,
  formatNumber,
  translations,
} from "../i18n";
import { computeSquarifiedTreemap, TreemapRect } from "../utils/treemap";

interface TreemapViewProps {
  childrenItems: NodeItem[];
  lang: Lang;
  extFilter: ExtensionFilterKey;
  extMode: "highlight" | "filter";
  onDrillDown: (nodeId: number) => void;
  onReveal: (path: string) => void;
  onCopyPath: (path: string) => void;
  onRequestTrash: (item: {
    id?: number;
    name: string;
    path: string;
    size: number;
    isDir: boolean;
    protection: NodeItem["protection"];
  }) => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  item: NodeItem;
}

export const TreemapView: React.FC<TreemapViewProps> = ({
  childrenItems,
  lang,
  extFilter,
  extMode,
  onDrillDown,
  onReveal,
  onCopyPath,
  onRequestTrash,
}) => {
  const t = translations[lang];
  const containerRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<{
    rect: TreemapRect;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setDims({ width: Math.floor(width), height: Math.floor(height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", close);
    };
  }, []);

  const isExtActive = extFilter !== "all";
  const extAccentColor = EXTENSION_PRESETS[extFilter].color;

  const preparedItems = useMemo(() => {
    if (!isExtActive || extMode === "highlight") {
      return childrenItems;
    }
    return childrenItems
      .filter((c) => c.matched_size > 0)
      .map((c) => ({ ...c, size: c.matched_size }));
  }, [childrenItems, isExtActive, extMode]);

  const rects = useMemo(
    () =>
      computeSquarifiedTreemap(
        preparedItems,
        dims.width,
        dims.height,
        t.otherSmallItems,
        72
      ),
    [preparedItems, dims.width, dims.height, t.otherSmallItems]
  );

  const getBlockColor = (rect: TreemapRect): string => {
    if (rect.isAggregated) return "#334155";
    if (isExtActive && rect.item && rect.item.matched_size > 0) {
      return extAccentColor;
    }
    if (rect.item && !rect.isDir) {
      return CATEGORY_COLORS[rect.item.category].hex;
    }
    return FOLDER_PALETTE[rect.colorIndex % FOLDER_PALETTE.length];
  };

  const getTooltipStyle = (): React.CSSProperties => {
    if (!hovered) return { display: "none" };
    const pad = 16;
    const estW = 320;
    const estH = 140;
    let left = hovered.clientX + pad;
    let top = hovered.clientY + pad;
    if (left + estW > window.innerWidth - 12) {
      left = Math.max(12, hovered.clientX - estW - pad);
    }
    if (top + estH > window.innerHeight - 12) {
      top = Math.max(12, hovered.clientY - estH - pad);
    }
    return { left, top };
  };

  return (
    <div className="relative flex-1 w-full h-full overflow-hidden rounded-xl bg-[#0b0f17] border border-slate-800/80 select-none">
      <div ref={containerRef} className="w-full h-full relative">
        {rects.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-500 gap-2 p-6 text-center">
            <Folder className="w-10 h-10 opacity-40" />
            <p className="text-sm">
              {isExtActive ? t.noMatchingFiles : t.emptyFolder}
            </p>
          </div>
        ) : (
          rects.map((rect) => {
            const baseColor = getBlockColor(rect);
            const isHovered = hovered?.rect.id === rect.id;
            const isDimmed =
              isExtActive &&
              extMode === "highlight" &&
              (!rect.item || rect.item.matched_size === 0);
            const isHighlightedMatch =
              isExtActive &&
              extMode === "highlight" &&
              !!rect.item &&
              rect.item.matched_size > 0;

            const showLabel = rect.width >= 58 && rect.height >= 26;
            const showSize = rect.width >= 68 && rect.height >= 44;
            const showPercent = rect.width >= 96 && rect.height >= 64;
            const gap = 2;

            return (
              <div
                key={rect.id}
                onMouseMove={(e) => {
                  setHovered({
                    rect,
                    clientX: e.clientX,
                    clientY: e.clientY,
                  });
                }}
                onMouseLeave={() => setHovered(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  setContextMenu(null);
                  if (rect.item && rect.isDir) {
                    onDrillDown(rect.item.id);
                  } else if (rect.item && !rect.isDir) {
                    setContextMenu({
                      x: Math.min(e.clientX, window.innerWidth - 230),
                      y: Math.min(e.clientY, window.innerHeight - 160),
                      item: rect.item,
                    });
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (rect.item) {
                    setContextMenu({
                      x: Math.min(e.clientX, window.innerWidth - 230),
                      y: Math.min(e.clientY, window.innerHeight - 160),
                      item: rect.item,
                    });
                  }
                }}
                style={{
                  position: "absolute",
                  left: rect.x + gap / 2,
                  top: rect.y + gap / 2,
                  width: Math.max(0, rect.width - gap),
                  height: Math.max(0, rect.height - gap),
                  background: `linear-gradient(155deg, ${baseColor}d9 0%, ${baseColor}99 100%)`,
                  opacity: isDimmed ? 0.2 : 1,
                  boxShadow: isHovered
                    ? `inset 0 0 0 1.5px rgba(255,255,255,0.9), 0 4px 18px rgba(0,0,0,0.45)`
                    : isHighlightedMatch
                    ? `inset 0 0 0 1.5px rgba(255,255,255,0.55)`
                    : `inset 0 1px 0 rgba(255,255,255,0.18)`,
                  zIndex: isHovered ? 10 : isHighlightedMatch ? 3 : 1,
                }}
                className={`rounded-[5px] overflow-hidden transition-[filter,box-shadow,opacity] duration-150 ${
                  rect.isDir
                    ? "cursor-pointer"
                    : rect.item
                    ? "cursor-context-menu"
                    : "cursor-default"
                } ${isHovered ? "brightness-115" : "brightness-100"}`}
              >
                {showLabel && (
                  <div className="p-1.5 h-full flex flex-col justify-between overflow-hidden pointer-events-none">
                    <div className="flex items-center gap-1 min-w-0">
                      {rect.isDir ? (
                        <Folder className="w-3.5 h-3.5 shrink-0 text-white/90" />
                      ) : rect.item ? (
                        <File className="w-3 h-3 shrink-0 text-white/80" />
                      ) : null}
                      <span className="text-[11px] font-semibold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                        {rect.label}
                      </span>
                    </div>
                    {showSize && (
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-[11px] font-medium text-white/90 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                          {formatBytes(
                            isHighlightedMatch && rect.item
                              ? rect.item.matched_size
                              : rect.size
                          )}
                        </span>
                        {showPercent && (
                          <span className="text-[10px] text-white/75 tabular-nums">
                            {rect.percent.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Floating Tooltip */}
      {hovered && !contextMenu && (
        <div
          style={getTooltipStyle()}
          className="fixed z-50 pointer-events-none w-[320px] rounded-xl bg-[#0d121d]/95 backdrop-blur-md border border-slate-700/80 shadow-2xl p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {hovered.rect.isDir ? (
                <Folder className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              ) : (
                <File className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              )}
              <span className="font-semibold text-slate-100 truncate">
                {hovered.rect.label}
              </span>
            </div>
            <span className="font-bold text-sky-300 tabular-nums shrink-0">
              {formatBytes(hovered.rect.size)}
            </span>
          </div>

          {hovered.rect.item && (
            <p className="text-[11px] text-slate-400 break-all line-clamp-2 mb-2 font-mono">
              {hovered.rect.item.path}
            </p>
          )}

          {isExtActive &&
            hovered.rect.item &&
            hovered.rect.item.matched_size > 0 && (
              <div className="mb-1.5 px-2 py-1 rounded-md bg-sky-500/10 border border-sky-500/25 text-[11px] text-sky-300 flex items-center justify-between">
                <span>
                  {EXTENSION_PRESETS[extFilter].badge} ({t.extMatchedSummary})
                </span>
                <span className="font-semibold tabular-nums">
                  {formatBytes(hovered.rect.item.matched_size)} (
                  {hovered.rect.item.matched_files})
                </span>
              </div>
            )}

          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1.5 border-t border-slate-800">
            <span>{hovered.rect.percent.toFixed(2)}%</span>
            {hovered.rect.item?.is_dir ? (
              <span>
                {formatNumber(hovered.rect.item.file_count, lang)} {t.files} •{" "}
                {formatNumber(hovered.rect.item.dir_count, lang)} {t.folders}
              </span>
            ) : hovered.rect.item ? (
              <span>{t.categories[hovered.rect.item.category]}</span>
            ) : (
              <span>
                {hovered.rect.aggregatedCount} {t.itemsCount}
              </span>
            )}
          </div>

          {hovered.rect.item && (
            <div className="mt-1.5 text-[10px] text-sky-400/90 flex items-center justify-between">
              <span>{hovered.rect.isDir ? t.clickToOpen : ""}</span>
              <span className="text-slate-500">{t.rightClickActions}</span>
            </div>
          )}
        </div>
      )}

      {/* Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-56 rounded-xl bg-[#131926] border border-slate-700/90 shadow-2xl py-1.5 text-xs"
        >
          <div className="px-3 py-1.5 border-b border-slate-800 mb-1">
            <div className="font-semibold text-slate-100 truncate">
              {contextMenu.item.name}
            </div>
            <div className="text-[11px] text-slate-400 tabular-nums">
              {formatBytes(contextMenu.item.size)}
            </div>
          </div>

          {contextMenu.item.is_dir && (
            <button
              onClick={() => {
                onDrillDown(contextMenu.item.id);
                setContextMenu(null);
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-left text-slate-200 hover:bg-sky-500/15 hover:text-sky-300 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{t.clickToOpen}</span>
            </button>
          )}

          <button
            onClick={() => {
              onReveal(contextMenu.item.path);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2 text-left text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
            <span>{t.revealInExplorer}</span>
          </button>

          <button
            onClick={() => {
              onCopyPath(contextMenu.item.path);
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 flex items-center gap-2 text-left text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-slate-400" />
            <span>{t.copyPath}</span>
          </button>

          <div className="my-1 border-t border-slate-800" />

          {contextMenu.item.protection === "protected" ? (
            <div
              title={t.protectedTooltip}
              className="w-full px-3 py-2 flex items-center gap-2 text-slate-500 cursor-not-allowed"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-amber-500/70" />
              <span className="truncate">{t.protectedTooltip}</span>
            </div>
          ) : (
            <button
              onClick={() => {
                const it = contextMenu.item;
                setContextMenu(null);
                onRequestTrash({
                  id: it.id,
                  name: it.name,
                  path: it.path,
                  size: it.size,
                  isDir: it.is_dir,
                  protection: it.protection,
                });
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-left text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.moveToTrash}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
