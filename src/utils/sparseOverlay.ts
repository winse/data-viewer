import { areCellValuesEqual } from './inlineCellEditor';

/**
 * Sparse Edit Overlay for non-destructive staging edits over read-only binary datasets
 * (Parquet / Avro) in both Client Mode and Host Streaming Mode.
 */

export type SerializedEditOverlay = Record<number, Record<string, unknown>>;

export interface CellPatch {
  rowIndex: number;
  column: string;
  value: unknown;
}

export function cloneOverlay(overlay: SerializedEditOverlay): SerializedEditOverlay {
  const next: SerializedEditOverlay = {};
  for (const [rowKey, cols] of Object.entries(overlay)) {
    next[Number(rowKey)] = { ...cols };
  }
  return next;
}

/**
 * Applies a batch of cell patches onto an existing overlay, automatically pruning
 * entries that revert back to the original base value when `baseValueLookup` is provided.
 */
export function applyCellPatches(
  overlay: SerializedEditOverlay,
  patches: CellPatch[],
  baseValueLookup?: (rowIndex: number, column: string) => unknown,
): SerializedEditOverlay {
  if (patches.length === 0) return overlay;
  const next = cloneOverlay(overlay);
  for (const { rowIndex, column, value } of patches) {
    if (rowIndex < 0) continue;
    const baseVal = baseValueLookup ? baseValueLookup(rowIndex, column) : undefined;
    if (baseValueLookup !== undefined && areCellValuesEqual(baseVal, value)) {
      if (next[rowIndex]) {
        delete next[rowIndex][column];
        if (Object.keys(next[rowIndex]).length === 0) {
          delete next[rowIndex];
        }
      }
    } else {
      if (!next[rowIndex]) next[rowIndex] = {};
      next[rowIndex][column] = value;
    }
  }
  return next;
}

export function countOverlayCells(overlay: SerializedEditOverlay): number {
  let count = 0;
  for (const cols of Object.values(overlay)) {
    count += Object.keys(cols).length;
  }
  return count;
}

export function isCellModified(
  overlay: SerializedEditOverlay | undefined,
  globalRowIndex: number,
  column: string,
): boolean {
  if (!overlay) return false;
  const rowPatch = overlay[globalRowIndex];
  return Boolean(rowPatch && Object.prototype.hasOwnProperty.call(rowPatch, column));
}

/**
 * Merges a sparse overlay onto a slice of rows starting at `sliceStartOffset`.
 */
export function mergeRowsWithOverlay(
  rows: Record<string, unknown>[],
  overlay: SerializedEditOverlay | undefined,
  sliceStartOffset = 0,
): Record<string, unknown>[] {
  if (!overlay || Object.keys(overlay).length === 0) return rows;
  let mutated = false;
  const out = rows.map((row, idx) => {
    const patch = overlay[sliceStartOffset + idx];
    if (!patch) return row;
    mutated = true;
    return { ...row, ...patch };
  });
  return mutated ? out : rows;
}
