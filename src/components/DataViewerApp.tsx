import {
  Button,
  Icon,
  NonIdealState,
  ProgressBar,
  Spinner,
  Tooltip,
  type IconName,
} from '@blueprintjs/core';
import React, { useState } from 'react';
import { type UseDataViewerReturn } from '../hooks/useDataViewer';
import { useI18n } from '../i18n';
import { SplitPane } from '../shell/SplitPane';
import { ThemedShell } from '../shell/ThemedShell';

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
    <div className="dv-app-shell">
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
    </div>
  );
};
