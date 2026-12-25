import { Location } from '@angular/common';
import { DestroyRef, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { PAGE_SIZE_PARAM, PagingQuery } from '@core/paging/paging-query';

/** A report filter's query parameter: `f.<param>` (so it never meets the hub's `m` / `r` or the pager's `page`). */
export const FILTER_PREFIX = 'f.';

/** The sorted column's query parameter: `[-][<table>.]<column>` - `-` is downwards, the table is named from the second on. */
export const SORT_PARAM = 'sort';

/** How long a typed filter waits after the last key. */
export const TYPING_DELAY_MS = 400;

/** The most rows a report shows on one page: the API's own limit for most reports. */
export const REPORT_MAX_PAGE_SIZE = 500;

export interface ReportQueryOptions {
  /** The current report's key: a value still being typed belongs to it, and is dropped when it changes. */
  readonly report: () => string;
  /** The current report's filter params (re-read when the report changes). */
  readonly params: () => readonly string[];
  /** The value a filter has while the URL names none (finance's «أول الشهر» / «اليوم» / the header fund); default ''. Null: not known
   * yet (the funds are still loading). */
  readonly defaultFor?: (param: string) => string | null;
  /** The filters whose default depends on the person or the day: the address names them even when they are empty. */
  readonly varies?: (param: string) => boolean;
  /** Setting a key clears these (finance: a new fund clears the account, which belongs to one fund). */
  readonly linked?: Readonly<Record<string, readonly string[]>>;
  /** [V8] Before UIA-R the finance reports wrote their filters under their bare names (`fundId`, `from`, …): read them
   * once, rewrite them as `f.<param>` (replaceUrl), so an old link opens with the same filters. */
  readonly legacy?: boolean;
  /** The wire's first page (inventory and kitchen 0, finance per report — it builds its own page params). */
  readonly firstPage?: 0 | 1;
  /** The report's whole count once known: a URL page past the end is brought back to the last page. */
  readonly total?: () => number;
  /** The most rows the current report's endpoint gives in one page, when it is not `REPORT_MAX_PAGE_SIZE`. */
  readonly maxPageSize?: () => number | undefined;
  /** The columns the server sorts the current report by, when it is a paged one that says so. */
  readonly sortKeys?: () => readonly string[] | undefined;
}

/** Changes the URL does not hold yet; null = back to the default. */
type Edits = Readonly<Record<string, string | null>>;

/** The sorted column, in the report's `table`-th table (from 0). */
interface ReportSort {
  readonly table: number;
  readonly key: string;
  readonly descending: boolean;
}

function readSort(text: string | null): ReportSort | null {
  const [, down, table = '1', key] = /^(-)?(?:([1-9]\d*)\.)?([A-Za-z]\w*)$/.exec(text ?? '') ?? [];
  return key ? { table: Number(table) - 1, key, descending: !!down } : null;
}

const writeSort = (s: ReportSort): string => `${s.descending ? '-' : ''}${s.table > 0 ? `${s.table + 1}.` : ''}${s.key}`;

const sameValues = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};

/**
 * UIA-R: the URL state of one report — the filters (`f.<param>`), the sort (`sort`) and the page (`page` / `pageSize`,
 * through `PagingQuery`). A change is written to the URL at once and goes back to page 1; a link or a reload opens with the same
 * filters and page. Create it in a component field initializer (it reads the route and registers effects).
 * Satisfies `ui/report-shell` `ReportQueryState` structurally (core may not import ui).
 */
export class ReportQuery {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly options: ReportQueryOptions;
  private readonly paging: PagingQuery;

  private readonly pending = signal<{ readonly report: string; readonly edits: Edits; readonly sort?: string }>({ report: '', edits: {} });
  private readonly edits = computed<Edits>(() => (this.pending().report === this.options.report() ? this.pending().edits : {}));
  /** A sort the URL does not hold yet. */
  private readonly nextSort = computed(() => (this.pending().report === this.options.report() ? this.pending().sort : undefined));
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastWrite = 0;
  private writing = false;

