import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { map } from 'rxjs';
import { FinancePermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';

/** The one field each count needs from `TransactionPage` / `SponsorshipPage` (`Finance.Contracts/Transactions`,
 * `/Sponsorships`) — declared here so the badges don't depend on the W9/W10 screen models. */
interface TotalCountPage {
  readonly totalCount: number;
}

/**
 * W11 (prototype v3.5 `fBadge`). The Finance nav badges, same shape as `kitchenBadgeSources`:
 * - `fRev` on «الحركات المالية»: the prototype's «Draft && system-generated» = the automatic drafts marked for review —
 *   `GET /transactions?status=Draft&needsReview=true&size=1` → `totalCount` (`Finance.Transactions.View`).
 * (SPN: the old `fOver` sponsorship badge is gone with the Finance sponsorships.)
 * Both are fund-scoped server-side. Invalidated after transaction writes
 * (`core/nav/badge-invalidation.interceptor.ts`).
 */
export function financeBadgeSources(): readonly NavBadgeSource[] {
  const http = inject(HttpClient);

  return [
    {
      key: 'fRev',
      permission: FinancePermissions.Transactions.View,
      load: () =>
        http
          .get<TotalCountPage>('/api/finance/transactions', { params: { status: 'Draft', needsReview: true, page: 1, size: 1 } })
          .pipe(map((p) => p.totalCount)),
    },
    {
      // N7: Home's late-borrowers row — `/loans/dashboard` only with Loans.View (the service never calls a source
      // the user lacks), refreshed at most once per 30 s like every badge.
      key: 'lnLate',
      permission: FinancePermissions.Loans.View,
      load: () => http.get<{ readonly month: { readonly lateBorrowers: number } }>('/api/finance/loans/dashboard').pipe(map((d) => d.month.lateBorrowers)),
    },
  ];
}
