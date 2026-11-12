import { UnitCreateDialog } from '@features/inventory/units/unit-create-dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { ProductsApiService } from '@data/inventory/products-api.service';
import type { MinimumStockLevelItem, ProductSummary, UpdateProductRequest } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { quantityError, quantityRules, wholeNumberError } from '@util/quantity';
import { safeHttpResource } from '@util/safe-resource';

const TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'البيانات' },
  { id: 'stock', label: 'الحد الأدنى' },
];

interface InfoFormModel {
  nameAr: string;
  categoryId: string;
  unitOfMeasureId: string;
  shelfLifeDays: number | null;
  description: string;
}

/** One row per active warehouse, merging in whatever minimum-stock row already exists for it
 * (a warehouse with no row yet just shows/edits `0`, per the endpoint's own upsert contract). */
interface StockLevelRow {
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly minimumQuantity: number;
}

/** M1 — the product drawer (prototype `vProducts`'s row detail, plus the minimum-stock-per-
 * warehouse screen the plan's own exit proof calls out explicitly). */
@Component({
  selector: 'app-product-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, UnitCreateDialog],
  templateUrl: './product-drawer.html',
  styleUrl: './product-drawer.scss',
})
export class ProductDrawer {
  private readonly api = inject(ProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);

  readonly productId = input.required<string | null>();
  /** The row itself, from the list page's own already-loaded data — not re-fetched here. A
   * separate `httpResource` per open drawer used to go stale the instant a sibling action (create,
   * save) reloaded only the *list's* resource: this component's own copy never learned about it,
   * so a just-created product's drawer opened to a blank body until some unrelated reload of this
   * exact resource happened to also run. Single source of truth avoids that class of bug outright. */
  readonly product = input.required<ProductSummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly tabs = TABS;
  protected readonly activeTabId = signal('info');

  protected readonly detail = computed(() => this.product());

