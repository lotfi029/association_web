/**
 * CR-WEB (WEBF-2, WEBF-3, WEBF-7, C-4): reads every page of a paged list — for a screen that must see every row (a
 * store's whole balance, the approval queue's total), never only the first page.
 *
 * - `firstPage` is the endpoint's own base: `/api/inventory/lendable-units` and `/api/kitchen/meal-batches` was 0-based,
 *   `/api/finance/approvals` is 1-based. Pass it; never assume.
 * - `pageSize` defaults to 200, the API's `PagingRules.MaxPageSize` — a larger value is a 400.
 * - Stops when the rows on hand reach `totalCount`, on a short page, or after `maxPages` (100) pages.
 */
export interface PagedRows<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
}

export interface PageThroughOptions {
  readonly firstPage: 0 | 1;
  readonly pageSize?: number;
  readonly maxPages?: number;
  /** After each page: the rows on hand and the whole count (a progress line). False stops the reading. */
  readonly onPage?: (loaded: number, totalCount: number) => boolean;
}

export async function pageThrough<T>(
  fetchPage: (page: number, pageSize: number) => Promise<PagedRows<T>>,
  { firstPage, pageSize = 200, maxPages = 100, onPage }: PageThroughOptions,
): Promise<{ items: T[]; totalCount: number }> {
  const items: T[] = [];
  let totalCount = 0;
  for (let i = 0; i < maxPages; i++) {
    const page = await fetchPage(firstPage + i, pageSize);
    items.push(...page.items);
    totalCount = page.totalCount;
    if (onPage && !onPage(items.length, totalCount)) break;
    if (page.items.length < pageSize || items.length >= page.totalCount) break;
  }
  return { items, totalCount };
}
