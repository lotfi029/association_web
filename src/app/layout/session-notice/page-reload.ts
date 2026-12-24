import { InjectionToken } from '@angular/core';

/** The page reload behind a button — a token so a spec can observe it (jsdom's `location.reload` can't be stubbed). In
 * its own file so that using it does not load the session notice. */
export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
  providedIn: 'root',
  factory: () => () => window.location.reload(),
});
