import React, { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  File,
  Folder,
  FolderOpen,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { ExtensionFilterKey, Lang, NodeItem, NodeView } from "../types";
import {
  CATEGORY_COLORS,
  EXTENSION_PRESETS,
  formatBytes,
  translations,
} from "../i18n";

interface FolderTreeProps {
  items: NodeItem[];
  selectedNodeId: number;
  lang: Lang;
  extFilter: ExtensionFilterKey;
  extMode: "highlight" | "filter";
  onSelectFolder: (nodeId: number) => void;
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

export const FolderTree: React.FC<FolderTreeProps> = ({
  items,
  selectedNodeId,
  lang,
  extFilter,
  extMode,
  onSelectFolder,
  onReveal,
  onCopyPath,
  onRequestTrash,
}) => {
  const t = translations[lang];
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [loadedChildren, setLoadedChildren] = useState<
    Record<number, NodeItem[]>
  >({});

  // Clear cached expanded children when extension filter changes so matched_size refreshes
  useEffect(() => {
    setExpanded({});
    setLoadedChildren({});
  }, [extFilter]);

  const isExtActive = extFilter !== "all";
  const activeExts = EXTENSION_PRESETS[extFilter].extensions;
  const extColor = EXTENSION_PRESETS[extFilter].color;

  const toggleExpand = useCallback(
    async (e: React.MouseEvent, node: NodeItem) => {
      e.stopPropagation();
      if (!node.is_dir) return;
      const isOpen = !!expanded[node.id];
      if (isOpen) {
        setExpanded((prev) => ({ ...prev, [node.id]: false }));
        return;
      }
      setExpanded((prev) => ({ ...prev, [node.id]: true }));
      if (!loadedChildren[node.id]) {
        try {
          const view = await invoke<NodeView>("get_node_view", {
            nodeId: node.id,
            limit: 60,
            extensions: activeExts.length > 0 ? activeExts : null,
          });
          setLoadedChildren((prev) => ({
            ...prev,
            [node.id]: view.children,
          }));
        } catch {
          // ignore
        }
      }
    },
    [activeExts, expanded, loadedChildren]
  );

  const visibleItems =
    isExtActive && extMode === "filter"
      ? items.filter((it) => it.matched_size > 0)
      : items;

  const renderRow = (item: NodeItem, depth: number) => {
    if (isExtActive && extMode === "filter" && item.matched_size === 0) {
      return null;
    }

    const isOpen = !!expanded[item.id];
    const isSelected = item.id === selectedNodeId;
    const isMatch = isExtActive && item.matched_size > 0;
    const isDimmed = isExtActive && extMode === "highlight" && !isMatch;
    const barPct = Math.max(1, Math.min(100, item.percent_of_parent));
    const catColor = isMatch
      ? extColor
      : item.is_dir
      ? "#38bdf8"
      : CATEGORY_COLORS[item.category].hex;

    return (
      <React.Fragment key={item.id}>
        <div
          onClick={() => {
            if (item.is_dir) onSelectFolder(item.id);
          }}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          className={`group flex items-center gap-1.5 pr-2 py-1.5 rounded-lg text-xs transition-all ${
            item.is_dir ? "cursor-pointer" : "cursor-default"
          } ${isDimmed ? "opacity-35" : "opacity-100"} ${
            isSelected
              ? "bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/30"
              : "hover:bg-slate-800/65 text-slate-200"
          }`}
        >
          <button
            type="button"
            onClick={(e) => toggleExpand(e, item)}
            className={`w-4 h-4 flex items-center justify-center shrink-0 rounded hover:bg-slate-700/60 ${
              item.is_dir ? "text-slate-400 cursor-pointer" : "invisible"
            }`}
          >
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {item.is_dir ? (
            isOpen ? (
              <FolderOpen
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: isMatch ? extColor : "#38bdf8" }}
              />
            ) : (
              <Folder
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: isMatch ? extColor : "#38bdf8" }}
              />
            )
          ) : (
            <File
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: catColor }}
            />
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium" title={item.path}>
                {item.name}
              </span>
              <span className="text-[11px] font-semibold text-slate-300 tabular-nums shrink-0">
                {formatBytes(isMatch ? item.matched_size : item.size)}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <div className="flex-1 h-1 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${barPct}%`,
                    backgroundColor: catColor,
                  }}
                />
              </div>
              <span className="text-[10px] text-slate-500 tabular-nums w-9 text-right shrink-0">
                {item.percent_of_parent.toFixed(1)}%
              </span>
            </div>
          </div>

          <div className="hidden group-hover:flex items-center gap-0.5 shrink-0 ml-1">
            <button
              type="button"
              title={t.revealInExplorer}
              onClick={(e) => {
                e.stopPropagation();
                onReveal(item.path);
              }}
              className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-sky-300 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={t.copyPath}
              onClick={(e) => {
                e.stopPropagation();
                onCopyPath(item.path);
              }}
              className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            {item.protection === "protected" ? (
              <span
                title={t.protectedTooltip}
                className="p-1 text-amber-500/60 cursor-not-allowed"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
              </span>
            ) : (
              <button
                type="button"
                title={
                  item.protection === "warn" ? t.warnTooltip : t.moveToTrash
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestTrash({
                    id: item.id,
                    name: item.name,
                    path: item.path,
                    size: item.size,
                    isDir: item.is_dir,
                    protection: item.protection,
                  });
                }}
                className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {isOpen &&
          loadedChildren[item.id]?.map((child) => renderRow(child, depth + 1))}
      </React.Fragment>
    );
  };

  return (
    <div className="flex flex-col h-full rounded-xl bg-[#0e131e] border border-slate-800/80 overflow-hidden">
      <div className="px-3 py-2.5 border-b border-slate-800/80 flex items-center justify-between shrink-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          {t.folderTree}
        </span>
        <span className="text-[11px] text-slate-500 tabular-nums">
          {visibleItems.length} {t.itemsCount}
        </span>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {visibleItems.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500 p-4 text-center">
            {isExtActive ? t.noMatchingFiles : t.emptyFolder}
          </div>
        ) : (
          visibleItems.map((item) => renderRow(item, 0))
        )}
      </div>
    </div>
  );
};
