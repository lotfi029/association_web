import { Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { PagingQuery } from '@core/paging/paging-query';

/** A report filter's query parameter: `f.<param>` (so it never meets the hub's `m` / `r` or the pager's `page`). */
export const FILTER_PREFIX = 'f.';

export interface ReportQueryOptions {
  /** The current report's filter params (re-read when the report changes; pending edits are dropped then). */
  readonly params: () => readonly string[];
  /** The value a filter has while the URL names none (finance's «أول الشهر» / «اليوم» / the header fund); default ''. */
  readonly defaultFor?: (param: string) => string;
  /** Setting a key clears these (finance: a new kitchen clears the season). */
  readonly linked?: Readonly<Record<string, readonly string[]>>;
  /** [V8] Before UIA-R the finance reports wrote their filters under their bare names (`fundId`, `from`, …): read them
   * once, rewrite them as `f.<param>` (replaceUrl), so an old link opens with the same filters. */
  readonly legacy?: boolean;
  /** The wire's first page (inventory and kitchen 0, finance per report — it builds its own page params). */
  readonly firstPage?: 0 | 1;
  /** The report's whole count once known: a URL page past the end is brought back to the last page. */
  readonly total?: () => number;
}

/**
 * UIA-R: the URL state of one report — the applied filters (`f.<param>`), the edits not yet applied («تغييرات غير
 * مطبّقة» until «تطبيق»), and the page (`page` / `pageSize`, through `PagingQuery`). A link or a reload opens with the
 * same filters and page. Create it in a component field initializer (it reads the route and registers effects).
 * Satisfies `ui/report-shell` `ReportQueryState` structurally (core may not import ui).
 */
export class ReportQuery {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  private readonly options: ReportQueryOptions;
  private readonly edits = signal<Readonly<Record<string, string>>>({});
  private readonly paging: PagingQuery;

  /** Every filter of the report: its URL value (an explicit empty value included), else its default. */
  readonly applied = computed<Readonly<Record<string, string>>>(() => {
    const q = this.query();
    const out: Record<string, string> = {};
    for (const p of this.options.params()) {
      const key = FILTER_PREFIX + p;
      out[p] = q.has(key) ? (q.get(key) ?? '') : this.defaultFor(p);
    }
    return out;
  });

  /** What the filter bar shows: the applied values with the pending edits over them. */
  readonly values = computed<Readonly<Record<string, string>>>(() => ({ ...this.applied(), ...this.edits() }));

  readonly dirty = computed(() => {
    const applied = this.applied();
    return Object.entries(this.edits()).some(([k, v]) => (applied[k] ?? '') !== v);
  });

  readonly page: Signal<number>;
  readonly pageSize: Signal<number>;

  constructor(options: ReportQueryOptions) {
    this.options = options;
    this.paging = new PagingQuery(() => null, { firstPage: options.firstPage ?? 0, total: options.total });
    this.page = this.paging.page;
    this.pageSize = this.paging.pageSize;

    let paramsKey: string | undefined;
    effect(() => {
      const key = options.params().join(',');
      if (paramsKey !== undefined && paramsKey !== key) untracked(() => this.edits.set({}));
      paramsKey = key;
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
        if (Object.keys(moved).length > 0) untracked(() => this.navigate(moved));
      });
    }
  }

  /** The page parameters in the wire's base (`page`, `pageSize`) for the reports that use them. */
  wirePage(): Record<string, string> {
    return this.paging.params();
  }

  set(param: string, value: string | null): void {
    const next: Record<string, string> = { ...this.edits(), [param]: value ?? '' };
    for (const dependent of this.options.linked?.[param] ?? []) next[dependent] = '';
    this.edits.set(next);
  }

  /** «تطبيق»: every filter written to the URL, back to page 1. */
  apply(): void {
    const values = this.values();
    const query: Record<string, string | null> = { page: null };
    for (const p of this.options.params()) query[FILTER_PREFIX + p] = this.urlValue(p, values[p] ?? '');
    this.edits.set({});
    this.navigate(query);
  }

  /** A chip's ✕: that filter (and its linked ones) cleared and applied at once; other pending edits stay pending. */
  clear(param: string): void {
    const cleared = [param, ...(this.options.linked?.[param] ?? [])];
    const query: Record<string, string | null> = { page: null };
    for (const p of cleared) query[FILTER_PREFIX + p] = this.urlValue(p, '');
    this.edits.update((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !cleared.includes(k))));
    this.navigate(query);
  }

  /** Throw away the pending edits. */
  discard(): void {
    this.edits.set({});
  }

  changePage(event: { readonly page: number; readonly pageSize: number }): void {
    this.paging.changed(event);
  }

  private defaultFor(param: string): string {
    return this.options.defaultFor?.(param) ?? '';
  }

  /** An empty value is written explicitly only when it differs from a non-empty default (so the default stays off). */
  private urlValue(param: string, value: string): string | null {
    if (value) return value;
    return this.defaultFor(param) ? '' : null;
  }

  private navigate(queryParams: Record<string, string | null>): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }
}
