import { Component, computed, inject, input } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { drawerParam } from '@core/router/drawer-param';
import type { LoanDashboard, LoanGroupRow } from '@data/finance/models/loan.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsTabs, TabItem } from '@ui/tabs/tabs';
import { safeHttpResource } from '@util/safe-resource';
import { financeErrorMessage, safeValue } from '../../shared/finance-errors';
import { percent } from '../shared/loan-view';
import { LoanFundSummaryView } from './loan-fund-summary';

const TABS: readonly TabItem[] = [
  { id: 'center', label: 'حسب المركز' },
  { id: 'village', label: 'حسب القرية' },
  { id: 'project', label: 'حسب المشروع' },
  { id: 'fund', label: 'صندوق القرض' },
];

/**
 * «ملخص القروض»: what the old loans board summed up, in the side window over «القروض» (`?summary=<tab>`). Four figures, the
 * loans by centre, village and project (`GET /api/finance/loans/dashboard`, `Finance.Loans.View`), and the loan fund
 * (`fund-summary`). It stays here because «التقارير» needs `Finance.Reports.View`, which the loans officer does not hold.
 * The list's centre and village apply to all but the fund. Read only while open; no chart (owner rule).
 */
@Component({
  selector: 'app-loan-summary-window',
  imports: [AmsDrawer, AmsEmpty, AmsStatCard, AmsTabs, LoanFundSummaryView],
  templateUrl: './loan-summary-window.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loan-summary-window.scss'],
})
export class LoanSummaryWindow {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly param = drawerParam('summary');
  protected readonly money = money;
  protected readonly percent = percent;
  private readonly fundScope = inject(FundScopeStore);
  /** The loan fund's own tab is for a person who has that fund. */
  protected readonly tabs = computed(() => (this.fundScope.ready() && !this.fundScope.lacks('Loan') ? TABS : TABS.filter((t) => t.id !== 'fund')));

  readonly centerId = input<string | null>(null);
  readonly villageId = input<string | null>(null);

  protected readonly tab = computed(() => {
    const asked = this.param.id();
    return asked === null ? null : (this.tabs().find((t) => t.id === asked)?.id ?? TABS[0].id);
  });

  protected readonly dashboard = safeHttpResource<LoanDashboard>(() => {
    if (this.tab() === null) return undefined;
    const params: Record<string, string> = {};
    const center = this.centerId();
    const village = this.villageId();
    if (center) params['centerId'] = center;
    if (village) params['villageId'] = village;
    return { url: '/api/finance/loans/dashboard', params };
  });
  protected readonly d = computed(() => safeValue(this.dashboard) ?? null);
  protected readonly error = computed(() => {
    const e = this.dashboard.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  protected readonly groups = computed<readonly LoanGroupRow[]>(() => {
    const d = this.d();
    if (!d) return [];
    const tab = this.tab();
    return tab === 'village' ? d.byVillage : tab === 'project' ? d.byProject : d.byCenter;
  });
  /** The groups' total line: the API's own sums, and the two counts it gives per group only. */
  protected readonly counts = computed(() => ({
    loans: this.groups().reduce((n, g) => n + g.count, 0),
    late: this.groups().reduce((n, g) => n + g.late, 0),
  }));
}
