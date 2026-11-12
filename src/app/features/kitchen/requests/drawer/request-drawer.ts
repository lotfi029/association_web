import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { MaterialRequestsApiService } from '@data/kitchen/material-requests-api.service';
import type { MaterialRequestDetail, MaterialRequestLineItem } from '@data/kitchen/models/material-request.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsPill } from '@ui/pill/pill';
import { extraPurposeText } from '@util/extra-purpose';
import { errorCode, isApiProblemDetails } from '@core/errors/api-error';
import { safeHttpResource } from '@util/safe-resource';

interface LineFormModel {
  productId: string | null;
  requestedQty: number | null;
}

/** M6 — the material-request drawer (prototype `vKreq`, K4). No tabs — one continuous panel.
 * Status governs which actions show: `Submit` (Draft only), `Cancel` (Draft or Submitted), `Close`
 * (PartiallyIssued only, accepts partial fulfilment as final), `Reject` (Submitted only — K0
 * disagreement 7, an Inventory-staff action shown here whenever the signed-in user holds the
 * permission, regardless of kitchen). */
/** W8: the extras-related codes a request action can answer (texts from the API resx). */
export const REQUEST_ERRORS: Readonly<Record<string, string>> = {
  'Extra.NotApproved': 'هذا الإجراء يحتاج مادة إضافية معتمدة.',
  'Production.NotRejected': 'لا توجد أوامر رُفضت موادها أو تنتظر المواد دون طلب.',
  'Plan.ShortageRequestExists': 'يوجد بالفعل طلب نقص مفتوح لهذه الخطة؛ يجب إلغاؤه قبل توليد طلب آخر.',
};

@Component({
  selector: 'app-request-drawer',
  imports: [AmsDate, AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsPill, AmsReasonDialog, AmsStatusFlow],
  templateUrl: './request-drawer.html',
  styleUrl: './request-drawer.scss',
})
export class RequestDrawer {
  private readonly api = inject(MaterialRequestsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  /** KXW-4 (W8): «إضافي · KXR_… · meal · reason» on an extra's request. */
  protected readonly extraText = extraPurposeText;

  /** W8: the server's own Arabic detail first; the resx text for the extras-related codes when it has none. */
  private errorText(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) return 'حدث خطأ.';
    const body: unknown = error.error;
    if (isApiProblemDetails(body) && body.detail) return body.detail;
    const code = errorCode(error);
    return (code && REQUEST_ERRORS[code]) || this.errorDisplay.messageFor(error);
  }
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly docStatusPill = docStatusPill;

  readonly requestId = input.required<string | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly detail = safeHttpResource<MaterialRequestDetail>(() => {
    const id = this.requestId();
    return id ? `/api/material-requests/${id}` : undefined;
  });

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.lines ?? []).map((l) => l.productId))]),
      'product',
    );
  }

  /** M9 F1/R1: a Cook/KitchenManager holds no `Inventory.Products.View`, so `ReferenceStore`'s own
   * whole-product cache is never filled for them — the product picker searches
   * `/api/kitchen/lookups/products` instead in that case, and only falls back to the already-loaded
   * whole list for a caller who does hold that permission (avoiding a redundant search round-trip). */
  protected readonly hasProductsView = computed(() => this.permissions.has(InventoryPermissions.Products.View));
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  // ─── lines (Draft only) ──────────────────────────────────────────────────────────────────
  protected readonly showLineForm = signal(false);
  protected readonly lineForm = signal<LineFormModel>({ productId: null, requestedQty: null });
  protected readonly addingLine = signal(false);
  protected readonly lineError = signal<string | null>(null);
  protected readonly removingLineId = signal<string | null>(null);
  protected readonly productOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly productSearching = signal(false);
  protected readonly productLabel = signal<string | null>(null);
  /** M9 F14: `allowsFractions` per searched-or-listed product, keyed by id — read at pick time to
   * set the quantity field's own `step`. Defaults to `true` (fractions allowed, the less
   * restrictive assumption) for an id this map hasn't seen yet. */
  private productAllowsFractionsById = new Map<string, boolean>();
  protected readonly quantityAllowsFractions = signal(true);

  protected openLineForm(): void {
    this.lineForm.set({ productId: null, requestedQty: null });
    this.productLabel.set(null);
    this.productOptions.set([]);
    this.quantityAllowsFractions.set(true);
    this.lineError.set(null);
    this.showLineForm.set(true);
  }

  protected updateLineField<K extends keyof LineFormModel>(key: K, value: LineFormModel[K]): void {
    this.lineForm.set({ ...this.lineForm(), [key]: value });
  }

  protected onProductSearch(search: string): void {
    this.productSearching.set(true);
    if (this.hasProductsView()) {
      const matches = [...this.referenceStore.activeProducts().values()].filter((p) => !search || p.nameAr.includes(search));
      for (const p of matches) this.productAllowsFractionsById.set(p.id, p.allowsFractions);
      this.productOptions.set(matches.map((p) => ({ id: p.id, label: p.nameAr })));
      this.productSearching.set(false);
      return;
    }
    firstValueFrom(this.lookups.searchProducts(search)).then(
      (rows) => {
        for (const r of rows) this.productAllowsFractionsById.set(r.id, r.allowsFractions);
        this.productOptions.set(rows.map((r) => ({ id: r.id, label: r.nameAr, disabled: !r.isActive })));
        this.productSearching.set(false);
      },
      () => this.productSearching.set(false),
    );
  }

  protected onProductPicked(id: string | null): void {
    const label = id ? (this.productOptions().find((o) => o.id === id)?.label ?? null) : null;
    this.updateLineField('productId', id);
    this.productLabel.set(label);
    this.quantityAllowsFractions.set(id ? (this.productAllowsFractionsById.get(id) ?? true) : true);
  }

  protected async submitLine(): Promise<void> {
    const requestId = this.requestId();
    const f = this.lineForm();
    const productId = f.productId;
    if (!requestId || !productId || !f.requestedQty) {
      this.lineError.set('الصنف والكمية المطلوبة حقلان مطلوبان.');
      return;
    }
    if (!this.quantityAllowsFractions() && !Number.isInteger(f.requestedQty)) {
      this.lineError.set('الكمية يجب أن تكون عددًا صحيحًا.');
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
      this.actionError.set(this.errorText(error));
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
      this.actionError.set(this.errorText(error));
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
      this.actionError.set(this.errorText(error));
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
      this.actionError.set(this.errorText(error));
    } finally {
      this.rejecting.set(false);
    }
  }

  protected onClose(): void {
    this.showLineForm.set(false);
    this.closed.emit();
  }
}
