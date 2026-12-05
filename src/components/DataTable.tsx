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
  type Region,
} from '@blueprintjs/table';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import type { ColumnStatsResult, SortSpec, ViewerDataMode, VscodeRpcClient } from '../protocol/rpc';
import { useEditCommands } from '../shell/useEditCommands';
import {
  formatAsCSV,
  formatAsJSON,
  formatAsMarkdownTable,
  formatAsSqlIn,
  formatAsTSV,
} from '../utils/copyFormats';
import { classifyCellValue, computeColumnStats } from '../utils/dataUtils';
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
  const [previewOpen, setPreviewOpen] = useState(false);
  const [profileStats, setProfileStats] = useState<ColumnStatsResult | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const page = controlledPage ?? localPage;
  const pageSize = controlledPageSize ?? localPageSize;
  const search = controlledSearch ?? localSearch;
  const expression = controlledExpression ?? localExpr;
  const pinnedCount = controlledPinnedCount ?? localPinned;
  const stagingEditMode = controlledStagingEditMode ?? localEditMode;

  const updatePinnedCount = (count: number) => {
    if (onPinnedCountChange) onPinnedCountChange(count);
    else setLocalPinned(count);
  };

  const toggleStagingEditMode = () => {
    const next = !stagingEditMode;
    if (onStagingEditModeChange) onStagingEditModeChange(next);
    else setLocalEditMode(next);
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

  useEffect(() => {
    setColumnWidths((prev) =>
      header.map((col, i) => prev[i] ?? Math.min(260, Math.max(120, col.length * 10 + 48))),
    );
  }, [header]);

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
      const fallbackRows = pageRows.slice(0, Math.min(pageRows.length, Math.floor(MAX_SYNC_COPY_CELLS / Math.max(1, header.length))));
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
    copyText(
      formatAsTSV(rows, cols, includeHeader),
      `${rows.length}×${cols.length} TSV`,
    );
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
          const coerced = coercePastedValue(rowCells[c], sampleVal);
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
    [stagingEditMode, getSelectionBounds, page, pageSize, pageRows, header, onApplyStagedPatches, onNotifyToast, t],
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
            if (enablePreview) setPreviewOpen(true);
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
    const text = onReadFromClipboard ? await onReadFromClipboard() : '';
    if (text) handlePasteText(text);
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
            value={search}
            onChange={(e) => updateSearch(e.target.value)}
          />
        )}
        {activeInput === 'filter' && (
          <InputGroup
            small
            autoFocus
            className="dv-toolbar-input"
            placeholder={t('expression.placeholder')}
            value={expression}
            intent={expressionError ? 'danger' : 'none'}
            onChange={(e) => updateExpression(e.target.value)}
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
