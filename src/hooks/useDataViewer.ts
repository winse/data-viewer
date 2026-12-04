import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createVscodeRpcClient,
  type ColumnStatsResult,
  type ExportStreamParams,
  type ExportStreamResult,
  type RowsFetchParams,
  type SortSpec,
  type ViewerDataMode,
  type VscodeRpcClient,
} from '../protocol/rpc';
import { computeColumnStats } from '../utils/dataUtils';
import { compileExpressionFilter } from '../utils/expressionFilter';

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
  metadata: Record<string, unknown> | null;
  prunedRowGroups?: number;
  totalRowGroups?: number;
  filteredRecords: Record<string, unknown>[];
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
  setSort: (sort: SortSpec | null) => void;
  setColumnFilter: (column: string, value: string) => void;
  clearFilters: () => void;
  setSearch: (search: string) => void;
  setExpression: (expr: string) => void;
  fetchColumnStats: (column: string) => Promise<ColumnStatsResult>;
  streamExport: (format: ExportStreamParams['format'], scope: ExportStreamParams['scope']) => Promise<ExportStreamResult | null>;
}

export function useDataViewer(
  label = 'DataViewer',
  options: UseDataViewerOptions = {},
): UseDataViewerReturn {
  const enableStreaming = options.enableStreaming ?? true;
  const [schema, setSchema] = useState<any>(null);
  const [records, setRecords] = useState<Record<string, unknown>[]>([]);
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
  const [sort, setSortState] = useState<SortSpec | null>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearchState] = useState('');
  const [expression, setExpressionState] = useState('');
  const [metadata, setMetadata] = useState<Record<string, unknown> | null>(null);
  const [prunedRowGroups, setPrunedRowGroups] = useState<number | undefined>(undefined);
  const [totalRowGroups, setTotalRowGroups] = useState<number | undefined>(undefined);

  const rpcRef = useRef<VscodeRpcClient | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const streamingInitializedRef = useRef(false);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    const rpc = createVscodeRpcClient({ defaultTimeoutMs: 60000 });
    rpcRef.current = rpc;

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
          setRecords(message.records || []);
          setHeader(message.header || []);
          setTotal(message.total ?? (message.records?.length || 0));
          setTotalMatched(message.total ?? (message.records?.length || 0));
          if (message.metadata) setMetadata(message.metadata);
          setMode('client');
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
          // Render Schema & Metadata immediately without blocking on rows!
          setLoading(false);
          setError(null);

          const fetchLimit = meta.mode === 'streaming' ? initialPageSize : Math.max(meta.totalRows, 1);
          skipNextFetchRef.current = true;
          setFetchingPage(true);
          return rpc.call('rows.fetch', { offset: 0, limit: fetchLimit }, { timeoutMs: 60000 }).then((res) => {
            setRecords(res.rows);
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
          setRecords(res.rows);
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
  const setSort = useCallback((s: SortSpec | null) => {
    setSortState(s);
    setPageState(0);
  }, []);
  const setColumnFilter = useCallback((col: string, val: string) => {
    setFilters((prev) => {
      const next = { ...prev };
      if (!val.trim()) delete next[col];
      else next[col] = val;
      return next;
    });
    setPageState(0);
  }, []);
  const clearFilters = useCallback(() => {
    setFilters({});
    setSearchState('');
    setExpressionState('');
    setPageState(0);
  }, []);
  const setSearch = useCallback((q: string) => {
    setSearchState(q);
    setPageState(0);
  }, []);
  const setExpression = useCallback((e: string) => {
    setExpressionState(e);
    setPageState(0);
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
        return rpcRef.current.call('export.stream', { format, scope, sort, filters, search, expression });
      }
      const rowsToExport = scope === 'filtered' ? filteredRecords : records;
      window.vscode?.postMessage({
        type: format === 'csv' ? 'exportCSV' : 'exportJSON',
        data: rowsToExport,
      });
      return { rowCount: rowsToExport.length };
    },
    [sort, filters, search, expression, filteredRecords, records],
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
    metadata,
    prunedRowGroups,
    totalRowGroups,
    filteredRecords,
    setPage,
    setPageSize,
    setSort,
    setColumnFilter,
    clearFilters,
    setSearch,
    setExpression,
    fetchColumnStats,
    streamExport,
  };
}
