import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { CategoryKindStore } from '@data/finance/category-kind.store';
import { FinancePermissions, SettingsPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import { FINANCE_SETTING_KEYS, type FinanceSettingItem } from '@data/finance/models/finance-setting.model';
import type { TransactionPage, TransactionSummary } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { ListPager } from '../transactions/list-pager';
import { financeErrorMessage, safeValue, transactionErrorMessage } from '../shared/finance-errors';
import { TransactionDrawer } from '../transactions/transaction-drawer';
import { accountCell, typePill } from '../transactions/transaction-labels';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'type', label: 'النوع' },
  { key: 'date', label: 'التاريخ' },
  { key: 'details', label: 'التفاصيل' },
  { key: 'by', label: 'أنشأه' },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'available', label: 'الرصيد المتاح', numeric: true },
  { key: 'actions', label: '' },
];

/**
 * W9 (prototype v3.5 `vFAppr`) — «الاعتمادات»: my approval queue `GET /approvals?page&size` (`Finance.Transactions.Approve`,
 * the route's gate): PendingApproval documents in my funds, oldest first, my own excluded when
 * `Finance.RequireDifferentApprover` is on. «اعتماد» per row (`POST /transactions/{id}/approve`); reject, cancel and the
 * detail in the shared transaction drawer (`?open=`). «الرصيد المتاح» is the paying account's balance from the accounts
 * lookup (searched by the account's name) (red when the amount exceeds it — `Finance.InsufficientBalance` would refuse). «أنشأه» resolves through the
 * finance employee lookup when the caller may use it (`Funds.AssignAccess` or `Accounts.Manage`), else «—»; a system
 * document reads «النظام». The setting note reads `GET /settings` only with `Settings.View` (never a 403).
 */
