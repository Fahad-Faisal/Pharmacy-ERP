'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import { apiRequest } from '@/lib/api/client';
import { cn } from '@/lib/utilities/cn';

export interface EntityOption {
  value: string;
  label: string;
  sublabel?: string;
}

export interface EntitySelectProps<TItem = Record<string, unknown>> {
  /** API endpoint path (e.g. '/organizations', '/catalog/products', '/organizations/locations'). */
  endpoint?: string;
  /** Optional extra query params passed to the endpoint. */
  queryParams?: Record<string, string | number | boolean | undefined | null>;
  /** Optional static options (used instead of or in addition to endpoint). */
  options?: readonly EntityOption[];
  /** Mapper converting raw API item into { value, label, sublabel }. */
  mapItem?: (item: TItem) => EntityOption;
  /** Whether to send `search` query param to the backend as user types. */
  serverSearch?: boolean;
  /** Selected value (entity ID). */
  value: string;
  /** Callback when user selects or clears an entity. */
  onChange: (value: string, option?: EntityOption) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  allowClear?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}

function defaultMapItem(item: Record<string, unknown>): EntityOption {
  const id = String(item.id ?? item.value ?? '');
  const label = String(
    item.name ??
      item.brandName ??
      item.fullName ??
      item.accountName ??
      item.code ??
      item.email ??
      id,
  );
  const subParts = [item.code, item.sku, item.email, item.city, item.locationType]
    .filter((v): v is string => typeof v === 'string' && v.length > 0 && v !== label)
    .slice(0, 2);
  return {
    value: id,
    label,
    sublabel: subParts.length > 0 ? subParts.join(' · ') : undefined,
  };
}

function extractItems<T>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === 'object' && 'items' in data) {
    const items = (data as { items?: unknown }).items;
    if (Array.isArray(items)) return items as T[];
  }
  return [];
}

export function EntitySelect<TItem = Record<string, unknown>>({
  endpoint,
  queryParams,
  options: staticOptions,
  mapItem,
  serverSearch = false,
  value,
  onChange,
  placeholder = 'Select an item…',
  searchPlaceholder = 'Search…',
  emptyText = 'No matching records found.',
  disabled = false,
  allowClear = true,
  className,
  id,
  'aria-label': ariaLabel,
}: EntitySelectProps<TItem>) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [debouncedSearch, setDebouncedSearch] = React.useState('');
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const serializedParams = JSON.stringify(queryParams ?? {});

  const query = useQuery({
    queryKey: [
      'entity-select',
      endpoint,
      serializedParams,
      serverSearch ? debouncedSearch : '',
    ],
    queryFn: async () => {
      if (!endpoint) return [];
      const res = await apiRequest<unknown>(endpoint, {
        query: {
          limit: 50,
          ...queryParams,
          ...(serverSearch && debouncedSearch ? { search: debouncedSearch } : {}),
        },
      });
      return extractItems<TItem>(res.data);
    },
    enabled: Boolean(endpoint) && (open || Boolean(value)),
    staleTime: 30_000,
  });

  const allOptions = React.useMemo<EntityOption[]>(() => {
    const mapped = (query.data ?? []).map((item) =>
      mapItem ? mapItem(item) : defaultMapItem(item as Record<string, unknown>),
    );
    if (!staticOptions || staticOptions.length === 0) return mapped;
    const seen = new Set(mapped.map((o) => o.value));
    return [...staticOptions.filter((o) => !seen.has(o.value)), ...mapped];
  }, [query.data, mapItem, staticOptions]);

  const filteredOptions = React.useMemo(() => {
    if (serverSearch || !search.trim()) return allOptions;
    const needle = search.trim().toLowerCase();
    return allOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(needle) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(needle)) ||
        opt.value.toLowerCase().includes(needle),
    );
  }, [allOptions, search, serverSearch]);

  const selectedOption = React.useMemo(
    () => allOptions.find((o) => o.value === value),
    [allOptions, value],
  );

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-left text-xs text-foreground transition-colors',
          'hover:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/25',
          disabled && 'cursor-not-allowed opacity-60',
        )}
      >
        <span className={cn('truncate', !selectedOption && !value && 'text-muted-foreground')}>
          {selectedOption
            ? selectedOption.label
            : value
              ? value
              : placeholder}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {allowClear && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 text-muted-foreground transition-transform',
              open && 'rotate-180',
            )}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute z-50 mt-1 w-full rounded-xl border border-border bg-surface shadow-lg"
        >
          <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={searchPlaceholder}
              autoFocus
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {query.isFetching && (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
            )}
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {query.isError ? (
              <div className="px-2.5 py-3 text-xs text-destructive">
                Unable to load options. Check permissions or try again.
              </div>
            ) : filteredOptions.length === 0 ? (
              <div className="px-2.5 py-3 text-xs text-muted-foreground">
                {query.isLoading ? 'Loading…' : emptyText}
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(opt.value, opt);
                      setOpen(false);
                      setSearch('');
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors',
                      isSelected
                        ? 'bg-primary/10 font-medium text-primary'
                        : 'text-foreground hover:bg-muted',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="truncate text-[11px] text-muted-foreground">
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
