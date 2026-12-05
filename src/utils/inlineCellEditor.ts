import { isBinaryValue, isUnionPayload, safeStringify } from './dataUtils';

export interface InlineParseResult {
  ok: boolean;
  value?: unknown;
  error?: string;
}

/**
 * Extracts a normalized lowercase type hint for `columnName` from Parquet or Avro schemas.
 */
export function resolveColumnTypeHint(schema: unknown, columnName: string): string {
  if (!schema || typeof schema !== 'object') return '';
  const fields = (schema as { fields?: unknown[] }).fields;
  if (!Array.isArray(fields)) return '';

  const field = fields.find(
    (f) => f && typeof f === 'object' && (f as { name?: string }).name === columnName,
  ) as { type?: unknown } | undefined;
  if (!field || field.type === undefined) return '';

  const rawType = field.type;
  if (typeof rawType === 'string') return rawType.toLowerCase();
  if (Array.isArray(rawType)) {
    const nonNull = rawType.filter(
      (b) => b !== 'null' && !(b && typeof b === 'object' && (b as { type?: string }).type === 'null'),
    );
    return nonNull
      .map((b) => {
        if (typeof b === 'string') return b;
        if (b && typeof b === 'object') {
          const obj = b as { logicalType?: string; type?: string };
          return obj.logicalType || obj.type || '';
        }
        return '';
      })
      .filter(Boolean)
      .join('|')
      .toLowerCase();
  }
  if (typeof rawType === 'object' && rawType !== null) {
    const obj = rawType as { logicalType?: string; type?: string };
    return String(obj.logicalType || obj.type || '').toLowerCase();
  }
  return '';
}

export function canInlineEditCell(rawValue: unknown, schemaTypeHint = ''): boolean {
  if (isBinaryValue(rawValue)) return false;
  const hint = schemaTypeHint.toLowerCase();
  if (hint === 'binary' || hint === 'bytes' || hint === 'fixed') return false;
  return true;
}

/**
 * Formats an existing cell value into the initial text shown inside the inline input.
 * - `null` / `undefined` -> `'NULL'` (auto-selected on focus; clear to `""` for empty string)
 * - `''` -> `''`
 * - `UnionCellPayload` -> unwraps branch value for editing
 * - `Array` / `Object` -> compact JSON string
 */
export function formatValueForInlineEdit(rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined) return 'NULL';
  if (isUnionPayload(rawValue)) {
    return formatValueForInlineEdit(rawValue.value);
  }
  if (typeof rawValue === 'object') {
    return safeStringify(rawValue);
  }
  return String(rawValue);
}

/**
 * Parses and validates user draft text from the inline cell editor against the cell's
 * current value and optional schema column type hint.
 *
 * Conventions:
 * - `NULL` (case-insensitive) or `\N` -> `null`
 * - `"NULL"` (wrapped in double quotes) -> literal string `'NULL'`
 * - `""` or empty input on string columns -> `''` (empty string)
 * - Empty input on strictly numeric / boolean / JSON object columns -> `null`
 */
export function parseInlineEditValue(
  draft: string,
  currentValue?: unknown,
  schemaTypeHint = '',
): InlineParseResult {
  // Unwrap Avro multi-branch union wrapper if present so we validate inner value and re-wrap
  if (isUnionPayload(currentValue)) {
    const innerRes = parseInlineEditValue(draft, currentValue.value, schemaTypeHint);
    if (!innerRes.ok) return innerRes;
    if (innerRes.value === null) return { ok: true, value: null };
    return {
      ok: true,
      value: {
        __type: 'union',
        branch: currentValue.branch,
        value: innerRes.value,
      },
    };
  }

  const trimmed = draft.trim();
  if (trimmed.toUpperCase() === 'NULL' || trimmed === '\\N') {
    return { ok: true, value: null };
  }
  if (draft === '"NULL"' || draft === '"null"') {
    return { ok: true, value: draft.slice(1, -1) };
  }
  if (draft === '""') {
    return { ok: true, value: '' };
  }

  const hint = schemaTypeHint.toLowerCase();
  const isUnionHint = hint.includes('|');
  const curIsBool = typeof currentValue === 'boolean';
  const curIsNum = typeof currentValue === 'number';
  const curIsNested =
    typeof currentValue === 'object' && currentValue !== null && !isBinaryValue(currentValue);

  const isBoolColumn = curIsBool || (!isUnionHint && (hint === 'boolean' || hint === 'bool'));
  const isStrictNumberColumn =
    curIsNum ||
    (!isUnionHint &&
      !hint.includes('date') &&
      !hint.includes('time') &&
      !hint.includes('string') &&
      !hint.includes('utf8') &&
      (/\bint\d*\b/.test(hint) ||
        hint === 'long' ||
        hint.includes('float') ||
        hint.includes('double')));
  const isNestedColumn =
    curIsNested ||
    (!isUnionHint &&
      (hint.startsWith('struct') ||
        hint.startsWith('list') ||
        hint.startsWith('map') ||
        hint === 'record' ||
        hint === 'array'));

  if (isBoolColumn) {
    if (trimmed === '') return { ok: true, value: null };
    const lower = trimmed.toLowerCase();
    if (lower === 'true' || trimmed === '1') return { ok: true, value: true };
    if (lower === 'false' || trimmed === '0') return { ok: true, value: false };
    return { ok: false, error: 'Expected boolean (true / false / NULL)' };
  }

  if (isStrictNumberColumn) {
    if (trimmed === '') return { ok: true, value: null };
    const num = Number(trimmed);
    if (Number.isNaN(num) || !Number.isFinite(num)) {
      return { ok: false, error: 'Expected valid number or NULL' };
    }
    return { ok: true, value: num };
  }

  if (isNestedColumn) {
    if (trimmed === '') return { ok: true, value: null };
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed !== 'object' || parsed === null) {
        return { ok: false, error: 'Expected JSON object or array' };
      }
      return { ok: true, value: parsed };
    } catch {
      return { ok: false, error: 'Invalid JSON syntax' };
    }
  }

  // Decimal formatted as string in Avro (e.g. "123.45"): validate numeric syntax while preserving string precision if original was string
  if (!isUnionHint && hint.includes('decimal')) {
    if (trimmed === '') return { ok: true, value: null };
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return { ok: false, error: 'Expected decimal number or NULL' };
    }
    return { ok: true, value: typeof currentValue === 'number' ? Number(trimmed) : trimmed };
  }

  // If column had null value and no schema hint, gently auto-coerce booleans/numbers/JSON if unambiguous, otherwise string
  if ((currentValue === null || currentValue === undefined) && !hint) {
    if (trimmed === '') return { ok: true, value: '' };
    if (trimmed === 'true') return { ok: true, value: true };
    if (trimmed === 'false') return { ok: true, value: false };
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isSafeInteger(n) || trimmed.includes('.')) return { ok: true, value: n };
    }
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        return { ok: true, value: JSON.parse(trimmed) };
      } catch {
        // Treat as plain string
      }
    }
  }

  return { ok: true, value: draft };
}

/**
 * Deep value equality check so pressing Enter without changing the value does not create a dirty patch.
 */
export function areCellValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    return safeStringify(a) === safeStringify(b);
  }
  return false;
}
