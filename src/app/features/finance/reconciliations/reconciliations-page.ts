import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { ReconciliationsApiService } from '@data/finance/reconciliations-api.service';
import type { ReconciliationKind, ReconciliationPage, ReconciliationSummary } from '@data/finance/models/reconciliation.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { ActivatedRoute } from '@angular/router';
import { openOnNewParam } from '@core/router/new-param';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { ReconciliationDrawer } from './reconciliation-drawer';
import { reconciliationPill } from './reconciliation-pill';
import { RECONCILIATION_CODES, reconciliationCode, reconciliationErrorMessage } from './reconciliation-errors';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'account', label: 'الحساب' },
  { key: 'kind', label: 'النوع' },
  { key: 'asOf', label: 'حتى تاريخ' },
  { key: 'system', label: 'رصيد السجل', numeric: true },
  { key: 'actual', label: 'الفعلي / الكشف', numeric: true },
  { key: 'difference', label: 'الفرق', numeric: true },
  { key: 'status', label: 'الحالة' },
];

/** The wire fields the account pickers read (`AccountSummary` of `GET /accounts`, or `AccountLookupItem`). */
interface AccountOptionRow {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly fundId: string;
  readonly isActive?: boolean;
}

interface CreateForm {
  kind: ReconciliationKind;
  accountId: string;
  asOfDate: string;
  notes: string;
}

/**
 * W11 (prototype v3.5 `vFRec`) — «التسويات والجرد»: `GET /reconciliations?accountId&status&page&size`
 * (`Finance.Reconciliation.View`), filtered by the header fund on the rows' `fundId` (the endpoint takes no `fundId`).
 * «جرد خزينة» / «مطابقة بنك» (`…Prepare`): `POST /reconciliations {accountId, kind, asOfDate, notes}` — a cash count on a
 * cash box, a bank statement on a bank account, an as-of date not after today. 409 `Reconciliation.OpenExists` offers
 * «فتح التسوية المفتوحة». The drawer (`?open=`) is the editor and the workflow.
 */
@Component({
  selector: 'app-reconciliations-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPager, AmsPill, AmsTable, AmsCellTemplateDirective, ReconciliationDrawer],
  templateUrl: './reconciliations-page.html',
  styleUrls: ['../shared/finance.scss', './reconciliations.scss'],
})
export class ReconciliationsPage {
  private readonly api = inject(ReconciliationsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly money = money;
  protected readonly pill = reconciliationPill;
  protected readonly drawer = drawerParam();
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('reconciliationStatus')];

