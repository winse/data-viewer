import {
  Button,
  ButtonGroup,
  InputGroup,
  Menu,
  MenuDivider,
  MenuItem,
  Popover,
  Position,
  Tag,
} from '@blueprintjs/core';
import {
  Cell,
  Column,
  ColumnHeaderCell,
  RowHeaderCell,
  Table,
  type MenuContext,
  type Region,
} from '@blueprintjs/table';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import type { ColumnStatsResult, SortSpec, ViewerDataMode, VscodeRpcClient } from '../protocol/rpc';
import { isEditableElement, useEditCommands } from '../shell/useEditCommands';
import {
  formatAsCSV,
  formatAsJSON,
  formatAsMarkdownTable,
  formatAsSqlIn,
  formatAsTSV,
} from '../utils/copyFormats';
import { classifyCellValue, computeColumnStats } from '../utils/dataUtils';
import {
  areCellValuesEqual,
  canInlineEditCell,
  formatValueForInlineEdit,
  parseInlineEditValue,
  resolveColumnTypeHint,
} from '../utils/inlineCellEditor';
import {
  isCellModified,
  type CellPatch,
  type SerializedEditOverlay,
} from '../utils/sparseOverlay';
import { coercePastedValue, parseDelimitedBlock } from '../utils/tsvParser';
import { CellPreviewPanel } from './CellPreviewPanel';
import { ColumnProfilePanel } from './ColumnProfilePanel';
import { Pagination } from './Pagination';

const MAX_SYNC_COPY_CELLS = 10000;

type CommitNavDirection = 'none' | 'down' | 'up' | 'nextCol' | 'prevCol';

interface InlineCellEditorProps {
  initialRawValue: unknown;
  typeHint: string;
  onCommit: (nextValue: unknown, nav: CommitNavDirection) => void;
  onCancel: () => void;
  onInvalid?: (errorMsg: string) => void;
}

const InlineCellEditor: React.FC<InlineCellEditorProps> = ({
  initialRawValue,
  typeHint,
  onCommit,
  onCancel,
  onInvalid,
}) => {
  const [draft, setDraft] = useState<string>(() => formatValueForInlineEdit(initialRawValue));
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);
  const finishedRef = useRef(false);

  const isBooleanHint =
    typeof initialRawValue === 'boolean' ||
    (!typeHint.includes('|') && (typeHint === 'boolean' || typeHint === 'bool'));

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const attemptCommit = (nav: CommitNavDirection, overrideValue?: { value: unknown }) => {
    if (finishedRef.current) return;
    if (overrideValue !== undefined) {
      finishedRef.current = true;
      onCommit(overrideValue.value, nav);
      return;
    }
    const parsed = parseInlineEditValue(draft, initialRawValue, typeHint);
    if (!parsed.ok) {
      const msg = parsed.error || 'Invalid value';
      setError(msg);
      onInvalid?.(msg);
      return;
    }
    finishedRef.current = true;
    onCommit(parsed.value, nav);
  };

  const handleCancel = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onCancel();
  };

  return (
    <div
      className={`dv-inline-editor-wrap ${error ? 'is-invalid' : ''}`}
      title={error || undefined}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <input
        ref={inputRef}
        type="text"
        className="dv-inline-cell-input"
        value={draft}
        spellCheck={false}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          // Never hijack Enter/Escape while CJK IME is composing characters
          if (e.nativeEvent.isComposing || isComposingRef.current) {
            e.stopPropagation();
            return;
          }

          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            handleCancel();
            return;
          }

          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            attemptCommit(e.shiftKey ? 'up' : 'down');
            return;
          }

          if (e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            attemptCommit(e.shiftKey ? 'prevCol' : 'nextCol');
            return;
          }

          // Quick shortcut Ctrl/Cmd+Backspace -> Set to NULL
          if (e.key === 'Backspace' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            e.stopPropagation();
            attemptCommit('none', { value: null });
            return;
          }

          // Allow Ctrl/Cmd+C/V/X/Z/Y to bubble to window so useEditCommands Host RPC fallback works;
          // isolate non-modifier keys from BlueprintJS Table grid hotkeys.
          if (!e.ctrlKey && !e.metaKey) {
            e.stopPropagation();
          }
        }}
        onBlur={() => {
          if (finishedRef.current) return;
          const parsed = parseInlineEditValue(draft, initialRawValue, typeHint);
          if (parsed.ok) {
            finishedRef.current = true;
            onCommit(parsed.value, 'none');
          } else {
            finishedRef.current = true;
            onCancel();
          }
        }}
      />
      {isBooleanHint && (
        <button
          type="button"
          className="dv-inline-bool-btn"
          title="Toggle true / false"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            const nextBool = draft.trim().toLowerCase() !== 'true';
            attemptCommit('none', { value: nextBool });
          }}
        >
          ⇄
        </button>
      )}
      <button
        type="button"
        className="dv-inline-null-btn"
        title="Set to NULL (Ctrl/Cmd+Backspace)"
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          attemptCommit('none', { value: null });
        }}
      >
        NULL
      </button>
    </div>
  );
};

