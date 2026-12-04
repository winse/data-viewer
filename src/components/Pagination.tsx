import { Button, HTMLSelect } from '@blueprintjs/core';
import React from 'react';
import { useI18n } from '../i18n';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  pageSize: number;
  totalRecords: number;
  filteredRecords: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  pageSize,
  totalRecords,
  filteredRecords,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [50, 100, 200, 500],
}) => {
  const { t } = useI18n();
  const safeTotalPages = Math.max(1, totalPages);
  const isFiltered = filteredRecords !== totalRecords;

  return (
    <div className="dv-pagination">
      <div className="dv-pagination-left">
        <span className="dv-pagination-label">{t('pagination.pageSize')}</span>
        <HTMLSelect
          minimal
          value={pageSize}
          options={pageSizeOptions.map((n) => ({ label: String(n), value: n }))}
          onChange={(e) => onPageSizeChange(Number(e.currentTarget.value))}
          className="dv-pagination-select"
        />
      </div>

      <div className="dv-pagination-center">
        <Button
          minimal
          small
          icon="double-chevron-left"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(1)}
        />
        <Button
          minimal
          small
          icon="chevron-left"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        />
        <span className="dv-pagination-indicator">
          <strong>{currentPage}</strong>
          <span className="dv-pagination-sep">/</span>
          <span>{safeTotalPages}</span>
        </span>
        <Button
          minimal
          small
          icon="chevron-right"
          disabled={currentPage >= safeTotalPages}
          onClick={() => onPageChange(currentPage + 1)}
        />
        <Button
          minimal
          small
          icon="double-chevron-right"
          disabled={currentPage >= safeTotalPages}
          onClick={() => onPageChange(safeTotalPages)}
        />
      </div>

      <div className="dv-pagination-right">
        <span className="dv-pagination-count">
          {isFiltered
            ? `${filteredRecords.toLocaleString()} / ${totalRecords.toLocaleString()} ${t('pagination.total')}`
            : `${totalRecords.toLocaleString()} ${t('pagination.total')}`}
        </span>
      </div>
    </div>
  );
};
