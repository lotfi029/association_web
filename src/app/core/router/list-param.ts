import { computed, effect, inject, linkedSignal, untracked, type WritableSignal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { PAGE_PARAM } from '@core/paging/paging-query';

/**
 * The ready list a page shows, kept in its address (`?list=<key>`), so a figure elsewhere can lead to the rows it counts. `first`
 * is the page's own first list: it is never written, and an unknown key opens it. A list picked opens on its first page. Call it
 * in an injection context.
 */
export function listParam<K extends string>(keys: readonly K[], first: K): WritableSignal<K> {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const params = toSignal(route.queryParamMap, { initialValue: route.snapshot.queryParamMap });
  const asked = computed(() => params().get('list'));
  const list = linkedSignal(() => keys.find((k) => k === asked()) ?? first);
  // The address follows the list. It reads the whole query, not only `list`: the pager may go to page 1 in the same press and
  // overtake this navigation, and then this one runs again.
  effect(() => {
    const at = params().get('list');
    const shown = list() === first ? null : list();
    if (at === shown) return;
    untracked(() => void router.navigate([], { relativeTo: route, queryParams: { list: shown, [PAGE_PARAM]: null }, queryParamsHandling: 'merge', replaceUrl: true }));
  });
  return list;
}