  /** CAT: path labels; the product's own category stays selectable when it was deactivated since. */
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const options = this.referenceStore.categoryOptions();
    const own = this.detail()?.categoryId;
    return own && !options.some((o) => o.value === own) ? [...options, { value: own, label: this.referenceStore.categoryPath(own) }] : options;
  });
  /** CAT: «+ وحدة جديدة» — the unit is chosen on the product, so it can be added from here (`Inventory.Units.Create`). */
  protected readonly unitDialogOpen = signal(false);
  protected readonly canCreateUnit = computed(() => this.permissions.has(InventoryPermissions.Units.Create));
  protected readonly unitOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })),
  );

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({
    nameAr: '',
    categoryId: '',
    unitOfMeasureId: '',
    shelfLifeDays: null,
    description: '',
  });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  // ─── LR: «قابل للإعارة» (D7, D-L10) ───
  private readonly lending = inject(LendingApiService);
  protected readonly loanDays = signal<number | null>(null);
  protected readonly lendableBusy = signal(false);
  protected readonly lendableError = signal<string | null>(null);
  /** The 409 `Product.LendableUnitsMismatch` - the stock has units with no number yet; offer to register them. */
  protected readonly lendableGap = signal(false);

  protected async setLendable(isLendable: boolean, registerExisting = false): Promise<void> {
    const id = this.productId();
    if (!id) return;
    this.lendableBusy.set(true);
    this.lendableError.set(null);
    try {
      const res = await firstValueFrom(this.lending.setProductLendable(id, isLendable, this.loanDays(), registerExisting));
      this.lendableGap.set(false);
      this.toast.show(
        isLendable ? (res.registeredUnits ? `صار الصنف قابلًا للإعارة وسُجّلت ${res.registeredUnits} وحدة` : 'صار الصنف قابلًا للإعارة') : 'أُوقفت الإعارة لهذا الصنف',
        'success',
      );
      this.saved.emit();
    } catch (error: unknown) {
      const e = error as HttpErrorResponse;
      this.lendableGap.set(isLendable && (e.error as { title?: string } | null)?.title === 'Product.LendableUnitsMismatch');
      this.lendableError.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.lendableBusy.set(false);
    }
  }

  protected startEditInfo(): void {
    const d = this.detail();
    if (!d) return;
    this.infoForm.set({
      nameAr: d.nameAr,
      categoryId: d.categoryId,
      unitOfMeasureId: d.unitOfMeasureId ?? '',
      shelfLifeDays: d.shelfLifeDays,
      description: d.description ?? '',
    });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.productId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.nameAr.trim() || !f.categoryId) {
      this.infoError.set('الاسم بالعربية والتصنيف حقلان مطلوبان.');
      return;
    }
    const shelfError = f.shelfLifeDays === null ? null : wholeNumberError(f.shelfLifeDays, { label: 'مدة الصلاحية' }); // W1 (M9.5 G5)
    if (shelfError) {
      this.infoError.set(shelfError);
      return;
    }
    const request: UpdateProductRequest = {
      nameAr: f.nameAr.trim(),
      categoryId: f.categoryId,
      unitOfMeasureId: f.unitOfMeasureId || null,
      shelfLifeDays: f.shelfLifeDays,
      description: f.description.trim() || null,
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
    const id = this.productId();
    const d = this.detail();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إلغاء تفعيل الصنف.' : 'تم تفعيل الصنف.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── minimum stock tab ────────────────────────────────────────────────────────────────────
  protected readonly minimumLevels = safeHttpResource<readonly MinimumStockLevelItem[]>(() => {
    const id = this.productId();
    return id && this.activeTabId() === 'stock' ? `/api/inventory/products/${id}/minimum-stock-levels` : undefined;
  });

  protected readonly stockRows = computed<readonly StockLevelRow[]>(() => {
    const levels = this.minimumLevels.value() ?? [];
    const byWarehouse = new Map(levels.map((l) => [l.warehouseId, l.minimumQuantity]));
    return [...this.referenceStore.activeWarehouses().values()].map((w) => ({
      warehouseId: w.id,
      warehouseName: w.nameAr,
      minimumQuantity: byWarehouse.get(w.id) ?? 0,
    }));
  });

  protected readonly editedQuantities = signal<ReadonlyMap<string, number | null>>(new Map());

  /** W1 (M9.5 G5): the minimum-stock step follows this product's own unit. */
  protected readonly minimumStep = computed(() => {
    const unitId = this.detail()?.unitOfMeasureId;
    return quantityRules(unitId ? this.referenceStore.units().get(unitId)?.allowsFractions : undefined).step;
  });
  protected readonly savingWarehouseId = signal<string | null>(null);
  protected readonly stockError = signal<string | null>(null);

  protected quantityFor(row: StockLevelRow): number | null {
    const edited = this.editedQuantities();
    return edited.has(row.warehouseId) ? (edited.get(row.warehouseId) ?? null) : row.minimumQuantity;
  }

  protected setQuantity(warehouseId: string, value: number): void {
    const next = new Map(this.editedQuantities());
    next.set(warehouseId, Number.isNaN(value) ? null : value); // W1 (G5): a cleared input is null, never NaN
    this.editedQuantities.set(next);
  }

  protected async saveMinimum(row: StockLevelRow): Promise<void> {
    const id = this.productId();
    if (!id) return;
    const quantity = this.quantityFor(row);
    const unitId = this.detail()?.unitOfMeasureId;
    const qtyError = quantityError(quantity, unitId ? this.referenceStore.units().get(unitId)?.allowsFractions : undefined, {
      allowZero: true,
      label: 'الحد الأدنى',
    });
    if (qtyError || quantity === null) {
      this.stockError.set(qtyError ?? 'الحد الأدنى مطلوب.');
      return;
    }
    this.savingWarehouseId.set(row.warehouseId);
    this.stockError.set(null);
    try {
      await firstValueFrom(this.api.setMinimumStockLevel(id, row.warehouseId, quantity));
      this.toast.show('تم حفظ الحد الأدنى.', 'success');
      this.minimumLevels.reload();
    } catch (error: unknown) {
      this.stockError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingWarehouseId.set(null);
    }
  }

  constructor() {
    // Reset per-row edit state whenever a different product opens, so a stale edited quantity
    // from the previous product's drawer session never leaks into this one.
    effect(() => {
      this.productId();
      this.editedQuantities.set(new Map());
    });
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.closed.emit();
  }
}
