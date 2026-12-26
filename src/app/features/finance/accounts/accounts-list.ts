import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { AccountsApiService } from '@data/finance/accounts-api.service';
import type { AccountSummary, AccountType } from '@data/finance/models/account.model';
import type { FinanceEmployeeLookupItem } from '@data/finance/models/finance-lookup.model';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { activePill, financeErrorMessage, isMoney, safeValue } from '../shared/finance-errors';
import { AccountDrawer } from './account-drawer';
import { safeHttpResource } from '@util/safe-resource';
import { formatDateOnly } from '@util/date';
import { ReconciliationDrawer, type CheckStart } from '../reconciliations/reconciliation-drawer';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { accountNextStep, needsReconciliation, type NextStep } from '../shared/next-step';
import { viewsKey } from '../shared/views-key';

const columns = (lastCheck: string): readonly TableColumn[] => [
  { key: 'name', label: 'الحساب' },
  { key: 'fund', label: 'الصندوق' },
  { key: 'balance', label: 'الرصيد', numeric: true },
  { key: 'reconciled', label: lastCheck },
  { key: 'next', label: 'الخطوة التالية' },
];

/** One of the page's two groups. */
interface AccountGroup {
  readonly type: AccountType;
  readonly title: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly AccountSummary[];
  readonly total: number;
}
const GROUPS: readonly Omit<AccountGroup, 'rows' | 'total'>[] = [
  { type: 'Bank', title: 'البنوك', columns: columns('آخر مطابقة') },
  { type: 'Cash', title: 'الخزائن', columns: columns('آخر جرد') },
];

interface AccountForm {
  nameAr: string;
  type: AccountType;
  fundId: string;
  openingBalance: number | null;
  openingDate: string;
  bankName: string;
  bankBranch: string;
  accountNumber: string;
  iban: string;
  custodian: FinanceEmployeeLookupItem | null;
  notes: string;
}

/**
 * «البنوك» and «الخزائن», two groups, each with the total of its rows, when each account was last checked (a cash box is
 * marked after 7 days, `needsReconciliation`) and its button: «جرد خزينة» / «مطابقة بنك» (`Finance.Reconciliation.Prepare`),
 * one window over this list (`?check=<account>`).
 * FRD (AccountsC): client-side views (the list is not paged) - «كل الحسابات», «الخزائن», «البنوك», «تحتاج جردًا أو مطابقة»,
 * «المعطّلة» - plus the user's own (`ams.views.<employeeId>.facc.accounts`); search by name or number.
 * W8 (prototype v3.5 `vFAcc`) — `GET /accounts?fundId&type` (`Finance.Accounts.View`) with the header fund as `fundId`;
 * «حساب جديد» (`…Manage`): Cash/Bank, the opening balance and its date (create
 * only), bank fields for Bank, the custodian through the finance employee lookup. The drawer (`?open=`) shows the details;
 * an id outside the caller's funds reads «غير موجود أو خارج صناديقك» (the API answers 404).
 */
