import { safeStringify } from './dataUtils';

function cellToPlainString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return safeStringify(val);
  return String(val);
}

export function formatAsTSV(rows: Record<string, unknown>[], columns: string[], includeHeader = true): string {
  const lines: string[] = [];
  if (includeHeader) lines.push(columns.join('\t'));
  for (const row of rows) {
    lines.push(columns.map((col) => cellToPlainString(row[col]).replace(/[\t\r\n]+/g, ' ')).join('\t'));
  }
  return lines.join('\n');
}

export function formatAsCSV(rows: Record<string, unknown>[], columns: string[], includeHeader = true): string {
  const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines: string[] = [];
  if (includeHeader) lines.push(columns.map(esc).join(','));
  for (const row of rows) {
    lines.push(columns.map((col) => esc(cellToPlainString(row[col]))).join(','));
  }
  return lines.join('\n');
}

export function formatAsJSON(rows: Record<string, unknown>[], columns?: string[]): string {
  const projected = columns
    ? rows.map((row) => {
        const obj: Record<string, unknown> = {};
        for (const col of columns) obj[col] = row[col] ?? null;
        return obj;
      })
    : rows;
  return safeStringify(projected, 2);
}

export function formatAsMarkdownTable(rows: Record<string, unknown>[], columns: string[]): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
  const header = `| ${columns.map(esc).join(' | ')} |`;
  const sep = `| ${columns.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${columns.map((c) => esc(cellToPlainString(row[c]))).join(' | ')} |`);
  return [header, sep, ...body].join('\n');
}

export function formatAsSqlIn(column: string, values: unknown[]): string {
  const unique: unknown[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const key = `${typeof v}:${String(v)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(v);
    }
  }
  const literals = unique.map((v) => {
    if (typeof v === 'number' || typeof v === 'bigint') return String(v);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return `'${String(v).replace(/'/g, "''")}'`;
  });
  return `${column} IN (${literals.join(', ')})`;
}
