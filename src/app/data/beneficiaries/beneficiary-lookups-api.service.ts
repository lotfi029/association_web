import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CaseTypeLookupItem,
  CaseTypeSummary,
  CreateBeneficiaryLookupCommand,
  CreatePriorityCommand,
  PriorityLookupItem,
  PrioritySummary,
  SocialStatusLookupItem,
  SocialStatusSummary,
  UpdateBeneficiaryLookupRequest,
  UpdatePriorityRequest,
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

  /** M9 F5/R7 (B1.2-2): role-safe echoes of the two reads above, gated
   * `Inventory.Beneficiaries.View` instead of `Settings.View` — used by any beneficiary
   * registration/edit screen, never by the admin lookup-management screen (which keeps reading the
   * `Settings.View`-gated routes above so it still sees `isActive` the same way). */
  socialStatusLookups(includeInactive = false) {
    return this.http.get<readonly SocialStatusLookupItem[]>('/api/beneficiaries/lookups/social-statuses', { params: { includeInactive } });
  }

  caseTypeLookups(includeInactive = false) {
    return this.http.get<readonly CaseTypeLookupItem[]>('/api/beneficiaries/lookups/case-types', { params: { includeInactive } });
  }

  /** BS-A2: the priority list (`Settings.View`, admin — the settings card). */
  priorities(includeInactive = false) {
    return this.http.get<readonly PrioritySummary[]>('/api/beneficiary-priorities', { params: { includeInactive } });
  }

  /** `Settings.Update`. 409 `Priority.RankTaken` when the rank is in use. */
  createPriority(command: CreatePriorityCommand) {
    return this.http.post<{ id: string }>('/api/beneficiary-priorities', command);
  }

  /** `Settings.Update`. Deactivate with `isActive: false` — never a delete. */
  updatePriority(id: string, request: UpdatePriorityRequest) {
    return this.http.put<void>(`/api/beneficiary-priorities/${id}`, request);
  }

  /** BS-A2: the role-safe picker echo (`Inventory.Beneficiaries.View`), for the beneficiary form and filters. */
  priorityLookups(includeInactive = false) {
    return this.http.get<readonly PriorityLookupItem[]>('/api/beneficiaries/lookups/priorities', { params: { includeInactive } });
  }
}
