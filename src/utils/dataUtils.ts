import type { ColumnStatsResult } from '../protocol/rpc';

export type CellSemanticKind =
  | 'null'
  | 'empty'
  | 'boolean'
  | 'number'
  | 'binary'
  | 'union'
  | 'nested'
  | 'string';

export interface BinaryCellPayload {
  __type: 'binary';
  length: number;
  base64?: string;
  hexPreview?: string;
}

export interface UnionCellPayload {
  __type: 'union';
  branch: string;
  value: unknown;
}

export interface ClassifiedCell {
  kind: CellSemanticKind;
  display: string;
  badge?: string;
  raw: unknown;
}

export function safeStringify(value: unknown, space?: number): string {
  try {
    return JSON.stringify(
      value,
      (_key, val) => (typeof val === 'bigint' ? val.toString() : val),
      space,
    );
  } catch {
    return String(value);
  }
}

export function isBinaryPayload(value: unknown): value is BinaryCellPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>).__type === 'binary'
  );
}

export function isUnionPayload(value: unknown): value is UnionCellPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<string, unknown>).__type === 'union'
  );
}

export function isBinaryValue(value: unknown): boolean {
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return true;
  if (isBinaryPayload(value)) return true;
  if (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: string }).type === 'Buffer' &&
    Array.isArray((value as { data?: unknown }).data)
  ) {
    return true;
  }
  return false;
}

export function extractBinaryBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: string }).type === 'Buffer' &&
    Array.isArray((value as { data?: number[] }).data)
  ) {
    return new Uint8Array((value as { data: number[] }).data);
  }
  if (isBinaryPayload(value) && value.base64) {
    if (typeof atob === 'function') {
      const bin = atob(value.base64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    }
    const g = globalThis as unknown as { Buffer?: { from: (b: string, enc: string) => Uint8Array } };
    if (g.Buffer) {
      return new Uint8Array(g.Buffer.from(value.base64, 'base64'));
    }
  }
  return null;
}

export function bytesToHexDump(bytes: Uint8Array, maxBytes = 512): string {
  const slice = bytes.subarray(0, maxBytes);
  const lines: string[] = [];
  for (let offset = 0; offset < slice.length; offset += 16) {
    const chunk = slice.subarray(offset, offset + 16);
    const addr = offset.toString(16).padStart(8, '0');
    const hex = Array.from(chunk)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')
      .padEnd(47, ' ');
    const ascii = Array.from(chunk)
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    lines.push(`${addr}  ${hex}  |${ascii}|`);
  }
  if (bytes.length > maxBytes) {
    lines.push(`... (${bytes.length - maxBytes} more bytes)`);
  }
  return lines.join('\n');
}

export function bytesToBase64(bytes: Uint8Array): string {
  const g = globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } };
  if (g.Buffer) {
    return g.Buffer.from(bytes).toString('base64');
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  return Array.from(bytes)
    .map((b) => String.fromCharCode(b))
    .join('');
}

export function classifyCellValue(value: unknown): ClassifiedCell {
  if (value === null || value === undefined) {
    return { kind: 'null', display: 'NULL', badge: 'NULL', raw: value };
  }
  if (value === '') {
    return { kind: 'empty', display: '""', badge: 'empty', raw: value };
  }
  if (typeof value === 'boolean') {
    return { kind: 'boolean', display: value ? 'true' : 'false', badge: value ? 'true' : 'false', raw: value };
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return { kind: 'number', display: String(value), raw: value };
  }
  if (isUnionPayload(value)) {
    const inner = classifyCellValue(value.value);
    return {
      kind: 'union',
      display: inner.display,
      badge: value.branch,
      raw: value,
    };
  }
  if (isBinaryValue(value)) {
    const bytes = extractBinaryBytes(value);
    const len = isBinaryPayload(value) ? value.length : bytes?.length ?? 0;
    return {
      kind: 'binary',
      display: `Binary (${len} B)`,
      badge: `${len} B`,
      raw: value,
    };
  }
  if (Array.isArray(value)) {
    return {
      kind: 'nested',
      display: `[${value.length} items]`,
      badge: `List(${value.length})`,
      raw: value,
    };
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>);
    const preview = keys.slice(0, 3).join(', ') + (keys.length > 3 ? ', …' : '');
    return {
      kind: 'nested',
      display: `{${preview}}`,
      badge: `Struct(${keys.length})`,
      raw: value,
    };
  }
  return { kind: 'string', display: String(value), raw: value };
}

