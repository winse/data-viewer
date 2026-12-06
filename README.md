# @winse/data-viewer

Shared UI shell, tabular data workbench, editing engine, and Extension Host ↔ Webview RPC library powering [Parquet Explorer](https://github.com/winse/parquet-explorer), [Avro Explorer](https://github.com/winse/avro-explorer), and [TTF Explorer](https://github.com/winse/ttf-explorer).

## Entrypoints

`@winse/data-viewer` provides tree-shakeable entrypoints so Extension Host (Node) code and lightweight shells never pull in heavy table or syntax-highlighting dependencies:

| Entrypoint | Purpose |
| --- | --- |
| `@winse/data-viewer` | Full barrel export (shell + tabular + core + protocol) |
| `@winse/data-viewer/core` | Pure Node-safe utilities (expression filter compiler, RFC 4180 TSV parser, sparse edit overlay, data/type helpers) |
| `@winse/data-viewer/shell` | Lightweight Webview shell (`ThemedShell`, `SplitPane`, `StatusBar`, `useEditCommands`, `useHistoryStack`, `I18nProvider`, Host RPC & clipboard helpers) |
| `@winse/data-viewer/tabular` | Tabular workbench (`DataViewerApp`, `DataTable`, `SchemaView`, `CellPreviewPanel`, `ColumnProfilePanel`, `Pagination`, `useDataViewer`) |
| `@winse/data-viewer/protocol` | Type-safe Extension Host ↔ Webview RPC protocol (`metadata.get`, `rows.fetch`, `column.stats`, `export.stream`, `clipboard.write`, `clipboard.read`) |
| `@winse/data-viewer/styles` | Shared BlueprintJS 6 + VS Code theme-aware SCSS |

## Key Capabilities (v1.1.0)

- **Studio Workbench Shell**: Minimalist 38px top bar, theme-synced Blueprint 6 light/dark chrome, `en` / `zh` i18n, resizable split panes, and single-row pagination.
- **Unified Copy / Paste / Cut / Undo / Redo**:
  - Bidirectional Extension Host clipboard RPC (`clipboard.write` / `clipboard.read`) bypassing VS Code Webview `navigator.clipboard` restrictions.
  - Capture-phase `useEditCommands` routing: inside `<input>` / `<textarea>`, `Ctrl/Cmd+Z` & `Ctrl/Cmd+Y` stay strictly within the input's native undo stack (invoking `document.execCommand('undo' | 'redo')` and using `execCommand('insertText' | 'delete')` for paste/cut so Chromium preserves native undo history); on the canvas, shortcuts drive the 50-step coalescing `useHistoryStack`.
  - Global custom Host-RPC right-click context menus for inputs, textareas, and DOM selections while preserving BlueprintJS Table cell context menus.
- **Staging Edit Mode & Inline Cell Editor**:
  - Sparse in-memory edit overlay (`SparseEditOverlay`) with amber modified-cell indicators, multi-cell RFC 4180 TSV paste, Cut/Delete to `NULL`, and overlay-merged streaming export.
  - Double-click / `F2` inline cell editing with schema-aware validation (`NULL`, `""`, numbers, booleans, decimals, nested JSON, Avro unions, binary read-only guard), `Tab`/`Shift+Tab` horizontal navigation, `Enter`/`Shift+Enter` vertical commit, and IME composition guard.
- **Querying & Inspection**: Safe expression filter compiler, global search, column filters, column profiling histograms, and expandable JSON/timestamp cell preview panel.

## Development

```bash
npm install
npm run build        # Compile TypeScript declarations & JS to dist/
npm run watch        # Incremental watch build
npm test             # Run Vitest unit suite (22 tests)
npm run clean        # Remove dist/
```

## License

MIT © winse
