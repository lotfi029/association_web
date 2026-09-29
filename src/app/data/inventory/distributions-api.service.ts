import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AddDistributionItemRequest,
  AvailableStockRow,
  ConfirmDistributionRequest,
  DistributionSource,
  DistributionSourceItem,
  CreateDistributionCommand,
  DistributionDetail,
  DistributionSummary,
  UpdateDistributionHeaderRequest,
} from './models/distribution.model';

/**
 * M3. `/api/inventory/distributions` — read verbatim from
 * `Inventory.Contracts/Distribution/DistributionContracts.cs` (folder/namespace singular) and
 * `Inventory.Infrastructure/Endpoints/DistributionEndpoints.cs`. Unlike Receipts, there is no
 * item-update route — only add/remove; the batch per line is FEFO-resolved (or explicitly
 * overridden) at add time and re-verified at confirm.
 */
@Injectable({ providedIn: 'root' })
export class DistributionsApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Distributions.View`. */
  list(
    filters: {
      readonly warehouseId?: string;
      readonly supplierId?: string;
      readonly beneficiaryId?: string;
      readonly status?: string;
    } = {},
  ) {
    const params: Record<string, string> = {};
    if (filters.warehouseId) params['warehouseId'] = filters.warehouseId;
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    if (filters.beneficiaryId) params['beneficiaryId'] = filters.beneficiaryId;
    if (filters.status) params['status'] = filters.status;
    return this.http.get<readonly DistributionSummary[]>('/api/inventory/distributions', { params });
  }

  /** W2 (DS-W W1). `Inventory.Distributions.View` + warehouse scope. The sources with (non-expired) stock here. */
  sources(warehouseId: string) {
    return this.http.get<readonly DistributionSourceItem[]>('/api/inventory/distributions/sources', { params: { warehouseId } });
  }

  /** W2 (DS-W W1). `Inventory.Distributions.View` + warehouse scope. The batch rows the source allows, FEFO. */
  availableStock(filters: {
    readonly warehouseId: string;
    readonly source: DistributionSource;
    readonly supplierId?: string | null;
    readonly productId?: string | null;
  }) {
    const params: Record<string, string> = { warehouseId: filters.warehouseId, source: filters.source };
    if (filters.supplierId) params['supplierId'] = filters.supplierId;
    if (filters.productId) params['productId'] = filters.productId;
    return this.http.get<readonly AvailableStockRow[]>('/api/inventory/distributions/available-stock', { params });
  }

  /** `Inventory.Distributions.View`. */
  get(id: string) {
    return this.http.get<DistributionDetail>(`/api/inventory/distributions/${id}`);
  }

  /** `Inventory.Distributions.View`. Spans every warehouse deliberately, readable even for an
   * inactive beneficiary (BR-INV-016). */
  byBeneficiary(beneficiaryId: string) {
    return this.http.get<readonly DistributionSummary[]>(`/api/inventory/distributions/by-beneficiary/${beneficiaryId}`);
  }

  /** `Inventory.Distributions.Create`. */
  create(command: CreateDistributionCommand) {
    return this.http.post<{ id: string }>('/api/inventory/distributions', command);
  }

  /** `Inventory.Distributions.Update`. */
  updateHeader(id: string, request: UpdateDistributionHeaderRequest) {
    return this.http.put<void>(`/api/inventory/distributions/${id}`, request);
  }

  /** `Inventory.Distributions.Update`. Returns every `DistributionItem` id the line was split
   * into by FEFO (usually one, can be more). */
  addItem(distributionId: string, request: AddDistributionItemRequest) {
    return this.http.post<{ itemIds: readonly string[] }>(`/api/inventory/distributions/${distributionId}/items`, request);
  }

  /** `Inventory.Distributions.Update`. */
  removeItem(itemId: string) {
    return this.http.delete<void>(`/api/inventory/distributions/items/${itemId}`);
  }

  /** `Inventory.Distributions.Confirm`. `entitlementOverrideReason` only matters when a line
   * exceeds its Need's remaining entitlement — see this service's own module doc comment. */
  confirm(id: string, request: ConfirmDistributionRequest = {}) {
    return this.http.put<void>(`/api/inventory/distributions/${id}/confirm`, request);
  }

  /** `Inventory.Distributions.Cancel`. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/inventory/distributions/${id}/cancel`, { reason });
  }

  /** `Inventory.Distributions.AttachProof`. Multipart, field name `file` — same shape as HR's
   * contract/profile-image upload. Only while `Status === 'Draft'`. */
  uploadProof(id: string, file: File) {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ id: string }>(`/api/inventory/distributions/${id}/proof`, form);
  }

  /** `Inventory.Distributions.AttachProof`. Metadata-only removal (file stays on disk, BR-007). */
  removeProof(id: string) {
    return this.http.delete<void>(`/api/inventory/distributions/${id}/proof`);
  }
}
