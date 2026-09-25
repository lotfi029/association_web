import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddReceiptItemRequest,
  CreateStockReceiptCommand,
  StockReceiptDetail,
  StockReceiptSummary,
  UpdateReceiptHeaderRequest,
  UpdateReceiptItemRequest,
} from './models/receipt.model';

/**
 * M3. `/api/inventory/receipts` — read verbatim from
 * `Inventory.Contracts/Receiving/ReceivingContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReceivingEndpoints.cs`. Item update/remove are **not**
 * nested under `/receipts/{id}` — `PUT/DELETE /api/inventory/receipts/items/{itemId}`, keyed only
 * by the item's own id.
 */
@Injectable({ providedIn: 'root' })
export class ReceiptsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Receipts.View`. */
  list(filters: { readonly warehouseId?: string; readonly supplierId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly StockReceiptSummary[]>('/api/inventory/receipts', { params });
  }

  /** `Inventory.Receipts.View`. */
  get(id: string) {
    return this.http.get<StockReceiptDetail>(`/api/inventory/receipts/${id}`);
  }

  /** `Inventory.Receipts.Create`. */
  create(command: CreateStockReceiptCommand) {
    return this.http.post<{ id: string }>('/api/inventory/receipts', command);
  }

  /** `Inventory.Receipts.Update`. */
  updateHeader(id: string, request: UpdateReceiptHeaderRequest) {
    return this.http.put<void>(`/api/inventory/receipts/${id}`, request);
  }

  /** `Inventory.Receipts.Update`. */
  addItem(receiptId: string, request: AddReceiptItemRequest) {
    return this.http.post<{ id: string }>(`/api/inventory/receipts/${receiptId}/items`, request);
  }

  /** `Inventory.Receipts.Update`. */
  updateItem(itemId: string, request: UpdateReceiptItemRequest) {
    return this.http.put<void>(`/api/inventory/receipts/items/${itemId}`, request);
  }

  /** `Inventory.Receipts.Update`. */
  removeItem(itemId: string) {
    return this.http.delete<void>(`/api/inventory/receipts/items/${itemId}`);
  }

  /** `Inventory.Receipts.Confirm`. Creates/matches a batch per line and adds stock — see this
   * service's own module doc for the batch-tracked validation rule. */
  confirm(id: string) {
    return this.http.put<void>(`/api/inventory/receipts/${id}/confirm`, {});
  }

  /** `Inventory.Receipts.Cancel`. Reverses the receipt's own stock transactions; fails if the
   * received stock has already moved on. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/inventory/receipts/${id}/cancel`, { reason });
  }
}
