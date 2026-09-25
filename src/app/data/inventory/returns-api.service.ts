import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AddReturnItemRequest, CreateReturnCommand, ReturnDetail, ReturnSummary } from './models/return.model';

/**
 * M4. `/api/inventory/returns` — read verbatim from `Inventory.Contracts/Returns/ReturnContracts.cs`
 * and `Inventory.Infrastructure/Endpoints/ReturnEndpoints.cs`. Both directions share one document
 * type and one set of endpoints — `direction` alone decides which party field applies and which
 * way stock moves on confirm.
 */
@Injectable({ providedIn: 'root' })
export class ReturnsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Returns.View`. */
  list(filters: { readonly warehouseId?: string; readonly supplierId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly ReturnSummary[]>('/api/inventory/returns', { params });
  }

  /** `Inventory.Returns.View`. */
  get(id: string) {
    return this.http.get<ReturnDetail>(`/api/inventory/returns/${id}`);
  }

  /** `Inventory.Returns.Create`. */
  create(command: CreateReturnCommand) {
    return this.http.post<{ id: string }>('/api/inventory/returns', command);
  }

  /** `Inventory.Returns.Create`. */
  addItem(returnId: string, request: AddReturnItemRequest) {
    return this.http.post<{ itemIds: readonly string[] }>(`/api/inventory/returns/${returnId}/items`, request);
  }

  /** `Inventory.Returns.Create`. */
  removeItem(itemId: string) {
    return this.http.delete<void>(`/api/inventory/returns/items/${itemId}`);
  }

  /** `Inventory.Returns.Confirm`. */
  confirm(id: string) {
    return this.http.put<void>(`/api/inventory/returns/${id}/confirm`, {});
  }

  /** `Inventory.Returns.Cancel`. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/inventory/returns/${id}/cancel`, { reason });
  }
}
