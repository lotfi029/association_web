import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import type { UpdateWarehouseRequest, WarehouseCategorySummary, WarehouseSummary, WarehouseType } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';

const INFO_TAB: DrawerTab = { id: 'info', label: 'البيانات' };

const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  Main: 'رئيسي',
  Branch: 'فرع',
  ColdStorage: 'تبريد',
  Other: 'أخرى',
};

const WAREHOUSE_TYPE_OPTIONS: readonly FieldOption[] = (Object.keys(WAREHOUSE_TYPE_LABELS) as WarehouseType[]).map((value) => ({
  value,
  label: WAREHOUSE_TYPE_LABELS[value],
}));

interface InfoFormModel {
  code: string;
  nameAr: string;
  /** Never shown (Arabic-only, KS-W1 W1) — resent unchanged so an edit keeps the stored value (D8). */
  warehouseType: WarehouseType;
  /** W4 (KS-W1 W2): '' = a main warehouse. Locked server-side once the store holds stock or an open document. */
  categoryId: string;
  /** KPW-9: '' = keep the current fund. */
  fundId: string;
  address: string;
  notes: string;
}

/** M1 — the warehouse drawer (prototype `vWhs`'s row detail). KL: no keepers tab any more. */
@Component({
  selector: 'app-warehouse-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill],
  templateUrl: './warehouse-drawer.html',
  styleUrl: './warehouse-drawer.scss',
})
export class WarehouseDrawer {
  private readonly api = inject(WarehousesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it (its list's guard, R2). */
  protected readonly pageLink = computed(() => {
    const id = this.warehouseId();
    return id && (['Inventory.Warehouses.View'] as const).some((p) => this.permissions.has(p)) ? `/inventory/warehouses/${id}` : null;
  });
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly warehouseTypeOptions = WAREHOUSE_TYPE_OPTIONS;

  protected warehouseTypeLabel(type: string): string {
    return WAREHOUSE_TYPE_LABELS[type as WarehouseType] ?? type;
  }

  readonly warehouseId = input.required<string | null>();
  /** The row itself, from the list page's own already-loaded data — see `ProductDrawer`'s own
   * doc comment on its equivalent `product` input for why this isn't a separate fetch. */
  readonly warehouse = input.required<WarehouseSummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  /** KL (2026-12-05): warehouse keepers are gone - every holder of an inventory permission manages every warehouse. */
  protected readonly tabs = computed<readonly DrawerTab[]>(() => [INFO_TAB]);
  protected readonly activeTabId = signal('info');

  protected readonly detail = computed(() => this.warehouse());

  /** PNK (D12): the warehouse categories - the active ones, plus the current one if it's inactive. */
  private readonly categories = safeHttpResource<readonly WarehouseCategorySummary[]>(() =>
    this.editingInfo() ? '/api/inventory/warehouse-categories?includeInactive=true' : undefined,
  );
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const current = this.detail()?.categoryId;
    return (this.categories.value() ?? [])
      .filter((c) => c.isActive || c.id === current)
      .map((c) => ({ value: c.id, label: c.nameAr }));
  });

  /** KPW-9: the funds a warehouse can be paid from - read only by a `Finance.Funds.View` holder while editing; anyone
   * else sees the current fund's name and keeps it. */
  protected readonly canPickFund = computed(() => this.permissions.has(FinancePermissions.Funds.View));
  private readonly funds = safeHttpResource<readonly { id: string; nameAr: string; isActive: boolean }[]>(() =>
    this.editingInfo() && this.canPickFund() ? '/api/finance/funds?includeInactive=true' : undefined,
  );
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => {
    const current = this.detail()?.fundId;
    return (this.funds.value() ?? [])
      .filter((f) => f.isActive || f.id === current)
      .map((f) => ({ value: f.id, label: f.nameAr }));
  });

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({ code: '', nameAr: '', warehouseType: 'Main', categoryId: '', fundId: '', address: '', notes: '' });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  protected startEditInfo(): void {
    const d = this.detail();
    if (!d) return;
    this.infoForm.set({
      code: d.code,
      nameAr: d.nameAr,
      warehouseType: d.warehouseType as WarehouseType,
      categoryId: d.categoryId ?? '',
      fundId: d.fundId ?? '',
      address: d.address ?? '',
      notes: d.notes ?? '',
    });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.warehouseId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.nameAr.trim()) {
      this.infoError.set('الاسم مطلوب.');
      return;
    }
    const request: UpdateWarehouseRequest = {
      nameAr: f.nameAr.trim(),
      warehouseType: f.warehouseType,
      categoryId: f.categoryId,
      fundId: f.fundId || null,
      address: f.address.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const id = this.warehouseId();
    const d = this.detail();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إلغاء تفعيل المخزن.' : 'تم تفعيل المخزن.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── INV2-S8 (D2): incoming transfers — received in two steps or on submit ─────────────────────
  /** The warehouse read's `requireReceiving`, or the value just saved here (until the list reloads). */
  private readonly receivingChoice = signal<{ readonly id: string; readonly value: boolean } | null>(null);
  protected readonly requireReceivingSet = computed(() => {
    const choice = this.receivingChoice();
    if (choice && choice.id === this.warehouseId()) return choice.value;
    return this.detail()?.requireReceiving ?? null;
  });
  protected readonly savingReceiving = signal(false);

  protected async setRequireReceiving(value: boolean): Promise<void> {
    const id = this.warehouseId();
    if (!id) return;
    this.savingReceiving.set(true);
    try {
      await firstValueFrom(this.api.setRequireReceiving(id, value));
      this.receivingChoice.set({ id, value });
      this.toast.show(value ? 'التحويلات الواردة إلى هذا المخزن تنتظر تأكيد الاستلام.' : 'التحويلات الواردة تُضاف إلى هذا المخزن عند الترحيل مباشرة.', 'success');
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.savingReceiving.set(false);
    }
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.closed.emit();
  }
}
