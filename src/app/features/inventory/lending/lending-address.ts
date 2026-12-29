import { computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

export type LendingTab = 'now' | 'log';

/** The open loan and its tab in the address: `?open=<id>` in a list's window, `?at=log` for the history (none is the loan itself). */
export interface LendingAddress {
  id(): string | null;
  tab(): LendingTab;
  show(id: string): void;
  moveTo(tab: string): void;
  close(): void;
}

/** Reads and writes them on the current page, in place (Back leaves the page). Call it in an injection context. */
export function lendingAddress(): LendingAddress {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const params = toSignal(route.queryParamMap, { initialValue: route.snapshot.queryParamMap });
  const write = (queryParams: Record<string, string | null>) => void router.navigate([], { relativeTo: route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  return {
    id: computed(() => params().get('open')),
    tab: computed((): LendingTab => (params().get('at') === 'log' ? 'log' : 'now')),
    show: (id) => write({ open: id, at: null }),
    moveTo: (tab) => write({ at: tab === 'log' ? 'log' : null }),
    close: () => write({ open: null, at: null }),
  };
}
