import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { KitchenReturnReceiptsApiService } from '@data/inventory/kitchen-return-receipts-api.service';
import type { KitchenReturnReceiptDetail, ReceiveKitchenReturnReceiptItemInput } from '@data/inventory/models/kitchen-return-receipt.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';

/** M5 — the kitchen-return-receipt drawer (prototype `dKret`, K6b). Read + one action (`receive`) —
 * no create, no confirm/cancel, matching the endpoint surface exactly. */
@Component({
  selector: 'app-kitchen-return-receipt-drawer',
  imports: [AmsButton, AmsDrawer, AmsStatusFlow],
  templateUrl: './kitchen-return-receipt-drawer.html',
  styleUrl: './kitchen-return-receipt-drawer.scss',
})
export class KitchenReturnReceiptDrawer {
  private readonly api = inject(KitchenReturnReceiptsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly receiptId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<KitchenReturnReceiptDetail>(() => {
    const id = this.receiptId();
    return id ? `/api/inventory/kitchen-return-receipts/${id}` : undefined;
  });

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  // ─── receive ─────────────────────────────────────────────────────────────────────────────
  protected readonly receivingMode = signal(false);
  protected readonly receivedQuantities = signal<Record<string, number | null>>({});
  protected readonly discrepancyReason = signal('');
  protected readonly receiving = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected startReceive(): void {
    const items = this.detail.value()?.items ?? [];
    const initial: Record<string, number> = {};
    for (const item of items) initial[item.id] = item.returnedQty;
    this.receivedQuantities.set(initial);
    this.discrepancyReason.set('');
    this.actionError.set(null);
    this.receivingMode.set(true);
  }

  /** W1 (M9.5 G5): a cleared input reads as NaN through `valueAsNumber` — kept as null (never sent). */
  protected updateReceivedQuantity(itemId: string, value: number): void {
    this.receivedQuantities.set({ ...this.receivedQuantities(), [itemId]: Number.isNaN(value) ? null : value });
  }

  /** W1 (M9.5 G5): the received-quantity step follows the product's unit. */
  protected receivedStep(productId: string): number {
    return quantityRules(this.referenceStore.products().get(productId)?.allowsFractions).step;
  }

  protected async submitReceive(): Promise<void> {
    const id = this.receiptId();
    const detail = this.detail.value();
    if (!id || !detail) return;
    const quantities = this.receivedQuantities();
    // W1 (M9.5 G5): every received quantity is 0..sent, whole on a whole unit, never empty.
    for (const item of detail.items) {
      const received = item.id in quantities ? quantities[item.id] : item.returnedQty;
      const qtyError =
        quantityError(received, this.referenceStore.products().get(item.productId)?.allowsFractions, { allowZero: true, label: 'الكمية المستلمة' }) ??
        ((received ?? 0) > item.returnedQty ? `الكمية المستلمة لـ«${this.productName(item.productId)}» أكبر من المُرسلة.` : null);
      if (qtyError) {
        this.actionError.set(qtyError);
        return;
      }
    }
    const items: ReceiveKitchenReturnReceiptItemInput[] = detail.items.map((item) => ({
      itemId: item.id,
      receivedQty: quantities[item.id] ?? item.returnedQty, // validated above: never null here
    }));
    this.receiving.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.receive(id, { items, discrepancyReason: this.discrepancyReason().trim() || null }));
      this.toast.show('تم استلام مرتجع المطبخ.', 'success');
      this.receivingMode.set(false);
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.receiving.set(false);
    }
  }

  protected onClose(): void {
    this.receivingMode.set(false);
    this.closed.emit();
  }
}
