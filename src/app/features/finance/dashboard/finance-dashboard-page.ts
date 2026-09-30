import { httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { FinanceAccountBalance, FinanceDashboard, FinanceFundBalance } from '@data/finance/models/finance-dashboard.model';
import { enumLabel } from '@util/enum-labels';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';
import { financeErrorMessage } from '../shared/finance-errors';

const ACCOUNTS_PER_CARD = 6;

/**
 * W8 (prototype v3.5 `vFDash`) — «لوحة الحسابات»: `GET /api/finance/dashboard` (`Finance.Dashboard.View`), every figure
 * over the caller's fund scope (the endpoint takes no `fundId`, so the header fund selector is hidden here). One card per
 * fund (total, then each account's balance), six metrics (cash, bank, pending approvals, overdue installments, drafts
 * awaiting an account with the needs-review count, accounts not reconciled for 30 days) and the stale-account list.
 */
@Component({
  selector: 'app-finance-dashboard-page',
  imports: [RouterLink, AmsCard, AmsEmpty, AmsMetric, AmsPill],
  templateUrl: './finance-dashboard-page.html',
  styleUrls: ['../shared/finance.scss', './finance-dashboard-page.scss'],
})
export class FinanceDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly permissions = inject(PermissionService);
  protected readonly FinancePermissions = FinancePermissions;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;

  protected readonly dashboard = httpResource<FinanceDashboard>(() => '/api/finance/dashboard');
  protected readonly errorMessage = computed(() => {
    const error = this.dashboard.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  /** A fund card lists its largest balances first, at most `ACCOUNTS_PER_CARD` (a fund can hold dozens of accounts). */
  protected topAccounts(fund: FinanceFundBalance): readonly FinanceAccountBalance[] {
    return [...fund.accounts].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).slice(0, ACCOUNTS_PER_CARD);
  }

  protected moreAccounts(fund: FinanceFundBalance): number {
    return Math.max(0, fund.accounts.length - ACCOUNTS_PER_CARD);
  }
}
