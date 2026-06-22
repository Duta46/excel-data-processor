import React, { useMemo, useCallback, memo } from 'react';
import { FixedSizeList } from 'react-window';

interface DataTableProps {
  data: any[];
  columns: {
    key: string;
    label: string;
    width?: number;
    align?: 'left' | 'right' | 'center';
    render?: (row: any, index: number) => React.ReactNode;
  }[];
  onRowClick?: (row: any, index: number) => void;
  isLoading?: boolean;
  height?: number;
  itemSize?: number;
  className?: string;
}

const DataTableRow = memo(
  ({
    row,
    index,
    columns,
    onRowClick,
    isOdd,
  }: {
    row: any;
    index: number;
    columns: DataTableProps['columns'];
    onRowClick?: DataTableProps['onRowClick'];
    isOdd: boolean;
  }) => {
    const handleClick = useCallback(() => {
      onRowClick?.(row, index);
    }, [row, index, onRowClick]);

    return (
      <div
        className={`flex items-center border-b border-slate-200/80 transition-colors dark:border-slate-800 ${
          onRowClick ? 'cursor-pointer hover:bg-blue-50/70 dark:hover:bg-slate-800/80' : ''
        } ${isOdd ? 'bg-white/90 dark:bg-slate-900/55' : 'bg-slate-50/80 dark:bg-slate-900/80'}`}
        onClick={handleClick}
        style={{ minHeight: '48px' }}
      >
        {columns.map(column => {
          const value = row[column.key];
          const alignClass =
            column.align === 'right'
              ? 'justify-end'
              : column.align === 'center'
                ? 'justify-center'
                : 'justify-start';

          return (
            <div
              key={column.key}
              className={`px-6 py-3 text-sm text-slate-900 dark:text-slate-100 flex-shrink-0 ${alignClass}`}
              style={{ width: column.width || 'auto' }}
            >
              {column.render ? (
                column.render(row, index)
              ) : (
                <span className="truncate">
                  {typeof value === 'number' ? value.toLocaleString('id-ID') : value || '-'}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );
  }
);

DataTableRow.displayName = 'DataTableRow';

export const DataTable = memo(
  ({
    data,
    columns,
    onRowClick,
    isLoading = false,
    height = 600,
    itemSize = 48,
    className = '',
  }: DataTableProps) => {
    // Memoize the row data to prevent unnecessary re-renders
    const rowData = useMemo(() => {
      return data.map((row, index) => ({
        row,
        index,
        isOdd: index % 2 === 1,
      }));
    }, [data]);

    const renderRow = useCallback(
      ({ index, style }: { index: number; style: React.CSSProperties }) => {
        const { row, isOdd } = rowData[index];

        return (
          <div style={style}>
            <DataTableRow
              row={row}
              index={index}
              columns={columns}
              onRowClick={onRowClick}
              isOdd={isOdd}
            />
          </div>
        );
      },
      [rowData, columns, onRowClick]
    );

    const headerRow = useMemo(
      () => (
        <div className="app-surface-subtle sticky top-0 z-10 flex items-center border-b border-slate-200/80 dark:border-slate-800">
          {columns.map(column => {
            const alignClass =
              column.align === 'right'
                ? 'justify-end'
                : column.align === 'center'
                  ? 'justify-center'
                  : 'justify-start';

            return (
              <div
                key={column.key}
                className={`px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex-shrink-0 ${alignClass}`}
                style={{ width: column.width || 'auto' }}
              >
                {column.label}
              </div>
            );
          })}
        </div>
      ),
      [columns]
    );

    if (isLoading) {
      return (
        <div
          className={`app-surface overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 ${className}`}
        >
          {headerRow}
          <div className="flex items-center justify-center py-12">
            <div className="flex items-center space-x-3 text-slate-500 dark:text-slate-400">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600"></div>
              <span className="text-sm">Loading data...</span>
            </div>
          </div>
        </div>
      );
    }

    if (!data.length) {
      return (
        <div
          className={`app-surface overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 ${className}`}
        >
          {headerRow}
          <div className="flex items-center justify-center py-12">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Tidak ada data yang tersedia
            </p>
          </div>
        </div>
      );
    }

    return (
      <div
        className={`app-table overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 ${className}`}
      >
        {headerRow}
        <div style={{ height }}>
          <FixedSizeList
            height={height}
            itemCount={data.length}
            itemSize={itemSize}
            width="100%"
            itemData={rowData}
            renderItem={renderRow}
          />
        </div>
      </div>
    );
  }
);

DataTable.displayName = 'DataTable';
