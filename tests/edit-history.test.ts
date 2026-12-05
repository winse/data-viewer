import { describe, expect, it } from 'vitest';
import {
  createHistoryState,
  pushHistoryEntry,
  stepRedo,
  stepUndo,
} from '../src/shell/useHistoryStack';
import { resolveShortcutEditAction } from '../src/shell/useEditCommands';
import { coercePastedValue, parseDelimitedBlock } from '../src/utils/tsvParser';
import {
  applyCellPatches,
  countOverlayCells,
  isCellModified,
  mergeRowsWithOverlay,
} from '../src/utils/sparseOverlay';

describe('Command History Stack (50-step ring, branch truncation, 400ms coalescing)', () => {
  it('supports push, undo, redo, and redo-branch truncation on new action', () => {
    let h = createHistoryState({ q: '' });
    h = pushHistoryEntry(h, { q: 'a' }, 'Type a', 50, { now: 1000 });
    h = pushHistoryEntry(h, { q: 'ab' }, 'Type ab', 50, { now: 2000 });
    expect(h.index).toBe(2);

    const u1 = stepUndo(h);
    expect(u1.undoneLabel).toBe('Type ab');
    expect(u1.next.entries[u1.next.index].state).toEqual({ q: 'a' });

    // Pushing after undo truncates forward redo branch
    const branched = pushHistoryEntry(u1.next, { q: 'ac' }, 'Type ac', 50, { now: 3000 });
    expect(branched.entries.length).toBe(3);
    expect(stepRedo(branched).redoneLabel).toBeUndefined();

    const u2 = stepUndo(branched);
    const r1 = stepRedo(u2.next);
    expect(r1.redoneLabel).toBe('Type ac');
    expect(r1.next.entries[r1.next.index].state).toEqual({ q: 'ac' });
  });

  it('coalesces rapid consecutive updates with matching coalesceKey within 400ms', () => {
    let h = createHistoryState({ val: 0 });
    h = pushHistoryEntry(h, { val: 1 }, 'Slide 1', 50, { coalesceKey: 'wght', now: 1000 });
    h = pushHistoryEntry(h, { val: 2 }, 'Slide 2', 50, { coalesceKey: 'wght', now: 1150 });
    h = pushHistoryEntry(h, { val: 3 }, 'Slide 3', 50, { coalesceKey: 'wght', now: 1300 });
    // All 3 rapid slider ticks merged into 1 undo step!
    expect(h.entries.length).toBe(2);
    expect(h.entries[h.index].state).toEqual({ val: 3 });

    // After >400ms pause, starts a new undo entry
    h = pushHistoryEntry(h, { val: 4 }, 'Slide 4', 50, { coalesceKey: 'wght', now: 2000 });
    expect(h.entries.length).toBe(3);
  });

  it('enforces maxDepth cap without losing recent history', () => {
    let h = createHistoryState(0);
    for (let i = 1; i <= 60; i += 1) {
      h = pushHistoryEntry(h, i, `Step ${i}`, 50, { now: i * 1000 });
    }
    expect(h.entries.length).toBe(51); // 1 baseline + 50 steps
    expect(h.entries[h.index].state).toBe(60);
  });
});

describe('RFC 4180 TSV / CSV Block Parser & Smart Type Coercion', () => {
  it('parses Excel TSV with quoted newlines, escaped quotes, CRLF, and trailing newline', () => {
    const raw = '101\t"Hello ""World"""\t"Line 1\nLine 2"\r\n102\tNULL\ttrue\r\n';
    const grid = parseDelimitedBlock(raw, '\t');
    expect(grid).toEqual([
      ['101', 'Hello "World"', 'Line 1\nLine 2'],
      ['102', 'NULL', 'true'],
    ]);
  });

  it('coerces NULL, numbers, booleans, and JSON objects accurately', () => {
    expect(coercePastedValue('NULL', 'abc')).toBeNull();
    expect(coercePastedValue('42.5', 10)).toBe(42.5);
    expect(coercePastedValue('true', false)).toBe(true);
    expect(coercePastedValue('{"k":1}', { k: 0 })).toEqual({ k: 1 });
  });
});

describe('Sparse Edit Overlay & Shortcut Action Resolution', () => {
  it('applies patches, auto-prunes reverted cells, and merges across streaming page offsets', () => {
    const baseRows = [
      { id: 55001, status: 'OK' },
      { id: 55002, status: 'FAILED' },
    ];
    let overlay = applyCellPatches(
      {},
      [
        { rowIndex: 55000, column: 'status', value: 'PENDING' },
        { rowIndex: 55001, column: 'status', value: null },
      ],
    );
    expect(countOverlayCells(overlay)).toBe(2);
    expect(isCellModified(overlay, 55000, 'status')).toBe(true);

    const merged = mergeRowsWithOverlay(baseRows, overlay, 55000);
    expect(merged[0].status).toBe('PENDING');
    expect(merged[1].status).toBeNull();

    // Reverting row 55000 back to original 'OK' prunes it cleanly from overlay
    overlay = applyCellPatches(
      overlay,
      [{ rowIndex: 55000, column: 'status', value: 'OK' }],
      (rIdx, col) => baseRows[rIdx - 55000]?.[col as 'status'],
    );
    expect(isCellModified(overlay, 55000, 'status')).toBe(false);
    expect(countOverlayCells(overlay)).toBe(1);
  });

  it('resolves cross-platform Ctrl/Cmd C, X, V, Z, Shift+Z, and Y shortcuts', () => {
    expect(resolveShortcutEditAction({ key: 'c', ctrlKey: true })).toBe('copy');
    expect(resolveShortcutEditAction({ key: 'x', metaKey: true })).toBe('cut');
    expect(resolveShortcutEditAction({ key: 'v', ctrlKey: true })).toBe('paste');
    expect(resolveShortcutEditAction({ key: 'z', metaKey: true })).toBe('undo');
    expect(resolveShortcutEditAction({ key: 'z', metaKey: true, shiftKey: true })).toBe('redo');
    expect(resolveShortcutEditAction({ key: 'y', ctrlKey: true })).toBe('redo');
    expect(resolveShortcutEditAction({ key: 'c', ctrlKey: false })).toBeNull();
  });
});
