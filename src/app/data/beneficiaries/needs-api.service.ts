import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateNeedCommand, NeedListPage, NeedSummary, UpdateNeedRequest } from './models/beneficiary.model';

/**
 * M2/M9. `/api/needs` (+ the nested per-beneficiary list) — read verbatim from
 * `Beneficiaries.Contracts/Beneficiaries/NeedContracts.cs` and
 * `Beneficiaries.Infrastructure/Endpoints/BeneficiaryEndpoints.cs`. M9 F8/F22 (B1.2-4) added the
 * flat, paged, filterable `GET /api/needs` the standalone `/beneficiaries/needs` screen now uses
 * instead of its old N+1 "fetch every beneficiary, then their needs" composition.
 */
@Injectable({ providedIn: 'root' })
export class NeedsApiService {
  private readonly http = inject(HttpClient);

  /** `Beneficiaries.Needs.View`. An invalid `status` is a 400 field error, not silently ignored. */
  list(filters: { readonly status?: string; readonly beneficiaryId?: string; readonly productId?: string; readonly page?: number; readonly pageSize?: number } = {}) {
    const params: Record<string, string> = { page: String(filters.page ?? 0), pageSize: String(filters.pageSize ?? 50) };
    if (filters.status) params['status'] = filters.status;
    if (filters.beneficiaryId) params['beneficiaryId'] = filters.beneficiaryId;
    if (filters.productId) params['productId'] = filters.productId;
    return this.http.get<NeedListPage>('/api/needs', { params });
  }

  /** `Inventory.Needs.View`. */
  byBeneficiary(beneficiaryId: string) {
    return this.http.get<readonly NeedSummary[]>(`/api/beneficiaries/${beneficiaryId}/needs`);
  }

  /** `Inventory.Needs.Create`. */
  create(command: CreateNeedCommand) {
    return this.http.post<{ id: string }>('/api/needs', command);
  }

  /** `Inventory.Needs.Update`. Only `requiredQuantity`/`endDate`/`notes` are editable. */
  update(id: string, request: UpdateNeedRequest) {
    return this.http.put<void>(`/api/needs/${id}`, request);
  }

  /** `Inventory.Needs.ChangeStatus`. */
  pause(id: string) {
    return this.http.put<void>(`/api/needs/${id}/pause`, {});
  }

  /** `Inventory.Needs.ChangeStatus`. */
  resume(id: string) {
    return this.http.put<void>(`/api/needs/${id}/resume`, {});
  }

  /** `Inventory.Needs.ChangeStatus`. */
  complete(id: string) {
    return this.http.put<void>(`/api/needs/${id}/complete`, {});
  }

  /** `Inventory.Needs.Cancel` — a distinct permission from `ChangeStatus`. Requires a reason. */
  cancel(id: string, reason: string) {
    return this.http.put<void>(`/api/needs/${id}/cancel`, { reason });
  }
}
