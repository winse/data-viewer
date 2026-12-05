// Pure Node/Browser-safe utilities and RPC types (zero React / BlueprintJS / DOM dependencies).
export type {
  ViewerDataMode,
  SortSpec,
  MetadataResult,
  RowsFetchParams,
  RowsFetchResult,
  ColumnStatBin,
  ColumnStatsParams,
  ColumnStatsResult,
  ExportStreamParams,
  ExportStreamResult,
  ClipboardWriteParams,
  ClipboardWriteResult,
  ClipboardReadResult,
  RpcMethod,
  RpcMethodMap,
  RpcRequestMessage,
  RpcCancelMessage,
  RpcResponseMessage,
} from './protocol/rpc';

export {
  safeStringify,
  classifyCellValue,
  formatCellValue,
  formatPreviewValue,
  isBinaryValue,
  extractBinaryBytes,
  bytesToHexDump,
  bytesToBase64,
  bytesToUtf8,
  tryParseTimestamp,
  computeColumnStats,
} from './utils/dataUtils';
export type {
  CellSemanticKind,
  BinaryCellPayload,
  UnionCellPayload,
  ClassifiedCell,
} from './utils/dataUtils';

export {
  formatAsTSV,
  formatAsCSV,
  formatAsJSON,
  formatAsMarkdownTable,
  formatAsSqlIn,
} from './utils/copyFormats';

export { compileExpressionFilter } from './utils/expressionFilter';

export { parseDelimitedBlock, coercePastedValue } from './utils/tsvParser';

export {
  resolveColumnTypeHint,
  canInlineEditCell,
  formatValueForInlineEdit,
  parseInlineEditValue,
  areCellValuesEqual,
} from './utils/inlineCellEditor';
export type { InlineParseResult } from './utils/inlineCellEditor';

export {
  cloneOverlay,
  applyCellPatches,
  countOverlayCells,
  isCellModified,
  mergeRowsWithOverlay,
} from './utils/sparseOverlay';
export type { SerializedEditOverlay, CellPatch } from './utils/sparseOverlay';
