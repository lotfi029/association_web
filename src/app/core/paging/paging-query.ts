import { computed, effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

/** The rows-per-page choices every pager offers, and the size a list opens with. */
export const PAGE_SIZE_OPTIONS: readonly number[] = [20, 50, 100];
export const DEFAULT_PAGE_SIZE = 50;

export const PAGE_PARAM = 'page';
export const PAGE_SIZE_PARAM = 'pageSize';

export function lastPage(totalCount: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, totalCount) / Math.max(1, pageSize)));
}

export function readPage(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export function readPageSize(value: string | null, fallback: number, options: readonly number[] = PAGE_SIZE_OPTIONS): number {
  const n = Number(value);
  return options.includes(n) ? n : fallback;
}

export interface PagingQueryOptions {
  /** The wire's first page: 0 (most lists) or 1 (documents, sponsorships, loan collections, approvals). */
  readonly firstPage?: 0 | 1;
  readonly defaultSize?: number;
  /**
   * False while a filter named in `reset` is still settling (e.g. the header scope loading after a reload). A change
   * seen before `ready()` is the list arriving at its filters, not the user changing one, so it keeps the URL's page.
   */
  readonly ready?: () => boolean;
  /** The list's whole count once known (0 while loading): a URL page past the end is brought back to the last page,
   * even when the list shows its empty state instead of a pager. */
  readonly total?: () => number;
}

/**
 * UIA-P: a list's page and size, kept in the URL (`page`, 1-based, and `pageSize`; both merged into the query and
 * dropped at their defaults) so a reload or a shared link keeps them. Create it in a component field initializer (it
 * reads the route and registers an effect). `reset` names the list's filters: once `ready()`, a change of any of them
 * sends the list back to page 1. With `total`, a page past the end is brought back to the last page.
 */
export class PagingQuery {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly firstPage: 0 | 1;
  private readonly defaultSize: number;

  readonly page = computed(() => readPage(this.query().get(PAGE_PARAM)));
  readonly pageSize = computed(() => readPageSize(this.query().get(PAGE_SIZE_PARAM), this.defaultSize));

  constructor(reset: () => unknown = () => null, options: PagingQueryOptions = {}) {
    this.firstPage = options.firstPage ?? 0;
    this.defaultSize = options.defaultSize ?? DEFAULT_PAGE_SIZE;
    const ready = options.ready ?? (() => true);
    let seen: string | undefined;
    effect(() => {
      const key = JSON.stringify(reset() ?? null);
      if (!ready()) return;
      const previous = seen;
      seen = key;
      if (previous !== undefined && previous !== key) untracked(() => this.go(1, this.pageSize()));
    });
    const total = options.total;
    if (total) {
      effect(() => {
        const count = total();
        const last = lastPage(count, this.pageSize());
        if (count > 0 && this.page() > last) untracked(() => this.go(last, this.pageSize()));
      });
    }
  }

  /** The query parameters for the current page, in the wire's own base. */
  params(): Record<string, string> {
    return { page: String(this.page() - 1 + this.firstPage), pageSize: String(this.pageSize()) };
  }

  /** `ams-pager` / `ams-paged-table`'s `pageChanged`. */
  changed(event: { readonly page: number; readonly pageSize: number }): void {
    this.go(event.page, event.pageSize);
  }

  go(page: number, pageSize: number): void {
    if (page === this.page() && pageSize === this.pageSize()) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        [PAGE_PARAM]: page > 1 ? page : null,
        [PAGE_SIZE_PARAM]: pageSize === this.defaultSize ? null : pageSize,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