@Component({
  selector: 'app-approvals-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsTable, ListPager, AmsPill, AmsCellTemplateDirective, TransactionDrawer],
  templateUrl: './approvals-page.html',
  styleUrls: ['../shared/finance.scss', '../transactions/transactions.scss'],
})
export class ApprovalsPage {
  /** R2W5 (A-1 fallback): «قرض» / «تسوية» / «رواتب» / «شراء أصل» by the row's category kind. */
  protected readonly categoryKinds = inject(CategoryKindStore);
  private readonly api = inject(TransactionsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly money = money;
  protected readonly typePill = typePill;
  protected readonly drawer = drawerParam();

  protected readonly page = signal(1);
  protected readonly pageSize = signal(50);
  protected readonly queue = httpResource<TransactionPage>(() => ({
    url: '/api/finance/approvals',
    params: { page: this.page(), size: this.pageSize() },
  }));
  protected readonly rows = computed(() => safeValue(this.queue)?.items ?? []);
  protected readonly totalCount = computed(() => safeValue(this.queue)?.totalCount ?? 0);
  protected readonly listError = computed(() => {
    const error = this.queue.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  /** Paying-account balances, looked up by the account's name (the accounts lookup caps at 50 rows, so no bulk list). */
  private readonly balances = signal<ReadonlyMap<string, number>>(new Map());
  private readonly balanceRequested = new Set<string>();

  private payingAccount(row: TransactionSummary): { readonly id: string; readonly name: string | null } | null {
    if (row.type === 'Transfer') return row.fromAccountId ? { id: row.fromAccountId, name: row.fromAccountNameAr } : null;
    if (row.type === 'Expense' || row.type === 'Reversal') return row.accountId ? { id: row.accountId, name: row.accountNameAr } : null;
    return null;
  }

  private loadBalances(rows: readonly TransactionSummary[]): void {
    for (const row of rows) {
      const account = this.payingAccount(row);
      if (!account?.name || this.balanceRequested.has(account.id)) continue;
      this.balanceRequested.add(account.id);
      firstValueFrom(this.lookups.accounts({ search: account.name }))
        .then((found: readonly AccountLookupItem[]) =>
          this.balances.update((m) => new Map([...m, ...found.map((a) => [a.id, a.balance] as const)])),
        )
        .catch(() => this.balanceRequested.delete(account.id));
    }
  }

  private readonly settings = httpResource<readonly FinanceSettingItem[]>(() =>
    this.permissions.has(SettingsPermissions.View) ? '/api/finance/settings' : undefined,
  );
  /** `true` / `false` when readable, `null` otherwise (the note then states the rule generally). */
  protected readonly strict = computed(() => {
    const row = (safeValue(this.settings) ?? []).find((s) => s.key === FINANCE_SETTING_KEYS.RequireDifferentApprover);
    return row ? row.value.toLowerCase() === 'true' : null;
  });

  // ─── «أنشأه» ─────────────────────────────────────────────────────────────────────────────
  private readonly canResolveEmployees = computed(
    () => this.permissions.has(FinancePermissions.Funds.AssignAccess) || this.permissions.has(FinancePermissions.Accounts.Manage),
  );
  private readonly employeeNames = signal<ReadonlyMap<string, string>>(new Map());

  constructor() {
    this.categoryKinds.ensureLoaded();
    effect(() => this.loadBalances(this.rows()));
    effect(() => {
      const ids = [...new Set(this.rows().map((r) => r.createdBy).filter((id): id is string => !!id))];
      const known = this.employeeNames();
      const missing = ids.filter((id) => !known.has(id));
      if (!missing.length || !this.canResolveEmployees()) return;
      firstValueFrom(this.lookups.employees({ ids: missing }))
        .then((rows) => this.employeeNames.update((m) => new Map([...m, ...rows.map((r) => [r.id, r.fullNameAr] as const)])))
        .catch(() => undefined);
    });
  }

  protected readonly createdBy = (row: TransactionSummary): string =>
    row.createdBy ? (this.employeeNames().get(row.createdBy) ?? '—') : row.isSystemGenerated ? 'النظام' : '—';

  /** The account the approval takes money from: an expense's, a transfer's source, a reversal's (of an income). */
  protected readonly available = (row: TransactionSummary): { readonly balance: number; readonly short: boolean } | null => {
    const out = this.payingAccount(row)?.id;
    const balance = out ? this.balances().get(out) : undefined;
    return balance === undefined ? null : { balance, short: balance < row.amount };
  };

  protected readonly rowId = (row: TransactionSummary) => row.id;
  protected readonly cellText = (row: TransactionSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'type':
        return enumLabel('transactionType', row.type);
      case 'date':
        return formatDateOnly(row.date);
      case 'details':
        return row.type === 'Transfer' ? accountCell(row) : [row.categoryNameAr, row.accountNameAr].filter(Boolean).join(' · ') || '—';
      case 'by':
        return this.createdBy(row);
      case 'amount':
        return money(row.amount);
      case 'available': {
        const a = this.available(row);
        return a ? money(a.balance) : '—';
      }
      default:
        return '';
    }
  };

  protected onPage(event: { readonly page: number; readonly pageSize: number }): void {
    this.page.set(event.page);
    this.pageSize.set(event.pageSize);
  }

  protected readonly busyId = signal<string | null>(null);
  protected readonly rowError = signal<{ readonly id: string; readonly message: string } | null>(null);

  protected async approve(row: TransactionSummary, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (!this.permissions.has(FinancePermissions.Transactions.Approve) || this.busyId()) return;
    this.busyId.set(row.id);
    this.rowError.set(null);
    try {
      await firstValueFrom(this.api.approve(row.id));
      this.toast.show(`اعتُمد ${row.number} ورُحّل للسجل.`, 'success');
    } catch (error: unknown) {
      const a = this.available(row);
      const { message } = transactionErrorMessage(error, this.errorDisplay, { balance: a ? money(a.balance) : null });
      this.rowError.set({ id: row.id, message: `${row.number}: ${message}` });
    } finally {
      this.busyId.set(null);
      this.onChanged();
    }
  }

  protected onChanged(): void {
    this.balanceRequested.clear();
    this.balances.set(new Map());
    this.queue.reload();
  }
}
