import { Router } from '@angular/router';
import type { DrawerChip } from '@ui/drawer/drawer';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { AccountsApiService } from '@data/finance/accounts-api.service';
import type { AccountDetail } from '@data/finance/models/account.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { NOT_IN_SCOPE, activePill, financeErrorMessage, safeValue } from '../shared/finance-errors';
import { accountNextStep, checkedToday } from '../shared/next-step';
import { safeHttpResource } from '@util/safe-resource';
import { AccountMovements } from './account-movements';

const MOVES: DrawerTab = { id: 'moves', label: 'الحركات' };
const INFO: DrawerTab = { id: 'info', label: 'بيانات الحساب' };

interface EditForm {
  nameAr: string;
  fundId: string;
  bankName: string;
  bankBranch: string;
  accountNumber: string;
  iban: string;
  custodianId: string | null;
  custodianNameAr: string | null;
  notes: string;
}

/**
 * W8 (prototype v3.5 `facc` drawer) — one account: `GET /accounts/{id}` (`Finance.Accounts.View`); a 404 (another fund,
 * `Finance.AccountNotFound`) reads «غير موجود أو خارج صناديقك», never a raw error. It opens on the balance and every movement
 * (`AccountMovements`, read with `Finance.Reports.View`; without it the details are all there is). «جرد خزينة» / «مطابقة بنك»
 * goes to the accounts list with the check's window over it. Edit (`…Manage`): name, bank fields,
 * custodian, notes, and the fund while the account has no movements; the opening balance and date are create-only here —
 * the `PUT` resends the loaded values (the server treats them as unchanged). «تعطيل الحساب» needs a zero balance
 * (409 `Finance.AccountNotEmpty`, shown in Arabic).
 */
