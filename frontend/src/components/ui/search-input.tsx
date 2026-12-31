'use client';

import * as React from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utilities/cn';

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  onClear?: () => void;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  ({ className, value, onClear, placeholder = 'Search...', ...props }, ref) => {
    const hasValue = typeof value === 'string' && value.length > 0;
    return (
      <div className={cn('relative flex items-center', className)}>
        <Search
          className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-secondary)]"
          aria-hidden="true"
        />
        <input
          ref={ref}
          type="search"
          value={value}
          placeholder={placeholder}
          className="h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--brand-primary)] [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          {...props}
        />
        {hasValue && onClear ? (
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear search"
            className="absolute right-2 rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    );
  },
);
SearchInput.displayName = 'SearchInput';
