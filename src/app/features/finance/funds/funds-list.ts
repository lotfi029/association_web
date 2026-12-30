import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnParam } from '@core/router/new-param';
import { FundsApiService } from '@data/finance/funds-api.service';
import type { FundModule, FundSummary } from '@data/finance/models/fund.model';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel } from '@util/enum-labels';
import { pocketsOf } from '@util/fund-tree';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { mayMoveBetweenFunds } from '../shared/next-step';
import { TransactionCreateDrawer } from '../transactions/transaction-create-drawer';
import { FundDrawer } from './fund-drawer';
import { FUND_MODULES, fundPills, fundRows, fundsTotal, partNote, waitingText } from './fund-view';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الصندوق' },
  { key: 'balance', label: 'الرصيد', numeric: true },
  { key: 'bank', label: 'في البنك', numeric: true },
  { key: 'cash', label: 'نقدًا', numeric: true },
  { key: 'waiting', label: 'ينتظر الترحيل' },
  { key: 'accounts', label: 'عدد الحسابات', numeric: true, visible: false },
  { key: 'status', label: 'الحالة' },
];
/** Its button opens a fund's pockets under it; the column is there only when a fund has some. */
const POCKETS: TableColumn = { key: 'pockets', label: 'الجيوب', stackRole: 'action' };

const EMPTY = { code: '', nameAr: '', notes: '', servesModule: '' };

/**
 * W8 (prototype v3.5 `vFFund`) — «الصناديق»: the caller's funds, stopped included (`Finance.Funds.View`), each with its
 * balance (its programs' pockets included; «عرض الجيوب» lists them under it), the bank and the cash part and what waits to post, a total line, «صندوق جديد» (`…Manage`: code, name, notes, the module it serves —
 * the kind is set by the server), «تحويل بين الصناديق» (`Finance.Transactions.Create`) and the fund's window (`?open=`).
 */
@Component({
  selector: 'app-funds-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsField, AmsListFrame, AmsPageFrame, AmsPill, AmsTable, AmsCellTemplateDirective, FundDrawer, TransactionCreateDrawer],
  templateUrl: './funds-list.html',
  styleUrls: ['../shared/finance.scss', './fund.scss'],
})
export class FundsListPage {
  private readonly api = inject(FundsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly fundScope = inject(FundScopeStore);
  private readonly financeNames = inject(FinanceNamesStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly FinancePermissions = FinancePermissions;
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly fundPills = fundPills;
  protected readonly partNote = partNote;
  protected readonly modules = FUND_MODULES;
  protected readonly drawer = drawerParam();

  protected readonly funds = safeHttpResource<readonly FundSummary[]>(() => '/api/finance/funds?includeInactive=true');
  private readonly all = computed(() => safeValue(this.funds) ?? []);
  /** The funds whose pockets are shown; none until asked for. */
  protected readonly opened = signal<ReadonlySet<string>>(new Set());
  protected readonly rows = computed(() => fundRows(this.all(), this.opened()));
  protected readonly columns = computed(() => (this.all().some((f) => f.pockets) ? [...COLUMNS, POCKETS] : COLUMNS));
  protected pocketCount(row: FundSummary): number {
    return row.pockets ? pocketsOf(this.all(), row.id).length : 0;
  }
  protected togglePockets(event: Event, id: string): void {
    event.stopPropagation();
    this.opened.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  protected readonly listError = computed(() => {
    const error = this.funds.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected readonly totals = computed(() => {
    const { balance, bank, cash } = fundsTotal(this.all());
    return { name: 'الإجمالي', balance: money(balance), bank: money(bank), cash: money(cash) };
  });

  /** «تحويل بين الصناديق». Two funds are needed. */
  protected readonly canMove = computed(() => mayMoveBetweenFunds((p) => this.permissions.has(p)) && this.all().filter((f) => f.isActive).length > 1);
  /** The fund that `?feed=` asked the transfer for (the notification of a fund below zero). */
  protected readonly feeds = signal<string | null>(null);
  protected readonly transferring = signal(false);
  protected closeTransfer(): void {
    this.transferring.set(false);
    this.feeds.set(null);
  }

  /** «داخل …» and «خارج …», each on its line. */
  protected readonly waits = (row: FundSummary): readonly string[] => waitingText(row)?.split(' / ') ?? [];
  protected readonly rowId = (row: FundSummary) => row.id;
  protected readonly cellText = (row: FundSummary, key: string): string => {
    switch (key) {
      case 'name':
        return row.nameAr;
      case 'waiting':
        return waitingText(row) ?? '';
      case 'accounts':
        return number(row.accountCount);
      case 'cash':
        return money(row.cashBalance);
      case 'bank':
        return money(row.bankBalance);
      case 'balance':
        return money(row.balance);
      case 'status':
        return fundPills(row).map((p) => p.label).join('، ');
      default:
        return '';
    }
  };

  // ─── new fund ─────────────────────────────────────────────────────────────────────────────
  protected readonly showCreate = signal(false);
  protected readonly form = signal(EMPTY);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected toggleCreate(): void {
    if (this.showCreate()) {
      this.showCreate.set(false);
      return;
    }
    this.form.set(EMPTY);
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected setField(key: keyof typeof EMPTY, value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async create(): Promise<void> {
    const f = this.form();
    if (!f.code.trim() || !f.nameAr.trim()) {
      this.createError.set('الكود والاسم مطلوبان.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create({ code: f.code.trim(), nameAr: f.nameAr.trim(), notes: f.notes.trim() || null, servesModule: (f.servesModule || null) as FundModule | null }));
      this.toast.show('أُنشئ الصندوق.', 'success');
      this.showCreate.set(false);
      this.onChanged();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.creating.set(false);
    }
  }

  protected onChanged(): void {
    this.funds.reload();
    this.fundScope.reload();
    this.financeNames.invalidate();
  }

  constructor() {
    openOnParam('feed', (fundId) => {
      if (!mayMoveBetweenFunds((p) => this.permissions.has(p))) return;
      this.feeds.set(fundId);
      this.transferring.set(true);
    });
  }
}
