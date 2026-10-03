import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AddAdjustmentItemRequest, AdjustmentDetail, AdjustmentSummary, CreateAdjustmentCommand } from './models/adjustment.model';

/**
 * M4. `/api/inventory/adjustments` — read verbatim from
 * `Inventory.Contracts/Adjustments/AdjustmentContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/AdjustmentEndpoints.cs`. Draft → Confirmed, or Draft → Cancelled (API RV3,
 * INV-F6: a Draft is discarded by status; a Confirmed adjustment is never cancelled).
 */
@Injectable({ providedIn: 'root' })
export class AdjustmentsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Adjustments.View`. */
  list(filters: { readonly warehouseId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly AdjustmentSummary[]>('/api/inventory/adjustments', { params });
  }

  /** `Inventory.Adjustments.View`. */
  get(id: string) {
    return this.http.get<AdjustmentDetail>(`/api/inventory/adjustments/${id}`);
  }

  /** `Inventory.Adjustments.Create`. */
  create(command: CreateAdjustmentCommand) {
    return this.http.post<{ id: string }>('/api/inventory/adjustments', command);
  }

  /** `Inventory.Adjustments.Create`. `SystemQuantity` is captured server-side, never sent. */
  addItem(adjustmentId: string, request: AddAdjustmentItemRequest) {
    return this.http.post<{ id: string }>(`/api/inventory/adjustments/${adjustmentId}/items`, request);
  }

  /** `Inventory.Adjustments.Create`. */
  removeItem(itemId: string) {
    return this.http.delete<void>(`/api/inventory/adjustments/items/${itemId}`);
  }

  /** `Inventory.Adjustments.Confirm`. Blocked (`Adjustment.CannotConfirmOwnAdjustment`) when the
   * total absolute difference exceeds the live `Inventory.AdjustmentApprovalThreshold` setting and
   * the confirming user is also the one who created it. */
  confirm(id: string) {
    return this.http.put<void>(`/api/inventory/adjustments/${id}/confirm`, {});
  }

  /** API RV3 (INV-F6): discards a Draft (status → Cancelled, no stock effect, no body). Gated like editing it:
   * `Inventory.Adjustments.Create` or `Kitchen.Store.Operate` (the warehouse guard picks the side). */
  cancel(id: string) {
    return this.http.put<void>(`/api/inventory/adjustments/${id}/cancel`, {});
  }
}
