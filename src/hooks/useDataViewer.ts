import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createVscodeRpcClient,
  readHostClipboard,
  writeHostClipboard,
  type ColumnStatsResult,
  type ExportStreamParams,
  type ExportStreamResult,
  type RowsFetchParams,
  type SortSpec,
  type ViewerDataMode,
  type VscodeRpcClient,
} from '../protocol/rpc';
import { useHistoryStack } from '../shell/useHistoryStack';
import { computeColumnStats } from '../utils/dataUtils';
import { compileExpressionFilter } from '../utils/expressionFilter';
import {
  applyCellPatches,
  countOverlayCells,
  mergeRowsWithOverlay,
  type CellPatch,
  type SerializedEditOverlay,
} from '../utils/sparseOverlay';

export interface DataViewerHistorySnapshot {
  sort: SortSpec | null;
  filters: Record<string, string>;
  search: string;
  expression: string;
  pinnedCount: number;
  overlay: SerializedEditOverlay;
}

const INITIAL_HISTORY_SNAPSHOT: DataViewerHistorySnapshot = {
  sort: null,
  filters: {},
  search: '',
  expression: '',
  pinnedCount: 0,
  overlay: {},
};

export interface UseDataViewerOptions {
  enableStreaming?: boolean;
  defaultPageSize?: number;
}

export interface UseDataViewerReturn {
  schema: any;
  records: Record<string, unknown>[];
  header: string[];
  loading: boolean;
  fetchingPage: boolean;
  error: string | null;
  progress: number;
  total: number;
  totalMatched: number;
  mode: ViewerDataMode;
  page: number;
  pageSize: number;
  sort: SortSpec | null;
  filters: Record<string, string>;
  search: string;
  expression: string;
  expressionError: string | null;
  pinnedCount: number;
  stagingEditMode: boolean;
  editOverlay: SerializedEditOverlay;
  modifiedCellCount: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  toastMessage: string | null;
  metadata: Record<string, unknown> | null;
  prunedRowGroups?: number;
  totalRowGroups?: number;
  filteredRecords: Record<string, unknown>[];
  rpcClient: VscodeRpcClient | null;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  setSort: (sort: SortSpec | null) => void;
  setColumnFilter: (column: string, value: string) => void;
  clearFilters: () => void;
  setSearch: (search: string) => void;
  setExpression: (expr: string) => void;
  setPinnedCount: (count: number) => void;
  setStagingEditMode: (enabled: boolean) => void;
  applyStagedPatches: (patches: CellPatch[], label: string) => void;
  resetStagedEdits: () => void;
  undo: () => void;
  redo: () => void;
  notifyToast: (msg: string) => void;
  copyToHostClipboard: (text: string, toastLabel?: string) => Promise<void>;
  readFromHostClipboard: () => Promise<string>;
  fetchColumnStats: (column: string) => Promise<ColumnStatsResult>;
  streamExport: (
    format: ExportStreamParams['format'],
    scope: ExportStreamParams['scope'],
  ) => Promise<ExportStreamResult | null>;
}