export interface DataTableProps {
  records: Record<string, unknown>[];
  header: string[];
  filteredRecords: Record<string, unknown>[];
  schema?: unknown;
  enablePreview?: boolean;
  mode?: ViewerDataMode;
  totalMatched?: number;
  page?: number;
  pageSize?: number;
  sort?: SortSpec | null;
  filters?: Record<string, string>;
  search?: string;
  expression?: string;
  expressionError?: string | null;
  pinnedCount?: number;
  stagingEditMode?: boolean;
  editOverlay?: SerializedEditOverlay;
  modifiedCellCount?: number;
  rpcClient?: VscodeRpcClient | null;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  onSortChange?: (sort: SortSpec | null) => void;
  onColumnFilterChange?: (column: string, value: string) => void;
  onSearchChange?: (search: string) => void;
  onExpressionChange?: (expr: string) => void;
  onClearFilters?: () => void;
  onPinnedCountChange?: (count: number) => void;
  onStagingEditModeChange?: (enabled: boolean) => void;
  onApplyStagedPatches?: (patches: CellPatch[], label: string) => void;
  onResetStagedEdits?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onNotifyToast?: (msg: string) => void;
  onCopyToClipboard?: (text: string, toastLabel?: string) => Promise<void>;
  onReadFromClipboard?: () => Promise<string>;
  onFetchColumnStats?: (column: string) => Promise<ColumnStatsResult>;
  onStreamExport?: (format: 'csv' | 'json' | 'jsonl', scope: 'filtered' | 'all') => void;
}

