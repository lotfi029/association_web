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
  // INV2-S8: one movement document — a stock entry write can move a draft, a transfer in transit, a kitchen return
  // received, a kitchen request issued (and its delivery), a PO received (and so an extra).
  [/^\/api\/inventory\/stock-entries(\/|$)/, ['dEnt', 'trEnt', 'pendKrr', 'openReq', 'pendDel', 'openPo', 'xtrPend', 'xtrAct']],
  [/^\/api\/inventory\/stock-counts(\/|$)/, ['dCnt']],
  [/^\/api\/inventory\/kitchen-requests(\/|$)/, ['openReq', 'readyPo']],
  [/^\/api\/material-requests(\/|$)/, ['openReq', 'readyPo']],
  [/^\/api\/material-returns(\/|$)/, ['pendKrr']],
  [/^\/api\/kitchen-deliveries(\/|$)/, ['pendDel', 'readyPo']],
  [/^\/api\/meal-distributions(\/|$)/, ['draftKmd', 'expMeals']],
  [/^\/api\/meal-waste(\/|$)/, ['expMeals']],
  [/^\/api\/production-orders(\/|$)/, ['readyPo', 'expMeals', 'xtrPend', 'xtrAct']],
  [/^\/api\/production-plans(\/|$)/, ['readyPo', 'openReq']],
  [/^\/api\/kitchen\/production-requests(\/|$)/, ['readyPo', 'openReq', 'openPo']],
  [/^\/api\/(inventory\/)?purchase-orders(\/|$)/, ['openPo', 'readyPo', 'xtrPend', 'xtrAct']],
  // KXW-0 (FR-017): an extra write moves both extras badges at once; a PO cancel or a receipt confirm against an
  // extra's PO (the stock entries row above) reaches Kitchen through the outbox (late keys below).
  [/^\/api\/kitchen\/extras(\/|$)/, ['xtrPend', 'xtrAct']],
  [/^\/api\/leaves(\/|$)/, ['leave']],
  // FC W3: a family / person status, waiting on or off, a need line's status or delete move «قائمة الانتظار».
  [/^\/api\/(families|need-lines|needs)(\/|$)/, ['waiting']],
  // W11: approving / rejecting / cancelling / reversing a sponsorship payment also moves `fOver`.
  [/^\/api\/finance\/(transactions|incomes|expenses|transfers)(\/|$)/, ['fAppr', 'fRev', 'fOver', 'lnAppr']],
  [/^\/api\/finance\/sponsorships(\/|$)/, ['fOver', 'fAppr']],
  // R2W1: a loan write (register, approve, payout, collect, review, write-off) and an entry write move the loans'
  // «تنتظر اعتمادك» badge; payouts and collections are ordinary documents in the approvals queue.
  [/^\/api\/finance\/loans(\/|$)/, ['lnAppr', 'fAppr', 'fRev']],
  [/^\/api\/finance\/entries(\/|$)/, ['lnAppr']],
  [/^\/api\/finance\/payroll(\/|$)/, ['fAppr']],
];

/** W3 (KW-W W6/W7): order readiness follows a delivery / request change through integration events, a moment after the
 * write answers — these keys are invalidated once more a little later. */
const LATE_KEYS = new Set(['readyPo']);
/** KXW-0 (W5): after a purchase-order or receipt write the extras move through the outbox, so the pair is refreshed
 * again a little later — both together (one `/badge` call per burst). After an extras write they move at once. */
const LATE_EXTRA_ROUTES = /^\/api\/((inventory\/)?purchase-orders|inventory\/stock-entries)(\/|$)/;
const EXTRA_KEYS = ['xtrPend', 'xtrAct'];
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
        const late = [...keys.filter((k) => LATE_KEYS.has(k)), ...(LATE_EXTRA_ROUTES.test(path) ? EXTRA_KEYS : [])];
        if (late.length) setTimeout(() => badges.invalidateMany(late), LATE_MS);
      }
    }),
  );
};
