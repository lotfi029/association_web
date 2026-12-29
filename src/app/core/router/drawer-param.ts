import { inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';

/** The query a record's page takes to come back to the list on screen, with its filters and page and the window (`?open=`) closed. */
export function backToList(router: Router): { readonly returnUrl: string } {
  const list = router.parseUrl(router.url);
  delete list.queryParams['open'];
  return { returnUrl: list.toString() };
}

export interface DrawerParam {
  /** The currently-open id, or `null` when the drawer is closed. A signal, so a list page can read
   * it directly in its template/computed to decide which row is highlighted and which drawer
   * component to render. */
  readonly id: () => string | null;
  /** Opens the drawer for `id` — sets the query param via `replaceUrl` (doesn't grow history). */
  open(id: string): void;
  /** Closes the drawer — removes the query param, also via `replaceUrl`. */
  close(): void;
}

/**
 * W6: the shared `?open=<id>` deep-link helper every M1+ list/drawer pair uses (plan §5.1 rule 8),
 * built once here instead of copied per screen. Reads and writes the given query param name
 * (`open` by default) on the *current* route; `replaceUrl: true` on every navigation so opening or
 * closing a drawer never grows browser history (back should leave the page, not replay every
 * drawer open/close). Removing the param is what closes the drawer — there is no separate "closed"
 * state to get out of sync with the URL.
 *
 * Must be called from an injection context (a component field initializer or constructor) — same
 * rule as `toSignal`, which this is built on.
 */
export function drawerParam(paramName = 'open'): DrawerParam {
  const route = inject(ActivatedRoute);
  const router = inject(Router);

  const id = toSignal(route.queryParamMap.pipe(map((params) => params.get(paramName))), {
    initialValue: route.snapshot.queryParamMap.get(paramName),
  });

  function navigate(value: string | null): void {
    router.navigate([], {
      relativeTo: route,
      queryParams: { [paramName]: value },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  return {
    id,
    open: (value: string) => navigate(value),
    close: () => navigate(null),
  };
}
