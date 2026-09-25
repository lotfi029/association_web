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
}
