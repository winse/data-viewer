import { Button, Spinner, Tag } from '@blueprintjs/core';
import React from 'react';
import { useI18n } from '../i18n';
import type { ColumnStatsResult } from '../protocol/rpc';

export interface ColumnProfilePanelProps {
  stats: ColumnStatsResult | null;
  loading?: boolean;
  onDrillDown?: (column: string, filterValue: string) => void;
  onClose?: () => void;
}

export const ColumnProfilePanel: React.FC<ColumnProfilePanelProps> = ({
  stats,
  loading = false,
  onDrillDown,
  onClose,
}) => {
  const { t } = useI18n();

  if (loading) {
    return (
      <div className="dv-col-profile dv-col-profile-loading">
        <Spinner size={20} />
      </div>
    );
  }
  if (!stats) return null;

  const maxCount = Math.max(1, ...stats.bins.map((b) => b.count));

  return (
    <div className="dv-col-profile">
      <div className="dv-col-profile-header">
        <div>
          <strong>{t('profile.title')}: {stats.column}</strong>
        </div>
        {onClose && <Button small minimal icon="cross" onClick={onClose} />}
      </div>
      <div className="dv-col-profile-kpis">
        <Tag minimal>{t('profile.nullRate')}: {(stats.nullRate * 100).toFixed(1)}%</Tag>
        <Tag minimal>{t('profile.distinct')}: {stats.distinctCount}</Tag>
        {stats.isNumeric && stats.min !== undefined && <Tag minimal>{t('profile.min')}: {stats.min}</Tag>}
        {stats.isNumeric && stats.max !== undefined && <Tag minimal>{t('profile.max')}: {stats.max}</Tag>}
        {stats.isNumeric && stats.mean !== undefined && <Tag minimal>{t('profile.mean')}: {stats.mean}</Tag>}
      </div>
      {!stats.isNumeric && onDrillDown && (
        <div className="dv-col-profile-hint">{t('profile.clickToFilter')}</div>
      )}
      <div className="bar-chart">
        {stats.bins.map((bin, idx) => (
          <div
            key={`${bin.label}-${idx}`}
            className={`bar-chart-row ${bin.filterValue && onDrillDown ? 'is-clickable' : ''}`}
            onClick={() => {
              if (bin.filterValue && onDrillDown) {
                onDrillDown(stats.column, bin.filterValue);
              }
            }}
          >
            <span className="bar-chart-label" title={bin.label}>
              {bin.label.length > 26 ? `${bin.label.slice(0, 26)}…` : bin.label}
            </span>
            <div className="bar-chart-bar-container">
              <div
                className="bar-chart-bar"
                style={{ width: `${(bin.count / maxCount) * 100}%` }}
              />
            </div>
            <span className="bar-chart-count">{bin.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
