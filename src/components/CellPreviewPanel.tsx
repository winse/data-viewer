import { Button, ButtonGroup, Tag } from '@blueprintjs/core';
import Prism from 'prismjs';
import 'prismjs/components/prism-json';
import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import {
  bytesToBase64,
  bytesToHexDump,
  bytesToUtf8,
  extractBinaryBytes,
  formatPreviewValue,
  isBinaryValue,
  tryParseTimestamp,
} from '../utils/dataUtils';

export interface CellPreviewPanelProps {
  columnName: string;
  rowIndex: number;
  value: unknown;
  onCopy?: (text: string) => void;
  onClose?: () => void;
}

type PreviewTab = 'tree' | 'raw' | 'binary' | 'timestamp';
type BinaryEncoding = 'hex' | 'utf8' | 'base64';

const JsonTreeNode: React.FC<{ name?: string; value: unknown; depth?: number }> = ({
  name,
  value,
  depth = 0,
}) => {
  const [open, setOpen] = useState(depth < 2);

  if (value === null || value === undefined) {
    return (
      <div className="dv-tree-leaf" style={{ paddingLeft: depth * 14 }}>
        {name !== undefined && <span className="dv-tree-key">{name}: </span>}
        <span className="dv-cell-null">NULL</span>
      </div>
    );
  }

  if (typeof value !== 'object') {
    const cls =
      typeof value === 'number'
        ? 'dv-tree-num'
        : typeof value === 'boolean'
          ? 'dv-tree-bool'
          : 'dv-tree-str';
    return (
      <div className="dv-tree-leaf" style={{ paddingLeft: depth * 14 }}>
        {name !== undefined && <span className="dv-tree-key">{name}: </span>}
        <span className={cls}>{typeof value === 'string' ? `"${value}"` : String(value)}</span>
      </div>
    );
  }

  const entries = Array.isArray(value)
    ? value.map((v, idx) => [String(idx), v] as const)
    : Object.entries(value as Record<string, unknown>);
  const summary = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;

  return (
    <div className="dv-tree-branch">
      <div
        className="dv-tree-toggle"
        style={{ paddingLeft: depth * 14 }}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="dv-tree-caret">{open ? '▾' : '▸'}</span>
        {name !== undefined && <span className="dv-tree-key">{name}: </span>}
        <span className="dv-tree-summary">{summary}</span>
      </div>
      {open &&
        entries.map(([k, v]) => <JsonTreeNode key={k} name={k} value={v} depth={depth + 1} />)}
    </div>
  );
};

export const CellPreviewPanel: React.FC<CellPreviewPanelProps> = ({
  columnName,
  rowIndex,
  value,
  onCopy,
  onClose,
}) => {
  const { t } = useI18n();
  const binaryBytes = useMemo(() => (isBinaryValue(value) ? extractBinaryBytes(value) : null), [value]);
  const parsedJson = useMemo(() => {
    if (typeof value === 'object' && value !== null && !binaryBytes) return value;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try {
          return JSON.parse(trimmed);
        } catch {
          return null;
        }
      }
    }
    return null;
  }, [value, binaryBytes]);
  const timestampDate = useMemo(() => tryParseTimestamp(value), [value]);

  const defaultTab: PreviewTab = binaryBytes
    ? 'binary'
    : parsedJson !== null
      ? 'tree'
      : timestampDate
        ? 'timestamp'
        : 'raw';

  const [tab, setTab] = useState<PreviewTab>(defaultTab);
  const [binEncoding, setBinEncoding] = useState<BinaryEncoding>('hex');

  const rawText = useMemo(() => formatPreviewValue(value), [value]);
  const highlightedHtml = useMemo(() => {
    if (Prism.languages.json) {
      return Prism.highlight(rawText, Prism.languages.json, 'json');
    }
    return rawText;
  }, [rawText]);

  const binaryText = useMemo(() => {
    if (!binaryBytes) return '';
    if (binEncoding === 'hex') return bytesToHexDump(binaryBytes);
    if (binEncoding === 'base64') return bytesToBase64(binaryBytes);
    return bytesToUtf8(binaryBytes);
  }, [binaryBytes, binEncoding]);

  return (
    <div className="dv-cell-preview">
      <div className="dv-cell-preview-header">
        <div className="dv-cell-preview-meta">
          <strong>{t('preview.title')}</strong>
          <Tag minimal>{columnName}</Tag>
          <Tag minimal>Row #{rowIndex + 1}</Tag>
        </div>
        <div className="dv-cell-preview-actions">
          <ButtonGroup minimal>
            {parsedJson !== null && (
              <Button small active={tab === 'tree'} onClick={() => setTab('tree')}>
                {t('preview.tree')}
              </Button>
            )}
            <Button small active={tab === 'raw'} onClick={() => setTab('raw')}>
              {t('preview.raw')}
            </Button>
            {binaryBytes && (
              <Button small active={tab === 'binary'} onClick={() => setTab('binary')}>
                {t('preview.binary')}
              </Button>
            )}
            {timestampDate && (
              <Button small active={tab === 'timestamp'} onClick={() => setTab('timestamp')}>
                {t('preview.timestamp')}
              </Button>
            )}
          </ButtonGroup>
          {onCopy && (
            <Button
              small
              minimal
              icon="clipboard"
              onClick={() => onCopy(tab === 'binary' && binaryBytes ? binaryText : rawText)}
            />
          )}
          {onClose && <Button small minimal icon="cross" onClick={onClose} />}
        </div>
      </div>

      <div className="dv-cell-preview-body">
        {tab === 'tree' && parsedJson !== null && (
          <div className="dv-tree-root">
            <JsonTreeNode value={parsedJson} />
          </div>
        )}
        {tab === 'raw' && (
          <pre className="language-json">
            <code dangerouslySetInnerHTML={{ __html: highlightedHtml }} />
          </pre>
        )}
        {tab === 'binary' && binaryBytes && (
          <div className="dv-binary-view">
            <ButtonGroup minimal style={{ marginBottom: 6 }}>
              <Button small active={binEncoding === 'hex'} onClick={() => setBinEncoding('hex')}>
                Hex
              </Button>
              <Button small active={binEncoding === 'utf8'} onClick={() => setBinEncoding('utf8')}>
                UTF-8
              </Button>
              <Button small active={binEncoding === 'base64'} onClick={() => setBinEncoding('base64')}>
                Base64
              </Button>
            </ButtonGroup>
            <pre className="dv-hex-dump">{binaryText}</pre>
          </div>
        )}
        {tab === 'timestamp' && timestampDate && (
          <table className="dv-ts-table">
            <tbody>
              <tr>
                <th>UTC (ISO 8601)</th>
                <td>{timestampDate.toISOString()}</td>
              </tr>
              <tr>
                <th>Local Time</th>
                <td>{timestampDate.toLocaleString()}</td>
              </tr>
              <tr>
                <th>Unix (ms)</th>
                <td>{timestampDate.getTime()}</td>
              </tr>
              <tr>
                <th>Unix (sec)</th>
                <td>{Math.floor(timestampDate.getTime() / 1000)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
