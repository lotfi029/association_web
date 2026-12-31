import { DestroyRef, effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { drawerParam } from './drawer-param';

/**
 * D4 (design v2, «مستند جديد» / InvDocNew): a list whose URL carries `?new=1` opens its own create form once — as its
 * «جديد» button does — as soon as `ready()` (the form's pickers have their options), then drops `new` from the URL
 * (`replaceUrl`), so a reload or back never reopens it. `allowed` is what the button checks. After 3 s it no longer waits
 * for `ready()` if it is allowed by then; if not (what decides it may still be loading), it waits on until the page is left.
 * Ready and still not allowed: nothing opens, and `refused` may say why. `extraKeys` are the form's own presets (e.g.
 * `supplier`), dropped with `new`. Call from an injection context (a constructor).
 */
export function openOnNewParam(allowed: boolean | (() => boolean), ready: () => boolean, open: () => void, extraKeys: readonly string[] = [], refused?: () => void): void {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  if (route.snapshot.queryParamMap.get('new') !== '1') return;

  const isAllowed = () => untracked(() => (typeof allowed === 'function' ? allowed() : allowed));
  let done = false;
  const fire = () => {
    if (done) return;
    done = true;
    ref.destroy();
    clearTimeout(timer);
    if (isAllowed()) untracked(open);
    else if (refused) untracked(refused);
    const drop = Object.fromEntries(['new', ...extraKeys].map((k) => [k, null]));
    void router.navigate([], { relativeTo: route, queryParams: drop, queryParamsHandling: 'merge', replaceUrl: true });
  };
  const ref = effect(() => {
    if (ready()) fire();
  });
  const timer = setTimeout(() => {
    if (isAllowed()) fire();
  }, 3000);
  inject(DestroyRef).onDestroy(() => {
    done = true;
    clearTimeout(timer);
  });
}

/**
 * A form that an address asks for by a value (`?feed=<fund>`, `?collect=<loan>`): it opens once and the param goes at once, not when
 * the form closes. A param left in the address opens the form again on a reload, after its work was done.
 *
 * Same injection-context rule as `drawerParam`.
 */
export function openOnParam(paramName: string, open: (value: string) => void): void {
  const asked = drawerParam(paramName);
  effect(() => {
    const value = asked.id();
    if (!value) return;
    untracked(() => {
      open(value);
      asked.close();
    });
  });
}
