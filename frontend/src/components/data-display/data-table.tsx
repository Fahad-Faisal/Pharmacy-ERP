'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../ui/button';
import { SearchInput } from '../ui/search-input';
import { TableSkeleton } from '../ui/skeleton';
import { EmptyState } from '../feedback/empty-state';
import { ErrorState } from '../feedback/error-state';
import { cn } from '@/lib/utilities/cn';

export interface DataTableColumn<T> {
  id: string;
  header: string;
  accessor: (row: T) => React.ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  hideable?: boolean;
  defaultHidden?: boolean;
  /** Displayed on mobile stacked cards */
  mobileLabel?: string;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSortChange?: (columnId: string, order: 'asc' | 'desc') => void;
  page?: number;
  totalPages?: number;
  totalItems?: number;
  onPageChange?: (nextPage: number) => void;
  toolbarExtra?: React.ReactNode;
  rowActions?: (row: T) => React.ReactNode;
  className?: string;
}

export function DataTable<T>({
  columns,
  rows,
  getRowId,
  isLoading = false,
  error = null,
  onRetry,
  emptyTitle = 'No records found',
  emptyDescription = 'Try adjusting your search or filter criteria.',
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Filter records...',
  sortBy,
  sortOrder = 'asc',
  onSortChange,
  page = 1,
  totalPages = 1,
  totalItems,
  onPageChange,
  toolbarExtra,
  rowActions,
  className,
}: DataTableProps<T>) {
  const [hiddenCols, setHiddenCols] = React.useState<Set<string>>(
    () => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.id)),
  );
  const [colMenuOpen, setColMenuOpen] = React.useState(false);

  const visibleColumns = columns.filter((c) => !hiddenCols.has(c.id));
  const hideableColumns = columns.filter((c) => c.hideable);

  const toggleColumn = (id: string) => {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else if (visibleColumns.length > 1) {
        next.add(id);
      }
      return next;
    });
  };

  const handleSort = (columnId: string) => {
    if (!onSortChange) return;
    const nextOrder: 'asc' | 'desc' =
      sortBy === columnId && sortOrder === 'asc' ? 'desc' : 'asc';
    onSortChange(columnId, nextOrder);
  };

  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--cg-shadow-xs)]',
        className,
      )}
    >
      {onSearchChange || toolbarExtra || hideableColumns.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
          {onSearchChange ? (
            <SearchInput
              value={searchValue ?? ''}
              onChange={(e) => onSearchChange(e.target.value)}
              onClear={() => onSearchChange('')}
              placeholder={searchPlaceholder}
              className="w-full sm:max-w-xs"
            />
          ) : (
            <div />
          )}
          <div className="relative flex flex-wrap items-center gap-2">
            {toolbarExtra}
            {hideableColumns.length > 0 ? (
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setColMenuOpen((v) => !v)}
                  aria-expanded={colMenuOpen}
                >
                  <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Columns
                </Button>
                {colMenuOpen ? (
                  <div className="absolute right-0 z-20 mt-1.5 w-48 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-[var(--cg-shadow-md)]">
                    {hideableColumns.map((col) => (
                      <label
                        key={col.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
                      >
                        <input
                          type="checkbox"
                          checked={!hiddenCols.has(col.id)}
                          onChange={() => toggleColumn(col.id)}
                          className="accent-[var(--brand-primary)]"
                        />
                        <span>{col.header}</span>
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <TableSkeleton rows={5} columns={Math.min(visibleColumns.length, 6)} />
      ) : error ? (
        <div className="p-4">
          <ErrorState message={error} onRetry={onRetry} />
        </div>
      ) : rows.length === 0 ? (
        <div className="p-4">
          <EmptyState title={emptyTitle} description={emptyDescription} className="border-0" />
        </div>
      ) : (
        <>
          {/* Desktop / Tablet Compact Data Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)]/75">
                  {visibleColumns.map((col) => {
                    const isSorted = sortBy === col.id;
                    return (
                      <th
                        key={col.id}
                        scope="col"
                        className={cn(
                          'px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]',
                          col.align === 'right' && 'text-right',
                          col.align === 'center' && 'text-center',
                        )}
                      >
                        {col.sortable && onSortChange ? (
                          <button
                            type="button"
                            onClick={() => handleSort(col.id)}
                            className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>{col.header}</span>
                            {isSorted ? (
                              sortOrder === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                  {rowActions ? (
                    <th
                      scope="col"
                      className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                    >
                      Actions
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rows.map((row) => (
                  <tr
                    key={getRowId(row)}
                    className="transition-colors hover:bg-[var(--brand-primary-soft)]/50"
                  >
                    {visibleColumns.map((col) => (
                      <td
                        key={col.id}
                        className={cn(
                          'px-4 py-2.5 text-xs text-[var(--text-primary)]',
                          col.align === 'right' && 'text-right',
                          col.align === 'center' && 'text-center',
                        )}
                      >
                        {col.accessor(row)}
                      </td>
                    ))}
                    {rowActions ? (
                      <td className="px-4 py-2.5 text-right">{rowActions(row)}</td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards (Prevents Horizontal Overflow at 360px/390px) */}
          <div className="divide-y divide-[var(--border-subtle)] md:hidden">
            {rows.map((row) => (
              <div key={getRowId(row)} className="space-y-2 p-4">
                {visibleColumns.map((col) => (
                  <div key={col.id} className="flex items-start justify-between gap-3 text-xs">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {col.mobileLabel ?? col.header}
                    </span>
                    <div className="text-right text-[var(--text-primary)]">
                      {col.accessor(row)}
                    </div>
                  </div>
                ))}
                {rowActions ? (
                  <div className="flex justify-end pt-2">{rowActions(row)}</div>
                ) : null}
              </div>
            ))}
          </div>
        </>
      )}

      {onPageChange ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <span className="tabular-nums">
            Page {page} of {Math.max(1, totalPages)}
            {totalItems !== undefined ? ` (${totalItems} total)` : ''}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              aria-label="Next page"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
