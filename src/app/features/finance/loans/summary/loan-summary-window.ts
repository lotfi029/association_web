import { Component, computed, inject, input } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { drawerParam } from '@core/router/drawer-param';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import type { LoanDashboard, LoanGroupRow } from '@data/finance/models/loan.model';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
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

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الاسم' },
  { key: 'count', label: 'القروض', numeric: true },
  { key: 'funding', label: 'التمويل', numeric: true },
  { key: 'netDue', label: 'المستحق', numeric: true },
  { key: 'collected', label: 'المحصل', numeric: true },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'rate', label: 'الإنجاز', numeric: true },
  { key: 'required', label: 'مطلوب الشهر', numeric: true },
  { key: 'late', label: 'متأخرة', numeric: true },
];

/**
 * «ملخص القروض»: what the old loans board summed up, in the side window over «القروض» (`?summary=<tab>`). Four figures, the
 * loans by centre, village and project (`GET /api/finance/loans/dashboard`, `Finance.Loans.View`), and the loan fund
 * (`fund-summary`). It stays here because «التقارير» needs `Finance.Reports.View`, which the loans officer does not hold.
 * The list's centre and village apply to all but the fund. Read only while open; no chart (owner rule).
 */
@Component({
  selector: 'app-loan-summary-window',
  imports: [AmsCellTemplateDirective, AmsDrawer, AmsLoadError, AmsLoading, AmsStatCard, AmsTable, AmsTabs, LoanFundSummaryView],
  templateUrl: './loan-summary-window.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loan-summary-window.scss'],
})
export class LoanSummaryWindow {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly param = drawerParam('summary');
  protected readonly money = money;
  protected readonly percent = percent;
  private readonly readiness = inject(LoanReadinessStore);
  /**
   * «صندوق القرض» is for who is on the loan fund's list: the page's own read (`LoanReadinessStore`), which the page refreshes, asks
   * what `fund-summary` checks. A failed read never says "no access" (C-5), so the tab stays and shows the API's own answer. While the
   * loan fund is stopped the page is closed and there is no tab; its figures stay in the reports.
   */
  protected readonly tabs = computed(() => {
    const state = this.readiness.state();
    return state === 'ok' || state === 'error' ? TABS : TABS.filter((t) => t.id !== 'fund');
  });

  readonly centerId = input<string | null>(null);
  readonly villageId = input<string | null>(null);

  protected readonly tab = computed(() => {
    const asked = this.param.id();
    return asked === null ? null : (this.tabs().find((t) => t.id === asked)?.id ?? TABS[0].id);
  });

  private readonly isOpen = computed(() => this.param.id() !== null);
  /** One read for each opening, centre and village: the figures are the same on every tab. */
  protected readonly dashboard = safeHttpResource<LoanDashboard>(() => {
    if (!this.isOpen()) return undefined;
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
  protected readonly totals = computed((): Readonly<Record<string, string>> => {
    const d = this.d();
    if (!d) return {};
    const sum = (of: (g: LoanGroupRow) => number): string => String(this.groups().reduce((n, g) => n + of(g), 0));
    return {
      name: 'الإجمالي',
      count: sum((g) => g.count),
      funding: money(d.overall.funding),
      netDue: money(d.overall.netDue),
      collected: money(d.overall.collected),
      remaining: money(d.overall.remaining),
      rate: percent(d.overall.collectionRate),
      required: money(d.month.amountRequired),
      late: sum((g) => g.late),
    };
  });
  protected readonly columns = COLUMNS;
  protected readonly rowId = (g: LoanGroupRow): string => g.id;
  protected readonly cellText = (g: LoanGroupRow, key: string): string => {
    switch (key) {
      case 'name':
        return g.nameAr;
      case 'count':
        return String(g.count);
      case 'funding':
        return money(g.funding);
      case 'netDue':
        return money(g.netDue);
      case 'collected':
        return money(g.collected);
      case 'remaining':
        return money(g.remaining);
      case 'required':
        return money(g.requiredThisMonth);
      default:
        return '';
    }
  };
}
