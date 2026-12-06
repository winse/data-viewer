# Changelog

All notable changes to `@winse/data-viewer` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-06

### Added

- **Unified Copy / Paste / Cut / Undo / Redo**:
  - Bidirectional Extension Host clipboard RPC (`clipboard.write` / `clipboard.read`) in `src/protocol/rpc.ts`.
  - Focus-aware `useEditCommands` router (`src/shell/useEditCommands.ts`) and 50-step coalescing `useHistoryStack` (`src/shell/useHistoryStack.ts`).
  - RFC 4180 `tsvParser` (`src/utils/tsvParser.ts`) and sparse in-memory `SparseEditOverlay` (`src/utils/sparseOverlay.ts`) for non-destructive staging edits and overlay-merged streaming exports.
- **Inline Cell Editor**:
  - Double-click / `F2` / `Enter` inline cell editing in `DataTable.tsx` and `src/utils/inlineCellEditor.ts` with schema-aware parsing, `Tab`/`Enter` navigation, `Ctrl/Cmd+Backspace` to `NULL`, IME composition guard, and body right-click context menu.
- **Global Custom Host-RPC Context Menu**:
  - Unified custom right-click menu in `DataViewerApp.tsx` for all `<input>` / `<textarea>` fields (`Undo`, `Redo`, `Cut`, `Copy`, `Paste`, `Select All`) and DOM text selections, bypassing broken VS Code Webview native context menus while preserving table cell menus.

### Fixed

- Preserved Chromium native `<input>` / `<textarea>` Undo/Redo stack by using `document.execCommand('insertText' | 'delete')` in `replaceEditableSelection`.
- Captured `Ctrl/Cmd+Z` and `Ctrl/Cmd+Y` / `Ctrl/Cmd+Shift+Z` in capture phase inside editable inputs and invoked `document.execCommand('undo' | 'redo')` so VS Code's outer Webview keybinding forwarder cannot swallow them.
- Separated input editing Undo/Redo from Explorer history: toolbar Search and Expression Filter edit local drafts and commit 1 atomic step to Explorer history on `Enter` or blur.
- Initialized `VscodeRpcClient` synchronously via `useMemo` in `useDataViewer` so `rpcClient` is non-null from the first render.

## [1.0.1] - 2026-12-04

### Changed

- Polished toolbar layout, split pane handle, single-row pagination bar, and schema panel borders.

## [1.0.0] - 2026-12-04

### Added

- Minimalist VS Code Studio Workbench redesign with `en`/`zh` i18n, streaming RPC protocol (`metadata.get`, `rows.fetch`, `column.stats`, `export.stream`), expression filter, column profiling, and pure Node-safe `./core` entrypoint.
