import React from 'react';
import { cn } from '../../utils/cn';

export interface Column<T> {
  /** Column heading. */
  header: string;
  /** Cell renderer. */
  cell: (row: T) => React.ReactNode;
  /** Right-align (use for the actions column). */
  align?: 'left' | 'right';
  /** Hide below the lg breakpoint to keep narrow screens readable. */
  hideBelowLg?: boolean;
  /** Hide on small laptops too (below 1440px), for detail that is also in the details view. */
  hideBelowWide?: boolean;
  className?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
}

/**
 * One table for every list page. Rows are plain <tr>s — the old per-page tables
 * animated each row in on scroll, which made long lists flicker on filter.
 */
export function DataTable<T>({ columns, rows, rowKey, onRowClick }: DataTableProps<T>) {
  return (
    <div className="panel">
      {/* From 1280px up nothing here is a scroll box, so the heading row can stick
          to the top of the page while a long list scrolls. -top-8 cancels the
          padding of the scrolling area in AdminLayout. */}
      <div className="overflow-x-auto xl:overflow-visible">
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.header}
                  scope="col"
                  className={cn(
                    'border-b border-surface-200 bg-surface-50 px-3 py-3 text-[13px] font-medium whitespace-nowrap text-slate-600 first:rounded-tl-[13px] first:pl-5 last:rounded-tr-[13px] last:pr-5 xl:sticky xl:-top-8 xl:z-10',
                    col.align === 'right' && 'text-right',
                    col.hideBelowLg && 'hidden lg:table-cell',
                    col.hideBelowWide && 'hidden min-[90rem]:table-cell',
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child>td]:border-b-0">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                // A button inside the row does its own job. Without this, Delete also
                // opened the details behind its confirmation.
                onClick={onRowClick ? (e) => { if (!(e.target as HTMLElement).closest('button, a, input, select, label')) onRowClick(row); } : undefined}
                className={cn(
                  'transition-colors hover:bg-surface-50',
                  onRowClick && 'cursor-pointer',
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.header}
                    className={cn(
                      'border-b border-surface-200 px-3 py-3 align-middle text-sm text-slate-700 first:pl-5 last:pr-5',
                      col.align === 'right' && 'text-right',
                      col.hideBelowLg && 'hidden lg:table-cell',
                    col.hideBelowWide && 'hidden min-[90rem]:table-cell',
                      col.className,
                    )}
                  >
                    {col.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Name + secondary line, the leftmost cell on every list page. */
export const PrimaryCell: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  avatar?: React.ReactNode;
}> = ({ title, subtitle, avatar }) => (
  <div className="flex max-w-[24rem] items-center gap-3">
    {avatar}
    <div className="min-w-0" title={typeof subtitle === 'string' ? subtitle : undefined}>
      <div className="truncate font-medium text-slate-900">{title}</div>
      {subtitle && <div className="truncate text-xs text-slate-500">{subtitle}</div>}
    </div>
  </div>
);

/** Neutral monogram avatar — no gradients, no status dots. */
export const Monogram: React.FC<{ text: string }> = ({ text }) => (
  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-100 text-xs font-medium text-slate-600">
    {text.slice(0, 2).toUpperCase()}
  </span>
);

/** Icon-only action button used in the trailing actions cell. */
export const RowAction: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; danger?: boolean }
> = ({ label, danger, className, ...props }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    {...props}
    className={cn(
      // 44px on touch-sized viewports. At a flat 32px these sit shoulder to
      // shoulder — five of them on an agent row, one of which is Delete — which
      // is a mis-tap waiting to happen on a phone.
      'inline-flex h-8 w-8 max-lg:h-11 max-lg:w-11 items-center justify-center rounded-[var(--radius-control)] text-slate-600 transition-colors',
      danger ? 'hover:bg-rose-50 hover:text-rose-700' : 'hover:bg-surface-100 hover:text-slate-700',
      className,
    )}
  />
);

export default DataTable;
