/**
 * M2. Wire shapes for `/api/beneficiaries`, `/api/social-statuses` and `/api/case-types`, read verbatim from
 * `Beneficiaries.Contracts/{Beneficiaries/BeneficiaryContracts,Lookups/BeneficiaryLookupContracts}.cs` (BS-W1: Needs
 * removed with the API's BS-A1) and
 * `Beneficiaries.Infrastructure/Endpoints/{BeneficiaryEndpoints,BeneficiaryLookupEndpoints}.cs`.
 * `BeneficiarySummary` is the same shape `data/reference`'s `MasterDataApiService` already reads —
 * reused from there, per the `data -> data/reference` boundary carve-out.
 */
export type { BeneficiarySummary } from '@data/reference/models/master-data.model';

export interface CreateBeneficiaryCommand {
  readonly fullNameAr: string;
  readonly nationalId?: string | null;
  readonly dateOfBirth?: string | null;
  readonly phone?: string | null;
  readonly socialStatusId: string;
  readonly caseTypeId: string;
  readonly householdSize?: number | null;
  readonly address?: string | null;
  readonly notes?: string | null;
}

/** PUT `/api/beneficiaries/{id}` — identical field set to create; status changes only through
 * `setActive`, never through this body. */
export type UpdateBeneficiaryRequest = CreateBeneficiaryCommand;

export interface SocialStatusSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface CaseTypeSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

/** M9 F5/R7 (B1.2-2): the role-safe `/api/beneficiaries/lookups/*` echoes —
 * `SocialStatusLookupItem`/`CaseTypeLookupItem` in `BeneficiaryLookupContracts.cs`. */
export interface SocialStatusLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface CaseTypeLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface CreateBeneficiaryLookupCommand {
  readonly nameAr: string;
}

/** Shared by both `/api/social-statuses/{id}` and `/api/case-types/{id}` — `isActive` travels on
 * the same update body, no separate activate/deactivate route (unlike Suppliers/Beneficiaries). */
export interface UpdateBeneficiaryLookupRequest {
  readonly nameAr: string;
  readonly isActive: boolean;
}
