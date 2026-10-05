import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, SettingsPermissions } from '@core/permissions/permissions';
import { AssetsApiService } from '@data/finance/assets-api.service';
import type { AssetCategoryItem, CreateAssetCommand } from '@data/finance/models/asset.model';
import type { FinanceSettingItem } from '@data/finance/models/finance-setting.model';
import type { TransactionDetail } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStepper, StepperStep } from '@ui/stepper/stepper';
import { AmsSupplierLookupPicker, SupplierLookupOption, SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { isMoney, safeValue } from '../shared/finance-errors';
import { assetErrorMessage, monthlyDepreciation, monthsLeft } from './asset-errors';

type Source = 'Purchase' | 'InKind' | 'Opening';

/**
 * R2W7 (G7-B, prototype v3 `assets` «إضافة أصل»): a two-step drawer. Step 1 — the source: «من مشتريات معتمدة» (only with
 * `purchaseId`, from the expense's «سجّل الأصل»: amount, date and fund come from `GET /transactions/{id}` and the API takes
 * them from the purchase — A-4's candidate list is absent), «تبرع عيني» (the donor, the estimated value), «رصيد افتتاحي»
 * (+ the depreciation until the system started). Step 2 — the asset: name, category (its default life), life, location,
 * custodian (only with `Funds.AssignAccess` | `Accounts.Manage`, the employee lookup's gate — C12), notes; the monthly
 * depreciation and «تنتهي قيمته بعد N شهر» live. `POST /assets` (`Finance.Assets.Manage`). Every field has its ⓘ line.
 */
@Component({
  selector: 'app-asset-wizard',
  imports: [AmsButton, AmsDrawer, AmsField, AmsStepper, AmsSupplierLookupPicker, FinanceEmployeePicker],
  templateUrl: './asset-wizard.html',
  styleUrls: ['../shared/finance.scss', './assets.scss'],
})
export class AssetWizard {
  private readonly api = inject(AssetsApiService);
  private readonly transactions = inject(TransactionsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  readonly open = input(false);
  /** An approved asset-purchase expense (`?purchase=`). */
  readonly purchaseId = input<string | null>(null);
  /** The header fund (`null` = every fund in scope). */
  readonly fundId = input<string | null>(null);
  readonly closed = output<void>();
  readonly saved = output<string>();

  protected readonly canPickCustodian = computed(() =>
    this.permissions.hasAny([FinancePermissions.Funds.AssignAccess, FinancePermissions.Accounts.Manage]),
  );

  protected readonly step = signal<1 | 2>(1);
  protected readonly source = signal<Source>('InKind');
  protected readonly purchase = signal<TransactionDetail | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly name = signal('');
  protected readonly categoryId = signal<string | null>(null);
  protected readonly lifeYears = signal<number | null>(null);
  protected readonly cost = signal<number | null>(null);
  protected readonly openingDepreciation = signal<number | null>(0);
  protected readonly acquiredOn = signal(todayCairo());
  protected readonly assetFundId = signal<string | null>(null);
  protected readonly donorId = signal<string | null>(null);
  protected readonly donorLabel = signal<string | null>(null);
  protected readonly location = signal('');
  protected readonly custodianId = signal<string | null>(null);
  protected readonly custodianLabel = signal<string | null>(null);
  protected readonly notes = signal('');

  protected readonly steps = computed<readonly StepperStep[]>(() => [
    { label: 'المصدر والقيمة', state: this.step() === 1 ? 'current' : 'done' },
    { label: 'بيانات الأصل', state: this.step() === 2 ? 'current' : 'todo' },
  ]);

  private readonly categories = httpResource<readonly AssetCategoryItem[]>(() => (this.open() ? { url: '/api/finance/assets/categories', params: { includeInactive: false } } : undefined));
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (safeValue(this.categories) ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: `${c.nameAr} (${c.defaultLifeYears} سنوات)` })),
  );
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })));
  protected readonly sourceOptions = computed(() => [
    { id: 'Purchase' as const, label: 'من مشتريات معتمدة', disabled: !this.purchaseId() },
    { id: 'InKind' as const, label: 'تبرع عيني', disabled: false },
    { id: 'Opening' as const, label: 'رصيد افتتاحي', disabled: false },
  ]);

  /** `Finance.Assets.MinValue` — readable with Settings.View only; otherwise the message is the general one. */
  private readonly settings = httpResource<readonly FinanceSettingItem[]>(() =>
    this.open() && this.permissions.has(SettingsPermissions.View) ? '/api/finance/settings' : undefined,
  );
  protected readonly minValue = computed(() => {
    const v = (safeValue(this.settings) ?? []).find((s) => s.key === 'Finance.Assets.MinValue')?.value;
    return v && !Number.isNaN(Number(v)) ? money(Number(v)) : null;
  });

  protected readonly monthly = computed(() => monthlyDepreciation(this.cost() ?? 0, this.lifeYears() ?? 0));
  protected readonly months = computed(() => monthsLeft(this.cost() ?? 0, this.openingDepreciation() ?? 0, this.lifeYears() ?? 0));

  constructor() {
    effect(() => {
      const open = this.open();
      const purchaseId = this.purchaseId();
      untracked(() => {
        this.reset();
        if (open && purchaseId) void this.loadPurchase(purchaseId);
      });
    });
  }

  private reset(): void {
    this.step.set(1);
    this.source.set(this.purchaseId() ? 'Purchase' : 'InKind');
    this.purchase.set(null);
    this.error.set(null);
    this.name.set('');
    this.categoryId.set(null);
    this.lifeYears.set(null);
    this.cost.set(null);
    this.openingDepreciation.set(0);
    this.acquiredOn.set(todayCairo());
    this.assetFundId.set(this.fundId());
    this.donorId.set(null);
    this.donorLabel.set(null);
    this.location.set('');
    this.custodianId.set(null);
    this.custodianLabel.set(null);
    this.notes.set('');
  }

  private async loadPurchase(id: string): Promise<void> {
    try {
      const t = await firstValueFrom(this.transactions.get(id));
      if (this.purchaseId() !== id) return;
      this.purchase.set(t);
      this.cost.set(t.amount);
      this.acquiredOn.set(t.date);
      this.assetFundId.set(t.fundId);
      this.notes.set(t.notes ?? '');
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    }
  }

  protected chooseSource(s: Source): void {
    if (s === 'Purchase' && !this.purchaseId()) return;
    this.source.set(s);
    this.error.set(null);
    if (s !== 'Purchase' && this.purchase()) {
      this.purchase.set(null);
      this.cost.set(null);
      this.acquiredOn.set(todayCairo());
    }
    if (s === 'Purchase' && this.purchaseId() && !this.purchase()) void this.loadPurchase(this.purchaseId()!);
  }

  protected pickCategory(id: string | null): void {
    this.categoryId.set(id || null);
    const c = (safeValue(this.categories) ?? []).find((x) => x.id === id);
    if (c) this.lifeYears.set(c.defaultLifeYears);
  }

  private readonly supplierNames = new Map<string, string>();
  protected readonly searchDonors = async (query: SupplierLookupQuery): Promise<readonly SupplierLookupOption[]> => {
    const rows = await this.referenceStore.searchSuppliers(query);
    for (const r of rows) this.supplierNames.set(r.id, r.nameAr);
    return rows;
  };
  protected setDonor(id: string | null): void {
    this.donorId.set(id);
    this.donorLabel.set(id ? (this.supplierNames.get(id) ?? null) : null);
  }

  protected setCustodian(row: { id: string; fullNameAr: string; employeeNumber: string } | null): void {
    this.custodianId.set(row?.id ?? null);
    this.custodianLabel.set(row ? `${row.fullNameAr} — ${row.employeeNumber}` : null);
  }

  private stepOneProblem(): string | null {
    const s = this.source();
    if (s === 'Purchase') return this.purchase() ? null : 'افتح مصروف «شراء أصل» معتمدًا واضغط «سجّل الأصل».';
    if (!this.assetFundId()) return 'اختر الصندوق.';
    if (!this.acquiredOn()) return 'تاريخ الاقتناء مطلوب.';
    if (this.acquiredOn() > todayCairo()) return 'تاريخ الاقتناء لا يكون بعد اليوم.';
    if (!isMoney(this.cost(), false)) return 'أدخل التكلفة أو القيمة (أكبر من صفر، بقرشين على الأكثر).';
    if (s === 'Opening') {
      const od = this.openingDepreciation() ?? 0;
      if (!isMoney(od)) return 'نقص القيمة السابق صفر أو أكثر.';
      if (od > (this.cost() ?? 0)) return 'نقص القيمة السابق لا يزيد على التكلفة.';
    }
    return null;
  }

  protected next(): void {
    const problem = this.stepOneProblem();
    this.error.set(problem);
    if (!problem) this.step.set(2);
  }

  protected back(): void {
    this.error.set(null);
    this.step.set(1);
  }

  protected async save(): Promise<void> {
    const problem = this.stepOneProblem() ?? (!this.name().trim() ? 'اسم الأصل مطلوب.' : !this.categoryId() ? 'اختر الفئة.' : null);
    const life = this.lifeYears();
    if (problem || life === null || life < 0 || life > 50 || !Number.isInteger(life)) {
      this.error.set(problem ?? 'العمر الإنتاجي عدد سنوات صحيح من 0 إلى 50.');
      return;
    }
    const s = this.source();
    const command: CreateAssetCommand = {
      source: s,
      nameAr: this.name().trim(),
      categoryId: this.categoryId()!,
      fundId: s === 'Purchase' ? null : this.assetFundId(),
      acquiredOn: s === 'Purchase' ? null : this.acquiredOn(),
      cost: s === 'Purchase' ? null : this.cost(),
      openingDepreciation: s === 'Opening' ? (this.openingDepreciation() ?? 0) : 0,
      lifeYears: life,
      purchaseTransactionId: s === 'Purchase' ? this.purchaseId() : null,
      donorSupplierId: s === 'InKind' ? this.donorId() : null,
      location: this.location().trim() || null,
      custodianEmployeeId: this.custodianId(),
      notes: this.notes().trim() || null,
    };
    this.busy.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('سُجّل الأصل.', 'success');
      this.saved.emit(id);
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay, this.minValue()));
    } finally {
      this.busy.set(false);
    }
  }
}
