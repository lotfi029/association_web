import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { MaterialReturnsApiService } from '@data/kitchen/material-returns-api.service';
import type { MaterialReturnDetail, MaterialReturnLineDetail } from '@data/kitchen/models/material-return.model';
import type { KitchenStockItem } from '@data/kitchen/models/kitchen-stock.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';
import { safeHttpResource } from '@util/safe-resource';

interface LineFormModel {
  stockRowKey: string;
  quantity: number | null;
}

/** M6 — the material-return drawer (prototype `vKret`, K6b). Same "pick from this kitchen's own
 * current stock" line shape as `WriteOffDrawer`. Confirming publishes the event Inventory's own
 * `MaterialsReturnedFromKitchenHandler` reacts to, creating the `KitchenReturnReceipt` M5's own
 * `inventory/kitchen-returns` screen reads — closing that module's own "not live-exercised" gap. */
@Component({
  selector: 'app-material-return-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsStatusFlow],
  templateUrl: './return-drawer.html',
  styleUrl: './return-drawer.scss',
})
export class MaterialReturnDrawer {
  private readonly api = inject(MaterialReturnsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly returnId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = safeHttpResource<MaterialReturnDetail>(() => {
    const id = this.returnId();
    return id ? `/api/material-returns/${id}` : undefined;
  });

  protected readonly kitchenStock = safeHttpResource<readonly KitchenStockItem[]>(() => {
    const kitchenId = this.detail.value()?.kitchenId;
    return kitchenId ? `/api/kitchen/stock?kitchenId=${kitchenId}` : undefined;
  });

  /** M9 F1/R1 (caught live, not by inspection): the add-line stock picker's own `batchLabel()`
   * reads product names off `kitchenStock`, not `detail.lines` — a Cook/KitchenManager (no
   * `Inventory.Products.View`) saw a raw GUID in the picker's own option list the first time this
   * was live-tested, because the M9.1 `useResolvedNames` call here only ever covered names already
   * on the document (existing return lines), not the separate "what can I add" source. */
  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.productId))]),
      'product',
    );
    useResolvedNames(
      computed(() => [...new Set((this.kitchenStock.value() ?? []).map((r) => r.productId))]),
      'product',
    );
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected batchLabel(row: KitchenStockItem): string {
    const batch = !row.batchNumber || row.batchNumber === '(none)' ? 'بدون دفعة' : row.batchNumber;
    return `${this.productName(row.productId)} — ${batch} (متاح ${row.quantity})`;
  }

  private stockRowKey(row: KitchenStockItem): string {
    return `${row.productId}:${row.sourceBatchId}:${row.warehouseId}`;
  }

  protected readonly stockRowOptions = computed<readonly FieldOption[]>(() =>
    (this.kitchenStock.value() ?? []).filter((r) => r.quantity > 0).map((r) => ({ value: this.stockRowKey(r), label: this.batchLabel(r) })),
  );

  private findStockRow(key: string): KitchenStockItem | undefined {
    return (this.kitchenStock.value() ?? []).find((r) => this.stockRowKey(r) === key);
  }

  // ─── lines (Draft only) ──────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ stockRowKey: '', quantity: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  protected openLineForm(): void {
    this.lineForm.set({ stockRowKey: this.stockRowOptions()[0]?.value ?? '', quantity: null });
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  /** W1 (M9.5 G5): the quantity field's step follows the chosen product's unit. */
  protected readonly lineQtyRules = computed(() => {
    const productId = this.findStockRow(this.lineForm().stockRowKey || this.stockRowOptions()[0]?.value || '')?.productId;
    return quantityRules(productId ? this.referenceStore.products().get(productId)?.allowsFractions : undefined);
  });

  protected async submitLine(): Promise<void> {
    const returnId = this.returnId();
    const f = this.lineForm();
    const key = f.stockRowKey || this.stockRowOptions()[0]?.value;
    const row = key ? this.findStockRow(key) : undefined;
    if (!returnId || !row || !f.quantity) {
      this.lineError.set('اختر صنفًا من رصيد المطبخ وأدخل الكمية.');
      return;
    }
    // W1 (M9.5 G5): the unit's AllowsFractions decides whether a fraction is accepted.
    const qtyError = quantityError(f.quantity, this.referenceStore.products().get(row.productId)?.allowsFractions);
    if (qtyError) {
      this.lineError.set(qtyError);
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(
        this.api.addLine(returnId, { productId: row.productId, sourceBatchId: row.sourceBatchId, warehouseId: row.warehouseId, quantity: f.quantity }),
      );
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
      this.kitchenStock.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(line: MaterialReturnLineDetail): Promise<void> {
    this.removingLineId.set(line.id);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.removeLine(line.id));
      this.toast.show('تم حذف السطر.', 'success');
      this.detail.reload();
      this.kitchenStock.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingLineId.set(null);
    }
  }

  // ─── confirm / cancel (both Draft-only) ──────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected async confirmReturn(): Promise<void> {
    const id = this.returnId();
    if (!id) return;
    this.confirming.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد المرتجع.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.confirming.set(false);
    }
  }

  protected async cancelReturn(): Promise<void> {
    const id = this.returnId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء المرتجع.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected onClose(): void {
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