  protected readonly accountFilter = signal('');
  protected readonly statusFilter = signal('');
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.accountFilter(), this.statusFilter()], { firstPage: 1, total: (): number => this.totalCount() });

  constructor() {
    this.fundScope.ensureLoaded();
    // FRD «ابدأ التسوية» / «ابدأ الجرد» (home, accounts list): `?new=1&account=<id>` opens the create form for that
    // account, a cash count for a safe and a bank statement for a bank (Reconciliation.Prepare, the button's gate).
    const account = inject(ActivatedRoute).snapshot.queryParamMap.get('account');
    openOnNewParam(
      () => this.canPrepare(),
      () => this.accounts.status() !== 'loading',
      () => {
        const row = (safeValue(this.accounts) ?? []).find((a) => a.id === account);
        this.startCreate(row?.type === 'Bank' ? 'BankStatement' : 'CashCount');
        if (row) this.setField('accountId', row.id);
      },
      ['account'],
    );
  }

  protected readonly canPrepare = computed(() => this.permissions.has(FinancePermissions.Reconciliation.Prepare));

  // ─── accounts (filter + create) — `GET /accounts` with Accounts.View, else the finance lookup (never a 403) ───────────
  protected readonly accounts = safeHttpResource<readonly AccountOptionRow[]>(() => {
    if (this.permissions.has(FinancePermissions.Accounts.View)) return { url: '/api/finance/accounts' };
    if (this.permissions.has(FinancePermissions.Transactions.View)) {
      return { url: '/api/finance/lookups/accounts' };
    }
    return undefined;
  });
  private readonly scopedAccounts = computed(() => {
    const fundId = this.fundScope.fundIdParam();
    return (safeValue(this.accounts) ?? []).filter((a) => !fundId || a.fundId === fundId);
  });
  protected readonly accountFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الحسابات' },
    ...this.scopedAccounts().map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })),
  ]);

  // ─── list ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly list = safeHttpResource<ReconciliationPage>(() => {
    const params: Record<string, string | number> = { page: this.paging.page(), size: this.paging.pageSize() };
    if (this.accountFilter()) params['accountId'] = this.accountFilter();
    if (this.statusFilter()) params['status'] = this.statusFilter();
    return { url: '/api/finance/reconciliations', params };
  });
  protected readonly listError = computed(() => {
    const error = this.list.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly rows = computed<readonly ReconciliationSummary[]>(() => {
    const fundId = this.fundScope.fundIdParam();
    return (safeValue(this.list)?.items ?? []).filter((r) => !fundId || r.fundId === fundId);
  });
  protected readonly totalCount = computed(() => safeValue(this.list)?.totalCount ?? 0);

  protected setAccountFilter(value: string): void {
    this.accountFilter.set(value);
  }
  protected setStatusFilter(value: string): void {
    this.statusFilter.set(value);
  }

  protected readonly rowId = (row: ReconciliationSummary) => row.id;
  protected readonly cellText = (row: ReconciliationSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'account':
        return `${row.accountNameAr} (${row.accountNumber})`;
      case 'kind':
        return enumLabel('reconciliationKind', row.kind);
      case 'asOf':
        return formatDateOnly(row.asOfDate);
      case 'system':
        return money(row.systemBalance);
      case 'actual':
        return money(row.kind === 'CashCount' ? row.countedBalance : row.statementBalance);
      case 'difference':
        return money(row.difference);
      case 'status':
        return reconciliationPill(row.status).label;
      default:
        return '';
    }
  };
  protected diffVariant(value: number | null): PillVariant {
    return value !== null && value < 0 ? 'danger' : 'warning';
  }

  // ─── create ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly today = todayCairo();
  protected readonly showCreate = signal(false);
  protected readonly form = signal<CreateForm>({ kind: 'CashCount', accountId: '', asOfDate: this.today, notes: '' });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  /** The open reconciliation of the picked account, after a 409 `OpenExists`. */
  protected readonly openExistingId = signal<string | null>(null);

  protected readonly createAccountOptions = computed<readonly FieldOption[]>(() => {
    const type = this.form().kind === 'CashCount' ? 'Cash' : 'Bank';
    return this.scopedAccounts()
      .filter((a) => a.type === type && a.isActive !== false)
      .map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` }));
  });

  protected startCreate(kind: ReconciliationKind): void {
    if (this.showCreate() && this.form().kind === kind) {
      this.showCreate.set(false);
      return;
    }
    this.form.set({ kind, accountId: '', asOfDate: this.today, notes: '' });
    this.createError.set(null);
    this.openExistingId.set(null);
    this.showCreate.set(true);
  }

  protected setField<K extends keyof CreateForm>(key: K, value: CreateForm[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
    this.openExistingId.set(null);
  }

  protected async create(): Promise<void> {
    const f = this.form();
    if (!f.accountId || !f.asOfDate) {
      this.createError.set('الحساب وتاريخ التسوية مطلوبان.');
      return;
    }
    if (f.asOfDate > this.today) {
      this.createError.set('تاريخ التسوية لا يكون بعد اليوم.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    this.openExistingId.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.create({ accountId: f.accountId, kind: f.kind, asOfDate: f.asOfDate, notes: f.notes.trim() || null }),
      );
      this.toast.show('أُنشئت التسوية كمسودة.', 'success');
      this.showCreate.set(false);
      this.list.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(reconciliationErrorMessage(error, this.errorDisplay));
      if (reconciliationCode(error) === RECONCILIATION_CODES.OpenExists) await this.findOpen(f.accountId);
    } finally {
      this.creating.set(false);
    }
  }

  private async findOpen(accountId: string): Promise<void> {
    for (const status of ['Draft', 'PendingApproval']) {
      try {
        const page = await firstValueFrom(this.api.list({ accountId, status, size: 1 }));
        if (page.items[0]) {
          this.openExistingId.set(page.items[0].id);
          return;
        }
      } catch {
        return;
      }
    }
  }

  protected openExisting(): void {
    const id = this.openExistingId();
    if (!id) return;
    this.showCreate.set(false);
    this.drawer.open(id);
  }

  protected onChanged(): void {
    this.list.reload();
  }
}
