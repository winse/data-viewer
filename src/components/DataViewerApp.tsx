import {
  Button,
  Icon,
  Menu,
  MenuDivider,
  MenuItem,
  NonIdealState,
  ProgressBar,
  Spinner,
  Tooltip,
  type IconName,
} from '@blueprintjs/core';
import React, { useEffect, useState } from 'react';
import { type UseDataViewerReturn } from '../hooks/useDataViewer';
import { useI18n } from '../i18n';
import { readHostClipboard, writeHostClipboard } from '../protocol/rpc';
import { SplitPane } from '../shell/SplitPane';
import { ThemedShell } from '../shell/ThemedShell';
import { isEditableElement, replaceEditableSelection } from '../shell/useEditCommands';

export interface DataViewerAppProps {
  label: string;
  schemaPanel: React.ReactNode;
  recordsPanel: React.ReactNode;
  metadataPanel?: React.ReactNode;
  data: UseDataViewerReturn;
}

export interface ThemedDataViewerProps {
  children: React.ReactNode;
  locale?: string;
}

type ViewMode = 'both' | 'schema' | 'records' | 'metadata';

type ShellContextMenuState =
  | {
      kind: 'editable';
      x: number;
      y: number;
      el: HTMLInputElement | HTMLTextAreaElement;
      selStart: number;
      selEnd: number;
      hasSelection: boolean;
    }
  | {
      kind: 'selection';
      x: number;
      y: number;
      text: string;
    };

export const ThemedDataViewer: React.FC<ThemedDataViewerProps> = ({ children, locale }) => (
  <ThemedShell locale={locale}>{children}</ThemedShell>
);

