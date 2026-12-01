import { DestroyRef, inject, signal, type Signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

export interface SpnOpenParam {
  /** The record id in `?open=`, or null. */
  readonly id: Signal<string | null>;
  /** Opens a record (writes `?open=`, so a link or a reload lands on it). */
  show(id: string): void;
  /** Closes the window and drops `open` from the URL. */
  close(): void;
}

/** SPN: a tab's floating record window follows `?open=<id>` (the links from other screens use it). Call in a constructor. */
export function useOpenParam(): SpnOpenParam {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const id = signal<string | null>(route.snapshot.queryParamMap.get('open'));
  const sub = route.queryParamMap.subscribe((p) => id.set(p.get('open')));
  inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  const write = (value: string | null) =>
    void router.navigate([], { relativeTo: route, queryParams: { open: value }, queryParamsHandling: 'merge', replaceUrl: value === null });
  return {
    id,
    show: (value) => {
      id.set(value);
      write(value);
    },
    close: () => {
      if (id() === null) return;
      id.set(null);
      write(null);
    },
  };
}

/** A query-string value read once (a preset such as `familyId`). */
export function queryValue(key: string): string | null {
  return inject(ActivatedRoute).snapshot.queryParamMap.get(key);
}
