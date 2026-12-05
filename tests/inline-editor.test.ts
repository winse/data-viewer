import { describe, expect, it } from 'vitest';
import {
  areCellValuesEqual,
  canInlineEditCell,
  formatValueForInlineEdit,
  parseInlineEditValue,
  resolveColumnTypeHint,
} from '../src/utils/inlineCellEditor';
import { applyCellPatches, countOverlayCells, isCellModified } from '../src/utils/sparseOverlay';

describe('Inline Cell Editor — Schema Type Resolution & Binary Guard', () => {
  const parquetSchema = {
    type: 'parquet',
    fields: [
      { name: 'id', type: 'Int64' },
      { name: 'payload', type: 'Struct<{region: Utf8}>' },
      { name: 'raw_bytes', type: 'Binary' },
    ],
  };

  const avroSchema = {
    type: 'record',
    name: 'Order',
    fields: [
      { name: 'note', type: ['null', 'string'] },
      { name: 'price', type: { type: 'bytes', logicalType: 'decimal', precision: 10, scale: 2 } },
      { name: 'active', type: 'boolean' },
      { name: 'multi', type: ['null', 'string', 'int'] },
    ],
  };

  it('extracts normalized type hints from both Parquet and Avro schemas', () => {
    expect(resolveColumnTypeHint(parquetSchema, 'id')).toBe('int64');
    expect(resolveColumnTypeHint(parquetSchema, 'payload')).toContain('struct');
    expect(resolveColumnTypeHint(parquetSchema, 'raw_bytes')).toBe('binary');
    expect(resolveColumnTypeHint(avroSchema, 'note')).toBe('string');
    expect(resolveColumnTypeHint(avroSchema, 'price')).toBe('decimal');
    expect(resolveColumnTypeHint(avroSchema, 'active')).toBe('boolean');
    expect(resolveColumnTypeHint(avroSchema, 'multi')).toBe('string|int');
  });

  it('blocks inline editing on binary values and binary schema columns', () => {
    expect(canInlineEditCell(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(canInlineEditCell({ __type: 'binary', length: 4, base64: 'AAAA' })).toBe(false);
    expect(canInlineEditCell('abc', 'binary')).toBe(false);
    expect(canInlineEditCell('abc', 'bytes')).toBe(false);
    expect(canInlineEditCell('123.45', 'decimal')).toBe(true);
    expect(canInlineEditCell({ a: 1 }, 'struct')).toBe(true);
  });
});

describe('Inline Cell Editor — Formatting, Validation & Union Preservation', () => {
  it('formats NULL, empty string, scalars, nested JSON, and union payloads', () => {
    expect(formatValueForInlineEdit(null)).toBe('NULL');
    expect(formatValueForInlineEdit('')).toBe('');
    expect(formatValueForInlineEdit(42)).toBe('42');
    expect(formatValueForInlineEdit({ a: 1 })).toBe('{"a":1}');
    expect(formatValueForInlineEdit({ __type: 'union', branch: 'string', value: 'hi' })).toBe('hi');
  });

  it('distinguishes NULL, escaped literal "NULL", and empty string "" accurately', () => {
    expect(parseInlineEditValue('NULL', 'hello', 'string')).toEqual({ ok: true, value: null });
    expect(parseInlineEditValue('\\N', 'hello', 'string')).toEqual({ ok: true, value: null });
    expect(parseInlineEditValue('"NULL"', 'hello', 'string')).toEqual({ ok: true, value: 'NULL' });
    expect(parseInlineEditValue('', 'hello', 'string')).toEqual({ ok: true, value: '' });
    expect(parseInlineEditValue('""', null, 'string')).toEqual({ ok: true, value: '' });
  });

  it('validates numeric, boolean, decimal, and nested JSON columns and rejects invalid drafts', () => {
    // Numeric
    expect(parseInlineEditValue('99.5', 10, 'double')).toEqual({ ok: true, value: 99.5 });
    expect(parseInlineEditValue('', 10, 'int64')).toEqual({ ok: true, value: null });
    expect(parseInlineEditValue('not-a-num', 10, 'int64').ok).toBe(false);

    // Boolean
    expect(parseInlineEditValue('false', true, 'boolean')).toEqual({ ok: true, value: false });
    expect(parseInlineEditValue('1', false, 'boolean')).toEqual({ ok: true, value: true });
    expect(parseInlineEditValue('maybe', true, 'boolean').ok).toBe(false);

    // Avro string-backed Decimal preserves string precision
    expect(parseInlineEditValue('1234567890.25', '10.00', 'decimal')).toEqual({
      ok: true,
      value: '1234567890.25',
    });
    expect(parseInlineEditValue('12.34.56', '10.00', 'decimal').ok).toBe(false);

    // Nested JSON Struct / List
    expect(parseInlineEditValue('{"region":"ap-east","retries":2}', { region: 'us' }, 'struct')).toEqual({
      ok: true,
      value: { region: 'ap-east', retries: 2 },
    });
    expect(parseInlineEditValue('{bad json', { region: 'us' }, 'struct').ok).toBe(false);
  });

  it('preserves Avro multi-branch union wrapper on edit and unwraps to null on NULL', () => {
    const unionCell = { __type: 'union' as const, branch: 'string', value: 'old' };
    expect(parseInlineEditValue('new-val', unionCell, 'string|int')).toEqual({
      ok: true,
      value: { __type: 'union', branch: 'string', value: 'new-val' },
    });
    expect(parseInlineEditValue('NULL', unionCell, 'string|int')).toEqual({
      ok: true,
      value: null,
    });
  });

  it('auto-prunes staged overlay when a nested JSON cell is edited back to its original value', () => {
    const baseObj = { region: 'us-west', retries: 1 };
    expect(areCellValuesEqual(baseObj, { region: 'us-west', retries: 1 })).toBe(true);

    let overlay = applyCellPatches({}, [
      { rowIndex: 3, column: 'payload', value: { region: 'eu-west', retries: 9 } },
    ]);
    expect(isCellModified(overlay, 3, 'payload')).toBe(true);

    overlay = applyCellPatches(
      overlay,
      [{ rowIndex: 3, column: 'payload', value: { region: 'us-west', retries: 1 } }],
      () => baseObj,
    );
    expect(isCellModified(overlay, 3, 'payload')).toBe(false);
    expect(countOverlayCells(overlay)).toBe(0);
  });
});
