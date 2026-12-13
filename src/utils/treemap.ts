import { NodeItem } from "../types";

export interface TreemapRect {
  id: string;
  item: NodeItem | null; // null if aggregated "other smaller items"
  label: string;
  size: number;
  percent: number;
  isDir: boolean;
  isAggregated: boolean;
  aggregatedCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
  colorIndex: number;
}

interface WeightedEntry {
  id: string;
  item: NodeItem | null;
  label: string;
  size: number;
  percent: number;
  isDir: boolean;
  isAggregated: boolean;
  aggregatedCount: number;
  colorIndex: number;
  area: number;
}

function worstAspectRatio(row: WeightedEntry[], sideLength: number): number {
  if (row.length === 0 || sideLength <= 0) return Infinity;
  let sum = 0;
  let maxA = 0;
  let minA = Infinity;
  for (const r of row) {
    sum += r.area;
    if (r.area > maxA) maxA = r.area;
    if (r.area < minA) minA = r.area;
  }
  if (minA <= 0 || sum <= 0) return Infinity;
  const s2 = sideLength * sideLength;
  const sum2 = sum * sum;
  return Math.max((s2 * maxA) / sum2, sum2 / (s2 * minA));
}

/**
 * Bruls, Huizing, van Wijk squarified treemap layout.
 */
export function computeSquarifiedTreemap(
  children: NodeItem[],
  width: number,
  height: number,
  otherLabel: string,
  maxBlocks = 64
): TreemapRect[] {
  if (width <= 2 || height <= 2 || children.length === 0) return [];

  const nonZero = children.filter((c) => c.size > 0);
  if (nonZero.length === 0) return [];

  const totalSize = nonZero.reduce((acc, c) => acc + c.size, 0);
  if (totalSize <= 0) return [];

  // Keep top N blocks and aggregate the tail if there are many tiny items
  const entries: Omit<WeightedEntry, "area">[] = [];
  if (nonZero.length > maxBlocks) {
    const head = nonZero.slice(0, maxBlocks - 1);
    const tail = nonZero.slice(maxBlocks - 1);
    head.forEach((item, idx) => {
      entries.push({
        id: String(item.id),
        item,
        label: item.name,
        size: item.size,
        percent: (item.size / totalSize) * 100,
        isDir: item.is_dir,
        isAggregated: false,
        aggregatedCount: 0,
        colorIndex: idx,
      });
    });
    const tailSize = tail.reduce((acc, c) => acc + c.size, 0);
    if (tailSize > 0) {
      entries.push({
        id: "__other__",
        item: null,
        label: `${otherLabel} (${tail.length})`,
        size: tailSize,
        percent: (tailSize / totalSize) * 100,
        isDir: false,
        isAggregated: true,
        aggregatedCount: tail.length,
        colorIndex: maxBlocks,
      });
    }
  } else {
    nonZero.forEach((item, idx) => {
      entries.push({
        id: String(item.id),
        item,
        label: item.name,
        size: item.size,
        percent: (item.size / totalSize) * 100,
        isDir: item.is_dir,
        isAggregated: false,
        aggregatedCount: 0,
        colorIndex: idx,
      });
    });
  }

  const totalArea = width * height;
  const weighted: WeightedEntry[] = entries.map((e) => ({
    ...e,
    area: (e.size / totalSize) * totalArea,
  }));

  const result: TreemapRect[] = [];
  let rx = 0;
  let ry = 0;
  let rw = width;
  let rh = height;
  let idx = 0;

  while (idx < weighted.length) {
    const shortSide = Math.min(rw, rh);
    if (shortSide <= 0.5) break;

    const row: WeightedEntry[] = [weighted[idx]];
    idx++;

    while (idx < weighted.length) {
      const next = weighted[idx];
      const currentWorst = worstAspectRatio(row, shortSide);
      const nextWorst = worstAspectRatio([...row, next], shortSide);
      if (nextWorst <= currentWorst) {
        row.push(next);
        idx++;
      } else {
        break;
      }
    }

    const rowArea = row.reduce((acc, e) => acc + e.area, 0);
    if (rw >= rh) {
      // Lay out vertically along the left edge
      const colWidth = rowArea / rh;
      let cy = ry;
      for (const e of row) {
        const cellH = colWidth > 0 ? e.area / colWidth : 0;
        result.push({
          id: e.id,
          item: e.item,
          label: e.label,
          size: e.size,
          percent: e.percent,
          isDir: e.isDir,
          isAggregated: e.isAggregated,
          aggregatedCount: e.aggregatedCount,
          x: rx,
          y: cy,
          width: Math.max(0, colWidth),
          height: Math.max(0, cellH),
          colorIndex: e.colorIndex,
        });
        cy += cellH;
      }
      rx += colWidth;
      rw = Math.max(0, rw - colWidth);
    } else {
      // Lay out horizontally along the top edge
      const rowHeight = rowArea / rw;
      let cx = rx;
      for (const e of row) {
        const cellW = rowHeight > 0 ? e.area / rowHeight : 0;
        result.push({
          id: e.id,
          item: e.item,
          label: e.label,
          size: e.size,
          percent: e.percent,
          isDir: e.isDir,
          isAggregated: e.isAggregated,
          aggregatedCount: e.aggregatedCount,
          x: cx,
          y: ry,
          width: Math.max(0, cellW),
          height: Math.max(0, rowHeight),
          colorIndex: e.colorIndex,
        });
        cx += cellW;
      }
      ry += rowHeight;
      rh = Math.max(0, rh - rowHeight);
    }
  }

  return result;
}
