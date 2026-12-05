import React from 'react';
import { createRoot } from 'react-dom/client';
import {
  DataTable,
  DataViewerApp,
  SchemaView,
  ThemedDataViewer,
  useDataViewer,
} from '../src/index';
import '../src/styles/index.scss';

const params = new URLSearchParams(window.location.search);
const theme = params.get('theme') || 'dark';
document.body.className = theme === 'light' ? 'vscode-light' : 'vscode-dark';

let mockClip = '';
const mockRows = Array.from({ length: 120 }, (_, i) => ({
  id: i + 1,
  event_time: new Date(1700000000000 + i * 60000).toISOString(),
  status: i % 5 === 0 ? 'FAILED' : i % 3 === 0 ? 'PENDING' : 'OK',
  amount: Number(((i + 1) * 12.75).toFixed(2)),
  active: i % 2 === 0,
  note: i % 4 === 0 ? null : i % 7 === 0 ? '' : `Order #${i + 1}`,
  payload: { region: i % 2 === 0 ? 'us-west' : 'ap-east', retries: i % 3 },
  raw_bytes: { __type: 'binary', length: 16, base64: 'SGVsbG8gUGFycXVldCEhIQ==' },
}));

const mockSchema = {
  type: 'record',
  name: 'OrdersDataset',
  fields: [
    { name: 'id', type: 'int64' },
    { name: 'event_time', type: 'timestamp(ms, UTC)' },
    { name: 'status', type: 'string' },
    { name: 'amount', type: 'decimal(10,2)' },
    { name: 'active', type: 'boolean' },
    { name: 'note', type: ['null', 'string'] },
    { name: 'payload', type: 'struct<region:string,retries:int32>' },
    { name: 'raw_bytes', type: 'binary' },
  ],
};

window.vscode = {
  postMessage: (msg: Record<string, unknown>) => {
    if (msg.type === 'rpc.request') {
      const { requestId, method, params: p } = msg as { requestId: string; method: string; params?: any };
      setTimeout(() => {
        if (method === 'metadata.get') {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'rpc.response',
                requestId,
                result: {
                  schema: mockSchema,
                  header: mockSchema.fields.map((f) => f.name),
                  totalRows: 120000,
                  mode: 'streaming',
                  pageSize: 25,
                },
              },
            }),
          );
        } else if (method === 'rows.fetch') {
          const offset = p?.offset ?? 0;
          const limit = p?.limit ?? 25;
          window.dispatchEvent(
            new MessageEvent('message', {
              data: {
                type: 'rpc.response',
                requestId,
                result: {
                  rows: mockRows.slice(offset % mockRows.length, (offset % mockRows.length) + limit),
                  totalMatched: 120000,
                  offset,
                  limit,
                  prunedRowGroups: 2,
                  totalRowGroups: 8,
                },
              },
            }),
          );
        } else if (method === 'clipboard.write') {
          mockClip = p?.text ?? '';
          window.dispatchEvent(
            new MessageEvent('message', { data: { type: 'rpc.response', requestId, result: { ok: true } } }),
          );
        } else if (method === 'clipboard.read') {
          window.dispatchEvent(
            new MessageEvent('message', { data: { type: 'rpc.response', requestId, result: { text: mockClip } } }),
          );
        }
      }, 10);
    }
  },
};

const SandboxApp: React.FC = () => {
  const data = useDataViewer('Sandbox');
  return (
    <ThemedDataViewer locale={params.get('lang') || 'en'}>
      <DataViewerApp
        label="Parquet"
        data={data}
        schemaPanel={<SchemaView schema={data.schema} />}
        recordsPanel={
          <DataTable
            records={data.records}
            header={data.header}
            filteredRecords={data.filteredRecords}
            schema={data.schema}
            mode={data.mode}
            totalMatched={data.totalMatched}
            page={data.page}
            pageSize={data.pageSize}
            sort={data.sort}
            filters={data.filters}
            search={data.search}
            expression={data.expression}
            expressionError={data.expressionError}
            pinnedCount={data.pinnedCount}
            stagingEditMode={data.stagingEditMode}
            editOverlay={data.editOverlay}
            modifiedCellCount={data.modifiedCellCount}
            rpcClient={data.rpcClient}
            onPageChange={data.setPage}
            onPageSizeChange={data.setPageSize}
            onSortChange={data.setSort}
            onColumnFilterChange={data.setColumnFilter}
            onSearchChange={data.setSearch}
            onExpressionChange={data.setExpression}
            onClearFilters={data.clearFilters}
            onPinnedCountChange={data.setPinnedCount}
            onStagingEditModeChange={data.setStagingEditMode}
            onApplyStagedPatches={data.applyStagedPatches}
            onResetStagedEdits={data.resetStagedEdits}
            onUndo={data.undo}
            onRedo={data.redo}
            onNotifyToast={data.notifyToast}
            onCopyToClipboard={data.copyToHostClipboard}
            onReadFromClipboard={data.readFromHostClipboard}
            onFetchColumnStats={data.fetchColumnStats}
            onStreamExport={data.streamExport}
          />
        }
      />
    </ThemedDataViewer>
  );
};

createRoot(document.getElementById('root')!).render(<SandboxApp />);
