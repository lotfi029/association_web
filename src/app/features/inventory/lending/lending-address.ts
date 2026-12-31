import { computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import type { LendingStep } from './lending-now';

export type LendingTab = 'now' | 'log';

/** The open loan and its tab in the address: `?open=<id>` in a list's window, `?at=log` for the history (none is the loan itself).
 * `?do=return` or `?do=period` opens it at that form (a notification does, association_docs#294), and `?do=retire` a retirement request
 * at «تكهين» (#297); the form is only opened, never sent. */
export interface LendingAddress {
  id(): string | null;
  tab(): LendingTab;
  step(): LendingStep | null;
  retires(): boolean;
  show(id: string): void;
  moveTo(tab: string): void;
  /** The form was opened: the address no longer asks for it, so a reload does not open it again. */
  stepOpened(): void;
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
    step: computed((): LendingStep | null => {
      const step = params().get('do');
      return step === 'return' || step === 'period' ? step : null;
    }),
    retires: computed(() => params().get('do') === 'retire'),
    show: (id) => write({ open: id, at: null, do: null }),
    moveTo: (tab) => write({ at: tab === 'log' ? 'log' : null }),
    stepOpened: () => write({ do: null }),
    close: () => write({ open: null, at: null, do: null }),
  };
}
