import {
  Button,
  Icon,
  NonIdealState,
  ProgressBar,
  Spinner,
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
  const [viewMode, setViewMode] = useState<'both' | 'schema' | 'records' | 'metadata'>('both');
  const viewModePreferenceReceivedRef = React.useRef(false);

  const { loading, fetchingPage, error, progress, total, totalMatched, mode, prunedRowGroups, totalRowGroups } = data;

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
          {prunedRowGroups !== undefined && prunedRowGroups > 0 && totalRowGroups !== undefined && (
            <span className="dv-topbar-stat">
              {t('status.pruned')}: {prunedRowGroups}/{totalRowGroups}
            </span>
          )}
          {fetchingPage && <Spinner size={14} />}
        </div>

        <div className="dv-topbar-right">
          <div className="dv-segmented">
            <button
              type="button"
              className={`dv-seg-btn ${viewMode === 'both' ? 'is-active' : ''}`}
              onClick={() => setViewMode('both')}
            >
              <Icon icon="layout-grid" size={12} />
              <span>{t('view.both')}</span>
            </button>
            <button
              type="button"
              className={`dv-seg-btn ${viewMode === 'schema' ? 'is-active' : ''}`}
              onClick={() => setViewMode('schema')}
            >
              <Icon icon="diagram-tree" size={12} />
              <span>{t('view.schema')}</span>
            </button>
            <button
              type="button"
              className={`dv-seg-btn ${viewMode === 'records' ? 'is-active' : ''}`}
              onClick={() => setViewMode('records')}
            >
              <Icon icon="th-list" size={12} />
              <span>{t('view.records')}</span>
            </button>
            {metadataPanel && (
              <button
                type="button"
                className={`dv-seg-btn ${viewMode === 'metadata' ? 'is-active' : ''}`}
                onClick={() => setViewMode('metadata')}
              >
                <Icon icon="info-sign" size={12} />
                <span>{t('view.metadata')}</span>
              </button>
            )}
          </div>

          <Button
            small
            minimal
            className="dv-lang-btn"
            onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
          >
            {locale === 'zh' ? 'EN' : '中文'}
          </Button>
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
