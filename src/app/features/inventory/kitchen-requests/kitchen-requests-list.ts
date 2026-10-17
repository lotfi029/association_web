import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { OpenKitchenRequestPage } from '@data/inventory/models/kitchen-request.model';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { MaterialRequestsApiService } from '@data/kitchen/material-requests-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import type { OpenKitchenRequestItem } from '@data/inventory/models/kitchen-request.model';
import { extraPurposeText } from '@util/extra-purpose';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { docStatusPill } from '@ui/status-flow/status-flow';

/** M5 — `/inventory/kitchen-requests` (prototype `dKreq`). Inventory's own read-only view of
 * Kitchen's open material requests (K4) — the set a Storekeeper picks one from to issue against.
 * Creating/submitting a request is Kitchen's own screen (M6). "صرف من هذا الطلب" navigates to
 * `kitchen-issues` with `?fromRequestId=<id>`, which pre-selects the request on that screen's own
 * create form — a plain query param, not `drawerParam()`, since this list has no drawer of its own
 * (a request is read-only from here).
 *
 * W3 (KW-W, prototype v3.5 `oreq` drawer «رفض الطلب»): a Submitted request can be rejected from here
 * (`PUT /api/material-requests/{id}/reject`, `Kitchen.MaterialRequests.Reject` — an Inventory-staff action the API
 * deliberately leaves unscoped by kitchen, K0 disagreement 7). Its plan orders become «المواد مرفوضة».
 */
@Component({
  selector: 'app-kitchen-requests-list-page',
  imports: [AmsDate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsReasonDialog],
  templateUrl: './kitchen-requests-list.html',
  styleUrl: './kitchen-requests-list.scss',
})
export class KitchenRequestsListPage {
  /** KXW-4 (W8): «إضافي · KXR_… · meal · reason» on an extra's request. */
  protected readonly extraText = (r: OpenKitchenRequestItem) => extraPurposeText(r.purpose, r.extra);
  private readonly router = inject(Router);
  private readonly materialRequests = inject(MaterialRequestsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly rejectingId = signal<string | null>(null);
  protected readonly rejectError = signal<{ readonly id: string; readonly message: string } | null>(null);
  private readonly rejectDialog = viewChild.required(AmsReasonDialog);
  protected readonly docStatusPill = docStatusPill;

  protected readonly kitchenId = signal('');

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);

  /** W1 (M9.5 G7): server paging (the page used to stop at the first 50). */
  protected readonly pageSize = 50;
  protected readonly page = signal(0);

  protected readonly requests = httpResource<OpenKitchenRequestPage>(() => {
    const params = new URLSearchParams({ page: String(this.page()), pageSize: String(this.pageSize) });
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId());
    return `/api/inventory/kitchen-requests?${params.toString()}`;
  });

  protected readonly items = computed(() => this.requests.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.requests.value()?.totalCount ?? 0);
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected nextPage(): void {
    if (this.page() + 1 < this.pageCount()) this.page.update((p) => p + 1);
  }

  protected prevPage(): void {
    if (this.page() > 0) this.page.update((p) => p - 1);
  }

  protected onKitchenChange(value: string): void {
    this.kitchenId.set(value);
    this.page.set(0);
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected kitchenName(kitchenId: string): string {
    return this.referenceStore.kitchens().get(kitchenId)?.nameAr ?? '—';
  }

  /** W1 (M9.5 G4): the request's id, kitchen and number travel in the URL, so the issue form locks the kitchen
   * synchronously — before any network call finishes (the list fetch there is only a fallback for a bare id). */
  protected issueFromRequest(request: { readonly id: string; readonly kitchenId: string; readonly number: string }): void {
    void this.router.navigate(['/inventory/kitchen-issues'], {
      queryParams: { fromRequestId: request.id, kitchenId: request.kitchenId, requestNumber: request.number },
    });
  }

  protected async reject(request: { readonly id: string; readonly number: string }): Promise<void> {
    const reason = await this.rejectDialog().request();
    if (reason === null) return;
    this.rejectingId.set(request.id);
    this.rejectError.set(null);
    try {
      await firstValueFrom(this.materialRequests.reject(request.id, reason));
      this.toast.show(`تم رفض الطلب ${request.number}.`, 'success');
      this.requests.reload();
    } catch (error: unknown) {
      this.rejectError.set({ id: request.id, message: error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.' });
    } finally {
      this.rejectingId.set(null);
    }
  }
}
