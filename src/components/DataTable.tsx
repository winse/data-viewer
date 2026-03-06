import { Button, Card, Icon, InputGroup, Menu, MenuDivider, MenuItem, Popover, Position, Section, SectionCard, Tag } from '@blueprintjs/core';
import type { IconName } from '@blueprintjs/icons';
import { Cell, Column, ColumnHeaderCell, RegionCardinality, Regions, RowHeaderCell, Table, type Region } from '@blueprintjs/table';
import Prism from 'prismjs';
import 'prismjs/components/prism-json';
import React, { useEffect, useMemo, useState } from 'react';
import { formatCellValue, formatPreviewValue } from '../utils/dataUtils';
import { Pagination } from './Pagination';

const PREVIEW_MIN_HEIGHT_PERCENT = 15;
const PREVIEW_MAX_HEIGHT_PERCENT = 85;
const PREVIEW_DEFAULT_HEIGHT_PERCENT = 25;

// Simple bar chart for column distribution
interface ChartProps {
  data: { value: string; count: number }[];
  maxCount: number;
  color?: string;
}

const BarChart: React.FC<ChartProps> = ({ data, maxCount, color = '#137cbd' }) => {
  return (
    <div className="bar-chart">
      {data.slice(0, 10).map((item, idx) => (
        <div key={idx} className="bar-chart-row">
          <span className="bar-chart-label" title={item.value}>{String(item.value).substring(0, 28)}</span>
          <div className="bar-chart-bar-container">
            <div
              className="bar-chart-bar"
              style={{ width: `${(item.count / maxCount) * 100}%`, backgroundColor: color }}
            />
          </div>
          <span className="bar-chart-percent">
            {maxCount > 0 ? `${Math.round((item.count / maxCount) * 100)}%` : '0%'}
          </span>
          <span className="bar-chart-count">{item.count}</span>
        </div>
      ))}
    </div>
  );
};

// Calculate column distribution statistics
function calculateColumnStats(records: Record<string, unknown>[], columnKey: string): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  records.forEach(row => {
    const val = String(row[columnKey] ?? '(empty)');
    counts.set(val, (counts.get(val) || 0) + 1);
  });
  return Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count);
}

// Check if column contains numeric data
function isNumericColumn(records: Record<string, unknown>[], columnKey: string): boolean {
  const sampleSize = Math.min(records.length, 100);
  let numericCount = 0;
  for (let i = 0; i < sampleSize; i++) {
    const val = records[i][columnKey];
    if (val !== null && val !== undefined && val !== '' && !isNaN(Number(val))) {
      numericCount++;
    }
  }
  return numericCount > sampleSize * 0.8;
}

function inferColumnTypeIcon(records: Record<string, unknown>[], columnKey: string): IconName {
  const isBinaryLikeValue = (value: unknown): boolean => {
    if (value instanceof ArrayBuffer) return true;
    if (ArrayBuffer.isView(value)) return true;
    if (
      Array.isArray(value)
      && value.length > 0
      && value.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255)
    ) {
      return true;
    }
    if (typeof value === 'object' && value !== null) {
      const record = value as Record<string, unknown>;
      if (record.type === 'Buffer' && Array.isArray(record.data)) return true;
      const keys = Object.keys(record);
      if (
        keys.length > 0
        && keys.every((k) => /^\d+$/.test(k))
        && keys.every((k) => {
          const n = record[k];
          return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255;
        })
      ) {
        return true;
      }
    }
    return false;
  };

  const normalizedColumnKey = columnKey.toLowerCase();
  if (
    normalizedColumnKey.includes('bytes')
    || normalizedColumnKey.includes('buffer')
    || normalizedColumnKey.includes('binary')
  ) {
    return 'binary-number';
  }

  const sampleSize = Math.min(records.length, 100);
  const values: unknown[] = [];

  for (let i = 0; i < sampleSize; i++) {
    const value = records[i]?.[columnKey];
    if (value !== null && value !== undefined && value !== '') {
      values.push(value);
    }
  }

  if (values.length === 0) return 'citation';

  const hasBinary = values.some((v) => isBinaryLikeValue(v));
  if (hasBinary) return 'binary-number';

  const hasArray = values.some((v) => Array.isArray(v));
  if (hasArray) return 'array';

  const hasObject = values.some((v) => typeof v === 'object' && !Array.isArray(v));
  if (hasObject) return 'curly-braces';

  const hasBoolean = values.some((v) => typeof v === 'boolean');
  if (hasBoolean) return 'segmented-control';

  const numericValues = values.filter((v) => typeof v === 'number' || (typeof v === 'string' && !isNaN(Number(v))));
  if (numericValues.length > values.length * 0.8) {
    const hasFloat = numericValues.some((v) => {
      const n = Number(v);
      return Number.isFinite(n) && !Number.isInteger(n);
    });
    return hasFloat ? 'floating-point' : 'numerical';
  }

  const stringValues = values.filter((v) => typeof v === 'string') as string[];
  if (stringValues.length > 0) {
    const dateLikeCount = stringValues.filter((s) => {
      if (Number.isNaN(Date.parse(s))) return false;
      return /\d{4}-\d{2}-\d{2}/.test(s);
    }).length;

    if (dateLikeCount > stringValues.length * 0.8) {
      const hasTime = stringValues.some((s) => s.includes('T') || /\d{2}:\d{2}(:\d{2})?/.test(s));
      return hasTime ? 'time' : 'calendar';
    }
  }

  return 'citation';
}

