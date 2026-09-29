import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';

/** M9 F12. One badge's own count source — `key` matches a `NavItemConfig.badgeKey`, `permission`
 * is the same permission the source's own endpoint requires server-side (so `NavBadgeService`
 * never even attempts a call a caller would 403 on), `load()` returns the count itself (already
 * computed — either a server `totalCount` for a genuinely paged+status-filterable list, or the
 * length of a filtered, unpaged list; never a raw row array the service re-counts itself). */
export interface NavBadgeSource {
  readonly key: string;
  /** One permission, or several (any of — W5: `openPo` reads with `Inventory.PurchaseOrders.View` OR `Kitchen.Store.View`). */
  readonly permission: string | readonly string[];
  load(): Observable<number>;
}

/** `core` may only depend on `core`/`util` (this repo's own boundary rule), so it cannot inject the
 * `data/<module>` API services a real badge count needs — each module instead registers its own
 * `NavBadgeSource[]` into this multi-token from `app.config.ts` (the one `app-root`-type file with
 * no import restriction), and `NavBadgeService` only ever depends on the resulting array, never on
 * a module's services directly. */
export const NAV_BADGE_SOURCES = new InjectionToken<readonly NavBadgeSource[]>('NAV_BADGE_SOURCES');
