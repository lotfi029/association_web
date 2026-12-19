import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { OpenAmountItem } from '@data/finance/models/entry.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { number } from '@core/format/format';
import { CreatedTransaction, TransactionCreateDrawer } from '../transactions/transaction-create-drawer';
import { safeValue } from '../shared/finance-errors';
import { entryErrorMessage } from './entry-errors';
import { safeHttpResource } from '@util/safe-resource';

/**
 * FRD (OpenC): three tiles - «علينا», «لنا», the net - then the two tables with a total row. «سجّل الدفع» /
 * «سجّل التحصيل» open the side create window here, settling the entry; a post that fails opens the Draft on the register.
 * R2W6 (prototype v3 `adj` «المستحقات المفتوحة») — tab «المستحقات المفتوحة» of `ftx`: two cards from `GET /api/finance/
 * entries/open?side=weOwe|owedToUs&fundId` (`Finance.Entries.View`, the header fund — C2). «سداد الآن» opens the expense
 * drawer in settles mode (`/finance/transactions?tab=register&new=1&kind=Expense&settles=<id>`; `Transactions.Create`),
 * «تحصيل الآن» the income one; «إعفاء» (`Entries.Free`) opens E5 on «التسويات البسيطة» (`?new=1&forgive=<id>`). Payroll
 * deductions posted before RAP (2026-12) still appear here; nothing new posts them.
 */
@Component({
  selector: 'app-open-amounts-tab',
  imports: [AmsCard, AmsEmpty, AmsKpiRow, RouterLink, TransactionCreateDrawer],
  templateUrl: './open-amounts-tab.html',
  styleUrls: ['../shared/finance.scss', './entries.scss'],
})
export class OpenAmountsTab {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  protected readonly canSettle = computed(() => this.permissions.has(FinancePermissions.Transactions.Create));
  protected readonly canFree = computed(() => this.permissions.has(FinancePermissions.Entries.Free));

  private side(side: 'weOwe' | 'owedToUs') {
    return safeHttpResource<readonly OpenAmountItem[]>(() => {
      if (!this.fundScope.ready()) return undefined;
      const params: Record<string, string> = { side };
      const fundId = this.fundScope.fundIdParam();
      if (fundId) params['fundId'] = fundId;
      return { url: '/api/finance/entries/open', params };
    });
  }
  protected readonly weOwe = this.side('weOwe');
  protected readonly owedToUs = this.side('owedToUs');
  protected readonly weOweRows = computed(() => safeValue(this.weOwe) ?? []);
  protected readonly owedRows = computed(() => safeValue(this.owedToUs) ?? []);
  protected readonly weOweTotal = computed(() => this.weOweRows().reduce((t, r) => t + r.openAmount, 0));
  protected readonly owedTotal = computed(() => this.owedRows().reduce((t, r) => t + r.openAmount, 0));
  protected readonly error = computed(() => {
    const e = this.weOwe.error() ?? this.owedToUs.error();
    return e ? entryErrorMessage(e, this.errorDisplay) : null;
  });

  private parties(rows: readonly OpenAmountItem[]): number {
    return new Set(rows.map((r) => r.partySupplierId ?? r.partyName)).size;
  }
  protected readonly tiles = computed<readonly KpiItem[]>(() => {
    const net = this.owedTotal() - this.weOweTotal();
    return [
      { key: 'weOwe', label: 'علينا', value: money(this.weOweTotal()), detail: `${number(this.parties(this.weOweRows()))} أطراف`, tone: this.weOweTotal() > 0 ? 'warn' : null },
      { key: 'owed', label: 'لنا', value: money(this.owedTotal()), detail: `${number(this.parties(this.owedRows()))} أطراف` },
      { key: 'net', label: net >= 0 ? 'الصافي لصالحنا' : 'الصافي علينا', value: money(Math.abs(net)), tone: net < 0 ? 'danger' : 'accent' },
    ];
  });

  // ─── settling in place ─────────────────────────────────────────────────────────────────────
  private readonly router = inject(Router);
  protected readonly settleType = signal<'Expense' | 'Income' | null>(null);
  protected readonly settleEntryId = signal<string | null>(null);
  protected settle(row: OpenAmountItem, type: 'Expense' | 'Income'): void {
    this.settleEntryId.set(row.entryId);
    this.settleType.set(type);
  }
  protected closeSettle(): void {
    this.settleType.set(null);
    this.settleEntryId.set(null);
  }
  protected onSettled(created: CreatedTransaction): void {
    this.closeSettle();
    this.weOwe.reload();
    this.owedToUs.reload();
    if (created.postError) void this.router.navigate(['/finance/transactions'], { queryParams: { tab: 'register', open: created.id } });
  }
  protected forgiveLink(row: OpenAmountItem) {
    return { tab: 'entries', new: 1, forgive: row.entryId };
  }
}
