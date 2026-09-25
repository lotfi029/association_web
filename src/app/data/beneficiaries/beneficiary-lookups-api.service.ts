import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CaseTypeSummary,
  CreateBeneficiaryLookupCommand,
  SocialStatusSummary,
  UpdateBeneficiaryLookupRequest,
} from './models/beneficiary.model';

/**
 * M2. `/api/social-statuses` and `/api/case-types` — read verbatim from
 * `Beneficiaries.Contracts/Lookups/BeneficiaryLookupContracts.cs` and
 * `Beneficiaries.Infrastructure/Endpoints/BeneficiaryLookupEndpoints.cs`. Gated on the borrowed
 * `Settings.View`/`Settings.Update` (`SettingsPermissions` client-side) — no dedicated permission
 * group, same "on loan" pattern as Inventory's Contribution Kinds. Guid ids (not the `int` ids
 * HR's `job-titles`/`contract-types` lookups use) — a structurally different `LookupResource`,
 * hence its own client here rather than reusing `features/lookups`'s (which the `feature ->
 * feature` boundary disallows importing anyway).
 */
@Injectable({ providedIn: 'root' })
export class BeneficiaryLookupsApiService {
  private readonly http = inject(HttpClient);

  socialStatuses(includeInactive = false) {
    return this.http.get<readonly SocialStatusSummary[]>('/api/social-statuses', { params: { includeInactive } });
  }

  createSocialStatus(command: CreateBeneficiaryLookupCommand) {
    return this.http.post<{ id: string }>('/api/social-statuses', command);
  }

  updateSocialStatus(id: string, request: UpdateBeneficiaryLookupRequest) {
    return this.http.put<void>(`/api/social-statuses/${id}`, request);
  }

  caseTypes(includeInactive = false) {
    return this.http.get<readonly CaseTypeSummary[]>('/api/case-types', { params: { includeInactive } });
  }

  createCaseType(command: CreateBeneficiaryLookupCommand) {
    return this.http.post<{ id: string }>('/api/case-types', command);
  }

  updateCaseType(id: string, request: UpdateBeneficiaryLookupRequest) {
    return this.http.put<void>(`/api/case-types/${id}`, request);
  }
}
