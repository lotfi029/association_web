import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ReturnsApiService } from '@data/inventory/returns-api.service';
import type { ReturnDetail, ReturnItemDetail } from '@data/inventory/models/return.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { returnDirectionLabel } from '../list/returns-list';
import { quantityError, quantityRules } from '@util/quantity';
import { AmsDate } from '@ui/date/date';

interface LineFormModel {
  productId: string;
  quantity: number | null;
}

/** M4 — the return drawer (prototype `dRet`). No tabs — one continuous panel, matching the other
 * N7/N8 document drawers. Batch allocation is entirely server-side (FEFO for `ToSupplier`, the
 * source distribution's own batches for `FromBeneficiary`) — no batch picker on the line form. */
@Component({
  selector: 'app-return-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsField, AmsReasonDialog, AmsStatusFlow],
  templateUrl: './return-drawer.html',
  styleUrl: './return-drawer.scss',
})
export class ReturnDrawer {
  private readonly api = inject(ReturnsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;
  protected readonly directionLabel = returnDirectionLabel;

  readonly returnId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<ReturnDetail>(() => {
    const id = this.returnId();
    return id ? `/api/inventory/returns/${id}` : undefined;
  });

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }
  protected partyName(d: ReturnDetail): string {
    if (d.direction === 'FromBeneficiary' && d.beneficiaryId) {
      return this.referenceStore.beneficiaries().get(d.beneficiaryId)?.fullNameAr ?? '—';
    }
    if (d.direction === 'ToSupplier' && d.supplierId) {
      return this.referenceStore.suppliers().get(d.supplierId)?.nameAr ?? '—';
    }
    return '—';
  }

  // ─── lines ────────────────────────────────────────────────────────────────────────────────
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
    const returnId = this.returnId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!returnId || !productId || !f.quantity) {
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
      await firstValueFrom(this.api.addItem(returnId, { productId, quantity: f.quantity }));
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(item: ReturnItemDetail): Promise<void> {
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

  // ─── confirm / cancel ─────────────────────────────────────────────────────────────────────
  protected readonly confirming = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly cancelling = signal(false);
  protected readonly cancelDialog = viewChild.required(AmsReasonDialog);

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

  protected async askCancel(): Promise<void> {
    const reason = await this.cancelDialog().request();
    if (reason === null) return;
    const id = this.returnId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id, reason));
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
