import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AddTransferItemRequest, CreateTransferCommand, ReceiveTransferRequest, TransferDetail, TransferSummary } from './models/transfer.model';

/**
 * M4. `/api/inventory/transfers` — read verbatim from
 * `Inventory.Contracts/Transfers/TransferContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/TransferEndpoints.cs`. No `Inventory.Transfers.Update`
 * permission exists — Draft authoring (header, lines) is gated on `.Create` throughout, matching
 * Receipts/Distributions/Adjustments/Returns' own shape.
 */
@Injectable({ providedIn: 'root' })
export class TransfersApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Transfers.View`. */
  list(filters: { readonly warehouseId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly TransferSummary[]>('/api/inventory/transfers', { params });
  }

  /** `Inventory.Transfers.View`. */
  get(id: string) {
    return this.http.get<TransferDetail>(`/api/inventory/transfers/${id}`);
  }

  /** `Inventory.Transfers.Create`. */
  create(command: CreateTransferCommand) {
    return this.http.post<{ id: string }>('/api/inventory/transfers', command);
  }

  /** `Inventory.Transfers.Create`. FEFO-allocated server-side; no explicit batch. */
  addItem(transferId: string, request: AddTransferItemRequest) {
    return this.http.post<{ itemIds: readonly string[] }>(`/api/inventory/transfers/${transferId}/items`, request);
  }

  /** `Inventory.Transfers.Create`. */
  removeItem(itemId: string) {
    return this.http.delete<void>(`/api/inventory/transfers/items/${itemId}`);
  }

  /** `Inventory.Transfers.Dispatch`. Decrements the source warehouse now. */
  dispatch(id: string) {
    return this.http.put<void>(`/api/inventory/transfers/${id}/dispatch`, {});
  }

  /** `Inventory.Transfers.Receive`. A shortfall requires `discrepancyReason` and is recorded as a
   * system-generated `TransitLoss` adjustment against the source warehouse. */
  receive(id: string, request: ReceiveTransferRequest) {
    return this.http.put<void>(`/api/inventory/transfers/${id}/receive`, request);
  }

  /** `Inventory.Transfers.Cancel`. No reason — a Dispatched transfer reverses its own stock move,
   * a Draft one has nothing to reverse. */
  cancel(id: string) {
    return this.http.put<void>(`/api/inventory/transfers/${id}/cancel`, {});
  }
}
