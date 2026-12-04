# data-viewer v1.0 Architecture Blueprint

## 1. Goals & Scope
- Decouple downstream VS Code extensions (`parquet-explorer`, `avro-explorer`, `ttf-explorer`) from the hardcoded `../data-viewer` relative path by packaging `@winse/data-viewer` with clean sub-path exports (`./shell`, `./tabular`, `./styles`) and a `prepare` build script.
- Evolve from client-only in-memory rendering to a dual-mode engine:
  - **Client Mode** (`<= 50,000` rows by default): instant in-memory sorting, filtering, search, and column profiling.
  - **Host Streaming Mode** (`> 50,000` rows or host-driven): viewport/page slicing, sorting, filtering, column statistics, and streaming export delegated to Extension Host via typed RPC.

## 2. Package Exports & Module Split
| Entry Point | Target Consumers | Contents |
| :--- | :--- | :--- |
| `@winse/data-viewer` (default) | `parquet-explorer`, `avro-explorer` | Re-exports both `shell` and `tabular` for backward compatibility |
| `@winse/data-viewer/shell` | `ttf-explorer`, `parquet-explorer`, `avro-explorer` | `useIsDarkTheme`, `ThemedShell` / `ThemedDataViewer`, `SplitPane`, `useVscodeRpc`, `i18n` (`zh`/`en`), keyboard shortcuts, status bar |
| `@winse/data-viewer/tabular` | `parquet-explorer`, `avro-explorer` | `DataViewerApp`, `useDataViewer` (dual-mode), `DataTable`, `SchemaView`, `CellPreviewPanel` (Tree/JSON/Hex/Timestamp), `ColumnProfilePanel`, `Pagination`, `dataUtils` |
| `@winse/data-viewer/styles` | All consumers | Shared SCSS / CSS variables & theme tokens |

## 3. Unified Extension Host <-> Webview RPC Protocol (`src/protocol/rpc.ts`)
Every RPC request carries `{ type: 'rpc.request', requestId, method, params }` and receives `{ type: 'rpc.response', requestId, result?, error? }`. Legacy messages (`getData`, `data`, `loading`, `error`, `viewModePreference`, `previewPreference`) remain supported for full backward compatibility.
- `metadata.get`: Returns `{ schema, header, totalRows, mode: 'client' | 'streaming', fileInfo?, extraTabs? }` immediately on open.
- `rows.fetch`: `{ offset, limit, sort?: { column, direction }, filters?: Record<string, string>, search?: string, expression?: string }` -> `{ rows, totalMatched, offset, limit, prunedGroups? }`.
- `column.stats`: `{ column, filters?, search? }` -> `{ column, isNumeric, totalCount, nullCount, distinctCount, min?, max?, mean?, bins?: { label, count, filterValue? }[] }`.
- `export.stream`: `{ format: 'csv' | 'json' | 'jsonl', scope: 'filtered' | 'all', filters?, search?, sort? }` -> `{ savedPath?, rowCount, cancelled? }`.

## 4. UI & UX Enhancements
- **Semantic Cell Rendering**: Distinct styling for `NULL` badge, empty string `""`, booleans, binary byte-length chips, and compact nested Struct/List/Map summaries.
- **Table Interactions**: Pin/freeze leading columns, double-click column border auto-fit, `Ctrl+C` TSV/CSV copy, context menu copy as JSON / Markdown table / SQL `IN (...)`.
- **Cell Preview Evolution**: Collapsible JSON/Struct tree view, Binary Hex / UTF-8 / Base64 toggle, and multi-timezone timestamp inspector (UTC / Local / Unix ms).
- **Column Profiling Drill-Down**: Histogram + Min/Max/Mean/Null% for numeric columns; Top-K frequency bar chart with one-click filter drill-down for categorical columns.
- **i18n**: Built-in `en` / `zh` dictionary synced with VS Code language with override support.

## 5. Verification Matrix
- **Unit Tests (Vitest)**: `rpc` client/timeout/cancellation, `dataUtils` semantic formatting & copy serializers (TSV/JSON/Markdown/SQL), `i18n`, client-side filter/sort/stats engine.
- **Visual Sandbox & Regression**: Local Vite preview (`npm run preview:webview`) with mock VS Code API + headless Chromium screenshots in both VS Code Dark and Light themes.
