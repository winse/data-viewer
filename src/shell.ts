// Lightweight shell entrypoint — zero @blueprintjs/table or prismjs dependency.
// Ideal for ttf-explorer and shared VS Code webview chrome.

export { useIsDarkTheme } from './hooks/useTheme';
export { useVscodeMessage } from './hooks/useVscodeMessage';
export { ThemedShell } from './shell/ThemedShell';
export type { ThemedShellProps } from './shell/ThemedShell';
export { SplitPane } from './shell/SplitPane';
export type { SplitPaneProps } from './shell/SplitPane';
export { StatusBar } from './shell/StatusBar';
export type { StatusBarItem, StatusBarProps } from './shell/StatusBar';
export { useKeyboardShortcuts } from './shell/useKeyboardShortcuts';
export type { ShortcutMap } from './shell/useKeyboardShortcuts';
export {
  createHistoryState,
  pushHistoryEntry,
  stepUndo,
  stepRedo,
  useHistoryStack,
} from './shell/useHistoryStack';
export type {
  HistoryEntry,
  HistoryEngineState,
  PushHistoryOptions,
  UseHistoryStackReturn,
} from './shell/useHistoryStack';
export {
  isEditableElement,
  isHistoryManagedElement,
  hasNonEmptyDomSelection,
  resolveShortcutEditAction,
  replaceEditableSelection,
  useEditCommands,
} from './shell/useEditCommands';
export type { EditActionKind, EditCommandHandlers } from './shell/useEditCommands';
export { I18nProvider, useI18n, detectLocale, translate } from './i18n';
export type { Locale } from './i18n';
export {
  createVscodeRpcClient,
  writeHostClipboard,
  readHostClipboard,
  RpcError,
} from './protocol/rpc';
export type {
  ViewerDataMode,
  SortSpec,
  MetadataResult,
  RowsFetchParams,
  RowsFetchResult,
  ColumnStatBin,
  ColumnStatsParams,
  ColumnStatsResult,
  ExportStreamParams,
  ExportStreamResult,
  ClipboardWriteParams,
  ClipboardWriteResult,
  ClipboardReadResult,
  RpcMethod,
  RpcMethodMap,
  RpcRequestMessage,
  RpcCancelMessage,
  RpcResponseMessage,
  VscodeRpcClient,
} from './protocol/rpc';
