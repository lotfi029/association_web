import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { FinancePermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';

/** The one field each count needs from `TransactionPage` / `SponsorshipPage` (`Finance.Contracts/Transactions`,
 * `/Sponsorships`) — declared here so the badges don't depend on the W9/W10 screen models. */
interface TotalCountPage {
  readonly totalCount: number;
}
/** FIX-S1: `GET /sponsorships/overdue-count` (`Finance.Contracts/Reports` `SponsorshipOverdueCount`). */
interface SponsorshipOverdueCount {
  readonly count: number;
}

/**
 * W11 (prototype v3.5 `fBadge`). The Finance nav badges, same shape as `kitchenBadgeSources`:
 * - `fAppr` on «الاعتمادات»: documents awaiting approval — `GET /approvals?size=1` → `totalCount`
 *   (`Finance.Transactions.Approve`, the route's own gate).
 * - `fRev` on «الحركات المالية»: the prototype's «Draft && system-generated» = the automatic drafts marked for review —
 *   `GET /transactions?status=Draft&needsReview=true&size=1` → `totalCount` (`Finance.Transactions.View`).
 * - `fOver` on «الكفالات»: late legacy installments + late Monthly sponsor-months — `GET /sponsorships/overdue-count`
 *   → `count` (`Finance.Sponsorships.View`; FIX-S1, the finance dashboard tile's figure — it used to sum the legacy
 *   `totals.overdueCount` only, so a late monthly sponsor never showed).
 * All three are fund-scoped server-side. Invalidated after transaction and sponsorship writes
 * (`core/nav/badge-invalidation.interceptor.ts`).
 */
export function financeBadgeSources(): readonly NavBadgeSource[] {
  const http = inject(HttpClient);

  /**
   * R2W-FU1 `lnAppr` («تنتظر اعتمادك» on the loans page): `GET /loans/pending/count` → `{count}` — the actionable rows
   * of the A-2 read (own rows with `canApprove` false are not counted). Any of Loans.Approve / Transactions.Approve /
   * Entries.Approve, the endpoint's own gate.
   */
  const loansPending = (): Observable<number> =>
    http.get<{ count: number }>('/api/finance/loans/pending/count').pipe(map((r) => r.count));

  const overdue = (): Observable<number> =>
    http.get<SponsorshipOverdueCount>('/api/finance/sponsorships/overdue-count').pipe(map((r) => r.count));

  return [
    {
      key: 'fAppr',
      permission: FinancePermissions.Transactions.Approve,
      load: () => http.get<TotalCountPage>('/api/finance/approvals', { params: { page: 1, size: 1 } }).pipe(map((p) => p.totalCount)),
    },
    {
      key: 'fRev',
      permission: FinancePermissions.Transactions.View,
      load: () =>
        http
          .get<TotalCountPage>('/api/finance/transactions', { params: { status: 'Draft', needsReview: true, page: 1, size: 1 } })
          .pipe(map((p) => p.totalCount)),
    },
    {
      key: 'fOver',
      permission: FinancePermissions.Sponsorships.View,
      load: overdue,
    },
    {
      // N7: Home's late-borrowers row — `/loans/dashboard` only with Loans.View (the service never calls a source
      // the user lacks), refreshed at most once per 30 s like every badge.
      key: 'lnLate',
      permission: FinancePermissions.Loans.View,
      load: () => http.get<{ readonly month: { readonly lateBorrowers: number } }>('/api/finance/loans/dashboard').pipe(map((d) => d.month.lateBorrowers)),
    },
    {
      key: 'lnAppr',
      permission: [
        FinancePermissions.Loans.Approve,
        FinancePermissions.Transactions.Approve,
        FinancePermissions.Entries.Approve,
      ],
      load: loansPending,
    },
  ];
}