@Component({
  selector: 'app-account-drawer',
  imports: [AccountMovements, AmsButton, AmsDrawer, AmsField, AmsPill, FinanceEmployeePicker],
  templateUrl: './account-drawer.html',
  styleUrl: '../shared/finance.scss',
})
export class AccountDrawer {
  private readonly api = inject(AccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4). */
  protected readonly pageLink = computed(() => recordPageLink('account', this.accountId(), (p) => this.permissions.has(p)));
  protected readonly canSeeMoves = computed(() => this.permissions.has(FinancePermissions.Reports.View));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => (this.canSeeMoves() ? [MOVES, INFO] : [INFO]));
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly activePill = activePill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;

  readonly accountId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Accounts.Manage));
  protected readonly activeTabId = signal('info');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly detail = safeHttpResource<AccountDetail>(() => {
    const id = this.accountId();
    return id ? `/api/finance/accounts/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly title = computed(() => safeValue(this.detail)?.nameAr ?? (this.detail.error() ? NOT_IN_SCOPE : ''));

  // ─── FRD band: type · number, status and fund chips ─────────────────────────────────────────────────────────
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = safeValue(this.detail);
    if (!d) return [];
    const main: DrawerChip[] = d.isMain ? [{ label: 'الخزينة الرئيسية', tone: 'accent' }] : [];
    return [{ label: activePill(d.isActive).label, tone: activePill(d.isActive).variant }, ...main, { label: d.fundNameAr, tone: 'neutral' }];
  });
  protected readonly meta = computed(() => {
    const d = safeValue(this.detail);
    return d ? `${enumLabel('accountType', d.type)} · ${d.number}` : '';
  });
  /** Balance + what the waiting documents add − what they take; null («—») when the API leaves either out. */
  protected readonly afterDrafts = computed<number | null>(() => {
    const d = safeValue(this.detail);
    if (!d || d.pendingIn === undefined || d.pendingIn === null || d.pendingOut === undefined || d.pendingOut === null) return null;
    return Math.round((d.balance + d.pendingIn - d.pendingOut) * 100) / 100;
  });
  private readonly router = inject(Router);
  protected readonly canReconcile = computed(() => {
    const d = safeValue(this.detail);
    return !!d && accountNextStep(d, (p) => this.permissions.has(p), todayCairo()) !== null;
  });
  /** «جُردت اليوم» / «طوبقت حتى اليوم», in the button's place. */
  protected readonly checkedToday = computed(() => {
    const d = safeValue(this.detail);
    return d ? checkedToday(d, todayCairo()) : null;
  });
  protected reconcile(): void {
    const id = this.accountId();
    if (id) void this.router.navigate(['/finance/accounts'], { queryParams: { tab: 'accounts', check: id } });
  }

  private readonly movements = viewChild(AccountMovements);
  /** A document opened from the movements was posted, reversed or cancelled. */
  protected onDocumentChanged(): void {
    this.detail.reload();
    this.movements()?.reload();
    this.changed.emit();
  }

  constructor() {
    effect(() => {
      this.accountId();
      untracked(() => {
        this.activeTabId.set(this.tabs()[0].id);
        this.error.set(null);
        this.editing.set(false);
      });
    });
  }

  // ─── edit + status ────────────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal<EditForm>({
    nameAr: '',
    fundId: '',
    bankName: '',
    bankBranch: '',
    accountNumber: '',
    iban: '',
    custodianId: null,
    custodianNameAr: null,
    notes: '',
  });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => {
    const d = safeValue(this.detail);
    const options = this.fundScope
      .funds()
      .filter((f) => f.isActive)
      .map((f) => ({ value: f.id, label: f.nameAr }));
    if (d && !options.some((o) => o.value === d.fundId)) options.unshift({ value: d.fundId, label: d.fundNameAr });
    return options;
  });

  protected startEdit(): void {
    const d = safeValue(this.detail);
    if (!d) return;
    this.fundScope.ensureLoaded();
    this.form.set({
      nameAr: d.nameAr,
      fundId: d.fundId,
      bankName: d.bankName ?? '',
      bankBranch: d.bankBranch ?? '',
      accountNumber: d.accountNumber ?? '',
      iban: d.iban ?? '',
      custodianId: d.custodianEmployeeId,
      custodianNameAr: d.custodianNameAr,
      notes: d.notes ?? '',
    });
    this.error.set(null);
    this.editing.set(true);
  }

  protected setField<K extends keyof EditForm>(key: K, value: EditForm[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected setCustodian(employee: { readonly id: string; readonly fullNameAr: string } | null): void {
    this.form.update((f) => ({ ...f, custodianId: employee?.id ?? null, custodianNameAr: employee?.fullNameAr ?? null }));
  }

  protected async save(): Promise<void> {
    const d = safeValue(this.detail);
    const f = this.form();
    if (!d) return;
    const bank = d.type === 'Bank';
    if (!f.nameAr.trim() || !f.fundId) {
      this.error.set('الاسم والصندوق مطلوبان.');
      return;
    }
    if (bank && (!f.bankName.trim() || !f.accountNumber.trim())) {
      this.error.set('اسم البنك ورقم الحساب مطلوبان للحساب البنكي.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(
        this.api.update(d.id, {
          nameAr: f.nameAr.trim(),
          fundId: f.fundId,
          bankName: bank ? f.bankName.trim() : null,
          bankBranch: bank ? f.bankBranch.trim() || null : null,
          accountNumber: bank ? f.accountNumber.trim() : null,
          iban: bank ? f.iban.trim() || null : null,
          custodianEmployeeId: f.custodianId,
          openingBalance: d.openingBalance,
          openingDate: d.openingDate,
          notes: f.notes.trim() || null,
        }),
      );
      this.toast.show('حُفظ الحساب.', 'success');
      this.editing.set(false);
    });
  }

  protected async toggleActive(): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.setActive(d.id, !d.isActive));
      this.toast.show(d.isActive ? 'عُطّل الحساب.' : 'فُعّل الحساب.', 'success');
    });
  }

  protected async toggleMain(): Promise<void> {
    const d = safeValue(this.detail);
    if (!d || this.busy()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.setMain(d.id, !d.isMain));
      this.toast.show(d.isMain ? 'لم تعد الخزينة الرئيسية.' : 'أصبحت الخزينة الرئيسية للصندوق.', 'success');
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.detail.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
