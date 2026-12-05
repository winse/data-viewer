import { useEffect, useRef } from 'react';
import { readHostClipboard, writeHostClipboard, type VscodeRpcClient } from '../protocol/rpc';

export type EditActionKind = 'copy' | 'cut' | 'paste' | 'undo' | 'redo' | null;

export function isEditableElement(target: EventTarget | Element | null): target is HTMLInputElement | HTMLTextAreaElement | HTMLElement {
  if (!target || typeof (target as Element).tagName !== 'string') return false;
  const el = target as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color'].includes(type);
  }
  if (tag === 'textarea') return true;
  if (el.isContentEditable) return true;
  return false;
}

/**
 * Returns true when an editable input/textarea opts into the application's unified
 * Undo/Redo history stack (e.g., controlled Search / Filter / Waterfall inputs) via
 * `data-history-managed="true"` on itself or an ancestor wrapper.
 */
export function isHistoryManagedElement(target: EventTarget | Element | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  return Boolean((target as Element).closest('[data-history-managed="true"]'));
}

export function hasNonEmptyDomSelection(): boolean {
  if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return false;
  const sel = window.getSelection();
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

export function resolveShortcutEditAction(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): EditActionKind {
  if (e.altKey) return null;
  const mod = Boolean(e.ctrlKey || e.metaKey);
  if (!mod) return null;
  const k = e.key.toLowerCase();
  if (k === 'c' && !e.shiftKey) return 'copy';
  if (k === 'x' && !e.shiftKey) return 'cut';
  if (k === 'v' && !e.shiftKey) return 'paste';
  if (k === 'z' && !e.shiftKey) return 'undo';
  if ((k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey)) return 'redo';
  return null;
}

/** Inserts text at the active cursor/selection of an input or textarea and dispatches a React-compatible input event. */
export function replaceEditableSelection(
  el: HTMLInputElement | HTMLTextAreaElement,
  insertedText: string,
): void {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const nextVal = el.value.slice(0, start) + insertedText + el.value.slice(end);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(el, nextVal);
  } else {
    el.value = nextVal;
  }
  const cursor = start + insertedText.length;
  el.setSelectionRange(cursor, cursor);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export interface EditCommandHandlers {
  onCopy?: () => void | Promise<void>;
  onCut?: () => void | Promise<void>;
  onPaste?: (text: string) => void | Promise<void>;
  onUndo?: () => void;
  onRedo?: () => void;
  rpc?: VscodeRpcClient | null;
  enabled?: boolean;
}

/**
 * Registers focus-aware keyboard (`Ctrl/Cmd+C/X/V/Z/Y`) and native DOM (`copy`/`cut`/`paste`)
 * listeners. Preserves native editing inside `<input>` / `<textarea>` (with VS Code host clipboard
 * fallback when Webview blocks clipboard access), while routing canvas-level actions—and Undo/Redo
 * on `data-history-managed="true"` controlled search/filter inputs—to the application's history stack.
 */
export function useEditCommands(handlers: EditCommandHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (handlers.enabled === false) return;

    // Track whether a native paste event succeeded right after Ctrl/Cmd+V inside an input
    let nativePasteHandled = false;

    const onCopyEvent = (e: ClipboardEvent) => {
      const target = e.target ?? document.activeElement;
      if (isEditableElement(target) || hasNonEmptyDomSelection()) {
        // Let native copy work, and mirror to host clipboard so OS clipboard always stays synced
        const selText = isEditableElement(target) && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
          ? target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0)
          : window.getSelection()?.toString() ?? '';
        if (selText) {
          void writeHostClipboard(selText, ref.current.rpc);
        }
        return;
      }
      if (ref.current.onCopy) {
        e.preventDefault();
        void ref.current.onCopy();
      }
    };

    const onCutEvent = (e: ClipboardEvent) => {
      const target = e.target ?? document.activeElement;
      if (isEditableElement(target)) {
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          const selText = target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0);
          if (selText) {
            void writeHostClipboard(selText, ref.current.rpc);
          }
        }
        return;
      }
      if (ref.current.onCut) {
        e.preventDefault();
        void ref.current.onCut();
      }
    };

    const onPasteEvent = (e: ClipboardEvent) => {
      nativePasteHandled = true;
      const target = e.target ?? document.activeElement;
      if (isEditableElement(target)) {
        const clipText = e.clipboardData?.getData('text/plain') ?? '';
        if (!clipText && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
          // Webview blocked clipboardData; inject via Extension Host RPC
          e.preventDefault();
          void readHostClipboard(ref.current.rpc).then((hostText) => {
            if (hostText) replaceEditableSelection(target, hostText);
          });
        }
        return;
      }
      if (ref.current.onPaste) {
        e.preventDefault();
        const clipText = e.clipboardData?.getData('text/plain') ?? '';
        if (clipText) {
          void ref.current.onPaste(clipText);
        } else {
          void readHostClipboard(ref.current.rpc).then((hostText) => {
            if (hostText) void ref.current.onPaste?.(hostText);
          });
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolveShortcutEditAction(e);
      if (!action) return;

      const active = document.activeElement;
      const inEditable = isEditableElement(active);

      if (inEditable) {
        // Controlled Search / Filter / Waterfall inputs opt into the app's unified Undo/Redo stack
        if (action === 'undo' && isHistoryManagedElement(active) && ref.current.onUndo) {
          e.preventDefault();
          ref.current.onUndo();
          return;
        }
        if (action === 'redo' && isHistoryManagedElement(active) && ref.current.onRedo) {
          e.preventDefault();
          ref.current.onRedo();
          return;
        }
        // Inside other <input>/<textarea> (e.g. inline cell draft): keep native undo/redo/copy/cut.
        // For Ctrl/Cmd+V in VS Code webviews where native paste event might not fire at all:
        if (action === 'paste' && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)) {
          nativePasteHandled = false;
          setTimeout(() => {
            if (!nativePasteHandled && document.activeElement === active) {
              void readHostClipboard(ref.current.rpc).then((hostText) => {
                if (hostText) replaceEditableSelection(active, hostText);
              });
            }
          }, 35);
        }
        return;
      }

      // If user highlighted text in Schema/Preview/Tables with mouse, let Ctrl+C copy that text
      if (action === 'copy' && hasNonEmptyDomSelection()) {
        const text = window.getSelection()?.toString() ?? '';
        if (text) {
          e.preventDefault();
          void writeHostClipboard(text, ref.current.rpc);
        }
        return;
      }

      if (action === 'copy' && ref.current.onCopy) {
        e.preventDefault();
        void ref.current.onCopy();
      } else if (action === 'cut' && ref.current.onCut) {
        e.preventDefault();
        void ref.current.onCut();
      } else if (action === 'paste' && ref.current.onPaste) {
        nativePasteHandled = false;
        e.preventDefault();
        void readHostClipboard(ref.current.rpc).then((hostText) => {
          if (hostText) void ref.current.onPaste?.(hostText);
        });
      } else if (action === 'undo' && ref.current.onUndo) {
        e.preventDefault();
        ref.current.onUndo();
      } else if (action === 'redo' && ref.current.onRedo) {
        e.preventDefault();
        ref.current.onRedo();
      }
    };

    window.addEventListener('copy', onCopyEvent);
    window.addEventListener('cut', onCutEvent);
    window.addEventListener('paste', onPasteEvent);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('copy', onCopyEvent);
      window.removeEventListener('cut', onCutEvent);
      window.removeEventListener('paste', onPasteEvent);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handlers.enabled]);
}
