import { formatDateOnly } from '@core/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { AdjustmentsApiService } from '@data/inventory/adjustments-api.service';
import { BatchesApiService } from '@data/inventory/batches-api.service';
import type { AdjustmentDetail, AdjustmentItemDetail } from '@data/inventory/models/adjustment.model';
import type { BatchListPage } from '@data/inventory/models/batch.model';
import type { ProductSummary } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { adjustmentReasonLabel } from '../list/adjustments-list';
import { quantityError, quantityRules } from '@util/quantity';
import { AmsDate } from '@ui/date/date';

interface LineFormModel {
  productId: string;
  batchId: string;
  countedQuantity: number | null;
}

const EMPTY_LINE_FORM: LineFormModel = { productId: '', batchId: '', countedQuantity: null };

/** M4 — the adjustment drawer (prototype `dAdj`). No tabs — one continuous panel, matching the
 * other N7/N8 document drawers. */
@Component({
  selector: 'app-adjustment-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsField, AmsStatusFlow],
  templateUrl: './adjustment-drawer.html',
  styleUrl: './adjustment-drawer.scss',
})
export class AdjustmentDrawer {
  private readonly api = inject(AdjustmentsApiService);
  private readonly batchesApi = inject(BatchesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;
  protected readonly reasonLabel = adjustmentReasonLabel;

  readonly adjustmentId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<AdjustmentDetail>(() => {
    const id = this.adjustmentId();
    return id ? `/api/inventory/adjustments/${id}` : undefined;
  });

  constructor() {
    effect(() => {
      const d = this.detail.value();
      if (!d) return;
      const ids = [d.createdByEmployeeId, d.confirmedByEmployeeId].filter((id): id is string => id !== null && id !== undefined);
      if (ids.length > 0) this.referenceStore.resolveEmployeeNames(ids);
    });
  }

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  /** Same reasoning as the receipt drawer's own `rawProducts` — `ReferenceStore.products()` has no
   * `isBatchTracked`, needed here for the add-line form's batch requirement. */
  protected readonly rawProducts = httpResource<readonly ProductSummary[]>(() => '/api/inventory/products?includeInactive=true');
  protected isBatchTracked(productId: string): boolean {
    return this.rawProducts.value()?.find((p) => p.id === productId)?.isBatchTracked ?? false;
  }

  protected readonly batches = httpResource<BatchListPage>(() => {
    const warehouseId = this.detail.value()?.warehouseId;
    return warehouseId ? `/api/inventory/batches?warehouseId=${warehouseId}&pageSize=200` : undefined;
  });
  /** W1 (M9.5 G7): the product's batches in this warehouse, from every page of `/api/inventory/batches` (the API has no
   * product filter) — not just the first 200 rows the single read above returned. */
  protected batchOptions(productId: string): readonly FieldOption[] {
    const warehouseId = this.detail.value()?.warehouseId ?? null;
    const all = [...this.referenceStore.batchesOf(warehouseId).values()];
    const source = all.length ? all : (this.batches.value()?.items ?? []);
    return source
      .filter((b) => b.productId === productId && b.batchNumber !== '(none)')
      .map((b) => ({ value: b.batchId, label: b.expiryDate ? `${b.batchNumber} — ينتهي ${formatDateOnly(b.expiryDate)}` : b.batchNumber }));
  }

  // ─── lines ────────────────────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>(EMPTY_LINE_FORM);
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  protected openLineForm(): void {
    this.lineForm.set({ ...EMPTY_LINE_FORM, productId: this.productOptions()[0]?.value ?? '' });
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  /** W1 (M9.5 G5): the counted-quantity step follows the chosen product's unit. */
  protected readonly lineQtyRules = computed(() => {
    const productId = this.lineForm().productId || this.productOptions()[0]?.value;
    return quantityRules(productId ? this.referenceStore.products().get(productId)?.allowsFractions : undefined);
  });

  protected async submitLine(): Promise<void> {
    const adjustmentId = this.adjustmentId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!adjustmentId || !productId || f.countedQuantity === null) {
      this.lineError.set('الصنف والكمية المعدودة حقلان مطلوبان.');
      return;
    }
    // W1 (M9.5 G5): a count of 0 is valid; a fraction only on a fractional unit.
    const qtyError = quantityError(f.countedQuantity, this.referenceStore.products().get(productId)?.allowsFractions, {
      allowZero: true,
      label: 'الكمية المعدودة',
    });
    if (qtyError) {
      this.lineError.set(qtyError);
      return;
    }
    if (this.isBatchTracked(productId) && !f.batchId) {
      this.lineError.set('الدفعة مطلوبة لهذا الصنف لأنه يُتابع بالدفعات.');
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(
        this.api.addItem(adjustmentId, { productId, batchId: this.isBatchTracked(productId) ? f.batchId : null, countedQuantity: f.countedQuantity }),
      );
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(item: AdjustmentItemDetail): Promise<void> {
    this.removingLineId.set(item.id);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.removeItem(item.id));
      this.toast.show('تم حذف السطر.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingLineId.set(null);
    }
  }

  // ─── confirm ─────────────────────────────────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected async confirmAdjustment(): Promise<void> {
    const id = this.adjustmentId();
    if (!id) return;
    this.confirming.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد التسوية.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.confirming.set(false);
    }
  }

  /** API RV3 (INV-F6): a Draft is discarded by status (Cancelled); no stock moved, nothing to reverse. */
  protected readonly discarding = signal(false);

  protected async discardAdjustment(): Promise<void> {
    const id = this.adjustmentId();
    if (!id) return;
    this.discarding.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء مسودة التسوية.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.discarding.set(false);
    }
  }

  protected onClose(): void {
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
