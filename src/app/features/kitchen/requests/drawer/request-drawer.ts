import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { MaterialRequestsApiService } from '@data/kitchen/material-requests-api.service';
import type { MaterialRequestDetail, MaterialRequestLineItem } from '@data/kitchen/models/material-request.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';

interface LineFormModel {
  productId: string;
  requestedQty: number | null;
}

/** M6 — the material-request drawer (prototype `vKreq`, K4). No tabs — one continuous panel.
 * Status governs which actions show: `Submit` (Draft only), `Cancel` (Draft or Submitted), `Close`
 * (PartiallyIssued only, accepts partial fulfilment as final), `Reject` (Submitted only — K0
 * disagreement 7, an Inventory-staff action shown here whenever the signed-in user holds the
 * permission, regardless of kitchen). */
@Component({
  selector: 'app-request-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsReasonDialog, AmsStatusFlow],
  templateUrl: './request-drawer.html',
  styleUrl: './request-drawer.scss',
})
export class RequestDrawer {
  private readonly api = inject(MaterialRequestsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly docStatusPill = docStatusPill;

  readonly requestId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = httpResource<MaterialRequestDetail>(() => {
    const id = this.requestId();
    return id ? `/api/material-requests/${id}` : undefined;
  });

  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeProducts().values()].map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? productId;
  }

  // ─── lines (Draft only) ──────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ productId: '', requestedQty: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);

  protected openLineForm(): void {
    this.lineForm.set({ productId: this.productOptions()[0]?.value ?? '', requestedQty: null });
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  protected async submitLine(): Promise<void> {
    const requestId = this.requestId();
    const f = this.lineForm();
    const productId = f.productId || this.productOptions()[0]?.value;
    if (!requestId || !productId || !f.requestedQty) {
      this.lineError.set('الصنف والكمية المطلوبة حقلان مطلوبان.');
      return;
    }
    this.addingLine.set(true);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.addLine(requestId, { productId, requestedQty: f.requestedQty }));
      this.toast.show('تمت إضافة السطر.', 'success');
      this.showLineForm.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.addingLine.set(false);
    }
  }

  protected async removeLine(line: MaterialRequestLineItem): Promise<void> {
    this.removingLineId.set(line.id);
    this.lineError.set(null);
    try {
      await firstValueFrom(this.api.removeLine(line.id));
      this.toast.show('تم حذف السطر.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.lineError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingLineId.set(null);
    }
  }

  // ─── lifecycle actions ───────────────────────────────────────────────────────────────────
  protected readonly submitting = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly closing = signal(false);
  protected readonly rejecting = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly rejectDialog = viewChild.required(AmsReasonDialog);

  protected async submitRequest(): Promise<void> {
    const id = this.requestId();
    if (!id) return;
    this.submitting.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.submit(id));
      this.toast.show('تم إرسال الطلب للمخزن.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.submitting.set(false);
    }
  }

  protected async cancelRequest(): Promise<void> {
    const id = this.requestId();
    if (!id) return;
    this.cancelling.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء الطلب.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.cancelling.set(false);
    }
  }

  protected async closeRequest(): Promise<void> {
    const id = this.requestId();
    if (!id) return;
    this.closing.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.close(id));
      this.toast.show('تم إغلاق الطلب (اكتفاء بالصرف الجزئي).', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.closing.set(false);
    }
  }

  protected async askReject(): Promise<void> {
    const reason = await this.rejectDialog().request();
    if (reason === null) return;
    const id = this.requestId();
    if (!id) return;
    this.rejecting.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.reject(id, reason));
      this.toast.show('تم رفض الطلب.', 'success');
      this.detail.reload();
      this.saved.emit();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.rejecting.set(false);
    }
  }

  protected onClose(): void {
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