  /** Every filter of the report: its URL value (an explicit empty value included), else its default. The same object while
   * no filter changes, so a sort or a page does not ask for the report again. */
  readonly applied = computed<Readonly<Record<string, string>>>(() => {
    const q = this.query();
    const out: Record<string, string> = {};
    for (const p of this.options.params()) {
      const key = FILTER_PREFIX + p;
      out[p] = q.has(key) ? (q.get(key) ?? '') : this.defaultFor(p);
    }
    return out;
  }, { equal: sameValues });

  /** The sorted column; null = the rows as the report gives them. */
  readonly sort = computed<ReportSort | null>(() => readSort(this.nextSort() ?? this.query().get(SORT_PARAM)));

  /** The columns the server sorts this report by; null when it does not. */
  readonly sortKeys = computed<readonly string[] | null>(() => this.options.sortKeys?.() ?? null);

  /** The address's sort, if the server knows it: an old link may name a column that is gone, which the server refuses. The
   * server sorts one table, the first. */
  private readonly sentSort = computed<string | null>(() => {
    const sort = readSort(this.query().get(SORT_PARAM));
    return sort?.table === 0 && this.sortKeys()?.includes(sort.key) ? writeSort(sort) : null;
  });

  /** What the fields show: the applied values under the changes still on their way to the URL. */
  readonly values = computed<Readonly<Record<string, string>>>(() => {
    const out: Record<string, string> = { ...this.applied() };
    for (const [p, value] of Object.entries(this.edits())) out[p] = value ?? this.defaultFor(p);
    return out;
  });

  /** The filters whose applied value differs from their default (an emptied default included). */
  readonly setParams = computed<readonly string[]>(() => {
    const applied = this.applied();
    return this.options.params().filter((p) => applied[p] !== this.defaultFor(p));
  });

  readonly page: Signal<number>;
  readonly pageSize: Signal<number>;
  /** True while the page holds as many rows as the window («حسب الشاشة»): the address names no size. */
  readonly fitting: Signal<boolean>;
  /** The rows the window holds; null until the shell has measured it. */
  readonly fitSize: Signal<number | null>;
  /** False until the page size is known: a paged report is not asked for before that. */
  readonly sizeReady: Signal<boolean>;
  readonly maxPageSize = computed(() => this.options.maxPageSize?.() ?? REPORT_MAX_PAGE_SIZE);
  private readonly measured = signal<number | null>(null);

