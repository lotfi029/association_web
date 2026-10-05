import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable, map, of, switchMap } from 'rxjs';
import { FinancePermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';

/** The one field each count needs from `TransactionPage` / `SponsorshipPage` (`Finance.Contracts/Transactions`,
 * `/Sponsorships`) — declared here so the badges don't depend on the W9/W10 screen models. */
interface TotalCountPage {
  readonly totalCount: number;
}
interface OverdueSponsorshipPage {
  readonly items: readonly { readonly totals: { readonly overdueCount: number } }[];
  readonly totalCount: number;
}

const PAGE = 200;
const MAX_PAGES = 10;

/**
 * W11 (prototype v3.5 `fBadge`). The Finance nav badges, same shape as `kitchenBadgeSources`:
 * - `fAppr` on «الاعتمادات»: documents awaiting approval — `GET /approvals?size=1` → `totalCount`
 *   (`Finance.Transactions.Approve`, the route's own gate).
 * - `fRev` on «الحركات المالية»: the prototype's «Draft && system-generated» = the automatic drafts marked for review —
 *   `GET /transactions?status=Draft&needsReview=true&size=1` → `totalCount` (`Finance.Transactions.View`).
 * - `fOver` on «الكفالات»: overdue installments (the prototype sums `overN` per sponsorship) — Σ `totals.overdueCount`
 *   of `GET /sponsorships?overdueOnly=true` (`Finance.Sponsorships.View`), paged at 200 (≤ 10 pages).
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

  const overduePage = (page: number): Observable<OverdueSponsorshipPage> =>
    http.get<OverdueSponsorshipPage>('/api/finance/sponsorships', { params: { overdueOnly: true, page, size: PAGE } });
  const overdueFrom = (page: number, acc: number): Observable<number> =>
    overduePage(page).pipe(
      switchMap((res) => {
        const sum = acc + res.items.reduce((s, row) => s + (row.totals?.overdueCount ?? 0), 0);
        return page * PAGE < res.totalCount && page < MAX_PAGES && res.items.length > 0 ? overdueFrom(page + 1, sum) : of(sum);
      }),
    );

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
      load: () => overdueFrom(1, 0),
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
