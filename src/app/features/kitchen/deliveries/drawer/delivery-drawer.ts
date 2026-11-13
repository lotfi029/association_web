import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenDeliveriesApiService } from '@data/kitchen/kitchen-deliveries-api.service';
import type { KitchenDeliveryDetail, ReceiveKitchenDeliveryLineInput } from '@data/kitchen/models/kitchen-delivery.model';
import { ProductionOrdersApiService } from '@data/kitchen/production-orders-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';
import { safeHttpResource } from '@util/safe-resource';

/** M6 — the kitchen-delivery drawer (prototype `vKdel`, K6). Read + one action (`receive`) — no
 * create, no confirm/cancel, matching Inventory's own `KitchenReturnReceiptDrawer` shape exactly
 * (same per-line editable received-quantity + mandatory-shortfall-reason pattern as a Transfer's
 * own receive). */
@Component({
  selector: 'app-delivery-drawer',
  imports: [AmsButton, AmsDrawer, AmsStatusFlow],
  templateUrl: './delivery-drawer.html',
  styleUrl: './delivery-drawer.scss',
})
export class DeliveryDrawer {
  private readonly api = inject(KitchenDeliveriesApiService);
  private readonly ordersApi = inject(ProductionOrdersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly deliveryId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = safeHttpResource<KitchenDeliveryDetail>(() => {
    const id = this.deliveryId();
    return id ? `/api/kitchen-deliveries/${id}` : undefined;
  });

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.productId))]),
      'product',
    );
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected batchNumber(raw: string | null): string {
    // `ProductBatch.UntrackedBatchNumber` — the server's own literal sentinel, same as
    // Inventory's Stock/Batches screens (M5).
    return !raw || raw === '(none)' ? 'بدون دفعة' : raw;
  }

  // ─── receive ─────────────────────────────────────────────────────────────────────────────
  protected readonly receivingMode = signal(false);
  protected readonly receivedQuantities = signal<Record<string, number | null>>({});
  protected readonly discrepancyReason = signal('');
  protected readonly receiving = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected startReceive(): void {
    const lines = this.detail.value()?.lines ?? [];
    const initial: Record<string, number> = {};
    for (const line of lines) initial[line.id] = line.issuedQty;
    this.receivedQuantities.set(initial);
    this.discrepancyReason.set('');
    this.actionError.set(null);
    this.receivingMode.set(true);
  }

  /** W1 (M9.5 G5): a cleared input reads as NaN through `valueAsNumber` — kept as null (never sent). */
  protected updateReceivedQuantity(lineId: string, value: number): void {
    this.receivedQuantities.set({ ...this.receivedQuantities(), [lineId]: Number.isNaN(value) ? null : value });
  }

  /** W1 (M9.5 G5): the received-quantity step follows the product's unit. */
  protected receivedStep(productId: string): number {
    return quantityRules(this.referenceStore.products().get(productId)?.allowsFractions).step;
  }

  protected async submitReceive(): Promise<void> {
    const id = this.deliveryId();
    const detail = this.detail.value();
    if (!id || !detail) return;
    const quantities = this.receivedQuantities();
    // W1 (M9.5 G5): every received quantity is 0..sent, whole on a whole unit, never empty.
    for (const line of detail.lines) {
      const received = line.id in quantities ? quantities[line.id] : line.issuedQty;
      const qtyError =
        quantityError(received, this.referenceStore.products().get(line.productId)?.allowsFractions, { allowZero: true, label: 'الكمية المستلمة' }) ??
        ((received ?? 0) > line.issuedQty ? `الكمية المستلمة لـ«${this.productName(line.productId)}» أكبر من المُرسلة.` : null);
      if (qtyError) {
        this.actionError.set(qtyError);
        return;
      }
    }
    const lines: ReceiveKitchenDeliveryLineInput[] = detail.lines.map((line) => ({
      lineId: line.id,
      receivedQty: quantities[line.id] ?? line.issuedQty, // validated above: never null here
    }));
    this.receiving.set(true);
    this.actionError.set(null);
    const readyBefore = await this.readyOrderNumbers(detail.kitchenId);
    try {
      await firstValueFrom(this.api.receive(id, { lines, discrepancyReason: this.discrepancyReason().trim() || null }));
      this.toast.show('تم استلام الشحنة من المخزن.', 'success');
      this.receivingMode.set(false);
      this.detail.reload();
      this.saved.emit();
      void this.announceNewlyReady(detail.kitchenId, readyBefore);
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.receiving.set(false);
    }
  }

  // ─── W3 (KW-W W7): orders that became «جاهز للإنتاج» with this receipt ─────────────────────────────
  /** The kitchen's Ready order numbers (`Kitchen.Production.View` only — never attempted without it). */
  private async readyOrderNumbers(kitchenId: string): Promise<ReadonlySet<string> | null> {
    if (!this.permissions.has(KitchenPermissions.Production.View)) return null;
    try {
      return new Set((await firstValueFrom(this.ordersApi.list(kitchenId, 'Ready'))).map((o) => o.number));
    } catch {
      return null;
    }
  }

  /** Readiness follows the receipt through an integration event: look a few times over ~5 s for orders that are Ready
   * now and weren't before, then say which. */
  private async announceNewlyReady(kitchenId: string, before: ReadonlySet<string> | null): Promise<void> {
    if (!before) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1250));
      const now = await this.readyOrderNumbers(kitchenId);
      const fresh = now ? [...now].filter((n) => !before.has(n)) : [];
      if (fresh.length) {
        this.toast.show(`أصبحت ${fresh.join('، ')} «جاهز للإنتاج».`, 'success');
        return;
      }
    }
  }

  protected onClose(): void {
    this.receivingMode.set(false);
    this.closed.emit();
  }
}
