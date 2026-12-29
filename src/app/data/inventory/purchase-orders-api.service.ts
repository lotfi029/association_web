import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { forkJoin, map, type Observable } from 'rxjs';
import type {
  AddPurchaseOrderLineRequest,
  CreatePurchaseOrderCommand,
  PurchaseOrderDetail,
  PurchaseOrderFilters,
  PurchaseOrderMoney,
  PurchaseOrderSummary,
  UpdatePurchaseOrderHeaderRequest,
  UpdatePurchaseOrderLineRequest,
} from './models/purchase-order.model';
import { toParams } from './query-params';

/**
 * W5 (KS-W2 W8). `Inventory.Infrastructure/Endpoints/PurchaseOrderEndpoints.cs`: reads `Inventory.PurchaseOrders.View`
 * OR `Kitchen.Store.View`, writes `…Manage` OR `Kitchen.Store.Operate` (a kitchen store in the caller's scope, under the
 * managed-from rule). Receiving against a PO is a receipt with `purchaseOrderId` (`ReceiptsApiService`).
 */
/** One supplier's orders that wait for receipt. */
export interface SupplierWaiting {
  readonly supplierId: string;
  readonly count: number;
}
const AWAITING_AT_ONCE = 100;

@Injectable({ providedIn: 'root' })
export class PurchaseOrdersApiService {
  private readonly http = inject(HttpClient);

  list(filters: PurchaseOrderFilters = {}) {
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(filters)) if (value) params[key] = String(value);
    return this.http.get<readonly PurchaseOrderSummary[]>('/api/inventory/purchase-orders', {
      params,
    });
  }

  /** One page of the list (0-based, `X-Total-Count`); `createdByMe` = only what the caller created. */
  listPage(filters: PurchaseOrderFilters & { readonly createdByMe?: boolean; readonly page: number; readonly pageSize: number }) {
    return this.http.get<readonly PurchaseOrderSummary[]>('/api/inventory/purchase-orders', { params: toParams(filters), observe: 'response' });
  }

  /** `Inventory.PurchaseOrders.View`: how many of the caller's orders wait for receipt from each supplier (100 at most in one call). One
   * with none has no row; each count is as many as the list shows with `awaitingReceipt`. */
  awaitingBySupplier(supplierIds: readonly string[]): Observable<readonly SupplierWaiting[]> {
    // The ids travel in the address, which has a length limit: the API refuses more than 100, so a longer page asks in parts.
    const parts: (readonly string[])[] = [];
    for (let i = 0; i < supplierIds.length; i += AWAITING_AT_ONCE) parts.push(supplierIds.slice(i, i + AWAITING_AT_ONCE));
    const ask = (ids: readonly string[]) => this.http.get<readonly SupplierWaiting[]>('/api/inventory/purchase-orders/awaiting-by-supplier', { params: toParams({ supplierIds: ids }) });
    return parts.length === 1 ? ask(parts[0]) : forkJoin(parts.map(ask)).pipe(map((answers) => answers.flat()));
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

  /** PO-6S: «تأكيد الأمر» - Draft → InProgress in one step (`PurchaseOrders.Manage`, or `Kitchen.Purchases.Manage` on a
   * kitchen warehouse); no supplier = «الجمعية». */
  send(id: string) {
    return this.http.put<void>(`/api/inventory/purchase-orders/${id}/send`, {});
  }

  /** Draft/InProgress with a reason; 409 `PurchaseOrder.HasReceipts` once something was received. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/inventory/purchase-orders/${id}/cancel`, { reason });
  }

  /** PO-6S (G2/G3): the order's money (`Finance.Transactions.View`). */
  money(id: string) {
    return this.http.get<PurchaseOrderMoney>(`/api/inventory/purchase-orders/${id}/money`);
  }

  /** FIX-1 (A1): PartiallyReceived → ClosedShort «أُغلق بالمستلم». */
  closeShort(id: string, reason: string | null) {
    return this.http.post<void>(`/api/inventory/purchase-orders/${id}/close-short`, { reason });
  }
}
