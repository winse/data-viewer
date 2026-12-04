/**
 * Unified Extension Host <-> Webview type-safe RPC protocol.
 * Supports requestId correlation, timeouts, and AbortController cancellation.
 */

export type ViewerDataMode = 'client' | 'streaming';

export interface SortSpec {
  column: string;
  direction: 'asc' | 'desc';
}

export interface MetadataResult {
  schema: unknown;
  header: string[];
  totalRows: number;
  mode: ViewerDataMode;
  pageSize?: number;
  fileInfo?: Record<string, unknown>;
  /** Optional format-specific metadata (e.g., Parquet rowGroups / KV metadata, Avro container header) */
  metadata?: Record<string, unknown>;
}

export interface RowsFetchParams {
  offset: number;
  limit: number;
  sort?: SortSpec | null;
  filters?: Record<string, string>;
  search?: string;
  expression?: string;
}

export interface RowsFetchResult {
  rows: Record<string, unknown>[];
  totalMatched: number;
  offset: number;
  limit: number;
  /** Optional Parquet predicate pushdown metric */
  prunedRowGroups?: number;
  totalRowGroups?: number;
}

export interface ColumnStatBin {
  label: string;
  count: number;
  filterValue?: string;
}

export interface ColumnStatsParams {
  column: string;
  filters?: Record<string, string>;
  search?: string;
  expression?: string;
  topK?: number;
}

export interface ColumnStatsResult {
  column: string;
  isNumeric: boolean;
  totalCount: number;
  nullCount: number;
  nullRate: number;
  distinctCount: number;
  min?: number | string;
  max?: number | string;
  mean?: number;
  bins: ColumnStatBin[];
}

export interface ExportStreamParams {
  format: 'csv' | 'json' | 'jsonl';
  scope: 'filtered' | 'all';
  sort?: SortSpec | null;
  filters?: Record<string, string>;
  search?: string;
  expression?: string;
}

export interface ExportStreamResult {
  savedPath?: string;
  rowCount: number;
  cancelled?: boolean;
}

export interface RpcMethodMap {
  'metadata.get': { params: Record<string, never> | undefined; result: MetadataResult };
  'rows.fetch': { params: RowsFetchParams; result: RowsFetchResult };
  'column.stats': { params: ColumnStatsParams; result: ColumnStatsResult };
  'export.stream': { params: ExportStreamParams; result: ExportStreamResult };
}

export type RpcMethod = keyof RpcMethodMap;

export interface RpcRequestMessage<M extends RpcMethod = RpcMethod> {
  type: 'rpc.request';
  requestId: string;
  method: M;
  params?: RpcMethodMap[M]['params'];
}

export interface RpcCancelMessage {
  type: 'rpc.cancel';
  requestId: string;
}

export interface RpcResponseMessage<M extends RpcMethod = RpcMethod> {
  type: 'rpc.response';
  requestId: string;
  result?: RpcMethodMap[M]['result'];
  error?: { code?: string; message: string };
}

export interface VscodePostMessageApi {
  postMessage: (message: Record<string, unknown>) => void;
}

export interface RpcClientOptions {
  vscodeApi?: VscodePostMessageApi;
  defaultTimeoutMs?: number;
  addEventListener?: (type: 'message', listener: (ev: MessageEvent) => void) => void;
  removeEventListener?: (type: 'message', listener: (ev: MessageEvent) => void) => void;
}

export interface RpcCallOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class RpcError extends Error {
  public readonly code: string;
  constructor(message: string, code = 'RPC_ERROR') {
    super(message);
    this.name = 'RpcError';
    this.code = code;
  }
}

export interface VscodeRpcClient {
  call<M extends RpcMethod>(
    method: M,
    params?: RpcMethodMap[M]['params'],
    options?: RpcCallOptions,
  ): Promise<RpcMethodMap[M]['result']>;
  dispose(): void;
}

let reqSeq = 0;

export function createVscodeRpcClient(options: RpcClientOptions = {}): VscodeRpcClient {
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 30000;
  const getApi = (): VscodePostMessageApi | undefined =>
    options.vscodeApi ?? (typeof window !== 'undefined' ? (window.vscode as VscodePostMessageApi | undefined) : undefined);

  const pending = new Map<
    string,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
      cleanupAbort?: () => void;
    }
  >();

  const onMessage = (event: MessageEvent) => {
    const msg = event.data as RpcResponseMessage | undefined;
    if (!msg || msg.type !== 'rpc.response' || !msg.requestId) return;
    const entry = pending.get(msg.requestId);
    if (!entry) return;
    pending.delete(msg.requestId);
    clearTimeout(entry.timer);
    entry.cleanupAbort?.();
    if (msg.error) {
      entry.reject(new RpcError(msg.error.message, msg.error.code ?? 'HOST_ERROR'));
    } else {
      entry.resolve(msg.result);
    }
  };

  const addListener: ((type: 'message', listener: (ev: MessageEvent) => void) => void) | undefined =
    options.addEventListener ??
    (typeof window !== 'undefined' ? (type, fn) => window.addEventListener(type, fn as EventListener) : undefined);
  const removeListener: ((type: 'message', listener: (ev: MessageEvent) => void) => void) | undefined =
    options.removeEventListener ??
    (typeof window !== 'undefined' ? (type, fn) => window.removeEventListener(type, fn as EventListener) : undefined);

  addListener?.('message', onMessage);

  return {
    call<M extends RpcMethod>(
      method: M,
      params?: RpcMethodMap[M]['params'],
      callOptions?: RpcCallOptions,
    ): Promise<RpcMethodMap[M]['result']> {
      const api = getApi();
      if (!api) {
        return Promise.reject(new RpcError('VS Code webview API is not available', 'NO_VSCODE_API'));
      }
      if (callOptions?.signal?.aborted) {
        return Promise.reject(new RpcError('Request aborted', 'ABORTED'));
      }

      const requestId = `rpc_${Date.now()}_${++reqSeq}`;
      const timeoutMs = callOptions?.timeoutMs ?? defaultTimeoutMs;

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          api.postMessage({ type: 'rpc.cancel', requestId });
          reject(new RpcError(`RPC timeout after ${timeoutMs}ms for ${method}`, 'TIMEOUT'));
        }, timeoutMs);

        let cleanupAbort: (() => void) | undefined;
        if (callOptions?.signal) {
          const onAbort = () => {
            if (!pending.has(requestId)) return;
            pending.delete(requestId);
            clearTimeout(timer);
            api.postMessage({ type: 'rpc.cancel', requestId });
            reject(new RpcError('Request aborted', 'ABORTED'));
          };
          callOptions.signal.addEventListener('abort', onAbort, { once: true });
          cleanupAbort = () => callOptions.signal?.removeEventListener('abort', onAbort);
        }

        pending.set(requestId, {
          resolve: resolve as (val: unknown) => void,
          reject,
          timer,
          cleanupAbort,
        });

        api.postMessage({
          type: 'rpc.request',
          requestId,
          method,
          params,
        });
      });
    },

    dispose() {
      removeListener?.('message', onMessage);
      for (const [, entry] of pending) {
        clearTimeout(entry.timer);
        entry.cleanupAbort?.();
        entry.reject(new RpcError('RPC client disposed', 'DISPOSED'));
      }
      pending.clear();
    },
  };
}