  constructor(options: ReportQueryOptions) {
    this.options = options;
    this.paging = new PagingQuery(() => null, {
      firstPage: options.firstPage ?? 0,
      total: options.total,
      fit: () => this.measured(),
      maxSize: () => this.maxPageSize(),
    });
    this.page = this.paging.page;
    this.pageSize = this.paging.pageSize;
    this.fitting = this.paging.fitting;
    this.fitSize = this.paging.fitSize;
    this.sizeReady = this.paging.sizeReady;

    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
      this.pending.set({ report: '', edits: {} });
    });

    if (options.legacy) {
      effect(() => {
        const q = this.query();
        const moved: Record<string, string | null> = {};
        for (const p of options.params()) {
          if (q.has(p) && !q.has(FILTER_PREFIX + p)) {
            moved[p] = null;
            moved[FILTER_PREFIX + p] = q.get(p) ?? '';
          }
        }
        if (Object.keys(moved).length > 0) untracked(() => void this.navigate(moved));
      });
    }
  }

  /** The page parameters in the wire's base (`page`, `pageSize`) for the reports that use them. */
  wirePage(): Record<string, string> {
    return this.paging.params();
  }

  /** The sort for a report the server sorts, as the request takes it (`sort=key`, `sort=-key`); else nothing. It follows the
   * address, as the filters and the page do, so a new sort and its page 1 are one request. */
  wireSort(): Record<string, string> {
    const sort = this.sentSort();
    return sort ? { [SORT_PARAM]: sort } : {};
  }

  /** A choice: applied at once. */
  set(param: string, value: string | null): void {
    this.edit(param, value);
    this.flush();
  }

  /** A typed value: applied once the typing stops, so a key does not send a request. */
  type(param: string, value: string | null): void {
    this.edit(param, value);
    this.flushLater();
  }

  /** A column's title: sorts by it upwards, or the other way when it is the sorted one already; back to page 1. */
  sortBy(table: number, key: string): void {
    const now = this.sort();
    const same = now?.table === table && now.key === key;
    this.keep(this.edits(), writeSort({ table, key, descending: same && !now.descending }));
    this.flush();
  }

  /** «مسح التصفية»: every filter back to its default (no `f.<param>` left in the URL), on page 1. */
  reset(): void {
    this.keep(Object.fromEntries(this.options.params().map((p) => [p, null])), this.nextSort());
    this.flush();
  }

  /**
   * Writes every change the URL does not hold yet, all together: a navigation still on its way is cancelled by the next
   * one, and `merge` reads the URL from before it. The other filters are written with them, so the address names the
   * whole view and not only what differs from today's defaults.
   */
  flush(): void {
    clearTimeout(this.timer);
    const sent = this.edits();
    const sentSort = this.nextSort();
    if (!this.waiting()) return;
    // Someone else's navigation (a link just clicked): writing now would cancel it.
    if (!this.writing && this.router.currentNavigation()) {
      this.flushLater();
      return;
    }
    const query: Record<string, string | null> = { page: null };
    if (Object.keys(sent).length > 0) {
      const reset = Object.values(sent).every((value) => value === null);
      for (const p of this.options.params()) query[FILTER_PREFIX + p] = reset ? null : this.urlValue(p);
    }
    if (sentSort !== undefined) query[SORT_PARAM] = sentSort;
    const write = ++this.lastWrite;
    this.writing = true;
    void this.navigate(query).finally(() => {
      if (write !== this.lastWrite) return;
      this.writing = false;
      const left = Object.entries(this.edits()).filter(([p, value]) => !(p in sent) || sent[p] !== value);
      this.keep(Object.fromEntries(left), this.nextSort() === sentSort ? undefined : this.nextSort());
    });
  }

  changePage(event: { readonly page: number; readonly pageSize: number }): void {
    // A filter or a sort still on its way wins: its rows start at page 1.
    if (this.waiting()) this.flush();
    else this.paging.changed(event);
  }

  /** The shell's measure: how many rows the window holds. */
  fit(rows: number): void {
    this.measured.set(rows);
  }

  /** «نسخ الرابط»: this view's address with every filter named, since a default may differ for whoever opens it. A later
   * page names its size too: the rows on it depend on the window. */
  link(): string {
    const queryParams: Record<string, string | number | null> = this.waiting() ? { page: null } : {};
    if (this.nextSort() !== undefined) queryParams[SORT_PARAM] = this.nextSort() ?? null;
    if (!('page' in queryParams) && this.page() > 1 && this.fitting()) queryParams[PAGE_SIZE_PARAM] = this.fitSize();
    for (const p of this.options.params()) queryParams[FILTER_PREFIX + p] = this.known(p) ? this.values()[p] : null;
    const tree = this.router.createUrlTree([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', preserveFragment: true });
    return new URL(this.location.prepareExternalUrl(this.router.serializeUrl(tree)), location.origin).href;
  }

  private flushLater(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), TYPING_DELAY_MS);
  }

  private edit(param: string, value: string | null): void {
    const next: Record<string, string | null> = { ...this.edits(), [param]: value ?? '' };
    const params = this.options.params();
    for (const dependent of this.options.linked?.[param] ?? []) if (params.includes(dependent)) next[dependent] = '';
    this.keep(next, this.nextSort());
  }

  private keep(edits: Edits, sort: string | undefined): void {
    this.pending.set({ report: this.options.report(), edits, sort });
  }

  /** The URL does not hold every change yet. */
  private waiting(): boolean {
    return Object.keys(this.edits()).length > 0 || this.nextSort() !== undefined;
  }

  private defaultFor(param: string): string {
    return this.options.defaultFor?.(param) ?? '';
  }

  /** False while a filter nobody chose waits for its default: writing it as empty would settle it. */
  private known(param: string): boolean {
    const edits = this.edits();
    const chosen = param in edits ? edits[param] !== null : this.query().has(FILTER_PREFIX + param);
    return chosen || this.options.defaultFor?.(param) !== null;
  }

  /** An empty value is written only where leaving it out could mean another one: a default that is not empty, or varies. */
  private urlValue(param: string): string | null {
    const value = this.values()[param];
    if (value) return value;
    return this.known(param) && (this.defaultFor(param) || this.options.varies?.(param)) ? '' : null;
  }

  private navigate(queryParams: Record<string, string | null>): Promise<boolean> {
    return this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