export function formatCellValue(value: unknown): string {
  const c = classifyCellValue(value);
  if (c.kind === 'null') return '';
  if (c.kind === 'empty') return '';
  if (c.kind === 'nested') return safeStringify(value);
  return c.display;
}

export function formatPreviewValue(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'object') {
    return safeStringify(value, 2);
  }
  return String(value);
}

export function tryParseTimestamp(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 1e15) return new Date(Math.floor(value / 1e6));
    if (value > 1e12 && value < 1e15) return new Date(value);
    if (value > 1e9 && value <= 1e12) return new Date(value * 1000);
    return null;
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(value.trim())) {
    const ms = Date.parse(value.trim());
    if (!Number.isNaN(ms)) return new Date(ms);
  }
  return null;
}

export function computeColumnStats(
  records: Record<string, unknown>[],
  column: string,
  topK = 10,
): ColumnStatsResult {
  const totalCount = records.length;
  let nullCount = 0;
  const numericValues: number[] = [];
  const freq = new Map<string, number>();

  for (const row of records) {
    const raw = row[column];
    if (raw === null || raw === undefined || raw === '') {
      nullCount += 1;
      continue;
    }
    const strVal = typeof raw === 'object' ? safeStringify(raw) : String(raw);
    freq.set(strVal, (freq.get(strVal) ?? 0) + 1);
    const num = Number(raw);
    if (typeof raw !== 'boolean' && !Number.isNaN(num) && Number.isFinite(num)) {
      numericValues.push(num);
    }
  }

  const nonNullCount = totalCount - nullCount;
  const isNumeric = nonNullCount > 0 && numericValues.length >= nonNullCount * 0.85;
  const distinctCount = freq.size;
  const nullRate = totalCount > 0 ? nullCount / totalCount : 0;

  if (isNumeric && numericValues.length > 0) {
    let min = numericValues[0];
    let max = numericValues[0];
    let sum = 0;
    for (const n of numericValues) {
      if (n < min) min = n;
      if (n > max) max = n;
      sum += n;
    }
    const mean = sum / numericValues.length;
    const binCount = Math.min(10, Math.max(1, distinctCount));
    const bins = [];
    if (min === max) {
      bins.push({ label: String(min), count: numericValues.length, filterValue: String(min) });
    } else {
      const step = (max - min) / binCount;
      const counts = new Array<number>(binCount).fill(0);
      for (const n of numericValues) {
        const idx = Math.min(binCount - 1, Math.floor((n - min) / step));
        counts[idx] += 1;
      }
      for (let i = 0; i < binCount; i += 1) {
        const lo = min + i * step;
        const hi = min + (i + 1) * step;
        bins.push({
          label: `${Number(lo.toFixed(2))} – ${Number(hi.toFixed(2))}`,
          count: counts[i],
        });
      }
    }
    return {
      column,
      isNumeric: true,
      totalCount,
      nullCount,
      nullRate,
      distinctCount,
      min,
      max,
      mean: Number(mean.toFixed(4)),
      bins,
    };
  }

  const sorted = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK)
    .map(([value, count]) => ({ label: value, count, filterValue: value }));

  return {
    column,
    isNumeric: false,
    totalCount,
    nullCount,
    nullRate,
    distinctCount,
    bins: sorted,
  };
}