function getSchemaTypeIcon(type: unknown): IconName | null {
  const normalizeType = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
      const nonNull = value.filter((v) => !(v === 'null' || (typeof v === 'object' && v !== null && (v as Record<string, unknown>).type === 'null')));
      if (nonNull.length === 1 && nonNull.length < value.length) {
        return `${normalizeType(nonNull[0])}?`;
      }
      return JSON.stringify(value);
    }
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      const typeValue = record.type;
      if (typeof typeValue === 'string') {
        if (typeValue === 'array') {
          return `${normalizeType(record.items)}[]`;
        }
        return typeValue;
      }
    }
    return 'unknown';
  };

  const normalizedType = normalizeType(type).toLowerCase();

  if (/\bbytes\b/.test(normalizedType) || normalizedType.includes('binary')) return 'binary-number';
  if (normalizedType.includes('[]') || normalizedType.includes('array') || normalizedType.includes('list')) return 'array';
  if (normalizedType.includes('record') || normalizedType.includes('struct')) return 'curly-braces';
  if (normalizedType.includes('map')) return 'map';
  if (normalizedType.includes('bool')) return 'segmented-control';
  if (normalizedType.includes('timestamp')) return 'time';
  if (normalizedType.includes('date')) return 'calendar';
  if (normalizedType.includes('float') || normalizedType.includes('double') || normalizedType.includes('decimal')) return 'floating-point';
  if (normalizedType.includes('byte') || normalizedType.includes('short') || normalizedType.includes('int') || normalizedType.includes('long') || normalizedType.includes('uint')) return 'numerical';
  return null;
}

function getFieldTypeFromSchema(schema: unknown, columnKey: string): unknown {
  if (!schema || typeof schema !== 'object') return undefined;
  const root = schema as Record<string, unknown>;
  const fields = Array.isArray(root.fields)
    ? root.fields as Record<string, unknown>[]
    : Array.isArray(root.children)
      ? root.children as Record<string, unknown>[]
      : [];
  const field = fields.find((f) => f?.name === columnKey);
  return field?.type;
}

export interface DataTableProps {
  records: Record<string, unknown>[];
  header: string[];
  filteredRecords: Record<string, unknown>[];
  schema?: unknown;
  onExport?: (format: 'csv' | 'json') => void;
  // 是否禁用
  enablePreview?: boolean;
  pageSizeOptions?: number[];
  /** 启用虚拟滚动，处理大数据集 */
  enableVirtualScroll?: boolean;
  /** 虚拟滚动模式：'paginated' 分页 或 'viewport' 视口 */
  virtualScrollMode?: 'paginated' | 'viewport';
  /** 启用列统计图表 */
  enableColumnCharts?: boolean;
}

interface PreviewState {
  rowNumber: number;
  columnKey: string;
  value: string;
  isJson: boolean;
}

