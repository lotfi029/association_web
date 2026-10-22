import type { HttpHeaders } from '@angular/common/http';

/** API RV6 (review decision 5): the header carrying the whole filtered total of a paged list. A list's page and size
 * live in `core/paging/paging-query.ts` (UIA-P). */
export const TOTAL_COUNT_HEADER = 'X-Total-Count';

/** `X-Total-Count`, or the number of rows on hand when the header is missing (an API before RV6 answers the whole
 * list, so the rows are then the total). */
export function totalCount(headers: HttpHeaders | undefined, rowsOnHand: number): number {
  const value = Number(headers?.get(TOTAL_COUNT_HEADER));
  return Number.isFinite(value) && value >= 0 && headers?.has(TOTAL_COUNT_HEADER) ? value : rowsOnHand;
}
