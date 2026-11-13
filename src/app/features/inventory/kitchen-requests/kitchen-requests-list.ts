import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { AmsDate } from '@ui/date/date';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { OpenKitchenRequestPage } from '@data/inventory/models/kitchen-request.model';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { canCreatePurpose } from '../stock-entries/shared/stock-entry-rules';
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
import { safeHttpResource } from '@util/safe-resource';

/** M5 — `/inventory/kitchen-requests` (prototype `dKreq`). Inventory's own read-only view of
 * Kitchen's open material requests (K4) — the set a Storekeeper picks one from to issue against.
 * Creating/submitting a request is Kitchen's own screen (M6). INV2-S8: «صرف من هذا الطلب» opens the stock entry form
 * (`/inventory/stock-entries/new?type=Issue&purpose=Kitchen&requestId=&kitchenId=`), which fills the lines from the
 * request's unissued remainder — gated like the form's Kitchen purpose (`canCreatePurpose`).
 *
 * W3 (KW-W, prototype v3.5 `oreq` drawer «رفض الطلب»): a Submitted request can be rejected from here
 * (`PUT /api/material-requests/{id}/reject`, `Kitchen.MaterialRequests.Reject` — an Inventory-staff action the API
 * deliberately leaves unscoped by kitchen, K0 disagreement 7). Its plan orders become «المواد مرفوضة».
 */
@Component({
  selector: 'app-kitchen-requests-list-page',
  imports: [AmsButton, AmsCard, AmsDate, AmsEmpty, AmsField, AmsPager, AmsPill, AmsReasonDialog],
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
  /** «صرف من هذا الطلب»: the form's Kitchen purpose (StockEntries.Create, or Kitchen.Store.Operate on a kitchen store). */
  protected readonly canIssue = computed(() => canCreatePurpose('Kitchen', (p) => this.permissions.has(p)));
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

  /** UIA-P: 1-based in the URL (`page`, `pageSize`), 0-based on the wire; a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.kitchenId()], { total: (): number => this.totalCount() });

  protected readonly requests = safeHttpResource<OpenKitchenRequestPage>(() => {
    const params = new URLSearchParams(this.paging.params());
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId());
    return `/api/inventory/kitchen-requests?${params.toString()}`;
  });

  protected readonly items = computed(() => this.requests.value()?.items ?? []);

  /** RVF (R1): a kitchen role has no product list - the names of the lines on this page come from the lookup. */
  private readonly resolveLineProducts = effect(() => {
    const ids = [...new Set(this.items().flatMap((r) => r.lines.map((l) => l.productId)))];
    if (ids.length > 0) this.referenceStore.resolveProducts(ids);
  });
  protected readonly totalCount = computed(() => this.requests.value()?.totalCount ?? 0);

  protected onKitchenChange(value: string): void {
    this.kitchenId.set(value);
  }

  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? '—'; // R1: never the id, even before the list loads (D8)
  }

  protected kitchenName(kitchenId: string): string {
    return this.referenceStore.kitchens().get(kitchenId)?.nameAr ?? '—';
  }

  /** INV2-S8: the stock entry form, Issue → Kitchen, filled from the request. */
  protected issueFromRequest(request: { readonly id: string; readonly kitchenId: string }): void {
    void this.router.navigate(['/inventory/stock-entries/new'], {
      queryParams: { type: 'Issue', purpose: 'Kitchen', requestId: request.id, kitchenId: request.kitchenId },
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
