/**
 * RFC 4180-compliant TSV / CSV block parser for clipboard paste operations.
 * Handles quoted fields, escaped double-quotes (""), embedded newlines, CRLF,
 * and trailing blank line stripping (standard Excel / spreadsheet copy behavior).
 */

export function parseDelimitedBlock(text: string, delimiter?: '\t' | ','): string[][] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Auto-detect delimiter if not explicitly supplied: prefer tab if present outside quotes
  let sep: '\t' | ',' = delimiter ?? '\t';
  if (!delimiter) {
    let inQuotes = false;
    let tabs = 0;
    let commas = 0;
    for (let i = 0; i < normalized.length && i < 4096; i += 1) {
      const ch = normalized[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes) {
        if (ch === '\t') tabs += 1;
        else if (ch === ',') commas += 1;
      }
    }
    sep = tabs > 0 || commas === 0 ? '\t' : ',';
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < normalized.length && normalized[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i += 1;
    } else if (ch === sep) {
      currentRow.push(field);
      field = '';
      i += 1;
    } else if (ch === '\n') {
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = '';
      i += 1;
    } else {
      field += ch;
      i += 1;
    }
  }

  // Push remaining field / row unless it's just a single trailing newline
  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field);
    rows.push(currentRow);
  }

  // Strip a single trailing empty line added by Excel/macOS Numbers copy
  if (rows.length > 1 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }

  return rows;
}

/**
 * Coerces a pasted string cell into the closest semantic value based on an existing
 * sample cell value or schema type hint.
 */
export function coercePastedValue(raw: string, referenceValue?: unknown, schemaTypeHint?: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.toUpperCase() === 'NULL' || trimmed === '\\N') {
    return null;
  }
  if (raw === '""') {
    return '';
  }

  const hint = (schemaTypeHint || '').toLowerCase();
  const refType = referenceValue !== null && referenceValue !== undefined ? typeof referenceValue : '';

  if (refType === 'boolean' || hint.includes('bool')) {
    if (trimmed.toLowerCase() === 'true' || trimmed === '1') return true;
    if (trimmed.toLowerCase() === 'false' || trimmed === '0') return false;
  }

  if (
    refType === 'number' ||
    hint.includes('int') ||
    hint.includes('float') ||
    hint.includes('double') ||
    hint.includes('decimal')
  ) {
    if (trimmed !== '' && !Number.isNaN(Number(trimmed))) {
      return Number(trimmed);
    }
  }

  if (
    (refType === 'object' || hint.includes('struct') || hint.includes('map') || hint.includes('list') || hint.includes('array')) &&
    ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return raw;
    }
  }

  // Fallback auto-detection when column has no reference sample
  if (!refType && !hint) {
    if (trimmed.toLowerCase() === 'true') return true;
    if (trimmed.toLowerCase() === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isSafeInteger(n) || trimmed.includes('.')) return n;
    }
  }

  return raw;
}
