import { DestroyRef, inject, signal, type Signal } from '@angular/core';

/**
 * RD2 (redesign v2, owner revision M1; util so ui/ may use it too): "desktop" for the module's filters - the facet panel renders only here.
 * It is the width ABOVE the sidebar's forced-rail band (`layout/shell/app-sidebar.ts` `FORCED_RAIL_QUERY`,
 * `(max-width: 1199px) and (min-width: 901px)`), declared again here so the sidebar files stay untouched; the spec pins
 * the two together. Not a new breakpoint: it is the boundary the shell already uses.
 */
export const DESKTOP_QUERY = '(min-width: 1200px)';

/** `bp-narrow` (styles/_breakpoints.scss): the drawer width and below. */
export const NARROW_QUERY = '(max-width: 900px)';

/** `bp-phone` (styles/_breakpoints.scss). */
export const PHONE_QUERY = '(max-width: 560px)';

/** A small laptop: its lists stand closer (`styles/_frame.scss`). */
export const LOW_QUERY = '(min-width: 901px) and (max-height: 768px)';

/** A signal that follows a media query (injection context); `matchMedia` missing (tests) reads `fallback`. */
export function mediaSignal(query: string, fallback = false): Signal<boolean> {
  const list = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
  const value = signal(list ? list.matches : fallback);
  if (list) {
    const listener = (event: MediaQueryListEvent) => value.set(event.matches);
    list.addEventListener('change', listener);
    inject(DestroyRef).onDestroy(() => list.removeEventListener('change', listener));
  }
  return value.asReadonly();
}
