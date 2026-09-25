import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddKitchenIssueItemRequest,
  CreateKitchenIssueCommand,
  KitchenIssueDetail,
  KitchenIssueSummary,
} from './models/kitchen-issue.model';

/**
 * M5. `/api/inventory/kitchen-issues` — read verbatim from
 * `Inventory.Contracts/KitchenIssues/KitchenIssueContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/KitchenIssueEndpoints.cs`. No `.Update` permission — line
 * management is part of authoring a Draft, gated on `.Create` throughout.
 */
@Injectable({ providedIn: 'root' })
export class KitchenIssuesApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.KitchenIssues.View`. */
  list(filters: { readonly warehouseId?: string; readonly kitchenId?: string; readonly status?: string } = {}) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.kitchenId) params['kitchenId'] = filters.kitchenId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly KitchenIssueSummary[]>('/api/inventory/kitchen-issues', { params });
  }

  /** `Inventory.KitchenIssues.View`. */
  get(id: string) {
    return this.http.get<KitchenIssueDetail>(`/api/inventory/kitchen-issues/${id}`);
  }

  /** `Inventory.KitchenIssues.Create`. */
  create(command: CreateKitchenIssueCommand) {
    return this.http.post<{ id: string }>('/api/inventory/kitchen-issues', command);
  }

  /** `Inventory.KitchenIssues.Create`. FEFO at add-time, or an explicit `overrideBatchId`
   * (`Inventory.Batches.OverrideAllocation`). */
  addItem(issueId: string, request: AddKitchenIssueItemRequest) {
    return this.http.post<{ itemIds: readonly string[] }>(`/api/inventory/kitchen-issues/${issueId}/items`, request);
  }

  /** `Inventory.KitchenIssues.Create`. */
  removeItem(itemId: string) {
    return this.http.delete<void>(`/api/inventory/kitchen-issues/items/${itemId}`);
  }

  /** `Inventory.KitchenIssues.Confirm`. Re-runs FEFO for every non-overridden line against current
   * stock and publishes `MaterialsIssuedToKitchen` — the first cross-module integration event. */
  confirm(id: string) {
    return this.http.put<void>(`/api/inventory/kitchen-issues/${id}/confirm`, {});
  }

  /** `Inventory.KitchenIssues.Cancel`. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/inventory/kitchen-issues/${id}/cancel`, { reason });
  }
}
