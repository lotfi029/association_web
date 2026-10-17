import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { BeneficiarySummary, CreateBeneficiaryCommand, UpdateBeneficiaryRequest } from './models/beneficiary.model';

/**
 * M2. `/api/beneficiaries` — read verbatim from
 * `Beneficiaries.Contracts/Beneficiaries/BeneficiaryContracts.cs` and
 * `Beneficiaries.Infrastructure/Endpoints/BeneficiaryEndpoints.cs`.
 */
@Injectable({ providedIn: 'root' })
export class BeneficiariesApiService {
  private readonly http = inject(HttpClient);

  /** `Inventory.Beneficiaries.View`. */
  list(includeInactive = false, searchText?: string) {
    const params: Record<string, string | boolean> = { includeInactive };
    if (searchText) params['searchText'] = searchText;
    return this.http.get<readonly BeneficiarySummary[]>('/api/beneficiaries', { params });
  }

  /** `Inventory.Beneficiaries.Create`. */
  create(command: CreateBeneficiaryCommand) {
    return this.http.post<{ id: string }>('/api/beneficiaries', command);
  }

  /** `Inventory.Beneficiaries.Update`. */
  update(id: string, request: UpdateBeneficiaryRequest) {
    return this.http.put<void>(`/api/beneficiaries/${id}`, request);
  }

  /** `Inventory.Beneficiaries.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/beneficiaries/${id}/active`, { isActive });
  }

  /** BS-A4 — `Inventory.Beneficiaries.Delete` (Admin only), BR-007 exception #1: an INACTIVE beneficiary nothing links to
   * is deleted with its case-type links and attachments (204). 409 `Beneficiary.Active` while active; 409
   * `Beneficiary.InUse` with the usage list (its `detail` and a top-level `usages` array, see `beneficiaryUsages`). */
  delete(id: string) {
    return this.http.delete<void>(`/api/beneficiaries/${id}`);
  }
}
