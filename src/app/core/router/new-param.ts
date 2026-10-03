import { DestroyRef, effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

/**
 * D4 (design v2, «مستند جديد» / InvDocNew): a list whose URL carries `?new=1` opens its own create form once — as its
 * «جديد» button does — as soon as `ready()` (the form's pickers have their options; 3 s at most), then drops `new`
 * from the URL (`replaceUrl`), so a reload or back never reopens it. `allowed` is the create permission the button
 * checks; without it nothing opens. `extraKeys` are the form's own presets (e.g. `supplier`), dropped with `new`. Call
 * from an injection context (a constructor).
 */
export function openOnNewParam(allowed: boolean | (() => boolean), ready: () => boolean, open: () => void, extraKeys: readonly string[] = []): void {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  if (route.snapshot.queryParamMap.get('new') !== '1') return;

  let done = false;
  const fire = () => {
    if (done) return;
    done = true;
    ref.destroy();
    clearTimeout(timer);
    if (untracked(() => (typeof allowed === 'function' ? allowed() : allowed))) untracked(open);
    const drop = Object.fromEntries(['new', ...extraKeys].map((k) => [k, null]));
    void router.navigate([], { relativeTo: route, queryParams: drop, queryParamsHandling: 'merge', replaceUrl: true });
  };
  const ref = effect(() => {
    if (ready()) fire();
  });
  const timer = setTimeout(fire, 3000);
  inject(DestroyRef).onDestroy(() => {
    done = true;
    clearTimeout(timer);
  });
}
