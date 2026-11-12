import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { AssetsApiService } from '@data/finance/assets-api.service';
import type { AssetDetail, AssetDisposalResult, AssetHistoryItem } from '@data/finance/models/asset.model';
import type { FinanceEmployeeLookupItem } from '@data/finance/models/finance-lookup.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { FinanceEmployeePicker } from '../shared/finance-employee-picker';
import { safeValue } from '../shared/finance-errors';
import { assetErrorMessage } from './asset-errors';
import { R2_BASELINE } from '@data/finance/r2-baseline';
import { safeHttpResource } from '@util/safe-resource';

type Panel = 'custody' | 'dispose' | 'remove' | null;

/** The audit columns an asset's history names, in Arabic; any other column is left out (never a Latin name on screen). */
const COLUMN_LABELS: Readonly<Record<string, string>> = {
  NameAr: 'الاسم',
  CategoryId: 'الفئة',
  FundId: 'الصندوق',
  AcquiredOn: 'تاريخ الاقتناء',
  Cost: 'التكلفة',
  OpeningDepreciation: 'الإهلاك السابق',
  LifeYears: 'العمر',
  Location: 'المكان',
  CustodianEmployeeId: 'العهدة',
  Notes: 'الملاحظات',
  Status: 'الحالة',
  DisposedOn: 'تاريخ الاستبعاد',
  DisposalType: 'نوع الاستبعاد',
  SaleTransactionId: 'مستند البيع',
  DisposalReason: 'سبب الاستبعاد',
  IsActive: 'الحذف',
};
const ACTION_LABELS: Readonly<Record<string, string>> = { Create: 'تسجيل الأصل', Update: 'تعديل', Delete: 'حذف' };

/**
 * R2W7 (G7-B «درج تفاصيل»): one asset — figures, depreciation months, history (`/assets/{id}/history`, the audit trail in
 * Arabic). Actions: «نقل عهدة» (`PUT /assets/{id}` with the custodian and the location; Assets.Manage AND the employee
 * lookup's gate: `Assets.Manage` since R2-FIX-2 (A-6), before that `Funds.AssignAccess` | `Accounts.Manage` — C12); «استبعاد»
 * (Assets.Dispose: date, type, the sale income for «بيع» from `GET /transactions?type=Income&status=Approved&fundId=` —
 * Transactions.View — and a reason → book value, sale, gain / loss); «استعادة» (Assets.Dispose); «حذف» (Assets.Manage,
 * a confirm first; refused with `Asset.HasDepreciation` once a month ran).
 */