export function useDataViewer(
  label = 'DataViewer',
  options: UseDataViewerOptions = {},
): UseDataViewerReturn {
  const enableStreaming = options.enableStreaming ?? true;
  const [schema, setSchema] = useState<any>(null);
  const [rawRecords, setRawRecords] = useState<Record<string, unknown>[]>([]);
  const [header, setHeader] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchingPage, setFetchingPage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const [totalMatched, setTotalMatched] = useState(0);
  const [mode, setMode] = useState<ViewerDataMode>('client');
  const [page, setPageState] = useState(0);
  const [pageSize, setPageSizeState] = useState(options.defaultPageSize ?? 100);
  const [stagingEditMode, setStagingEditModeState] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<Record<string, unknown> | null>(null);
  const [prunedRowGroups, setPrunedRowGroups] = useState<number | undefined>(undefined);
  const [totalRowGroups, setTotalRowGroups] = useState<number | undefined>(undefined);

  const history = useHistoryStack<DataViewerHistorySnapshot>(INITIAL_HISTORY_SNAPSHOT, 50, 400);
  const { sort, filters, search, expression, pinnedCount, overlay: editOverlay } = history.state;
  const stateRef = useRef(history.state);
  stateRef.current = history.state;

  const rpc = useMemo(() => createVscodeRpcClient({ defaultTimeoutMs: 60000 }), []);
  const rpcRef = useRef<VscodeRpcClient | null>(rpc);
  rpcRef.current = rpc;
  const abortRef = useRef<AbortController | null>(null);
  const streamingInitializedRef = useRef(false);
  const skipNextFetchRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notifyToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2400);
  }, []);

  useEffect(() => {

    const handleMessage = (event: MessageEvent) => {
      const message = event.data;
      if (!message || message.type === 'rpc.response') return;

      switch (message.type) {
        case 'loading':
          setLoading(true);
          setProgress(message.progress || 0);
          break;
        case 'metadata':
          setSchema(message.schema);
          if (message.metadata) setMetadata(message.metadata);
          break;
        case 'data':
          setSchema(message.schema);
          setRawRecords(message.records || []);
          setHeader(message.header || []);
          setTotal(message.total ?? (message.records?.length || 0));
          setTotalMatched(message.total ?? (message.records?.length || 0));
          if (message.metadata) setMetadata(message.metadata);
          setMode('client');
          history.reset(INITIAL_HISTORY_SNAPSHOT, 'Initial');
          setLoading(false);
          setError(null);
          break;
        case 'progress':
          setProgress(message.current || 0);
          break;
        case 'error':
          setError(message.message || 'Unknown error');
          setLoading(false);
          break;
      }
    };

    window.addEventListener('message', handleMessage);

    if (enableStreaming && window.vscode) {
      rpc
        .call('metadata.get', undefined, { timeoutMs: 60000 })
        .then((meta) => {
          streamingInitializedRef.current = true;
          const initialPageSize = meta.pageSize ?? options.defaultPageSize ?? 100;
          setSchema(meta.schema);
          setHeader(meta.header);
          setTotal(meta.totalRows);
          setTotalMatched(meta.totalRows);
          setMode(meta.mode);
          setPageSizeState(initialPageSize);
          if (meta.metadata) setMetadata(meta.metadata);
          history.reset(INITIAL_HISTORY_SNAPSHOT, 'Initial');
          setLoading(false);
          setError(null);

          const fetchLimit = meta.mode === 'streaming' ? initialPageSize : Math.max(meta.totalRows, 1);
          skipNextFetchRef.current = true;
          setFetchingPage(true);
          return rpc.call('rows.fetch', { offset: 0, limit: fetchLimit }, { timeoutMs: 60000 }).then((res) => {
            setRawRecords(res.rows);
            setTotalMatched(res.totalMatched);
            setPrunedRowGroups(res.prunedRowGroups);
            setTotalRowGroups(res.totalRowGroups);
            setFetchingPage(false);
          });
        })
        .catch((err) => {
          setFetchingPage(false);
          if (!streamingInitializedRef.current) {
            if (err?.code === 'HOST_ERROR') {
              setError(err.message || 'Failed to read file metadata');
              setLoading(false);
            } else {
              window.vscode?.postMessage({ type: 'getData' });
            }
          } else {
            setError(err?.message || String(err));
            setLoading(false);
          }
        });
    } else {
      window.vscode?.postMessage({ type: 'getData' });
    }

    return () => {
      window.removeEventListener('message', handleMessage);
      abortRef.current?.abort();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      rpc.dispose();
    };
  }, [label, enableStreaming]);

  const fetchStreamingSlice = useCallback(
    (params: RowsFetchParams) => {
      if (mode !== 'streaming' || !rpcRef.current) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setFetchingPage(true);
      rpcRef.current
        .call('rows.fetch', params, { signal: ctrl.signal, timeoutMs: 60000 })
        .then((res) => {
          setRawRecords(res.rows);
          setTotalMatched(res.totalMatched);
          setPrunedRowGroups(res.prunedRowGroups);
          setTotalRowGroups(res.totalRowGroups);
          setFetchingPage(false);
          setError(null);
        })
        .catch((err) => {
          if (err?.code === 'ABORTED') return;
          setFetchingPage(false);
          setError(err?.message || String(err));
        });
    },
    [mode],
  );

  useEffect(() => {
    if (mode !== 'streaming' || !streamingInitializedRef.current) return;
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    fetchStreamingSlice({
      offset: page * pageSize,
      limit: pageSize,
      sort,
      filters,
      search,
      expression,
    });
  }, [mode, page, pageSize, sort, filters, search, expression, fetchStreamingSlice]);

  // Apply SparseEditOverlay on top of rawRecords
  const records = useMemo(() => {
    const sliceOffset = mode === 'streaming' ? page * pageSize : 0;
    return mergeRowsWithOverlay(rawRecords, editOverlay, sliceOffset);
  }, [rawRecords, editOverlay, mode, page, pageSize]);

  const modifiedCellCount = useMemo(() => countOverlayCells(editOverlay), [editOverlay]);

  const { compiledExpr, expressionError } = useMemo(() => {
    if (!expression.trim()) return { compiledExpr: null, expressionError: null };
    try {
      return { compiledExpr: compileExpressionFilter(expression), expressionError: null };
    } catch (e) {
      return { compiledExpr: null, expressionError: e instanceof Error ? e.message : String(e) };
    }
  }, [expression]);

  const filteredRecords = useMemo(() => {
    if (mode === 'streaming') return records;
    let out = records;
    const activeFilters = Object.entries(filters).filter(([, v]) => v.trim() !== '');
    if (activeFilters.length > 0) {
      out = out.filter((row) =>
        activeFilters.every(([col, val]) =>
          String(row[col] ?? '')
            .toLowerCase()
            .includes(val.toLowerCase()),
        ),
      );
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      out = out.filter((row) =>
        header.some((col) =>
          String(row[col] ?? '')
            .toLowerCase()
            .includes(q),
        ),
      );
    }
    if (compiledExpr) {
      out = out.filter((row) => compiledExpr(row));
    }
    if (sort) {
      const dir = sort.direction === 'asc' ? 1 : -1;
      out = [...out].sort((a, b) => {
        const av = a[sort.column];
        const bv = b[sort.column];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        const an = Number(av);
        const bn = Number(bv);
        if (!Number.isNaN(an) && !Number.isNaN(bn)) return (an - bn) * dir;
        return String(av).localeCompare(String(bv)) * dir;
      });
    }
    return out;
  }, [mode, records, filters, search, header, compiledExpr, sort]);

  const setPage = useCallback((p: number) => setPageState(Math.max(0, p)), []);
  const setPageSize = useCallback((s: number) => {
    setPageSizeState(Math.max(10, s));
    setPageState(0);
  }, []);

  const setSort = useCallback(
    (s: SortSpec | null) => {
      const cur = stateRef.current;
      const lbl = s ? `Sort ${s.column} (${s.direction})` : 'Clear sort';
      history.pushState({ ...cur, sort: s }, lbl);
      setPageState(0);
    },
    [history],
  );

  const setColumnFilter = useCallback(
    (col: string, val: string) => {
      const cur = stateRef.current;
      const nextFilters = { ...cur.filters };
      if (!val.trim()) delete nextFilters[col];
      else nextFilters[col] = val;
      history.pushState(
        { ...cur, filters: nextFilters },
        val.trim() ? `Filter ${col}` : `Clear filter ${col}`,
        `filter:${col}`,
      );
      setPageState(0);
    },
    [history],
  );

  const clearFilters = useCallback(() => {
    const cur = stateRef.current;
    history.pushState({ ...cur, filters: {}, search: '', expression: '' }, 'Clear all filters');
    setPageState(0);
  }, [history]);

  const setSearch = useCallback(
    (q: string) => {
      const cur = stateRef.current;
      history.pushState({ ...cur, search: q }, q ? `Search "${q}"` : 'Clear search', 'search');
      setPageState(0);
    },
    [history],
  );

  const setExpression = useCallback(
    (e: string) => {
      const cur = stateRef.current;
      history.pushState({ ...cur, expression: e }, e ? 'Filter expression' : 'Clear expression', 'expression');
      setPageState(0);
    },
    [history],
  );

  const setPinnedCount = useCallback(
    (count: number) => {
      const cur = stateRef.current;
      history.pushState(
        { ...cur, pinnedCount: Math.max(0, count) },
        count > 0 ? `Pin ${count} col(s)` : 'Unpin columns',
      );
    },
    [history],
  );

  const setStagingEditMode = useCallback(
    (enabled: boolean) => {
      setStagingEditModeState(enabled);
      notifyToast(enabled ? 'Staging Edit Mode ON' : 'Staging Edit Mode OFF');
    },
    [notifyToast],
  );

  const applyStagedPatches = useCallback(
    (patches: CellPatch[], actionLabel: string) => {
      if (patches.length === 0) return;
      const cur = stateRef.current;
      const sliceOffset = mode === 'streaming' ? page * pageSize : 0;
      const nextOverlay = applyCellPatches(cur.overlay, patches, (globalRowIdx, col) => {
        const localIdx = globalRowIdx - sliceOffset;
        if (localIdx >= 0 && localIdx < rawRecords.length) {
          return rawRecords[localIdx]?.[col];
        }
        return undefined;
      });
      history.pushState({ ...cur, overlay: nextOverlay }, actionLabel);
      notifyToast(actionLabel);
    },
    [history, mode, page, pageSize, rawRecords, notifyToast],
  );

  const resetStagedEdits = useCallback(() => {
    const cur = stateRef.current;
    if (Object.keys(cur.overlay).length === 0) return;
    history.pushState({ ...cur, overlay: {} }, 'Discard staged edits');
    notifyToast('Discarded staged edits');
  }, [history, notifyToast]);

  const undo = useCallback(() => {
    const res = history.undo();
    if (res) {
      notifyToast(`Undo: ${res.label}`);
    }
  }, [history, notifyToast]);

  const redo = useCallback(() => {
    const res = history.redo();
    if (res) {
      notifyToast(`Redo: ${res.label}`);
    }
  }, [history, notifyToast]);

  const copyToHostClipboard = useCallback(
    async (text: string, toastLabel?: string) => {
      await writeHostClipboard(text, rpcRef.current);
      if (toastLabel) notifyToast(toastLabel);
    },
    [notifyToast],
  );

  const readFromHostClipboard = useCallback(async (): Promise<string> => {
    return readHostClipboard(rpcRef.current);
  }, []);

  const fetchColumnStats = useCallback(
    async (column: string): Promise<ColumnStatsResult> => {
      if (mode === 'streaming' && rpcRef.current) {
        return rpcRef.current.call('column.stats', { column, filters, search, expression });
      }
      return computeColumnStats(filteredRecords, column);
    },
    [mode, filters, search, expression, filteredRecords],
  );

  const streamExport = useCallback(
    async (
      format: ExportStreamParams['format'],
      scope: ExportStreamParams['scope'],
    ): Promise<ExportStreamResult | null> => {
      if (rpcRef.current && streamingInitializedRef.current) {
        return rpcRef.current.call('export.stream', {
          format,
          scope,
          sort,
          filters,
          search,
          expression,
          overlay: Object.keys(editOverlay).length > 0 ? editOverlay : undefined,
        });
      }
      const rowsToExport = scope === 'filtered' ? filteredRecords : records;
      window.vscode?.postMessage({
        type: format === 'csv' ? 'exportCSV' : 'exportJSON',
        data: rowsToExport,
      });
      return { rowCount: rowsToExport.length };
    },
    [sort, filters, search, expression, editOverlay, filteredRecords, records],
  );

  return {
    schema,
    records,
    header,
    loading,
    fetchingPage,
    error,
    progress,
    total,
    totalMatched: mode === 'streaming' ? totalMatched : filteredRecords.length,
    mode,
    page,
    pageSize,
    sort,
    filters,
    search,
    expression,
    expressionError,
    pinnedCount,
    stagingEditMode,
    editOverlay,
    modifiedCellCount,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undoLabel: history.undoLabel,
    redoLabel: history.redoLabel,
    toastMessage,
    metadata,
    prunedRowGroups,
    totalRowGroups,
    filteredRecords,
    rpcClient: rpc,
    setPage,
    setPageSize,
    setSort,
    setColumnFilter,
    clearFilters,
    setSearch,
    setExpression,
    setPinnedCount,
    setStagingEditMode,
    applyStagedPatches,
    resetStagedEdits,
    undo,
    redo,
    notifyToast,
    copyToHostClipboard,
    readFromHostClipboard,
    fetchColumnStats,
    streamExport,
  };
}