@Component({
  selector: 'app-accounts-list-page',
  imports: [AmsSavedViews, AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, AccountDrawer, FinanceEmployeePicker, ReconciliationDrawer],
  templateUrl: './accounts-list.html',
  styleUrls: ['../shared/finance.scss', './accounts-list.scss'],
})
export class AccountsListPage {
  private readonly api = inject(AccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly financeNames = inject(FinanceNamesStore);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly FinancePermissions = FinancePermissions;
  protected readonly activePill = activePill;
  protected readonly money = money;
  protected readonly drawer = drawerParam();
  protected readonly typeOptions: readonly FieldOption[] = enumOptions('accountType');
  protected readonly typeFilterOptions: readonly FieldOption[] = [{ value: '', label: 'كل الأنواع' }, ...enumOptions('accountType')];

  protected readonly typeFilter = signal('');
  protected readonly staleOnly = signal(false);
  protected readonly inactiveOnly = signal(false);
  protected readonly searchText = signal('');
  private readonly today = todayCairo();

  constructor() {
    this.fundScope.ensureLoaded();
  }

  protected readonly accounts = safeHttpResource<readonly AccountSummary[]>(() => {
    if (!this.fundScope.ready()) return undefined;
    const params: Record<string, string> = {};
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    return { url: '/api/finance/accounts', params };
  });
  protected readonly listError = computed(() => {
    const error = this.accounts.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  private readonly all = computed(() => safeValue(this.accounts) ?? []);
  protected readonly rows = computed(() => {
    const q = this.searchText().trim().toLowerCase();
    return this.all().filter(
      (a) =>
        (!this.typeFilter() || a.type === this.typeFilter()) &&
        (!this.staleOnly() || needsReconciliation(a, this.today)) &&
        (this.inactiveOnly() ? !a.isActive : true) &&
        (!q || a.nameAr.toLowerCase().includes(q) || a.number.toLowerCase().includes(q)),
    );
  });

  // ─── the banks apart from the cash boxes, each with the total of the rows it shows ────────────────────────────
  protected readonly groups = computed<readonly AccountGroup[]>(() =>
    GROUPS.map((g) => {
      const rows = this.rows().filter((a) => a.type === g.type);
      return { ...g, rows, total: Math.round(rows.reduce((t, r) => t + r.balance, 0) * 100) / 100 };
    }).filter((g) => g.rows.length > 0),
  );

  // ─── «جرد خزينة» / «مطابقة بنك» ─────────────────────────────────────────────────────────────────
  /** `?check=<account>`: the window over this list, so a reload opens the same check again. */
  protected readonly check = drawerParam('check');
  protected readonly start = linkedSignal<AccountSummary | undefined, CheckStart | null>({
    source: () => this.all().find((a) => a.id === this.check.id()),
    computation: (row, previous) => {
      // The list is read again after each step: the same account is the same window, also once its count is finished and a
      // new one is no longer offered.
      if (row && previous?.value?.accountId === row.id) return previous.value;
      return row && this.nextStep(row) ? { kind: row.type === 'Cash' ? 'CashCount' : 'BankStatement', accountId: row.id } : null;
    },
  });
  protected isDue(row: AccountSummary): boolean {
    return needsReconciliation(row, this.today);
  }
  protected lastCheck(row: AccountSummary): string {
    if (row.lastReconciledOn) return formatDateOnly(row.lastReconciledOn);
    if (row.lastReconciledOn === undefined) return '—';
    return row.type === 'Cash' ? 'لم تُجرد من قبل' : 'لم يُطابق من قبل';
  }

  // ─── views (client-side: the list is not paged) ────────────────────────────────────────────────
  protected readonly views: readonly SavedView[] = [
    { id: 'all', label: 'كل الحسابات', query: '' },
    { id: 'cash', label: 'الخزائن', query: 'type=Cash' },
    { id: 'bank', label: 'البنوك', query: 'type=Bank' },
    { id: 'stale', label: 'تحتاج جردًا أو مطابقة', query: 'stale=true' },
    { id: 'inactive', label: 'المعطّلة', query: 'inactive=true' },
  ];
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'facc', 'accounts'));
  protected readonly currentQuery = computed(() =>
    normalizeViewQuery(
      new URLSearchParams({
        type: this.typeFilter(),
        stale: this.staleOnly() ? 'true' : '',
        inactive: this.inactiveOnly() ? 'true' : '',
        search: this.searchText().trim(),
      }).toString(),
    ),
  );
  private readonly allViews = signal<readonly SavedView[]>(this.views);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  protected readonly viewCountsMap = computed<Record<string, number | null>>(() => {
    const counts: Record<string, number | null> = {};
    for (const v of this.allViews()) {
      const f = viewFilters(v.query);
      const q = typeof f['search'] === 'string' ? (f['search'] as string).toLowerCase() : '';
      counts[v.id] = this.all().filter(
        (a) =>
          (!f['type'] || a.type === f['type']) &&
          (f['stale'] !== 'true' || needsReconciliation(a, this.today)) &&
          (f['inactive'] === 'true' ? !a.isActive : true) &&
          (!q || a.nameAr.toLowerCase().includes(q) || a.number.toLowerCase().includes(q)),
      ).length;
    }
    return counts;
  });
  protected pickView(query: string): void {
    const f = viewFilters(query);
    const pick = (k: string) => (typeof f[k] === 'string' ? (f[k] as string) : '');
    this.typeFilter.set(pick('type'));
    this.staleOnly.set(pick('stale') === 'true');
    this.inactiveOnly.set(pick('inactive') === 'true');
    this.searchText.set(pick('search'));
  }

  // ─── «الخطوة التالية» ──────────────────────────────────────────────────────────────────────
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected nextStep(row: AccountSummary): (NextStep & { readonly urgent: boolean }) | null {
    // Today as it is now: a list left open over midnight offers the new day's check.
    return accountNextStep(row, this.has, todayCairo());
  }
  protected reconcile(row: AccountSummary, event: Event): void {
    event.stopPropagation();
    this.check.open(row.id);
  }

  protected readonly rowId = (row: AccountSummary) => row.id;
  protected readonly cellText = (row: AccountSummary, key: string): string => {
    switch (key) {
      case 'name':
        return `${row.nameAr} ${row.number}`;
      case 'fund':
        return row.fundNameAr;
      case 'balance':
        return money(row.balance);
      case 'reconciled':
        return this.lastCheck(row);
      case 'next':
        return this.nextStep(row)?.label ?? '';
      default:
        return '';
    }
  };

  // ─── new account ──────────────────────────────────────────────────────────────────────────
  /** The active funds the caller may put an account in (the header's list; the account rows' funds as a fallback). */
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => {
    const options = new Map<string, string>();
    for (const f of this.fundScope.funds()) if (f.isActive) options.set(f.id, f.nameAr);
    for (const r of safeValue(this.accounts) ?? []) if (!options.has(r.fundId) && !this.fundScope.loaded()) options.set(r.fundId, r.fundNameAr);
    return [...options.entries()].map(([value, label]) => ({ value, label }));
  });
  protected readonly canCreate = computed(() => this.permissions.has(FinancePermissions.Accounts.Manage));
  protected readonly showCreate = signal(false);
  protected readonly form = signal<AccountForm>(emptyForm('', todayCairo()));
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected toggleCreate(): void {
    if (this.showCreate()) {
      this.showCreate.set(false);
      return;
    }
    this.form.set(emptyForm(this.fundScope.selectedFundId() ?? this.fundOptions()[0]?.value ?? '', todayCairo()));
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected setField<K extends keyof AccountForm>(key: K, value: AccountForm[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected async create(): Promise<void> {
    const f = this.form();
    const bank = f.type === 'Bank';
    if (!f.nameAr.trim() || !f.fundId || !f.openingDate) {
      this.createError.set('الاسم والصندوق وتاريخ الرصيد الافتتاحي حقول مطلوبة.');
      return;
    }
    const opening = f.openingBalance ?? 0;
    if (!isMoney(opening)) {
      this.createError.set('الرصيد الافتتاحي مبلغ غير سالب بمنزلتين عشريتين على الأكثر.');
      return;
    }
    if (bank && (!f.bankName.trim() || !f.accountNumber.trim())) {
      this.createError.set('اسم البنك ورقم الحساب مطلوبان للحساب البنكي.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.create({
          nameAr: f.nameAr.trim(),
          type: f.type,
          fundId: f.fundId,
          bankName: bank ? f.bankName.trim() : null,
          bankBranch: bank ? f.bankBranch.trim() || null : null,
          accountNumber: bank ? f.accountNumber.trim() : null,
          iban: bank ? f.iban.trim() || null : null,
          custodianEmployeeId: f.custodian?.id ?? null,
          openingBalance: opening,
          openingDate: f.openingDate,
          notes: f.notes.trim() || null,
        }),
      );
      this.toast.show('أُنشئ الحساب ورُحّل رصيده الافتتاحي.', 'success');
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
    this.accounts.reload();
    this.financeNames.invalidate();
  }
}

function emptyForm(fundId: string, today: string): AccountForm {
  return {
    nameAr: '',
    type: 'Cash',
    fundId,
    openingBalance: 0,
    openingDate: today,
    bankName: '',
    bankBranch: '',
    accountNumber: '',
    iban: '',
    custodian: null,
    notes: '',
  };
}
