import { Injectable } from '@angular/core';

/**
 * M0. A seam, not a feature — plan §3's "New `core/nav/nav-badge.service.ts` ... interface only, no
 * implementation logic/counts yet." The prototype's own `badgeN(key)` computes real counts (pending
 * leave requests, open kitchen requests, meal batches past their use-by, …) from its in-memory demo
 * data; every one of those counts needs a real module screen/endpoint behind it, and none exist yet
 * (HR is untouched, Inventory/Suppliers/Beneficiaries/Kitchen are M1-M8). `count()` always
 * returning `null` here means the sidebar can call this service unconditionally today — `null`
 * renders as "no badge", exactly today's badge-less HR sidebar — and a later module session plugs
 * a real count in by editing this one method, never by touching `layout/shell/shell.ts` or
 * `ui/sidebar/sidebar.ts` again.
 */
@Injectable({ providedIn: 'root' })
export class NavBadgeService {
  /** `key` matches a `NavItemConfig.badgeKey` (`'leave'`, `'openReq'`, `'pendDel'`, `'pendKrr'`,
   * `'expMeals'`, `'draftKmd'`, `'dRcv'`, `'dDst'`, `'dTrf'`, `'dAdj'` — the same keys the
   * prototype's own `badgeN()` switches on). `null` means "not counted yet"; a real implementation
   * may still legitimately return `0`, which is a different, renderable state ("counted, and it's
   * zero"). */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- documents the real contract; the no-op body always returns null.
  count(key: string): number | null {
    return null;
  }
}