@Component({
  selector: 'app-asset-drawer',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsPill, FinanceEmployeePicker],
  templateUrl: './asset-drawer.html',
  styleUrls: ['../shared/finance.scss', './assets.scss'],
})
export class AssetDrawer {
  private readonly api = inject(AssetsApiService);
  private readonly transactions = inject(TransactionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly enumLabel = enumLabel;

  readonly assetId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly tabs: readonly DrawerTab[] = [
    { id: 'info', label: 'التفاصيل' },
    { id: 'dep', label: 'نقص القيمة' },
    { id: 'history', label: 'السجل' },
  ];
  protected readonly activeTab = signal('info');

  protected readonly detail = safeHttpResource<AssetDetail>(() => {
    const id = this.assetId();
    return id ? `/api/finance/assets/${id}` : undefined;
  });
  protected readonly history = safeHttpResource<readonly AssetHistoryItem[]>(() => {
    const id = this.assetId();
    return id && this.activeTab() === 'history' ? `/api/finance/assets/${id}/history` : undefined;
  });
  protected readonly d = computed(() => safeValue(this.detail) ?? null);
  protected readonly loadError = computed(() => {
    const e = this.detail.error();
    return e ? assetErrorMessage(e, this.errorDisplay) : null;
  });
  protected readonly historyRows = computed(() =>
    (safeValue(this.history) ?? []).map((h) => ({
      at: formatInstantCairo(h.atUtc),
      action: ACTION_LABELS[h.action] ?? 'تغيير',
      who: h.employeeNameAr ?? 'النظام',
      columns: changedColumns(h.changedColumns),
    })),
  );
  protected readonly lastRows = computed(() => [...(this.d()?.depreciation ?? [])].reverse().slice(0, 24));

  protected readonly canManage = computed(() =>
    this.permissions.has(FinancePermissions.Assets.Manage),
  );
  protected readonly canDispose = computed(() =>
    this.permissions.has(FinancePermissions.Assets.Dispose),
  );
  /** R2W-FU5 (A-6): «نقل عهدة» needs the employee lookup — since R2-FIX-2 F-1 it admits `Assets.Manage` (the Accountant);
   * before that only `Funds.AssignAccess` | `Accounts.Manage` (C12). */
  protected readonly canCustody = computed(
    () =>
      this.canManage() &&
      (R2_BASELINE.a6EmployeeLookupForAccountant ||
        this.permissions.hasAny([
          FinancePermissions.Funds.AssignAccess,
          FinancePermissions.Accounts.Manage,
        ])),
  );

  protected readonly panel = signal<Panel>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly disposal = signal<AssetDisposalResult | null>(null);

  // custody
  protected readonly custodianId = signal<string | null>(null);
  protected readonly custodianLabel = signal<string | null>(null);
  protected readonly location = signal('');
  // dispose
  protected readonly disposeDate = signal(todayCairo());
  protected readonly disposeType = signal('Scrapped');
  protected readonly disposeReason = signal('');
  protected readonly saleId = signal<string | null>(null);
  protected readonly saleLabel = signal<string | null>(null);
  protected readonly saleOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly saleLoading = signal(false);
  protected readonly disposalOptions: readonly FieldOption[] = enumOptions('disposalType');
  private saleSeq = 0;

  constructor() {
    effect(() => {
      this.assetId();
      untracked(() => {
        this.panel.set(null);
        this.error.set(null);
        this.disposal.set(null);
        this.activeTab.set('info');
      });
    });
  }

  protected title = computed(() => {
    const d = this.d();
    return d ? `${d.asset.nameAr} — ${d.asset.number}` : 'أصل';
  });

  protected openPanel(p: Panel): void {
    const d = this.d();
    this.error.set(null);
    this.disposal.set(null);
    if (p === 'custody' && d) {
      this.custodianId.set(d.asset.custodianEmployeeId);
      this.custodianLabel.set(d.asset.custodianNameAr);
      this.location.set(d.asset.location ?? '');
    }
    if (p === 'dispose') {
      this.disposeDate.set(todayCairo());
      this.disposeType.set('Scrapped');
      this.disposeReason.set('');
      this.saleId.set(null);
      this.saleLabel.set(null);
    }
    this.panel.set(this.panel() === p ? null : p);
  }

  protected setCustodian(row: FinanceEmployeeLookupItem | null): void {
    this.custodianId.set(row?.id ?? null);
    this.custodianLabel.set(row ? `${row.fullNameAr} — ${row.employeeNumber}` : null);
  }

  protected async saveCustody(): Promise<void> {
    const d = this.d();
    if (!d) return;
    const a = d.asset;
    await this.run(
      () =>
        firstValueFrom(
          this.api.update(a.id, {
            nameAr: a.nameAr,
            categoryId: a.categoryId,
            fundId: a.fundId,
            acquiredOn: a.acquiredOn,
            cost: a.cost,
            openingDepreciation: a.openingDepreciation,
            lifeYears: a.lifeYears,
            location: this.location().trim() || null,
            custodianEmployeeId: this.custodianId(),
            notes: a.notes,
          }),
        ),
      'نُقلت العهدة.',
    );
  }

  protected async searchSales(text: string): Promise<void> {
    const d = this.d();
    if (!d || !this.permissions.has(FinancePermissions.Transactions.View)) return;
    const mine = ++this.saleSeq;
    this.saleLoading.set(true);
    try {
      const page = await firstValueFrom(this.transactions.list({ type: 'Income', status: 'Approved', fundId: d.asset.fundId, search: text.trim() || null, size: 20 }));
      if (mine !== this.saleSeq) return;
      this.saleOptions.set(page.items.filter((t) => !t.reversedByTransactionId).map((t) => ({ id: t.id, label: `${t.number} — ${money(t.amount)}` })));
    } catch {
      if (mine === this.saleSeq) this.saleOptions.set([]);
    } finally {
      if (mine === this.saleSeq) this.saleLoading.set(false);
    }
  }
  protected setSale(id: string | null): void {
    this.saleId.set(id);
    this.saleLabel.set(id ? (this.saleOptions().find((o) => o.id === id)?.label ?? null) : null);
  }

  protected async dispose(): Promise<void> {
    const d = this.d();
    if (!d) return;
    if (!this.disposeReason().trim()) {
      this.error.set('اكتب سبب الاستبعاد.');
      return;
    }
    if (this.disposeType() === 'Sold' && !this.saleId()) {
      this.error.set('اختر إيراد البيع المعتمد.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(
        this.api.dispose(d.asset.id, {
          date: this.disposeDate(),
          type: this.disposeType(),
          saleTransactionId: this.disposeType() === 'Sold' ? this.saleId() : null,
          reason: this.disposeReason().trim(),
        }),
      );
      this.disposal.set(result);
      this.toast.show('استُبعد الأصل.', 'success');
      this.detail.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected restore(): Promise<void> {
    const d = this.d();
    return d ? this.run(() => firstValueFrom(this.api.restore(d.asset.id)), 'استُعيد الأصل.') : Promise.resolve();
  }

  /** BR-007: the API keeps the row (a soft delete); refused with `Asset.HasDepreciation` once a month ran. */
  protected remove(): Promise<void> {
    const d = this.d();
    return d ? this.run(() => firstValueFrom(this.api.remove(d.asset.id)), 'حُذف الأصل.') : Promise.resolve();
  }

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.toast.show(done, 'success');
      this.panel.set(null);
      this.detail.reload();
      this.history.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}

function changedColumns(json: string | null): string {
  if (!json) return '';
  try {
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list)) return '';
    return list
      .map((c) => (typeof c === 'string' ? COLUMN_LABELS[c] : undefined))
      .filter((c): c is string => !!c)
      .join('، ');
  } catch {
    return '';
  }
}
