import { Button, ButtonGroup, HTMLSelect, Tag, Text } from '@blueprintjs/core';
import React from 'react';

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
  pageSizeOptions = [10, 25, 50, 100, 500]
}) => {
  return (
    <div className="panel-footer pagination" style={{ flexShrink: 0 }}>
      <div className="pagination-left">
        <Text className="page-size-label">Page Size</Text>
        <HTMLSelect
          value={pageSize}
          onChange={(e) => {
            onPageSizeChange(Number(e.target.value));
            onPageChange(1);
          }}
          options={pageSizeOptions}
          minimal
        />
      </div>

      <div className="pagination-center">
        <ButtonGroup minimal>
          <Button
            icon="double-chevron-left"
            disabled={currentPage === 1}
            onClick={() => onPageChange(1)}
            title="First Page"
          >
            First
          </Button>
          <Button
            icon="chevron-left"
            disabled={currentPage === 1}
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            title="Previous Page"
          >
            Prev
          </Button>

          <Button active intent="primary">{currentPage}</Button>

          <Button
            rightIcon="chevron-right"
            disabled={currentPage === totalPages || totalPages === 0}
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            title="Next Page"
          >
            Next
          </Button>
          <Button
            rightIcon="double-chevron-right"
            disabled={currentPage === totalPages || totalPages === 0}
            onClick={() => onPageChange(totalPages)}
            title="Last Page"
          >
            Last
          </Button>
        </ButtonGroup>
      </div>

      <div className="pagination-right">
        <Tag className="pagination-total">
          Total: {filteredRecords} records ({totalPages} pages)
          {filteredRecords !== totalRecords && ` / ${totalRecords} total`}
        </Tag>
        <Tag className="pagination-total-compact">
          {filteredRecords}({totalPages})
        </Tag>
      </div>
    </div>
  );
};