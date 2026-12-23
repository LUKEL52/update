import type { ReactNode } from 'react';
import { EmptyState, ErrorState, TableLoadingSkeleton } from './StateView.tsx';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  numeric?: boolean;
  className?: string;
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  caption?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = 'No records available',
  emptyDescription = 'Records will appear here once this module is populated.',
  emptyAction,
  caption,
}: DataTableProps<T>) {
  if (loading) {
    return <TableLoadingSkeleton columns={columns.length} rows={5} />;
  }

  if (error) {
    return <ErrorState title="Unable to load table data" message={error} onRetry={onRetry} />;
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={`px-4 py-3 text-xs font-semibold text-slate-600 whitespace-nowrap ${
                  column.align === 'right' ? 'text-right' : 'text-left'
                } ${column.className ?? ''}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 bg-white">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className="transition-colors duration-100 hover:bg-slate-50"
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={`px-4 py-3 align-top text-slate-700 ${
                    column.align === 'right' ? 'text-right' : 'text-left'
                  } ${column.numeric ? 'font-mono text-xs tabular-nums' : ''} ${
                    column.className ?? ''
                  }`}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
