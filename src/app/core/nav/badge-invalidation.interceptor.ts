import { HttpEventType, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { NavBadgeService } from './nav-badge.service';

/**
 * W1 (M9.5 G2): after every successful write (POST/PUT/PATCH/DELETE, 2xx) under one of these routes, the badges whose
 * counts that write can change are invalidated at once (`NavBadgeService.invalidate` bypasses the 30 s debounce). One
 * table instead of an `invalidate()` call in each of ~20 drawers, so a new write screen is covered by its URL alone.
 * A key whose source the user can't read is a no-op there (the service checks the permission).
 */
const WRITE_BADGES: readonly (readonly [RegExp, readonly string[]])[] = [
  // INV3-W1: the five V3 documents - a write can move a draft, a transfer in transit (a kitchen transfer too), a PO received.
  [/^\/api\/inventory\/(opening-balances|purchase-receipts|stock-issues|stock-transfers|stock-adjustments)(\/|$)/, ['dDoc', 'trDoc', 'dSa', 'openPo', 'pendTrf', 'readyLn']],
  // KW0: every Kitchen V2 write - lines move with requests, transfers, runs, extras and deletes; meals with runs and distributions.
  [/^\/api\/kitchen\/(production-requests|production-lines|production-runs|material-requests|transfers|returns|write-offs)(\/|$)/, ['readyLn', 'pendTrf', 'openPo']],
  [/^\/api\/kitchen\/(production-runs|meal-distributions|meal-waste|meal-batches)(\/|$)/, ['draftKmd', 'expMeals']],
  [/^\/api\/kitchen\/extras(\/|$)/, ['xtrPend', 'readyLn']],
  // A season cancel cancels its open lines; a delete of a season, a kitchen or a plan cascades to lines, runs and batches.
  [/^\/api\/kitchen\/(seasons|operational-plans|meal-plans)(\/|$)|^\/api\/kitchens\/[^/]+$/, ['readyLn', 'pendTrf', 'draftKmd', 'expMeals', 'xtrPend']],
  [/^\/api\/(inventory\/)?purchase-orders(\/|$)/, ['openPo', 'readyLn']],
  // FC W3: a family / person status, waiting on or off, a need line's status or delete move «قائمة الانتظار».
  [/^\/api\/(families|need-lines|needs)(\/|$)/, ['waiting']],
  // W11: approving / rejecting / cancelling / reversing a sponsorship payment also moves `fOver`.
  [/^\/api\/finance\/(transactions|incomes|expenses|transfers)(\/|$)/, ['fAppr', 'fRev', 'fOver', 'lnAppr']],
  [/^\/api\/finance\/sponsorships(\/|$)/, ['fOver', 'fAppr']],
  // FIX-S1: a Monthly sponsor payment / apply-balance moves the late sponsor-months the badge now counts.
  [/^\/api\/finance\/sponsors\/[^/]+\/(payments|apply-balance)(\/|$)/, ['fOver', 'fAppr']],
  // R2W1: a loan write (register, approve, payout, collect, review, write-off) and an entry write move the loans'
  // «تنتظر اعتمادك» badge; payouts and collections are ordinary documents in the approvals queue.
  [/^\/api\/finance\/loans(\/|$)/, ['lnAppr', 'fAppr', 'fRev']],
  [/^\/api\/finance\/entries(\/|$)/, ['lnAppr']],
  [/^\/api\/finance\/payroll(\/|$)/, ['fAppr']],
];

/** KW0: a kitchen PO's receipt reaches the line through the outbox (`PurchaseOrderReceived`), a moment after the write
 * answers — the lines badge is invalidated once more a little later. */
const LATE_KEYS = new Set(['readyLn']);
const LATE_MS = 2500;

export const badgeInvalidationInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next(req);
  const path = new URL(req.url, 'http://x').pathname;
  const keys = [...new Set(WRITE_BADGES.filter(([re]) => re.test(path)).flatMap(([, k]) => k))];
  if (keys.length === 0) return next(req);
  const badges = inject(NavBadgeService);
  return next(req).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response && event.ok) {
        badges.invalidateMany(keys);
        const late = keys.filter((k) => LATE_KEYS.has(k));
        if (late.length) setTimeout(() => badges.invalidateMany(late), LATE_MS);
      }
    }),
  );
};
