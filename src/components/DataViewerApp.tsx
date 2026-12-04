import {
  Button,
  ButtonGroup,
  Navbar,
  NonIdealState,
  ProgressBar,
  Spinner,
  Tag,
} from '@blueprintjs/core';
import React, { useMemo, useState } from 'react';
import { type UseDataViewerReturn } from '../hooks/useDataViewer';
import { useI18n } from '../i18n';
import { SplitPane } from '../shell/SplitPane';
import { StatusBar } from '../shell/StatusBar';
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

  const statusItems = useMemo(() => {
    const items = [
      {
        id: 'mode',
        content: (
          <Tag minimal intent={mode === 'streaming' ? 'primary' : 'none'}>
            {mode === 'streaming' ? t('mode.streaming') : t('mode.client')}
          </Tag>
        ),
      },
      {
        id: 'rows',
        content: `${totalMatched.toLocaleString()} / ${total.toLocaleString()} ${t('status.rows')}`,
      },
    ];
    if (prunedRowGroups !== undefined && totalRowGroups !== undefined) {
      items.push({
        id: 'pruned',
        content: `${t('status.pruned')}: ${prunedRowGroups}/${totalRowGroups}`,
      });
    }
    return items;
  }, [mode, total, totalMatched, prunedRowGroups, totalRowGroups, t]);

  if (loading) {
    return (
      <div className="dv-loading-state">
        <Spinner size={36} />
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
      <Navbar className="dv-navbar">
        <Navbar.Group>
          <Navbar.Heading>
            <strong>{label} Explorer</strong>
          </Navbar.Heading>
          <Tag minimal intent={mode === 'streaming' ? 'primary' : 'none'} style={{ marginLeft: 8 }}>
            {mode === 'streaming' ? t('mode.streaming') : t('mode.client')}
          </Tag>
          {fetchingPage && <Spinner size={16} style={{ marginLeft: 8 }} />}
        </Navbar.Group>
        <Navbar.Group align="right">
          <ButtonGroup minimal>
            <Button small active={viewMode === 'both'} onClick={() => setViewMode('both')}>
              {t('view.both')}
            </Button>
            <Button small active={viewMode === 'schema'} onClick={() => setViewMode('schema')}>
              {t('view.schema')}
            </Button>
            <Button small active={viewMode === 'records'} onClick={() => setViewMode('records')}>
              {t('view.records')}
            </Button>
            {metadataPanel && (
              <Button small active={viewMode === 'metadata'} onClick={() => setViewMode('metadata')}>
                {t('view.metadata')}
              </Button>
            )}
          </ButtonGroup>
          <Button
            small
            minimal
            style={{ marginLeft: 8 }}
            onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
          >
            {locale === 'zh' ? 'EN' : '中文'}
          </Button>
        </Navbar.Group>
      </Navbar>

      <div className="dv-app-body">
        {viewMode === 'both' && (
          <SplitPane primary={schemaPanel} secondary={recordsPanel} initialPrimaryPercent={28} />
        )}
        {viewMode === 'schema' && <div className="dv-full-pane">{schemaPanel}</div>}
        {viewMode === 'records' && <div className="dv-full-pane">{recordsPanel}</div>}
        {viewMode === 'metadata' && metadataPanel && <div className="dv-full-pane">{metadataPanel}</div>}
      </div>

      <StatusBar items={statusItems} />
    </div>
  );
};
