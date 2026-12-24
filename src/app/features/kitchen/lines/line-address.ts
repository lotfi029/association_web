import { type Signal, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

/** What an address says of a line: `open` (a list's window), `at` its tab (none = «الآن») and `run` the run shown in it. */
export interface LineAddress {
  readonly id: Signal<string | null>;
  readonly tab: Signal<string | null>;
  readonly run: Signal<string | null>;
  show(id: string, at?: { readonly tab: string; readonly run: string }): void;
  moveTo(tab: string | null): void;
  close(): void;
}

/** `/kitchen/lines/<id>` on a tab, as the window's full-page icon and an old run's address open it. */
export function linePageUrl(id: string, tab: string | null, run: string | null = null): string {
  const query = new URLSearchParams({ ...(tab && tab !== 'now' ? { at: tab } : {}), ...(run ? { run } : {}) }).toString();
  return `/kitchen/lines/${id}${query && `?${query}`}`;
}

/** Reads and writes them on the current page, in place (Back leaves the page). Call it in an injection context. */
export function lineAddress(): LineAddress {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const params = toSignal(route.queryParamMap, { initialValue: route.snapshot.queryParamMap });
  const param = (name: string) => computed(() => params().get(name));
  const write = (queryParams: Record<string, string | null>) => void router.navigate([], { relativeTo: route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  return {
    id: param('open'),
    tab: param('at'),
    run: param('run'),
    show: (id, at) => write({ open: id, at: at?.tab ?? null, run: at?.run ?? null }),
    moveTo: (tab) => write({ at: tab === 'now' ? null : tab }),
    close: () => write({ open: null, at: null, run: null }),
  };
}
