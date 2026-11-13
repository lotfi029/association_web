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

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'name', label: 'الحساب' },
  { key: 'type', label: 'النوع' },
  { key: 'bank', label: 'البنك / رقم الحساب' },
  { key: 'balance', label: 'الرصيد', numeric: true },
  { key: 'status', label: 'الحالة' },
];

interface AccountGroup {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly total: number;
  readonly rows: readonly AccountSummary[];
}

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
 * W8 (prototype v3.5 `vFAcc`) — «الخزائن والحسابات البنكية»: `GET /accounts?fundId&type` (`Finance.Accounts.View`) with the
 * header fund as `fundId`, grouped per fund; «حساب جديد» (`…Manage`): Cash/Bank, the opening balance and its date (create
 * only), bank fields for Bank, the custodian through the finance employee lookup. The drawer (`?open=`) shows the details;
 * an id outside the caller's funds reads «غير موجود أو خارج صناديقك» (the API answers 404).
 */
@Component({
  selector: 'app-accounts-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, AccountDrawer, FinanceEmployeePicker],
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

  constructor() {
    this.fundScope.ensureLoaded();
  }

  protected readonly accounts = safeHttpResource<readonly AccountSummary[]>(() => {
    if (!this.fundScope.ready()) return undefined;
    const params: Record<string, string> = {};
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    if (this.typeFilter()) params['type'] = this.typeFilter();
    return { url: '/api/finance/accounts', params };
  });
  protected readonly listError = computed(() => {
    const error = this.accounts.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected readonly groups = computed<readonly AccountGroup[]>(() => {
    const byFund = new Map<string, { fundNameAr: string; rows: AccountSummary[] }>();
    for (const row of safeValue(this.accounts) ?? []) {
      const group = byFund.get(row.fundId) ?? { fundNameAr: row.fundNameAr, rows: [] };
      group.rows.push(row);
      byFund.set(row.fundId, group);
    }
    return [...byFund.entries()].map(([fundId, g]) => ({
      fundId,
      fundNameAr: g.fundNameAr,
      total: Math.round(g.rows.reduce((sum, r) => sum + r.balance, 0) * 100) / 100,
      rows: g.rows,
    }));
  });

  protected readonly rowId = (row: AccountSummary) => row.id;
  protected readonly cellText = (row: AccountSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'name':
        return row.nameAr;
      case 'type':
        return enumLabel('accountType', row.type);
      case 'bank':
        return row.type === 'Bank' ? [row.bankName, row.accountNumber].filter(Boolean).join(' · ') || '—' : '—';
      case 'balance':
        return money(row.balance);
      case 'status':
        return activePill(row.isActive).label;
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
