// Common hooks
export { useIsDarkTheme } from './hooks/useTheme';
export { useDataViewer } from './hooks/useDataViewer';
export type { UseDataViewerReturn } from './hooks/useDataViewer';

// Common components
export { Pagination } from './components/Pagination';
export type { PaginationProps } from './components/Pagination';
export { SchemaView } from './components/SchemaView';
export type { SchemaViewMode, SchemaField, SchemaViewProps } from './components/SchemaView';
export { DataTable } from './components/DataTable';
export type { DataTableProps } from './components/DataTable';
export { DataViewerApp, ThemedDataViewer } from './components/DataViewerApp';
export type { DataViewerAppProps, ThemedDataViewerProps } from './components/DataViewerApp';

// VS Code window type declaration
declare global {
  interface Window {
    vscode?: {
      postMessage: (message: {
        type: string;
        data?: unknown;
        message?: string;
        level?: string;
        isOpen?: boolean;
        height?: number;
        viewMode?: string;
      }) => void;
    };
  }
}