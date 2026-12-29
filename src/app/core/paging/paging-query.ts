import { computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

/** The rows-per-page choices every pager offers, and the size a list opens with. */
export const PAGE_SIZE_OPTIONS: readonly number[] = [20, 50, 100];
export const DEFAULT_PAGE_SIZE = 20;

/** BEN-A: the pager's «ملء الشاشة» choice - the size that fits the screen. Never written to the URL. */
export const FIT_PAGE_SIZE = 0;

export const PAGE_PARAM = 'page';
export const PAGE_SIZE_PARAM = 'pageSize';

export function lastPage(totalCount: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, totalCount) / Math.max(1, pageSize)));
}

export function readPage(value: string | null): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** An offered size, or with `maxSize` any whole number from 1 (a larger one than `maxSize` becomes it); else `fallback`. */
export function readPageSize<T>(value: string | null, fallback: T, maxSize?: number): number | T {
  const n = Number(value);
  if (maxSize === undefined) return PAGE_SIZE_OPTIONS.includes(n) ? n : fallback;
  return Number.isInteger(n) && n >= 1 ? Math.min(n, maxSize) : fallback;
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
  /** RVF-LOW (W6): the URL names, when a page holds more than one paged list (default `page` / `pageSize`). */
  readonly pageParam?: string;
  readonly sizeParam?: string;
  /**
   * BEN-A (fit to screen): the number of rows that fit the screen, or null until measured (`ams-fit-rows`). With it,
   * a URL with no `pageSize` shows that many rows (no page scroll); 20 / 50 / 100 stay offered and, once picked, are
   * kept in the URL. `sizeReady()` is false until the first measurement, so a list doesn't fetch twice.
   * `true`: the query keeps the number itself, and the page binds `(fitRows)="paging.fitTo($event)"`.
   */
  readonly fit?: true | (() => number | null);
  /** The size may be any whole number up to this one (a report's typed number), not only the offered ones. */
  readonly maxSize?: () => number;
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
  private readonly pageParam: string;
  private readonly sizeParam: string;

  private readonly fit: (() => number | null) | null;
  private readonly maxSize: (() => number) | null;
  private readonly measured = signal<number | null>(null);

  readonly page = computed(() => readPage(this.query().get(this.pageParam)));
  /** The size the URL names, or null when it names none this list takes. */
  private readonly urlSize = computed(() => readPageSize(this.query().get(this.sizeParam), null, this.maxSize?.()));
  /** BEN-A: true while the size follows the screen (fit mode on, no explicit size in the URL). */
  readonly fitting = computed(() => this.fit !== null && this.urlSize() === null);
  /** BEN-A: the measured fit size, or null (no fit mode, or not measured yet). */
  readonly fitSize = computed(() => (this.fit ? this.fit() : null));
  readonly pageSize = computed(() => this.urlSize() ?? this.fitSize() ?? this.defaultSize);
  /** BEN-A: false until a fitting list has measured the screen - gate the first fetch on it. */
  readonly sizeReady = computed(() => !this.fitting() || this.fitSize() !== null);
  /** The size as the pager sends it back: `FIT_PAGE_SIZE` while fitting. */
  private readonly sizeToken = computed(() => (this.fitting() ? FIT_PAGE_SIZE : this.pageSize()));

  constructor(reset: () => unknown = () => null, options: PagingQueryOptions = {}) {
    this.firstPage = options.firstPage ?? 0;
    this.defaultSize = options.defaultSize ?? DEFAULT_PAGE_SIZE;
    this.pageParam = options.pageParam ?? PAGE_PARAM;
    this.sizeParam = options.sizeParam ?? PAGE_SIZE_PARAM;
    this.fit = options.fit === true ? () => this.measured() : (options.fit ?? null);
    this.maxSize = options.maxSize ?? null;
    const ready = options.ready ?? (() => true);
    let seen: string | undefined;
    effect(() => {
      const key = JSON.stringify(reset() ?? null);
      if (!ready()) return;
      const previous = seen;
      seen = key;
      if (previous !== undefined && previous !== key) untracked(() => this.go(1, this.sizeToken()));
    });
    const total = options.total;
    if (total) {
      effect(() => {
        const count = total();
        if (!this.sizeReady()) return;
        const last = lastPage(count, this.pageSize());
        if (count > 0 && this.page() > last) untracked(() => this.go(last, this.sizeToken()));
      });
    }
  }

  /** The query parameters for the current page, in the wire's own base. */
  params(): Record<string, string> {
    return { page: String(this.page() - 1 + this.firstPage), pageSize: String(this.pageSize()) };
  }

  /** `(fitRows)` of the list, with `fit: true`: how many rows the window holds. */
  fitTo(rows: number): void {
    this.measured.set(rows);
  }

  /** `ams-pager` / `ams-paged-table`'s `pageChanged`. */
  changed(event: { readonly page: number; readonly pageSize: number }): void {
    this.go(event.page, event.pageSize);
  }

  /** `pageSize` is a size, or `FIT_PAGE_SIZE` for «ملء الشاشة» (fit mode only). */
  go(page: number, pageSize: number): void {
    const fitMode = this.fit !== null;
    const toFit = fitMode && pageSize === FIT_PAGE_SIZE;
    if (page === this.page() && (toFit ? this.fitting() : !this.fitting() && pageSize === this.pageSize())) return;
    const sizeValue = toFit ? null : fitMode ? pageSize : pageSize === this.defaultSize ? null : pageSize;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        [this.pageParam]: page > 1 ? page : null,
        [this.sizeParam]: sizeValue,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}

/** RD2 (redesign v2, A2): the URL prefix of a list's facet filters - `f.<group>=a,b`. */
export const FACET_PREFIX = 'f.';

/** `f.<group>=a,b` parameters → group → values (empty values dropped). */
export function readFacets(params: { readonly keys: readonly string[]; get(key: string): string | null }): Readonly<Record<string, readonly string[]>> {
  const out: Record<string, readonly string[]> = {};
  for (const key of params.keys) {
    if (!key.startsWith(FACET_PREFIX)) continue;
    const values = (params.get(key) ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    if (values.length) out[key.slice(FACET_PREFIX.length)] = [...new Set(values)];
  }
  return out;
}

/**
 * RD2 (A2, plan §4.1): ONE filter state for every width - the desktop facet panel and the tablet/phone bar read and
 * write the same `f.<group>=a,b` URL parameters, so the same URL gives the same rows everywhere. `set` replaces the whole
 * selection and sends the list back to page 1 (`page` dropped) in the same navigation. Create it in a field initializer.
 */
export class FacetQuery {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });

  readonly selection = computed(() => readFacets(this.query()));

  set(selection: Readonly<Record<string, readonly string[]>>): void {
    const queryParams: Record<string, string | null> = { [PAGE_PARAM]: null };
    for (const key of this.query().keys) if (key.startsWith(FACET_PREFIX)) queryParams[key] = null;
    for (const [group, values] of Object.entries(selection)) {
      if (values.length) queryParams[FACET_PREFIX + group] = values.join(',');
    }
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