export const DataViewerApp: React.FC<DataViewerAppProps> = ({
  label,
  schemaPanel,
  recordsPanel,
  metadataPanel,
  data,
}) => {
  const { t, locale, setLocale } = useI18n();
  const [viewMode, setViewMode] = useState<ViewMode>('both');
  const [contextMenu, setContextMenu] = useState<ShellContextMenuState | null>(null);
  const viewModePreferenceReceivedRef = React.useRef(false);

  const {
    loading,
    fetchingPage,
    error,
    progress,
    total,
    totalMatched,
    mode,
    prunedRowGroups,
    totalRowGroups,
    modifiedCellCount,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    toastMessage,
    undo,
    redo,
    rpcClient,
    notifyToast,
  } = data;

  const viewOptions: { mode: ViewMode; icon: IconName; label: string }[] = [
    { mode: 'both', icon: 'layout-grid', label: t('view.both') },
    { mode: 'schema', icon: 'diagram-tree', label: t('view.schema') },
    { mode: 'records', icon: 'th-list', label: t('view.records') },
    ...(metadataPanel
      ? [{ mode: 'metadata' as const, icon: 'info-sign' as const, label: t('view.metadata') }]
      : []),
  ];

  React.useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const message = event.data;
      if (message && message.type === 'viewModePreference' && message.viewMode) {
        setViewMode(message.viewMode);
        setTimeout(() => {
          viewModePreferenceReceivedRef.current = true;
        }, 0);
      }
    };
    window.addEventListener('message', handleMessage);
    window.vscode?.postMessage({ type: 'getViewModePreference' });
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  React.useEffect(() => {
    if (window.vscode && viewModePreferenceReceivedRef.current && viewMode !== 'metadata') {
      window.vscode.postMessage({ type: 'saveViewModePreference', viewMode });
    }
  }, [viewMode]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [contextMenu]);

  const clampMenuPos = (clientX: number, clientY: number, menuWidth: number, menuHeight: number) => ({
    x: Math.min(clientX, Math.max(8, window.innerWidth - menuWidth - 8)),
    y: Math.min(clientY, Math.max(8, window.innerHeight - menuHeight - 8)),
  });

  const handleShellContextMenuCapture = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      isEditableElement(target) &&
      (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    ) {
      e.preventDefault();
      e.stopPropagation();
      const selStart = target.selectionStart ?? target.value.length;
      const selEnd = target.selectionEnd ?? target.value.length;
      const { x, y } = clampMenuPos(e.clientX, e.clientY, 204, 240);
      setContextMenu({
        kind: 'editable',
        x,
        y,
        el: target,
        selStart,
        selEnd,
        hasSelection: selEnd > selStart,
      });
    }
  };

  const handleShellContextMenu = (e: React.MouseEvent) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    const domSelection = window.getSelection()?.toString() ?? '';
    if (domSelection.trim().length > 0) {
      const { x, y } = clampMenuPos(e.clientX, e.clientY, 204, 60);
      setContextMenu({ kind: 'selection', x, y, text: domSelection });
    } else {
      setContextMenu(null);
    }
  };

  const handleEditableCut = (ctx: Extract<ShellContextMenuState, { kind: 'editable' }>) => {
    const selected = ctx.el.value.slice(ctx.selStart, ctx.selEnd);
    if (!selected) return;
    void writeHostClipboard(selected, rpcClient);
    ctx.el.focus();
    ctx.el.setSelectionRange(ctx.selStart, ctx.selEnd);
    replaceEditableSelection(ctx.el, '');
    notifyToast(locale === 'zh' ? '已剪切' : 'Cut to clipboard');
  };

  const handleEditableCopy = (ctx: Extract<ShellContextMenuState, { kind: 'editable' }>) => {
    const selected = ctx.el.value.slice(ctx.selStart, ctx.selEnd);
    if (!selected) return;
    void writeHostClipboard(selected, rpcClient);
    ctx.el.focus();
    ctx.el.setSelectionRange(ctx.selStart, ctx.selEnd);
    notifyToast(locale === 'zh' ? '已复制到剪贴板' : 'Copied to clipboard');
  };

  const handleEditablePaste = async (ctx: Extract<ShellContextMenuState, { kind: 'editable' }>) => {
    const clipText = await readHostClipboard(rpcClient);
    ctx.el.focus();
    if (!clipText) {
      notifyToast(locale === 'zh' ? '剪贴板为空' : 'Clipboard is empty');
      return;
    }
    ctx.el.setSelectionRange(ctx.selStart, ctx.selEnd);
    replaceEditableSelection(ctx.el, clipText);
    notifyToast(locale === 'zh' ? '已粘贴' : 'Pasted');
  };

  if (loading) {
    return (
      <div className="dv-loading-state">
        <Spinner size={32} />
        <p>{t('loading.data')}</p>
        {progress > 0 && <ProgressBar value={Math.min(1, progress / 100)} />}
      </div>
    );
  }

  if (error) {
    return <NonIdealState icon="error" title={t('error.title')} description={error} />;
  }

  return (
    <div className="dv-app-shell" onContextMenuCapture={handleShellContextMenuCapture} onContextMenu={handleShellContextMenu}>
      <header className="dv-topbar">
        <div className="dv-topbar-left">
          <Icon icon="th" size={14} className="dv-topbar-icon" />
          <span className="dv-topbar-title">{label} Explorer</span>
          <span className={`dv-mode-pill is-${mode}`}>
            <span className="dv-mode-dot" />
            {mode === 'streaming' ? t('mode.streaming') : t('mode.client')}
          </span>
          <span className="dv-topbar-stat">
            {totalMatched === total
              ? `${total.toLocaleString()} ${t('status.rows')}`
              : `${totalMatched.toLocaleString()} / ${total.toLocaleString()} ${t('status.rows')}`}
          </span>
          {modifiedCellCount > 0 && (
            <span className="dv-edited-pill">
              {modifiedCellCount} {t('edit.modifiedCells')}
            </span>
          )}
          {prunedRowGroups !== undefined && prunedRowGroups > 0 && totalRowGroups !== undefined && (
            <span className="dv-topbar-stat">
              {t('status.pruned')}: {prunedRowGroups}/{totalRowGroups}
            </span>
          )}
          {fetchingPage && <Spinner size={14} />}
          {toastMessage && <span className="dv-toast-pill">{toastMessage}</span>}
        </div>

        <div className="dv-topbar-right">
          <div className="dv-history-group">
            <Tooltip
              content={canUndo && undoLabel ? `${t('edit.undo')}: ${undoLabel}` : t('edit.nothingToUndo')}
              placement="bottom"
              hoverOpenDelay={300}
              compact
            >
              <Button
                small
                minimal
                icon="undo"
                disabled={!canUndo}
                aria-label={t('edit.undo')}
                onClick={undo}
              />
            </Tooltip>
            <Tooltip
              content={canRedo && redoLabel ? `${t('edit.redo')}: ${redoLabel}` : t('edit.nothingToRedo')}
              placement="bottom"
              hoverOpenDelay={300}
              compact
            >
              <Button
                small
                minimal
                icon="redo"
                disabled={!canRedo}
                aria-label={t('edit.redo')}
                onClick={redo}
              />
            </Tooltip>
          </div>

          <div className="dv-segmented">
            {viewOptions.map((option) => {
              const isActive = viewMode === option.mode;
              return (
                <Tooltip
                  key={option.mode}
                  content={option.label}
                  placement="bottom"
                  hoverOpenDelay={400}
                  compact
                  disabled={isActive}
                >
                  <button
                    type="button"
                    className={`dv-seg-btn ${isActive ? 'is-active' : ''}`}
                    aria-label={option.label}
                    aria-pressed={isActive}
                    onClick={() => setViewMode(option.mode)}
                  >
                    <Icon icon={option.icon} size={12} />
                    {isActive && <span>{option.label}</span>}
                  </button>
                </Tooltip>
              );
            })}
          </div>

          <Tooltip
            content={locale === 'zh' ? 'English' : '中文'}
            placement="bottom"
            hoverOpenDelay={400}
            compact
          >
            <Button
              small
              minimal
              className="dv-lang-btn"
              icon={<Icon icon="translate" size={12} />}
              aria-label={locale === 'zh' ? 'Switch to English' : '切换到中文'}
              onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
            />
          </Tooltip>
        </div>
      </header>

      <div className="dv-app-body">
        {viewMode === 'both' && (
          <SplitPane primary={schemaPanel} secondary={recordsPanel} initialPrimaryPercent={24} />
        )}
        {viewMode === 'schema' && <div className="dv-full-pane">{schemaPanel}</div>}
        {viewMode === 'records' && <div className="dv-full-pane">{recordsPanel}</div>}
        {viewMode === 'metadata' && metadataPanel && <div className="dv-full-pane">{metadataPanel}</div>}
      </div>

      {contextMenu && (
        <div
          className="dv-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <Menu>
            {contextMenu.kind === 'editable' ? (
              <>
                <MenuItem
                  icon="undo"
                  text={locale === 'zh' ? '撤销' : 'Undo'}
                  label="Ctrl/Cmd+Z"
                  onClick={() => {
                    contextMenu.el.focus();
                    document.execCommand?.('undo');
                    setContextMenu(null);
                  }}
                />
                <MenuItem
                  icon="redo"
                  text={locale === 'zh' ? '重做' : 'Redo'}
                  label="Ctrl/Cmd+Y"
                  onClick={() => {
                    contextMenu.el.focus();
                    document.execCommand?.('redo');
                    setContextMenu(null);
                  }}
                />
                <MenuDivider />
                <MenuItem
                  icon="cut"
                  text={locale === 'zh' ? '剪切' : 'Cut'}
                  label="Ctrl/Cmd+X"
                  disabled={!contextMenu.hasSelection}
                  onClick={() => {
                    handleEditableCut(contextMenu);
                    setContextMenu(null);
                  }}
                />
                <MenuItem
                  icon="clipboard"
                  text={locale === 'zh' ? '复制' : 'Copy'}
                  label="Ctrl/Cmd+C"
                  disabled={!contextMenu.hasSelection}
                  onClick={() => {
                    handleEditableCopy(contextMenu);
                    setContextMenu(null);
                  }}
                />
                <MenuItem
                  icon="duplicate"
                  text={locale === 'zh' ? '粘贴' : 'Paste'}
                  label="Ctrl/Cmd+V"
                  onClick={() => {
                    const ctx = contextMenu;
                    setContextMenu(null);
                    void handleEditablePaste(ctx);
                  }}
                />
                <MenuDivider />
                <MenuItem
                  icon="select"
                  text={locale === 'zh' ? '全选' : 'Select All'}
                  label="Ctrl/Cmd+A"
                  onClick={() => {
                    contextMenu.el.focus();
                    contextMenu.el.select();
                    setContextMenu(null);
                  }}
                />
              </>
            ) : (
              <MenuItem
                icon="clipboard"
                text={locale === 'zh' ? '复制选中文本' : 'Copy Selection'}
                label="Ctrl/Cmd+C"
                onClick={() => {
                  void writeHostClipboard(contextMenu.text, rpcClient);
                  notifyToast(locale === 'zh' ? '已复制到剪贴板' : 'Copied to clipboard');
                  setContextMenu(null);
                }}
              />
            )}
          </Menu>
        </div>
      )}
    </div>
  );
};
