/**
 * UIA-P: one page of a list the API answers whole (no `page` parameter yet). Callers filter and search the whole array
 * first, then slice — so a search finds a row on any page. These lists should move to server paging later (PROGRESS).
 */
export interface ClientPage<T> {
  readonly rows: readonly T[];
  readonly totalCount: number;
}

export function clientPage<T>(rows: readonly T[], page: number, size: number): ClientPage<T> {
  const totalCount = rows.length;
  const safeSize = Math.max(1, Math.floor(size));
  const last = Math.max(1, Math.ceil(totalCount / safeSize));
  const current = Math.min(Math.max(1, Math.floor(page)), last);
  const start = (current - 1) * safeSize;
  return { rows: rows.slice(start, start + safeSize), totalCount };
}
