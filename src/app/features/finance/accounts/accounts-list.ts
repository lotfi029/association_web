import { Component, computed, inject, signal } from '@angular/core';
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
import { enumLabel, enumOptions } from '@util/enum-labels';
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
import { Router } from '@angular/router';
import { formatDateOnly } from '@util/date';
import { number } from '@core/format/format';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { accountNextStep, needsReconciliation, type NextStep } from '../shared/next-step';
import { viewsKey } from '../shared/views-key';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الحساب' },
  { key: 'type', label: 'النوع' },
  { key: 'fund', label: 'الصندوق' },
  { key: 'balance', label: 'الرصيد', numeric: true },
  { key: 'reconciled', label: 'آخر جرد أو مطابقة' },
  { key: 'status', label: 'الحالة' },
  { key: 'next', label: 'الخطوة التالية' },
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
 * FRD (AccountsC): tiles (cash, bank, «بلا جرد أو مطابقة منذ 30 يومًا»), client-side views (the list is not paged) - «كل
 * الحسابات», «الخزائن», «البنوك», «تحتاج جردًا أو مطابقة» (`lastReconciledOn` null or older than 30 days), «المعطّلة» - plus the
 * user's own (`ams.views.<employeeId>.facc.accounts`); search by name or number; one table with «آخر جرد أو مطابقة» and «الخطوة
 * التالية» («ابدأ الجرد» / «ابدأ المطابقة», `Finance.Reconciliation.Prepare`, opening the reconciliation create for it).
 * W8 (prototype v3.5 `vFAcc`) — «الخزائن والحسابات البنكية»: `GET /accounts?fundId&type` (`Finance.Accounts.View`) with the
 * header fund as `fundId`, grouped per fund; «حساب جديد» (`…Manage`): Cash/Bank, the opening balance and its date (create
 * only), bank fields for Bank, the custodian through the finance employee lookup. The drawer (`?open=`) shows the details;
 * an id outside the caller's funds reads «غير موجود أو خارج صناديقك» (the API answers 404).
 */
@Component({
  selector: 'app-accounts-list-page',
  imports: [AmsKpiRow, AmsSavedViews, AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, AccountDrawer, FinanceEmployeePicker],
  templateUrl: './accounts-list.html',
  styleUrl: '../shared/finance.scss',
})
export class AccountsListPage {
  private readonly api = inject(AccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly financeNames = inject(FinanceNamesStore);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly FinancePermissions = FinancePermissions;
  protected readonly columns = COLUMNS;
  protected readonly activePill = activePill;
  protected readonly money = money;
  protected readonly drawer = drawerParam();
  protected readonly typeOptions: readonly FieldOption[] = enumOptions('accountType');
  protected readonly typeFilterOptions: readonly FieldOption[] = [{ value: '', label: 'كل الأنواع' }, ...enumOptions('accountType')];

  protected readonly typeFilter = signal('');
  protected readonly staleOnly = signal(false);
  protected readonly inactiveOnly = signal(false);
  protected readonly searchText = signal('');
  private readonly router = inject(Router);
  private readonly today = todayCairo();
  protected readonly formatDateOnly = formatDateOnly;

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

  // ─── tiles ─────────────────────────────────────────────────────────────────────────────────
  protected readonly tiles = computed<readonly KpiItem[]>(() => {
    const active = this.all().filter((a) => a.isActive);
    const cash = active.filter((a) => a.type === 'Cash');
    const bank = active.filter((a) => a.type === 'Bank');
    const sum = (rows: readonly AccountSummary[]) => Math.round(rows.reduce((t, r) => t + r.balance, 0) * 100) / 100;
    const stale = active.filter((a) => needsReconciliation(a, this.today)).length;
    return [
      { key: 'cash', label: 'النقدية في الخزائن', value: money(sum(cash)), detail: `${number(cash.length)} خزائن` },
      { key: 'bank', label: 'الأرصدة البنكية', value: money(sum(bank)), detail: `${number(bank.length)} حسابات` },
      { key: 'stale', label: 'بلا جرد أو مطابقة منذ 30 يومًا', value: number(stale), tone: stale > 0 ? 'warn' : null },
    ];
  });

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
    return accountNextStep(row, this.has, this.today);
  }
  protected reconcile(row: AccountSummary, event: Event): void {
    event.stopPropagation();
    void this.router.navigate(['/finance/accounts'], { queryParams: { tab: 'reconciliations', new: '1', account: row.id } });
  }

  protected readonly rowId = (row: AccountSummary) => row.id;
  protected readonly cellText = (row: AccountSummary, key: string): string => {
    switch (key) {
      case 'name':
        return `${row.nameAr} ${row.number}`;
      case 'type':
        return enumLabel('accountType', row.type);
      case 'fund':
        return row.fundNameAr;
      case 'balance':
        return money(row.balance);
      case 'reconciled':
        return row.lastReconciledOn ? formatDateOnly(row.lastReconciledOn) : row.lastReconciledOn === null ? 'لا يوجد' : '—';
      case 'status':
        return activePill(row.isActive).label;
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
