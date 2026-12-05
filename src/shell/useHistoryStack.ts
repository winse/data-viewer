import { useCallback, useRef, useState } from 'react';

export interface HistoryEntry<T> {
  state: T;
  label: string;
  coalesceKey?: string;
  timestamp: number;
}

export interface HistoryEngineState<T> {
  entries: HistoryEntry<T>[];
  index: number;
}

export interface PushHistoryOptions<T = unknown> {
  coalesceKey?: string;
  coalesceWindowMs?: number;
  now?: number;
  isEqual?: (a: T, b: T) => boolean;
}

export function createHistoryState<T>(initialState: T, label = 'Initial'): HistoryEngineState<T> {
  return {
    entries: [{ state: initialState, label, timestamp: 0 }],
    index: 0,
  };
}

export function pushHistoryEntry<T>(
  engine: HistoryEngineState<T>,
  nextState: T,
  label: string,
  maxDepth = 50,
  options: PushHistoryOptions<T> = {},
): HistoryEngineState<T> {
  const current = engine.entries[engine.index];
  const eq = options.isEqual ?? ((a, b) => JSON.stringify(a) === JSON.stringify(b));
  if (current && eq(current.state, nextState)) {
    return engine;
  }

  const now = options.now ?? Date.now();
  const windowMs = options.coalesceWindowMs ?? 400;

  // Truncate any redo branch ahead of current index
  const baseEntries = engine.entries.slice(0, engine.index + 1);

  // Coalesce rapid consecutive updates with matching coalesceKey (e.g., typing or slider drag)
  if (
    options.coalesceKey &&
    engine.index > 0 &&
    current.coalesceKey === options.coalesceKey &&
    now - current.timestamp <= windowMs
  ) {
    const replaced = [...baseEntries];
    replaced[replaced.length - 1] = {
      state: nextState,
      label,
      coalesceKey: options.coalesceKey,
      timestamp: now,
    };
    return { entries: replaced, index: replaced.length - 1 };
  }

  const appended = [
    ...baseEntries,
    {
      state: nextState,
      label,
      coalesceKey: options.coalesceKey,
      timestamp: now,
    },
  ];

  // Cap at maxDepth steps (+1 for initial baseline)
  const limit = Math.max(2, maxDepth + 1);
  if (appended.length > limit) {
    const overflow = appended.length - limit;
    const trimmed = appended.slice(overflow);
    return { entries: trimmed, index: trimmed.length - 1 };
  }

  return { entries: appended, index: appended.length - 1 };
}

export function stepUndo<T>(engine: HistoryEngineState<T>): {
  next: HistoryEngineState<T>;
  undoneLabel?: string;
} {
  if (engine.index <= 0) return { next: engine };
  const undoneLabel = engine.entries[engine.index].label;
  return {
    next: { entries: engine.entries, index: engine.index - 1 },
    undoneLabel,
  };
}

export function stepRedo<T>(engine: HistoryEngineState<T>): {
  next: HistoryEngineState<T>;
  redoneLabel?: string;
} {
  if (engine.index >= engine.entries.length - 1) return { next: engine };
  const nextIndex = engine.index + 1;
  return {
    next: { entries: engine.entries, index: nextIndex },
    redoneLabel: engine.entries[nextIndex].label,
  };
}

export interface UseHistoryStackReturn<T> {
  state: T;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  pushState: (nextState: T, label: string, coalesceKey?: string) => void;
  undo: () => { state: T; label: string } | null;
  redo: () => { state: T; label: string } | null;
  reset: (newInitialState: T, label?: string) => void;
}

export function useHistoryStack<T>(
  initialState: T,
  maxDepth = 50,
  coalesceWindowMs = 400,
): UseHistoryStackReturn<T> {
  const [engine, setEngine] = useState<HistoryEngineState<T>>(() => createHistoryState(initialState));
  const engineRef = useRef(engine);
  engineRef.current = engine;

  const pushState = useCallback(
    (nextState: T, label: string, coalesceKey?: string) => {
      setEngine((prev) => {
        const updated = pushHistoryEntry(prev, nextState, label, maxDepth, {
          coalesceKey,
          coalesceWindowMs,
        });
        engineRef.current = updated;
        return updated;
      });
    },
    [maxDepth, coalesceWindowMs],
  );

  const undo = useCallback((): { state: T; label: string } | null => {
    const cur = engineRef.current;
    if (cur.index <= 0) return null;
    const { next, undoneLabel } = stepUndo(cur);
    engineRef.current = next;
    setEngine(next);
    return { state: next.entries[next.index].state, label: undoneLabel ?? '' };
  }, []);

  const redo = useCallback((): { state: T; label: string } | null => {
    const cur = engineRef.current;
    if (cur.index >= cur.entries.length - 1) return null;
    const { next, redoneLabel } = stepRedo(cur);
    engineRef.current = next;
    setEngine(next);
    return { state: next.entries[next.index].state, label: redoneLabel ?? '' };
  }, []);

  const reset = useCallback((newInitialState: T, label = 'Reset') => {
    const fresh = createHistoryState(newInitialState, label);
    engineRef.current = fresh;
    setEngine(fresh);
  }, []);

  return {
    state: engine.entries[engine.index].state,
    canUndo: engine.index > 0,
    canRedo: engine.index < engine.entries.length - 1,
    undoLabel: engine.index > 0 ? engine.entries[engine.index].label : null,
    redoLabel: engine.index < engine.entries.length - 1 ? engine.entries[engine.index + 1].label : null,
    pushState,
    undo,
    redo,
    reset,
  };
}