export const DataTable: React.FC<DataTableProps> = ({
  records,
  header,
  filteredRecords,
  schema,
  onExport,
  enablePreview = true,
  pageSizeOptions = [10, 25, 50, 100, 500],
  enableVirtualScroll = false,
  virtualScrollMode = 'paginated',
  enableColumnCharts = true
}) => {
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [globalSearch, setGlobalSearch] = useState('');
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);

  // Column visibility and order
  const [visibleColumns, setVisibleColumns] = useState<Set<string>>(new Set(header));
  const [columnOrder, setColumnOrder] = useState<string[]>(header);

  // Chart panel state
  const [showChartPanel, setShowChartPanel] = useState(false);
  const [chartColumn, setChartColumn] = useState<string | null>(null);

  // Preview state
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewHeight, setPreviewHeight] = useState(PREVIEW_DEFAULT_HEIGHT_PERCENT);
  const [isResizingPreview, setIsResizingPreview] = useState(false);
  const previewCodeRef = React.useRef<HTMLElement | null>(null);
  // Guard: only save state AFTER the extension has sent us the initial state.
  // Without this, the initial render with isPreviewOpen=false would overwrite
  // the persisted `true` value before we even receive it from the extension.
  const previewPreferenceReceivedRef = React.useRef(false);

  // Reset when header changes
  useEffect(() => {
    setVisibleColumns(new Set(header));
    setColumnOrder(header);
  }, [header]);

  // Listen for preview preference and request it on mount
  React.useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const message = event.data;
      if (message && message.type === 'previewPreference') {
        // Apply state first
        setIsPreviewOpen(message.isOpen);

        if (message.height !== undefined) {
          const rawHeight = Number(message.height);
          const normalizedHeight = rawHeight > 100
            ? (rawHeight / window.innerHeight) * 100
            : rawHeight;

          if (
            Number.isFinite(normalizedHeight)
            && normalizedHeight > PREVIEW_MIN_HEIGHT_PERCENT
            && normalizedHeight < PREVIEW_MAX_HEIGHT_PERCENT
          ) {
            setPreviewHeight(normalizedHeight);
          }
        }

        // Delay marking as 'received' to avoid the Save Effect triggering on this initial sync
        setTimeout(() => {
          previewPreferenceReceivedRef.current = true;
        }, 0);
      }
    };

    window.addEventListener('message', handleMessage);

    window.vscode?.postMessage({ type: 'getPreviewPreference' });

    return () => window.removeEventListener('message', handleMessage);
  }, []);

  // Save preview state when it changes (open/close).
  // Only fires after the extension has sent us the initial state to avoid
  // overwriting a persisted `true` with the component's initial `false`.
  React.useEffect(() => {
    if (window.vscode && previewPreferenceReceivedRef.current) {
      window.vscode.postMessage({ type: 'savePreviewPreference', isOpen: isPreviewOpen, height: previewHeight });
    }
  }, [isPreviewOpen]);

  // Apply global search + column filters
  const fullyFilteredRecords = useMemo(() => {
    let result = filteredRecords;

    // Apply global search
    if (globalSearch.trim()) {
      const lowerSearch = globalSearch.toLowerCase();
      result = result.filter((row) =>
        Object.values(row).some(val =>
          String(val ?? '').toLowerCase().includes(lowerSearch)
        )
      );
    }

    // Apply column-specific filters
    Object.entries(columnFilters).forEach(([col, filterValue]) => {
      if (filterValue.trim()) {
        const lowerFilter = filterValue.toLowerCase();
        result = result.filter((row) =>
          String(row[col] ?? '').toLowerCase().includes(lowerFilter)
        );
      }
    });
    return result;
  }, [filteredRecords, globalSearch, columnFilters]);

  // Reset to first page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [globalSearch, columnFilters, filteredRecords]);

  // Preview resizing
  useEffect(() => {
    if (!isResizingPreview) return;

    const handleMove = (e: MouseEvent) => {
      const delta = (e.movementY / window.innerHeight) * 100;
      setPreviewHeight((prev) => {
        const next = prev - delta;
        return Math.max(PREVIEW_MIN_HEIGHT_PERCENT, Math.min(PREVIEW_MAX_HEIGHT_PERCENT, next));
      });
    };
    const handleUp = () => {
      setIsResizingPreview(false);

      // Save height after resize ends
      if (window.vscode) {
        window.vscode.postMessage({ type: 'savePreviewPreference', isOpen: isPreviewOpen, height: previewHeight });
      }
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);

    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [isResizingPreview, isPreviewOpen, previewHeight]);

  useEffect(() => {
    if (!isPreviewOpen || !previewState?.isJson || !previewCodeRef.current) return;

    const rafId = window.requestAnimationFrame(() => {
      if (previewCodeRef.current) {
        Prism.highlightElement(previewCodeRef.current);
      }
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [previewState, isPreviewOpen]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl/Cmd + F: Focus global search
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();

        const searchInput = document.querySelector('.global-search-input') as HTMLInputElement;
        searchInput?.focus();
      }
      // Escape: Close chart panel
      if (e.key === 'Escape' && showChartPanel) {
        setShowChartPanel(false);
      }
      // Arrow keys for pagination
      if (e.key === 'ArrowLeft' && e.altKey) {
        setCurrentPage(p => Math.max(1, p - 1));
      }
      if (e.key === 'ArrowRight' && e.altKey) {
        setCurrentPage(p => p + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showChartPanel, currentPage]);

  // Apply sorting
  const sortedRecords = useMemo(() => {
    if (!sortColumn) return fullyFilteredRecords;

    return [...fullyFilteredRecords].sort((a, b) => {
      const aVal = a[sortColumn] ?? '';
      const bVal = b[sortColumn] ?? '';
      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [fullyFilteredRecords, sortColumn, sortDirection]);

  // Apply pagination
  const paginatedRecords = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return sortedRecords.slice(startIndex, startIndex + pageSize);
  }, [sortedRecords, currentPage, pageSize]);

  const totalPages = Math.ceil(sortedRecords.length / pageSize);

  const columnTypeIcons = useMemo(() => {
    const iconMap: Record<string, IconName> = {};
    header.forEach((col) => {
      const schemaType = getFieldTypeFromSchema(schema, col);
      const schemaIcon = getSchemaTypeIcon(schemaType);
      iconMap[col] = schemaIcon ?? inferColumnTypeIcon(sortedRecords, col);
    });
    return iconMap;
  }, [header, schema, sortedRecords]);

  // Calculate column stats for chart (after sortedRecords is defined)
  const columnStats = useMemo(() => {
    if (!chartColumn || !enableColumnCharts) return null;

    const stats = calculateColumnStats(sortedRecords, chartColumn);
    const maxCount = stats.length > 0 ? stats[0].count : 0;
    return { stats, maxCount, isNumeric: isNumericColumn(sortedRecords, chartColumn) };
  }, [sortedRecords, chartColumn, enableColumnCharts]);

  const handleSort = (column: string) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  const getSortIcon = (column: string) => {
    if (sortColumn !== column) return undefined;

    return sortDirection === 'asc' ? 'caret-up' : 'caret-down';
  };

  const handleSelection = (selectedRegions: Region[]) => {
    if (!enablePreview || !selectedRegions || selectedRegions.length === 0) return;

    const region = selectedRegions[selectedRegions.length - 1];
    const numRows = paginatedRecords.length;
    const visibleCols = columnOrder.filter(c => visibleColumns.has(c));
    const numCols = visibleCols.length;
    if (numRows === 0 || numCols === 0) return;

    const cellRegion = Regions.getCellRegionFromRegion(region, numRows, numCols);
    const rowIndex = cellRegion.rows[0];
    const colIndex = cellRegion.cols[0];
    const columnKey = visibleCols[colIndex];
    if (columnKey === undefined) return;

    const value = paginatedRecords[rowIndex]?.[columnKey];
    const rowNumber = (currentPage - 1) * pageSize + rowIndex + 1;
    setPreviewState({
      rowNumber,
      columnKey,
      value: formatPreviewValue(value),
      isJson: value !== null && typeof value === 'object',
    });
  };

  const handleColumnFilterChange = (column: string, value: string) => {
    setColumnFilters((prev) => ({ ...prev, [column]: value }));
  };

  // Column visibility toggle
  const toggleColumnVisibility = (column: string) => {
    setVisibleColumns(prev => {
      const next = new Set(prev);

      if (next.has(column)) {
        next.delete(column);
      } else {
        next.add(column);
      }
      return next;
    });
  };

  const showAllColumns = () => {
    setVisibleColumns(new Set(header));
  };

  const toggleAllColumns = () => {
    let columns = new Set(header);
    visibleColumns.forEach(col => {
      if (columns.has(col)) {
        columns.delete(col);
      }
    });
    setVisibleColumns(columns);
  };

  // Chart panel for selected column
  const renderChartPanel = () => {
    if (!showChartPanel || !columnStats) return null;
    const totalCount = columnStats.stats.reduce((sum, item) => sum + item.count, 0);
    const topValue = columnStats.stats[0];

    return (
      <Card className="chart-panel" elevation={2}>
        <div className="chart-panel-header">
          <div className="chart-panel-title-wrap">
            <h4>Column Distribution</h4>
            <div className="chart-panel-subtitle">{chartColumn}</div>
          </div>
          <Button minimal icon="cross" onClick={() => setShowChartPanel(false)} title="Close statistics panel" />
        </div>
        <div className="chart-panel-meta">
          <Tag minimal>Unique: {columnStats.stats.length}</Tag>
          <Tag minimal>Samples: {totalCount}</Tag>
          {topValue && <Tag minimal>Top: {topValue.count}</Tag>}
          {columnStats.isNumeric && <Tag minimal intent="primary">Numeric</Tag>}
        </div>
        <div className="chart-panel-body">
          <BarChart data={columnStats.stats} maxCount={columnStats.maxCount} />
        </div>
        <div className="chart-panel-footer">
          <span>Top 10 values by frequency</span>
        </div>
      </Card>
    );
  };

  // Get visible columns in order
  const visibleColumnKeys = columnOrder.filter(c => visibleColumns.has(c));

  // Virtual scroll config
  const virtualNumRows = enableVirtualScroll
    ? virtualScrollMode === 'viewport' ? Math.min(paginatedRecords.length, 100) : paginatedRecords.length
    : paginatedRecords.length;

  return (
    <div className="panel data-table-container">
      {renderChartPanel()}

      <Section
        title="Records"
        icon={<Icon icon="th" size={14} />}
        className="panel records-section-container"
        rightElement={
          <div className="header-right-tools">
            {/* Global Search */}
            <InputGroup
              small
              leftIcon="search"
              placeholder="Global search... (Ctrl+F)"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              className="global-search-input"
              style={{ width: 180 }}
            />
            {/* Column Charts */}
            {enableColumnCharts && (
              <Popover
                content={
                  <Menu>
                    {header.map(h => (
                      <MenuItem
                        key={h}
                        icon={columnTypeIcons[h] ?? 'citation'}
                        text={h}
                        onClick={() => {
                          setChartColumn(h);
                          setShowChartPanel(true);
                        }}
                      />
                    ))}
                  </Menu>
                }
                position={Position.BOTTOM_RIGHT}
                minimal
              >
                <Button minimal icon="chart" title="Show column distribution chart" />
              </Popover>
            )}
            {/* Column Visibility Menu */}
            <Popover
              content={
                <Menu>
                  <MenuItem icon="eye-on" text="Show All" onClick={showAllColumns} />
                  <MenuItem icon="eye-open" text="Toggle All" onClick={toggleAllColumns} />
                  <MenuDivider />
                  {header.map(h => (
                    <MenuItem
                      key={h}
                      icon={visibleColumns.has(h) ? 'tick' : 'blank'}
                      text={h}
                      onClick={() => toggleColumnVisibility(h)}
                    />
                  ))}
                </Menu>
              }
              position={Position.BOTTOM_RIGHT}
              minimal
            >
              <Button minimal icon="column-layout" title="Column visibility" />
            </Popover>
            {enablePreview && (
              <Button
                minimal
                icon={isPreviewOpen ? 'eye-open' : 'eye-off'}
                title={isPreviewOpen ? 'Hide preview' : 'Show preview'}
                onClick={() => setIsPreviewOpen((prev) => !prev)}
              />
            )}
            <Tag round intent="primary">
              {sortedRecords.length} / {records.length} records
            </Tag>
          </div>
        }
      >
        <SectionCard
          padded={false}
          className="panel-card records-section-card"
        >
          <div className="table-wrapper">
            <Table
              numRows={virtualNumRows}
              enableRowHeader={true}
              rowHeaderCellRenderer={(rowIndex) => (
                <RowHeaderCell name={String((currentPage - 1) * pageSize + rowIndex + 1)} />
              )}
              cellRendererDependencies={[paginatedRecords, currentPage, pageSize, visibleColumns]}
              enableFocusedCell={true}
              defaultRowHeight={30}
              defaultColumnWidth={150}
              minColumnWidth={80}
              enableColumnResizing={true}
              enableColumnReordering={false}
              selectionModes={enablePreview ? [RegionCardinality.CELLS] : [RegionCardinality.FULL_ROWS]}
              onSelection={handleSelection}
              enableGhostCells={enableVirtualScroll && virtualScrollMode === 'viewport'}
            >
              {visibleColumnKeys.map((columnName) => (
                <Column
                  key={columnName}
                  name={columnName}
                  cellRenderer={(rowIndex) => {
                    const columnKey = columnName;
                    const value = paginatedRecords[rowIndex]?.[columnKey];
                    const isOdd = rowIndex % 2 !== 0;
                    const displayValue = formatCellValue(value);
                    return (
                      <Cell className={isOdd ? 'odd-row' : ''}>
                        <div className="cell-content">
                          <span className="cell-text" title={displayValue}>
                            {displayValue}
                          </span>
                        </div>
                      </Cell>
                    );
                  }}
                  columnHeaderCellRenderer={() => (
                    <ColumnHeaderCell
                      name={columnName.toUpperCase()}
                      nameRenderer={(name) => (
                        <div className="th-content" onClick={() => handleSort(columnName)}>
                          <span>{name}</span>
                          {getSortIcon(columnName) && (
                            <Icon icon={getSortIcon(columnName)} size={12} />
                          )}
                        </div>
                      )}
                    >
                      <div className="filter-container">
                        <InputGroup
                          small
                          placeholder={`Filter ${columnName}...`}
                          value={columnFilters[columnName] || ''}
                          onChange={(e) =>
                            handleColumnFilterChange(columnName, e.target.value)
                          }
                        />
                      </div>
                    </ColumnHeaderCell>
                  )}
                />
              ))}
            </Table>
          </div>

          {enablePreview && isPreviewOpen && (
            <>
              <div
                className={`record-preview-resizer ${isResizingPreview ? 'is-resizing' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();

                  setIsResizingPreview(true);
                }}
              />
              <div className="record-preview">
                <div
                  className="record-preview-inner"
                  style={{ height: `${previewHeight}vh` }}
                >
                  <div className="record-preview-header">
                    <div className="record-preview-title">
                      <Icon icon="eye-open" size={12} />
                      <span>Preview</span>
                      {previewState && (
                        <Tag minimal>
                          Row {previewState.rowNumber} - {previewState.columnKey}
                        </Tag>
                      )}
                    </div>
                    <Button
                      minimal
                      small
                      icon="cross"
                      onClick={() => setIsPreviewOpen(false)}
                    />
                  </div>
                  <div className="record-preview-body">
                    {previewState
                      ? (
                        <pre className="record-preview-content">
                          <code
                            ref={previewCodeRef}
                            className={previewState.isJson ? 'language-json' : 'language-none'}
                          >
                            {previewState.value}
                          </code>
                        </pre>
                      )
                      : (
                        <pre className="record-preview-content">
                          <code className="language-none">
                            Select a cell to preview its value.
                          </code>
                        </pre>
                      )
                    }
                  </div>
                </div>
              </div>
            </>
          )}
        </SectionCard>

        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          pageSize={pageSize}
          totalRecords={records.length}
          filteredRecords={sortedRecords.length}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={pageSizeOptions}
        />
      </Section>
    </div>
  );
};
