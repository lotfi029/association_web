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
import { longDateCairo } from '@core/date/date';
import { IA_PAGES, tabAllowed } from '@core/nav/ia';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsPill } from '@ui/pill/pill';
import { financeErrorMessage } from '../shared/finance-errors';
import { safeHttpResource } from '@util/safe-resource';

const ACCOUNTS_PER_CARD = 6;

/**
 * W8 (prototype v3.5 `vFDash`) — «لوحة الحسابات»: `GET /api/finance/dashboard` (`Finance.Dashboard.View`), every figure
 * over the caller's fund scope (the endpoint takes no `fundId`, so the header fund selector is hidden here). One card per
 * fund (total, then each account's balance), six metrics (cash, bank, pending approvals, overdue installments, drafts
 * awaiting an account with the needs-review count, accounts not reconciled for 30 days) and the stale-account list.
 */
@Component({
  selector: 'app-finance-dashboard-page',
  imports: [RouterLink, AmsAttentionList, AmsCard, AmsEmpty, AmsMenuButton, AmsPill, AmsStatCard],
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

  protected readonly dashboard = safeHttpResource<FinanceDashboard>(() => '/api/finance/dashboard');
  protected readonly errorMessage = computed(() => {
    const error = this.dashboard.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  /** A fund card lists its largest balances first, at most `ACCOUNTS_PER_CARD` (a fund can hold dozens of accounts). */
  protected readonly today = longDateCairo(true);
  private readonly has = (p: string) => this.permissions.has(p);
  private tabOpen(pageId: string, tabId: string): boolean {
    const t = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((x) => x.id === tabId);
    return !!t && tabAllowed(t, this.has);
  }

  /** «تسجيل حركة» — the register's «جديد» actions (IA `ftx`), gated like its buttons. */
  protected readonly create = computed<readonly MenuItem[]>(() => {
    const page = IA_PAGES.find((p) => p.id === 'ftx');
    if (!page || !this.tabOpen('ftx', 'register')) return [];
    return (page.actions ?? [])
      .filter((a) => this.has(a.permission))
      .map((a) => ({ id: a.id, label: a.label, detail: a.detail, path: page.path, query: { tab: a.tab, new: '1', ...(a.query ?? {}) } }));
  });

  /** «تحتاج انتباهك» — the four counts (approvals, overdue installments, purchase drafts, reviews), each linking to its tab. */
  protected readonly attention = computed<AttentionItem[]>(() => {
    const d = this.dashboard.hasValue() ? this.dashboard.value() : null;
    if (!d) return [];
    const rows: AttentionItem[] = [];
    if (d.pendingApprovals > 0)
      rows.push({
        id: 'approvals', icon: 'clock', title: `${number(d.pendingApprovals)} حركات بانتظار الاعتماد`, meta: money(d.pendingApprovalsAmount),
        tag: 'اعتماد', tagTone: 'warning',
        link: this.tabOpen('ftx', 'approvals') ? '/finance/transactions' : null, linkQuery: { tab: 'approvals' }, linkLabel: 'فتح',
      });
    if (d.overdueInstallments > 0)
      rows.push({
        id: 'overdue', icon: 'alertCircle', title: `${number(d.overdueInstallments)} متأخرات كفالات (أقساط وأشهر)`, meta: money(d.overdueAmount),
        tag: 'متأخر', tagTone: 'danger',
        // BS-W5b: «لوحة الكفالات» is the page's first tab now — the overdue row opens the list itself.
        link: this.tabOpen('fspn', 'sponsorships') ? '/finance/sponsorships' : null, linkQuery: { tab: 'sponsorships' }, linkLabel: 'فتح',
      });
    if (d.draftsAwaitingAccount > 0)
      rows.push({
        id: 'drafts', icon: 'fileBlank', title: `${number(d.draftsAwaitingAccount)} مسودات آلية من المشتريات`, meta: `تحتاج اختيار الحساب · ${money(d.draftsAwaitingAccountAmount)}`,
        tag: 'مسودة', tagTone: 'neutral',
        link: this.tabOpen('ftx', 'register') ? '/finance/transactions' : null, linkQuery: { tab: 'register' }, linkLabel: 'فتح',
      });
    if (d.needsReview > 0)
      rows.push({
        id: 'review', icon: 'alertCircle', title: `${number(d.needsReview)} مستندات تحتاج مراجعة`, meta: 'مسودات عليها علامة مراجعة',
        tag: 'مراجعة', tagTone: 'warning',
        link: this.tabOpen('ftx', 'register') ? '/finance/transactions' : null, linkQuery: { tab: 'register' }, linkLabel: 'فتح',
      });
    return rows;
  });

  protected topAccounts(fund: FinanceFundBalance): readonly FinanceAccountBalance[] {
    return [...fund.accounts].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)).slice(0, ACCOUNTS_PER_CARD);
  }

  protected moreAccounts(fund: FinanceFundBalance): number {
    return Math.max(0, fund.accounts.length - ACCOUNTS_PER_CARD);
  }
}
