import type { HttpHeaders } from '@angular/common/http';
import { effect, signal, untracked } from '@angular/core';

/** The page size a newly paged list starts with (one of `ams-paged-table`'s size options). */
export const LIST_PAGE_SIZE = 50;

/** API RV6 (review decision 5): the header carrying the whole filtered total of a paged list. */
export const TOTAL_COUNT_HEADER = 'X-Total-Count';

/**
 * API RV6 (INV-F7, KIT-M3): server paging for a list that answers a bare array. The API pages only when `page` is
 * sent (0-based, `pageSize` ≤ 500) and always writes `X-Total-Count`; `ams-paged-table` counts pages from 1. Create it
 * in a component field initializer (it registers an effect): `reset` names the filters, and a change of any of them
 * sends the list back to page 1.
 */
export class ServerPaging {
  readonly page = signal(1);
  readonly pageSize = signal(LIST_PAGE_SIZE);

  constructor(reset: () => unknown) {
    effect(() => {
      reset();
      untracked(() => this.page.set(1));
    });
  }

  /** The query parameters for the current page (0-based on the wire). */
  params(): Record<string, string> {
    return { page: String(this.page() - 1), pageSize: String(this.pageSize()) };
  }

  /** `ams-paged-table`'s `pageChanged`. */
  changed(event: { readonly page: number; readonly pageSize: number }): void {
    this.pageSize.set(event.pageSize);
    this.page.set(event.page);
  }
}

/** `X-Total-Count`, or the number of rows on hand when the header is missing (an API before RV6 answers the whole
 * list, so the rows are then the total). */
export function totalCount(headers: HttpHeaders | undefined, rowsOnHand: number): number {
  const value = Number(headers?.get(TOTAL_COUNT_HEADER));
  return Number.isFinite(value) && value >= 0 && headers?.has(TOTAL_COUNT_HEADER) ? value : rowsOnHand;
}
