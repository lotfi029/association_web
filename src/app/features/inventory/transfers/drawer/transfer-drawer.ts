import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { TransfersApiService } from '@data/inventory/transfers-api.service';
import type { ReceiveTransferItem, TransferDetail, TransferItemDetail } from '@data/inventory/models/transfer.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { quantityError, quantityRules } from '@util/quantity';
import { AmsDate } from '@ui/date/date';

interface LineFormModel {
  productId: string;
  quantity: number | null;
}

/** M4 — the transfer drawer (prototype `dTrf`). No tabs — one continuous panel, matching the
 * Receipts/Distributions drawers' own single-pane shape. */
@Component({
  selector: 'app-transfer-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsField, AmsStatusFlow],
  templateUrl: './transfer-drawer.html',
  styleUrl: './transfer-drawer.scss',
})
export class TransferDrawer {
  private readonly api = inject(TransfersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly transferId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<TransferDetail>(() => {
    const id = this.transferId();
    return id ? `/api/inventory/transfers/${id}` : undefined;
  });

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  // ─── lines (Draft only) ──────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ productId: '', quantity: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  protected openLineForm(): void {
    this.lineForm.set({ productId: this.productOptions()[0]?.value ?? '', quantity: null });
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  /** W1 (M9.5 G5): the quantity field's step follows the chosen product's unit. */
  protected readonly lineQtyRules = computed(() => {
    const productId = this.lineForm().productId || this.productOptions()[0]?.value;
    return quantityRules(productId ? this.referenceStore.products().get(productId)?.allowsFractions : undefined);
  });

  protected async submitLine(): Promise<void> {
    const transferId = this.transferId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!transferId || !productId || !f.quantity) {
      this.lineError.set('الصنف والكمية حقلان مطلوبان.');
      return;
    }
    // W1 (M9.5 G5): the unit's AllowsFractions decides whether a fraction is accepted.
    const qtyError = quantityError(f.quantity, this.referenceStore.products().get(productId)?.allowsFractions);
    if (qtyError) {
      this.lineError.set(qtyError);
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.addItem(transferId, { productId, quantity: f.quantity }));
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(item: TransferItemDetail): Promise<void> {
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

  // ─── dispatch ────────────────────────────────────────────────────────────────────────────
  protected readonly dispatching = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected async dispatchTransfer(): Promise<void> {
    const id = this.transferId();
    if (!id) return;
    this.dispatching.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.dispatch(id));
      this.toast.show('تم إرسال التحويل.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.dispatching.set(false);
    }
  }

  // ─── receive (Dispatched only) ───────────────────────────────────────────────────────────
  protected readonly receivingMode = signal(false);
  protected readonly receivedQuantities = signal<Record<string, number | null>>({});
  protected readonly discrepancyReason = signal('');
  protected readonly receiving = signal(false);

  protected startReceive(): void {
    const items = this.detail.value()?.items ?? [];
    const initial: Record<string, number> = {};
    for (const item of items) initial[item.id] = item.dispatchedQuantity;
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
    const id = this.transferId();
    const detail = this.detail.value();
    if (!id || !detail) return;
    const quantities = this.receivedQuantities();
    // W1 (M9.5 G5): every received quantity is 0..sent, whole on a whole unit, never empty.
    for (const item of detail.items) {
      const received = item.id in quantities ? quantities[item.id] : item.dispatchedQuantity;
      const qtyError =
        quantityError(received, this.referenceStore.products().get(item.productId)?.allowsFractions, { allowZero: true, label: 'الكمية المستلمة' }) ??
        ((received ?? 0) > item.dispatchedQuantity ? `الكمية المستلمة لـ«${this.productName(item.productId)}» أكبر من المُرسلة.` : null);
      if (qtyError) {
        this.actionError.set(qtyError);
        return;
      }
    }
    const items: ReceiveTransferItem[] = detail.items.map((item) => ({
      transferItemId: item.id,
      receivedQuantity: quantities[item.id] ?? item.dispatchedQuantity, // validated above: never null here
    }));
    this.receiving.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.receive(id, { items, discrepancyReason: this.discrepancyReason().trim() || null }));
      this.toast.show('تم استلام التحويل.', 'success');
      this.receivingMode.set(false);
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.receiving.set(false);
    }
  }

  // ─── cancel ──────────────────────────────────────────────────────────────────────────────
  protected readonly cancelling = signal(false);

  protected async cancelTransfer(): Promise<void> {
    const id = this.transferId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء التحويل.', 'success');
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
    this.receivingMode.set(false);
    this.closed.emit();
  }
}
