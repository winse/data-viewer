import { describe, expect, it } from 'vitest';
import { createVscodeRpcClient } from '../src/protocol/rpc';
import {
  bytesToHexDump,
  classifyCellValue,
  computeColumnStats,
  tryParseTimestamp,
} from '../src/utils/dataUtils';
import {
  formatAsCSV,
  formatAsJSON,
  formatAsMarkdownTable,
  formatAsSqlIn,
  formatAsTSV,
} from '../src/utils/copyFormats';
import { compileExpressionFilter } from '../src/utils/expressionFilter';
import { detectLocale, translate } from '../src/i18n';

describe('RPC Protocol Client', () => {
  it('resolves rpc.request with matching requestId', async () => {
    let listener: ((ev: MessageEvent) => void) | null = null;
    const posted: Record<string, unknown>[] = [];
    const client = createVscodeRpcClient({
      vscodeApi: {
        postMessage: (msg) => {
          posted.push(msg);
          if (msg.type === 'rpc.request') {
            setTimeout(() => {
              listener?.({
                data: {
                  type: 'rpc.response',
                  requestId: msg.requestId,
                  result: { schema: { fields: [] }, header: ['id'], totalRows: 100000, mode: 'streaming' },
                },
              } as MessageEvent);
            }, 5);
          }
        },
      },
      addEventListener: (_t, fn) => {
        listener = fn;
      },
      removeEventListener: () => {
        listener = null;
      },
    });

    const meta = await client.call('metadata.get');
    expect(meta.mode).toBe('streaming');
    expect(meta.totalRows).toBe(100000);
    expect(posted.length).toBe(1);
    client.dispose();
  });

  it('cancels in-flight request via AbortController', async () => {
    const posted: Record<string, unknown>[] = [];
    const client = createVscodeRpcClient({
      vscodeApi: { postMessage: (m) => posted.push(m) },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    });
    const ctrl = new AbortController();
    const promise = client.call('rows.fetch', { offset: 0, limit: 50 }, { signal: ctrl.signal });
    ctrl.abort();
    await expect(promise).rejects.toMatchObject({ code: 'ABORTED' });
    expect(posted.some((m) => m.type === 'rpc.cancel')).toBe(true);
    client.dispose();
  });
});

describe('Semantic Cell Classification & Binary/Timestamp Helpers', () => {
  it('distinguishes NULL, empty string, bool, binary, nested, and union', () => {
    expect(classifyCellValue(null).kind).toBe('null');
    expect(classifyCellValue('').kind).toBe('empty');
    expect(classifyCellValue(true).kind).toBe('boolean');
    expect(classifyCellValue(new Uint8Array([0x41, 0x42])).kind).toBe('binary');
    expect(classifyCellValue({ a: 1, b: 2 }).kind).toBe('nested');
    expect(classifyCellValue({ __type: 'union', branch: 'string', value: 'hi' }).kind).toBe('union');
  });

  it('formats hex dump and parses timestamps', () => {
    const hex = bytesToHexDump(new Uint8Array([0x48, 0x69]));
    expect(hex).toContain('48 69');
    expect(hex).toContain('|Hi|');
    const d = tryParseTimestamp(1700000000000);
    expect(d?.toISOString()).toBe('2023-11-14T22:13:20.000Z');
  });
});

describe('Copy Formats & Expression Filter', () => {
  const rows = [
    { id: 1, status: 'OK', amount: 150 },
    { id: 2, status: 'FAILED', amount: 50 },
    { id: 3, status: 'OK', amount: 300 },
  ];

  it('serializes TSV, CSV, JSON, Markdown, and SQL IN', () => {
    expect(formatAsTSV(rows, ['id', 'status'])).toContain('1\tOK');
    expect(formatAsCSV(rows, ['id', 'status'])).toContain('1,OK');
    expect(JSON.parse(formatAsJSON(rows, ['id']))).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(formatAsMarkdownTable(rows, ['id', 'status'])).toContain('| 1 | OK |');
    expect(formatAsSqlIn('status', rows.map((r) => r.status))).toBe("status IN ('OK', 'FAILED')");
  });

  it('evaluates compound expression filters safely', () => {
    const pred = compileExpressionFilter('amount > 100 && status != "FAILED"');
    const matched = rows.filter(pred);
    expect(matched.map((r) => r.id)).toEqual([1, 3]);
  });

  it('computes numeric and categorical column stats', () => {
    const numStats = computeColumnStats(rows, 'amount');
    expect(numStats.isNumeric).toBe(true);
    expect(numStats.min).toBe(50);
    expect(numStats.max).toBe(300);

    const catStats = computeColumnStats(rows, 'status');
    expect(catStats.isNumeric).toBe(false);
    expect(catStats.bins[0]).toMatchObject({ label: 'OK', count: 2 });
  });

  it('resolves i18n translations', () => {
    expect(detectLocale('zh-CN')).toBe('zh');
    expect(translate('zh', 'mode.streaming')).toBe('流式模式');
    expect(translate('en', 'mode.streaming')).toBe('Streaming Mode');
  });
});
