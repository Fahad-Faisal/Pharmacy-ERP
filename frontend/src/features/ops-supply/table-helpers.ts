export interface PaginationMeta {
  page?: number;
  limit?: number;
  totalItems?: number;
  totalPages?: number;
}

export function paginateRows<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
  search: string,
  searchableText: (row: T) => string,
): {
  pageRows: T[];
  totalItems: number;
  totalPages: number;
} {
  const needle = search.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((r) => searchableText(r).toLowerCase().includes(needle))
    : [...rows];
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    pageRows: filtered.slice(start, start + pageSize),
    totalItems,
    totalPages,
  };
}

export function extractMeta(data: unknown): PaginationMeta | undefined {
  if (data && typeof data === 'object' && 'meta' in data) {
    return (data as { meta?: PaginationMeta }).meta;
  }
  return undefined;
}
