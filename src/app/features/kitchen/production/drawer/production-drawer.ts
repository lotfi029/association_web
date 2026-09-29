import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { formatDateOnly } from '@core/date/date';
import { money, number } from '@core/format/format';
import { ProductionOrdersApiService } from '@data/kitchen/production-orders-api.service';
import type { ProductionOrderDetail, ProductionOrderLineDetail } from '@data/kitchen/models/production-order.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';

/** M7 — the production-order drawer (K7). Planned vs actual quantity per line (editable while
 * Draft), a cost panel once Produced (`totalCost`/`valuedQty`/`unvaluedQty` — a line whose batch
 * carried no `unitValue` contributes to `unvaluedQty`, not to the cost total), and a link to the
 * resulting `MealBatch` once one exists. */
@Component({
  selector: 'app-production-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsStatusFlow],
  templateUrl: './production-drawer.html',
  styleUrl: './production-drawer.scss',
})
export class ProductionDrawer {
  private readonly api = inject(ProductionOrdersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly money = money;
  protected readonly number = number;

  readonly orderId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<ProductionOrderDetail>(() => {
    const id = this.orderId();
    return id ? `/api/production-orders/${id}` : undefined;
  });

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.productId))]),
      'product',
    );
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? productId;
  }

  // ─── line quantities (Draft only) ────────────────────────────────────────────────────────
  protected readonly editingLineId = signal<string | null>(null);
  protected readonly editingQty = signal<number | null>(null);
  protected readonly savingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);

  protected startEditLine(line: ProductionOrderLineDetail): void {
    this.editingLineId.set(line.id);
    this.editingQty.set(line.actualQty);
    this.lineError.set(null);
  }

  /** W1 (M9.5 G5): the step of the line being edited. */
  protected lineStep(productId: string): number {
    return quantityRules(this.referenceStore.products().get(productId)?.allowsFractions).step;
  }

  protected async saveLineQty(): Promise<void> {
    const lineId = this.editingLineId();
    const qty = this.editingQty();
    const line = this.detail.value()?.lines.find((l) => l.id === lineId);
    // W1 (M9.5 G5): the actual quantity follows the product's unit.
    const qtyError = !lineId
      ? 'الكمية الفعلية مطلوبة.'
      : quantityError(qty, line ? this.referenceStore.products().get(line.productId)?.allowsFractions : undefined, { label: 'الكمية الفعلية' });
    if (!lineId || qtyError || qty === null) {
      this.lineError.set(qtyError ?? 'الكمية الفعلية مطلوبة.');
      return;
    }
    this.savingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.updateLineQuantity(lineId, qty));
      this.toast.show('تم تحديث الكمية.', 'success');
      this.editingLineId.set(null);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingLine.set(false);
    }
  }

  // ─── produce / cancel (both Draft-only) ──────────────────────────────────────────────────
  protected readonly producing = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected async produce(): Promise<void> {
    const id = this.orderId();
    if (!id) return;
    this.producing.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.produce(id));
      this.toast.show('تم الإنتاج.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.producing.set(false);
    }
  }

  protected async cancelOrder(): Promise<void> {
    const id = this.orderId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء أمر الإنتاج.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected openMealBatch(mealBatchId: string): void {
    void this.router.navigate(['/kitchen/meal-batches'], { queryParams: { open: mealBatchId } });
  }

  protected onClose(): void {
    this.editingLineId.set(null);
    this.closed.emit();
  }
}
