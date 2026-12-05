import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddPurchaseOrderLineRequest,
  CreatePurchaseOrderCommand,
  PurchaseOrderDetail,
  PurchaseOrderFilters,
  PurchaseOrderSummary,
  UpdatePurchaseOrderHeaderRequest,
  UpdatePurchaseOrderLineRequest,
} from './models/purchase-order.model';

/**
 * W5 (KS-W2 W8). `Inventory.Infrastructure/Endpoints/PurchaseOrderEndpoints.cs`: reads `Inventory.PurchaseOrders.View`
 * OR `Kitchen.Store.View`, writes `…Manage` OR `Kitchen.Store.Operate` (a kitchen store in the caller's scope, under the
 * managed-from rule). Receiving against a PO is a receipt with `purchaseOrderId` (`ReceiptsApiService`).
 */
@Injectable({ providedIn: 'root' })
export class PurchaseOrdersApiService {
  private readonly http = inject(HttpClient);

  list(filters: PurchaseOrderFilters = {}) {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(filters)) if (value) params[key] = value;
    return this.http.get<readonly PurchaseOrderSummary[]>('/api/inventory/purchase-orders', {
      params,
    });
  }

  get(id: string) {
    return this.http.get<PurchaseOrderDetail>(`/api/inventory/purchase-orders/${id}`);
  }

  create(command: CreatePurchaseOrderCommand) {
    return this.http.post<{ id: string }>('/api/inventory/purchase-orders', command);
  }

  updateHeader(id: string, request: UpdatePurchaseOrderHeaderRequest) {
    return this.http.put<void>(`/api/inventory/purchase-orders/${id}`, request);
  }

  addLine(id: string, request: AddPurchaseOrderLineRequest) {
    return this.http.post<{ id: string }>(`/api/inventory/purchase-orders/${id}/lines`, request);
  }

  updateLine(lineId: string, request: UpdatePurchaseOrderLineRequest) {
    return this.http.put<void>(`/api/inventory/purchase-orders/lines/${lineId}`, request);
  }

  removeLine(lineId: string) {
    return this.http.delete<void>(`/api/inventory/purchase-orders/lines/${lineId}`);
  }

  /** KPW-7: the finance approval - Draft (or KitchenApproved) → Sent, `PurchaseOrders.FinanceApprove`; no supplier = «الجمعية»;
   * 409 `PurchaseOrder.SameApprover` for the order's creator (an admin exempt). */
  send(id: string) {
    return this.http.put<void>(`/api/inventory/purchase-orders/${id}/send`, {});
  }

  /** KL-A3 (Q4): the kitchen sends its draft to finance («أُرسل للاعتماد»); `PurchaseOrders.Manage` OR
   * `Kitchen.MaterialRequests.Submit`. A kitchen-raised draft can't be sent to the supplier before this. */
  sendForApproval(id: string) {
    return this.http.put<void>(`/api/inventory/purchase-orders/${id}/send-for-approval`, {});
  }

  /** Draft/Sent with a reason; 409 `PurchaseOrder.HasReceipts` once something was received. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/inventory/purchase-orders/${id}/cancel`, { reason });
  }

  /** FIX-1 (A1): PartiallyReceived → ClosedShort «أُغلق بالمستلم». */
  closeShort(id: string, reason: string | null) {
    return this.http.post<void>(`/api/inventory/purchase-orders/${id}/close-short`, { reason });
  }
}
