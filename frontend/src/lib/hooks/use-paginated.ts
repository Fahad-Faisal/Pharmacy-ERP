'use client';

import * as React from 'react';

export interface UsePaginatedOptions {
  initialPage?: number;
  initialLimit?: number;
  initialSearch?: string;
  initialStatus?: string;
}

export function usePaginated(options: UsePaginatedOptions = {}) {
  const [page, setPage] = React.useState(options.initialPage ?? 1);
  const [limit, setLimit] = React.useState(options.initialLimit ?? 20);
  const [search, setSearchState] = React.useState(options.initialSearch ?? '');
  const [status, setStatusState] = React.useState(options.initialStatus ?? '');

  const setSearch = React.useCallback((next: string) => {
    setSearchState(next);
    setPage(1);
  }, []);

  const setStatus = React.useCallback((next: string) => {
    setStatusState(next);
    setPage(1);
  }, []);

  const reset = React.useCallback(() => {
    setPage(1);
    setSearchState('');
    setStatusState('');
  }, []);

  const queryParams = React.useMemo(
    () => ({
      page,
      limit,
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(status ? { status } : {}),
    }),
    [page, limit, search, status],
  );

  return {
    page,
    limit,
    search,
    status,
    setPage,
    setLimit,
    setSearch,
    setStatus,
    reset,
    queryParams,
  };
}
