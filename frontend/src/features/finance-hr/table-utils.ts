export interface PaginatedSlice<T> {
  pageRows: T[];
  totalPages: number;
  totalItems: number;
  safePage: number;
}

export function slicePaginated<T>(
  items: readonly T[],
  page: number,
  limit: number,
): PaginatedSlice<T> {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, limit)));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * limit;
  return {
    pageRows: items.slice(start, start + limit),
    totalPages,
    totalItems,
    safePage,
  };
}