export const DataTable: React.FC<DataTableProps> = ({
  records,
  header,
  filteredRecords,
  schema,
  enablePreview = true,
  mode = 'client',
  totalMatched,
  page: controlledPage,
  pageSize: controlledPageSize,
  sort: controlledSort,
  filters: controlledFilters,
  search: controlledSearch,
  expression: controlledExpression,
  expressionError,
  pinnedCount: controlledPinnedCount,
  stagingEditMode: controlledStagingEditMode,
  editOverlay,
  modifiedCellCount = 0,
  rpcClient,
  onPageChange,
  onPageSizeChange,
  onSortChange,
  onColumnFilterChange,
  onSearchChange,
  onExpressionChange,
  onClearFilters,
  onPinnedCountChange,
  onStagingEditModeChange,
  onApplyStagedPatches,
  onResetStagedEdits,
  onUndo,
  onRedo,
  onNotifyToast,
  onCopyToClipboard,
  onReadFromClipboard,
  onFetchColumnStats,
  onStreamExport,
}) => {
  const { t } = useI18n();
  const [localPage, setLocalPage] = useState(0);
  const [localPageSize, setLocalPageSize] = useState(100);
  const [localSearch, setLocalSearch] = useState('');
  const [localExpr, setLocalExpr] = useState('');
  const [localPinned, setLocalPinned] = useState(0);
  const [localEditMode, setLocalEditMode] = useState(false);
  const [activeInput, setActiveInput] = useState<'search' | 'filter' | null>(null);
  const [columnWidths, setColumnWidths] = useState<number[]>([]);
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number } | null>(null);
  const [selectedRegions, setSelectedRegions] = useState<Region[]>([]);
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [profileStats, setProfileStats] = useState<ColumnStatsResult | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const page = controlledPage ?? localPage;
  const pageSize = controlledPageSize ?? localPageSize;
  const search = controlledSearch ?? localSearch;
  const expression = controlledExpression ?? localExpr;
  const pinnedCount = controlledPinnedCount ?? localPinned;
  const stagingEditMode = controlledStagingEditMode ?? localEditMode;

  const [searchDraft, setSearchDraft] = useState(search);
  const [exprDraft, setExprDraft] = useState(expression);

  useEffect(() => {
    setSearchDraft(search);
  }, [search]);

  useEffect(() => {
    setExprDraft(expression);
  }, [expression]);

  const columnTypeHints = useMemo(
    () => Object.fromEntries(header.map((col) => [col, resolveColumnTypeHint(schema, col)])),
    [schema, header],
  );

  const setEditMode = useCallback(
    (enabled: boolean) => {
      if (onStagingEditModeChange) onStagingEditModeChange(enabled);
      else setLocalEditMode(enabled);
      if (!enabled) setEditingCell(null);
    },
    [onStagingEditModeChange],
  );

  const updatePinnedCount = (count: number) => {
    if (onPinnedCountChange) onPinnedCountChange(count);
    else setLocalPinned(count);
  };

  const toggleStagingEditMode = () => {
    setEditMode(!stagingEditMode);
  };

  const updateSearch = (value: string) => {
    if (onSearchChange) onSearchChange(value);
    else setLocalSearch(value);
  };

  const updateExpression = (value: string) => {
    if (onExpressionChange) onExpressionChange(value);
    else setLocalExpr(value);
  };

  const handleSearchToggle = () => {
    if (activeInput === 'search') {
      updateSearch('');
      setActiveInput(null);
    } else {
      if (activeInput === 'filter') updateExpression('');
      setActiveInput('search');
    }
  };

  const handleFilterToggle = () => {
    if (activeInput === 'filter') {
      updateExpression('');
      setActiveInput(null);
    } else {
      if (activeInput === 'search') updateSearch('');
      setActiveInput('filter');
    }
  };

  const handleClearAll = () => {
    if (onClearFilters) onClearFilters();
    else {
      updateSearch('');
      updateExpression('');
    }
    setActiveInput(null);
  };

  const pageRows = useMemo(() => {
    if (mode === 'streaming') return records;
    const start = page * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [mode, records, filteredRecords, page, pageSize]);

  const effectiveTotal = totalMatched ?? filteredRecords.length;

  // Exit inline edit cleanly whenever page, sort, or query filters shift row indices
  useEffect(() => {
    setEditingCell(null);
  }, [page, pageSize, controlledSort, search, expression, controlledFilters]);

  // Auto-reveal Search / Expression toolbar input when Undo/Redo restores a non-empty query
  useEffect(() => {
    if (search && activeInput !== 'search') {
      setActiveInput('search');
    } else if (!search && expression && activeInput !== 'filter') {
      setActiveInput('filter');
    }
  }, [search, expression]);

  useEffect(() => {
    setColumnWidths((prev) =>
      header.map((col, i) => prev[i] ?? Math.min(260, Math.max(120, col.length * 10 + 48))),
    );
  }, [header]);

  const startInlineEdit = useCallback(
    (rowIdx: number, colIdx: number) => {
      if (rowIdx < 0 || rowIdx >= pageRows.length || colIdx < 0 || colIdx >= header.length) return;
      const colName = header[colIdx];
      const rawVal = pageRows[rowIdx]?.[colName];
      const hint = columnTypeHints[colName] || '';

      if (!canInlineEditCell(rawVal, hint)) {
        onNotifyToast?.(t('edit.binaryUnsupported'));
        setSelectedCell({ row: rowIdx, col: colIdx });
        if (enablePreview) setPreviewOpen(true);
        return;
      }

      if (!stagingEditMode) {
        setEditMode(true);
      }
      setSelectedCell({ row: rowIdx, col: colIdx });
      setEditingCell({ row: rowIdx, col: colIdx });
    },
    [pageRows, header, columnTypeHints, stagingEditMode, setEditMode, onNotifyToast, t, enablePreview],
  );

  // Support pressing F2 or Enter on a selected cell to start inline editing
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (editingCell) return;
      if (!selectedCell) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableElement(document.activeElement)) return;

      if (e.key === 'F2' || e.key === 'Enter') {
        e.preventDefault();
        startInlineEdit(selectedCell.row, selectedCell.col);
      }
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [editingCell, selectedCell, startInlineEdit]);

  const findAdjacentEditableCell = useCallback(
    (startRow: number, startCol: number, step: 1 | -1): { row: number; col: number } | null => {
      if (pageRows.length === 0 || header.length === 0) return null;
      const totalCells = pageRows.length * header.length;
      let flat = startRow * header.length + startCol + step;
      while (flat >= 0 && flat < totalCells) {
        const r = Math.floor(flat / header.length);
        const c = flat % header.length;
        const colName = header[c];
        if (canInlineEditCell(pageRows[r]?.[colName], columnTypeHints[colName] || '')) {
          return { row: r, col: c };
        }
        flat += step;
      }
      return null;
    },
    [pageRows, header, columnTypeHints],
  );

  const handleCommitInlineCell = useCallback(
    (rowIdx: number, colIdx: number, nextValue: unknown, nav: CommitNavDirection) => {
      const colName = header[colIdx];
      const currentVal = pageRows[rowIdx]?.[colName];
      const globalRowIdx = page * pageSize + rowIdx;

      if (colName && !areCellValuesEqual(currentVal, nextValue)) {
        onApplyStagedPatches?.(
          [{ rowIndex: globalRowIdx, column: colName, value: nextValue }],
          `Edit ${colName} [Row #${globalRowIdx + 1}]`,
        );
      }

      if (nav === 'nextCol' || nav === 'prevCol') {
        const nextTarget = findAdjacentEditableCell(rowIdx, colIdx, nav === 'nextCol' ? 1 : -1);
        if (nextTarget) {
          setSelectedCell(nextTarget);
          setEditingCell(nextTarget);
          return;
        }
      } else if (nav === 'down' || nav === 'up') {
        const nextRow = Math.max(0, Math.min(pageRows.length - 1, rowIdx + (nav === 'down' ? 1 : -1)));
        setSelectedCell({ row: nextRow, col: colIdx });
      }

      setEditingCell(null);
    },
    [header, pageRows, page, pageSize, onApplyStagedPatches, findAdjacentEditableCell],
  );

  const copyText = useCallback(
    (text: string, label?: string) => {
      const toastMsg = label ? `Copied ${label}` : undefined;
      if (onCopyToClipboard) {
        void onCopyToClipboard(text, toastMsg);
        return;
      }
      if (window.vscode) {
        window.vscode.postMessage({ type: 'copyToClipboard', data: text });
        if (toastMsg) onNotifyToast?.(toastMsg);
      } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(text).catch(() => undefined);
        if (toastMsg) onNotifyToast?.(toastMsg);
      }
    },
    [onCopyToClipboard, onNotifyToast],
  );

  const getSelectionBounds = useCallback((): {
    rStart: number;
    rEnd: number;
    cStart: number;
    cEnd: number;
  } | null => {
    if (pageRows.length === 0 || header.length === 0) return null;
    if (selectedRegions.length > 0) {
      const r = selectedRegions[0];
      return {
        rStart: r.rows ? r.rows[0] : 0,
        rEnd: r.rows ? Math.min(pageRows.length - 1, r.rows[1]) : pageRows.length - 1,
        cStart: r.cols ? r.cols[0] : 0,
        cEnd: r.cols ? Math.min(header.length - 1, r.cols[1]) : header.length - 1,
      };
    }
    if (selectedCell) {
      return {
        rStart: selectedCell.row,
        rEnd: selectedCell.row,
        cStart: selectedCell.col,
        cEnd: selectedCell.col,
      };
    }
    return null;
  }, [selectedRegions, selectedCell, pageRows.length, header.length]);

  const getSelectedRowsAndCols = useCallback((): {
    rows: Record<string, unknown>[];
    cols: string[];
    exceededGuard: boolean;
  } => {
    const bounds = getSelectionBounds();
    if (!bounds) {
      const fallbackRows = pageRows.slice(
        0,
        Math.min(pageRows.length, Math.floor(MAX_SYNC_COPY_CELLS / Math.max(1, header.length))),
      );
      return { rows: fallbackRows, cols: header, exceededGuard: false };
    }
    const rowCount = bounds.rEnd - bounds.rStart + 1;
    const colCount = bounds.cEnd - bounds.cStart + 1;
    if (rowCount * colCount > MAX_SYNC_COPY_CELLS) {
      return { rows: [], cols: [], exceededGuard: true };
    }
    return {
      rows: pageRows.slice(bounds.rStart, bounds.rEnd + 1),
      cols: header.slice(bounds.cStart, bounds.cEnd + 1),
      exceededGuard: false,
    };
  }, [getSelectionBounds, pageRows, header]);

  // Unified Copy Action (Ctrl/Cmd+C)
  const handleCopySelection = useCallback(() => {
    const { rows, cols, exceededGuard } = getSelectedRowsAndCols();
    if (exceededGuard) {
      onNotifyToast?.(t('edit.copyGuard'));
      return;
    }
    if (rows.length === 0 || cols.length === 0) return;
    const includeHeader = rows.length > 1 || cols.length > 1;
    copyText(formatAsTSV(rows, cols, includeHeader), `${rows.length}×${cols.length} TSV`);
  }, [getSelectedRowsAndCols, copyText, onNotifyToast, t]);

  // Unified Cut Action (Ctrl/Cmd+X -> Copy TSV + Set selection cells to NULL in Staging Edit Mode)
  const handleCutSelection = useCallback(() => {
    const bounds = getSelectionBounds();
    if (!bounds) return;
    if (!stagingEditMode) {
      onNotifyToast?.(t('edit.enableHint'));
      return;
    }
    const { rows, cols, exceededGuard } = getSelectedRowsAndCols();
    if (exceededGuard) {
      onNotifyToast?.(t('edit.copyGuard'));
      return;
    }
    if (rows.length > 0 && cols.length > 0) {
      copyText(formatAsTSV(rows, cols, rows.length > 1 || cols.length > 1));
    }
    const patches: CellPatch[] = [];
    const baseOffset = page * pageSize;
    for (let r = bounds.rStart; r <= bounds.rEnd; r += 1) {
      for (let c = bounds.cStart; c <= bounds.cEnd; c += 1) {
        const colName = header[c];
        if (colName) {
          patches.push({ rowIndex: baseOffset + r, column: colName, value: null });
        }
      }
    }
    onApplyStagedPatches?.(patches, `Cut ${patches.length} cell(s)`);
  }, [
    getSelectionBounds,
    stagingEditMode,
    getSelectedRowsAndCols,
    copyText,
    page,
    pageSize,
    header,
    onApplyStagedPatches,
    onNotifyToast,
    t,
  ]);

  // Unified Paste Action (Ctrl/Cmd+V -> Parse RFC 4180 TSV/CSV block & apply atomic patch)
  const handlePasteText = useCallback(
    (clipText: string) => {
      if (!clipText) return;
      if (!stagingEditMode) {
        onNotifyToast?.(t('edit.enableHint'));
        return;
      }
      const grid = parseDelimitedBlock(clipText);
      if (grid.length === 0) return;

      const anchor = getSelectionBounds() ?? { rStart: 0, rEnd: 0, cStart: 0, cEnd: 0 };
      const patches: CellPatch[] = [];
      const baseOffset = page * pageSize;
      let truncated = false;

      for (let r = 0; r < grid.length; r += 1) {
        const targetLocalRow = anchor.rStart + r;
        if (targetLocalRow >= pageRows.length) {
          truncated = true;
          break;
        }
        const rowCells = grid[r];
        for (let c = 0; c < rowCells.length; c += 1) {
          const targetColIdx = anchor.cStart + c;
          if (targetColIdx >= header.length) {
            truncated = true;
            break;
          }
          const colName = header[targetColIdx];
          const sampleVal = pageRows[targetLocalRow]?.[colName];
          const coerced = coercePastedValue(rowCells[c], sampleVal, columnTypeHints[colName]);
          patches.push({
            rowIndex: baseOffset + targetLocalRow,
            column: colName,
            value: coerced,
          });
        }
      }

      if (patches.length > 0) {
        const suffix = truncated ? ' (clipped to bounds)' : '';
        onApplyStagedPatches?.(patches, `Paste ${patches.length} cell(s)${suffix}`);
      }
    },
    [
      stagingEditMode,
      getSelectionBounds,
      page,
      pageSize,
      pageRows,
      header,
      columnTypeHints,
      onApplyStagedPatches,
      onNotifyToast,
      t,
    ],
  );

  // Register focus-isolated C/V/X/Z/Y & DOM copy/cut/paste commands
  useEditCommands({
    onCopy: handleCopySelection,
    onCut: handleCutSelection,
    onPaste: handlePasteText,
    onUndo,
    onRedo,
    rpc: rpcClient,
  });

  const autoFitColumn = useCallback(
    (colIndex: number) => {
      const colName = header[colIndex];
      if (!colName) return;
      let maxLen = colName.length + 4;
      for (const row of pageRows.slice(0, 100)) {
        const c = classifyCellValue(row[colName]);
        if (c.display.length > maxLen) maxLen = c.display.length;
      }
      const nextWidth = Math.min(480, Math.max(96, maxLen * 8 + 28));
      setColumnWidths((prev) => {
        const copy = [...prev];
        copy[colIndex] = nextWidth;
        return copy;
      });
    },
    [header, pageRows],
  );

  const openColumnProfile = useCallback(
    async (colName: string) => {
      setProfileLoading(true);
      try {
        const stats = onFetchColumnStats
          ? await onFetchColumnStats(colName)
          : computeColumnStats(filteredRecords, colName);
        setProfileStats(stats);
      } finally {
        setProfileLoading(false);
      }
    },
    [onFetchColumnStats, filteredRecords],
  );

  const handleSortClick = (colName: string) => {
    if (!onSortChange) return;
    if (controlledSort?.column === colName) {
      if (controlledSort.direction === 'asc') onSortChange({ column: colName, direction: 'desc' });
      else onSortChange(null);
    } else {
      onSortChange({ column: colName, direction: 'asc' });
    }
  };

  const renderCell = (rowIndex: number, colIndex: number) => {
    const colName = header[colIndex];
    const row = pageRows[rowIndex];
    const raw = row ? row[colName] : undefined;
    const classified = classifyCellValue(raw);
    const globalRowIdx = page * pageSize + rowIndex;
    const modified = isCellModified(editOverlay, globalRowIdx, colName);
    const isEditing = editingCell?.row === rowIndex && editingCell?.col === colIndex;

    if (isEditing) {
      return (
        <Cell
          interactive
          truncated={false}
          className={`dv-cell dv-cell-${classified.kind} is-editing ${modified ? 'is-modified' : ''}`}
        >
          <InlineCellEditor
            key={`editor-${globalRowIdx}-${colIndex}`}
            initialRawValue={raw}
            typeHint={columnTypeHints[colName] || ''}
            onCommit={(nextVal, nav) => handleCommitInlineCell(rowIndex, colIndex, nextVal, nav)}
            onCancel={() => setEditingCell(null)}
            onInvalid={(msg) => onNotifyToast?.(msg)}
          />
        </Cell>
      );
    }

    return (
      <Cell
        interactive
        tooltip={classified.display}
        className={`dv-cell dv-cell-${classified.kind} ${modified ? 'is-modified' : ''}`}
      >
        <div
          className="dv-cell-content"
          onClick={() => {
            setSelectedCell({ row: rowIndex, col: colIndex });
            if (enablePreview && !stagingEditMode && (classified.kind === 'binary' || classified.kind === 'nested')) {
              setPreviewOpen(true);
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            startInlineEdit(rowIndex, colIndex);
          }}
        >
          {classified.kind === 'null' && <span className="dv-badge-null">NULL</span>}
          {classified.kind === 'empty' && <span className="dv-badge-empty">&quot;&quot;</span>}
          {classified.kind === 'boolean' && (
            <span className={`dv-badge-bool is-${classified.display}`}>{classified.display}</span>
          )}
          {classified.kind === 'binary' && (
            <span className="dv-badge-binary">{classified.display}</span>
          )}
          {classified.kind === 'nested' && (
            <span className="dv-badge-nested" title={classified.display}>
              {classified.badge} {classified.display}
            </span>
          )}
          {classified.kind === 'union' && (
            <span className="dv-badge-union">
              <em>{classified.badge}</em> {classified.display}
            </span>
          )}
          {(classified.kind === 'string' || classified.kind === 'number') && (
            <span>{classified.display}</span>
          )}
        </div>
      </Cell>
    );
  };

  const renderColumnHeader = (colIndex: number) => {
    const colName = header[colIndex];
    const isSorted = controlledSort?.column === colName;
    const activeFilter = controlledFilters?.[colName];

    const menuRenderer = () => (
      <Menu>
        <MenuItem icon="sort-asc" text="Sort Ascending" onClick={() => onSortChange?.({ column: colName, direction: 'asc' })} />
        <MenuItem icon="sort-desc" text="Sort Descending" onClick={() => onSortChange?.({ column: colName, direction: 'desc' })} />
        <MenuItem icon="chart" text={t('profile.title')} onClick={() => openColumnProfile(colName)} />
        <MenuItem icon="arrows-horizontal" text="Auto-fit Width" onClick={() => autoFitColumn(colIndex)} />
        <MenuDivider />
        <MenuItem icon="pin" text={t('pin.column')} onClick={() => updatePinnedCount(colIndex + 1)} />
        {pinnedCount > 0 && <MenuItem icon="unpin" text={t('unpin.columns')} onClick={() => updatePinnedCount(0)} />}
        <MenuDivider />
        <MenuItem
          icon="clipboard"
          text={t('copy.sqlIn')}
          onClick={() => copyText(formatAsSqlIn(colName, pageRows.map((r) => r[colName])), 'SQL IN')}
        />
      </Menu>
    );

    return (
      <ColumnHeaderCell
        name={colName}
        menuRenderer={menuRenderer}
        nameRenderer={(name) => (
          <div
            className="dv-col-header"
            onClick={() => handleSortClick(colName)}
            onDoubleClick={() => autoFitColumn(colIndex)}
          >
            <span className="dv-col-header-name">{name}</span>
            {isSorted && <Tag minimal>{controlledSort?.direction === 'asc' ? '↑' : '↓'}</Tag>}
            {activeFilter && <Tag minimal intent="primary">{activeFilter}</Tag>}
          </div>
        )}
      />
    );
  };

  const selectedValue =
    selectedCell && pageRows[selectedCell.row]
      ? pageRows[selectedCell.row][header[selectedCell.col]]
      : undefined;

  const togglePreview = useCallback(() => {
    if (!previewOpen && selectedCell == null && pageRows.length > 0 && header.length > 0) {
      setSelectedCell({ row: 0, col: 0 });
    }
    setPreviewOpen((open) => !open);
  }, [previewOpen, selectedCell, pageRows.length, header.length]);

  const triggerMenuPaste = async () => {
    if (!stagingEditMode) setEditMode(true);
    const text = onReadFromClipboard ? await onReadFromClipboard() : '';
    if (text) handlePasteText(text);
  };

  const renderBodyContextMenu = (ctx: MenuContext) => {
    const target = ctx.getTarget();
    const targetRow = target.rows?.[0] ?? selectedCell?.row ?? 0;
    const targetCol = target.cols?.[0] ?? selectedCell?.col ?? 0;
    const colName = header[targetCol];
    const canEditTarget =
      colName !== undefined &&
      canInlineEditCell(pageRows[targetRow]?.[colName], columnTypeHints[colName] || '');

    return (
      <Menu>
        <MenuItem
          icon="edit"
          text={t('edit.inlineCell')}
          disabled={!canEditTarget}
          onClick={() => startInlineEdit(targetRow, targetCol)}
        />
        <MenuItem
          icon="eraser"
          text={t('edit.setNull')}
          disabled={!canEditTarget}
          onClick={() => {
            if (!stagingEditMode) setEditMode(true);
            handleCommitInlineCell(targetRow, targetCol, null, 'none');
          }}
        />
        <MenuDivider />
        <MenuItem icon="clipboard" text={t('copy.tsv')} onClick={handleCopySelection} />
        <MenuItem
          icon="cut"
          text={t('edit.cut')}
          onClick={() => {
            if (!stagingEditMode) setEditMode(true);
            const rStart = target.rows?.[0] ?? targetRow;
            const rEnd = target.rows?.[1] ?? targetRow;
            const cStart = target.cols?.[0] ?? targetCol;
            const cEnd = target.cols?.[1] ?? targetCol;
            const rows = pageRows.slice(rStart, rEnd + 1);
            const cols = header.slice(cStart, cEnd + 1);
            if (rows.length > 0 && cols.length > 0) {
              copyText(formatAsTSV(rows, cols, rows.length > 1 || cols.length > 1));
            }
            const patches: CellPatch[] = [];
            const baseOffset = page * pageSize;
            for (let r = rStart; r <= rEnd; r += 1) {
              for (let c = cStart; c <= cEnd; c += 1) {
                if (header[c]) patches.push({ rowIndex: baseOffset + r, column: header[c], value: null });
              }
            }
            onApplyStagedPatches?.(patches, `Cut ${patches.length} cell(s)`);
          }}
        />
        <MenuItem icon="duplicate" text={t('edit.paste')} onClick={triggerMenuPaste} />
      </Menu>
    );
  };

  return (
    <div className="dv-table-container">
      <div className="dv-table-toolbar">
        <Button
          small
          minimal
          icon="search"
          active={activeInput === 'search'}
          title={t('search.title')}
          aria-label={t('search.title')}
          onClick={handleSearchToggle}
        />
        <Button
          small
          minimal
          icon="filter"
          active={activeInput === 'filter'}
          title={t('filter.title')}
          aria-label={t('filter.title')}
          onClick={handleFilterToggle}
        />
        <Button
          small
          minimal
          icon="edit"
          intent={stagingEditMode ? 'primary' : 'none'}
          active={stagingEditMode}
          title={t('edit.modeToggle')}
          aria-label={t('edit.modeToggle')}
          onClick={toggleStagingEditMode}
        />
        {activeInput === 'search' && (
          <InputGroup
            small
            autoFocus
            className="dv-toolbar-input"
            placeholder={t('search.placeholder')}
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            onBlur={() => {
              if (searchDraft !== search) updateSearch(searchDraft);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                if (searchDraft !== search) updateSearch(searchDraft);
                (e.currentTarget as HTMLElement).blur();
              } else if (e.key === 'Escape') {
                setSearchDraft(search);
                (e.currentTarget as HTMLElement).blur();
              }
            }}
          />
        )}
        {activeInput === 'filter' && (
          <InputGroup
            small
            autoFocus
            className="dv-toolbar-input"
            placeholder={t('expression.placeholder')}
            value={exprDraft}
            intent={expressionError ? 'danger' : 'none'}
            onChange={(e) => setExprDraft(e.target.value)}
            onBlur={() => {
              if (exprDraft !== expression) updateExpression(exprDraft);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                if (exprDraft !== expression) updateExpression(exprDraft);
                (e.currentTarget as HTMLElement).blur();
              } else if (e.key === 'Escape') {
                setExprDraft(expression);
                (e.currentTarget as HTMLElement).blur();
              }
            }}
          />
        )}
        <div className="dv-table-toolbar-right">
          {modifiedCellCount > 0 && onResetStagedEdits && (
            <Button
              small
              minimal
              icon="reset"
              intent="warning"
              title={t('edit.resetAll')}
              onClick={onResetStagedEdits}
            />
          )}
          {(search || expression || (controlledFilters && Object.keys(controlledFilters).length > 0)) && (
            <Button small minimal icon="filter-remove" onClick={handleClearAll} />
          )}
          <Popover
            position={Position.BOTTOM_RIGHT}
            content={
              <Menu>
                <MenuItem
                  icon="clipboard"
                  text={t('copy.tsv')}
                  onClick={handleCopySelection}
                />
                <MenuItem
                  icon="th-derived"
                  text={t('copy.csv')}
                  onClick={() => {
                    const { rows, cols, exceededGuard } = getSelectedRowsAndCols();
                    if (exceededGuard) onNotifyToast?.(t('edit.copyGuard'));
                    else if (rows.length > 0) copyText(formatAsCSV(rows, cols), 'CSV');
                  }}
                />
                <MenuItem
                  icon="code"
                  text={t('copy.json')}
                  onClick={() => {
                    const { rows, cols, exceededGuard } = getSelectedRowsAndCols();
                    if (exceededGuard) onNotifyToast?.(t('edit.copyGuard'));
                    else if (rows.length > 0) copyText(formatAsJSON(rows, cols), 'JSON');
                  }}
                />
                <MenuItem
                  icon="th"
                  text={t('copy.markdown')}
                  onClick={() => {
                    const { rows, cols, exceededGuard } = getSelectedRowsAndCols();
                    if (exceededGuard) onNotifyToast?.(t('edit.copyGuard'));
                    else if (rows.length > 0) copyText(formatAsMarkdownTable(rows, cols), 'Markdown');
                  }}
                />
                {stagingEditMode && (
                  <>
                    <MenuDivider />
                    {selectedCell && (
                      <MenuItem
                        icon="edit"
                        text={t('edit.inlineCell')}
                        onClick={() => startInlineEdit(selectedCell.row, selectedCell.col)}
                      />
                    )}
                    <MenuItem icon="cut" text={t('edit.cut')} onClick={handleCutSelection} />
                    <MenuItem icon="duplicate" text={t('edit.paste')} onClick={triggerMenuPaste} />
                    {modifiedCellCount > 0 && (
                      <MenuItem
                        icon="reset"
                        intent="warning"
                        text={t('edit.resetAll')}
                        onClick={onResetStagedEdits}
                      />
                    )}
                  </>
                )}
                <MenuDivider />
                <MenuItem icon="export" text={`${t('export.csv')} (${t('export.filtered')})`} onClick={() => onStreamExport?.('csv', 'filtered')} />
                <MenuItem icon="export" text={`${t('export.json')} (${t('export.filtered')})`} onClick={() => onStreamExport?.('json', 'filtered')} />
                <MenuItem icon="export" text={`${t('export.jsonl')} (${t('export.all')})`} onClick={() => onStreamExport?.('jsonl', 'all')} />
              </Menu>
            }
          >
            <Button
              small
              minimal
              icon="export"
              title={t('export.button')}
              aria-label={t('export.button')}
            />
          </Popover>
          {enablePreview && (
            <ButtonGroup minimal>
              <Button
                small
                active={previewOpen}
                icon="panel-stats"
                onClick={togglePreview}
                title={t('preview.title')}
              />
            </ButtonGroup>
          )}
        </div>
      </div>

      {expressionError && <div className="dv-expr-error">{expressionError}</div>}

      {(profileLoading || profileStats) && (
        <ColumnProfilePanel
          stats={profileStats}
          loading={profileLoading}
          onDrillDown={(col, val) => onColumnFilterChange?.(col, val)}
          onClose={() => setProfileStats(null)}
        />
      )}

      <div className="dv-table-grid-wrap">
        <Table
          numRows={pageRows.length}
          numFrozenColumns={Math.min(pinnedCount, header.length)}
          columnWidths={columnWidths.length === header.length ? columnWidths : undefined}
          cellRendererDependencies={[pageRows, editOverlay, editingCell, stagingEditMode]}
          bodyContextMenuRenderer={renderBodyContextMenu}
          onColumnWidthChanged={(idx, size) =>
            setColumnWidths((prev) => {
              const copy = [...prev];
              copy[idx] = size;
              return copy;
            })
          }
          onSelection={(regions) => {
            setSelectedRegions(regions);
            const first = regions[0];
            if (first?.rows && first?.cols) {
              setSelectedCell({ row: first.rows[0], col: first.cols[0] });
            }
          }}
          rowHeaderCellRenderer={(rowIndex) => (
            <RowHeaderCell name={String(page * pageSize + rowIndex + 1)} />
          )}
        >
          {header.map((colName, colIndex) => (
            <Column
              key={colName}
              name={colName}
              columnHeaderCellRenderer={() => renderColumnHeader(colIndex)}
              cellRenderer={(rowIndex) => renderCell(rowIndex, colIndex)}
            />
          ))}
        </Table>
      </div>

      {enablePreview && previewOpen && selectedCell && (
        <CellPreviewPanel
          columnName={header[selectedCell.col] || ''}
          rowIndex={page * pageSize + selectedCell.row}
          value={selectedValue}
          onCopy={(text) => copyText(text, 'Cell value')}
          onClose={() => setPreviewOpen(false)}
        />
      )}

      <Pagination
        currentPage={page + 1}
        totalPages={Math.max(1, Math.ceil(effectiveTotal / pageSize))}
        pageSize={pageSize}
        totalRecords={Math.max(effectiveTotal, records.length)}
        filteredRecords={effectiveTotal}
        onPageChange={(p) => (onPageChange ? onPageChange(p - 1) : setLocalPage(p - 1))}
        onPageSizeChange={(s) => (onPageSizeChange ? onPageSizeChange(s) : setLocalPageSize(s))}
      />
    </div>
  );
};
