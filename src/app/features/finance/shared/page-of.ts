/** One 1-based page of `rows`, and their total. */
export function pageOf<T>(rows: readonly T[], page: number, size: number): { items: readonly T[]; total: number } {
  const start = (page - 1) * size;
  return { items: rows.slice(start, start + size), total: rows.length };
}
