/**
 * M2. Wire shapes for `/api/beneficiaries`, `/api/social-statuses` and `/api/case-types`, read verbatim from
 * `Beneficiaries.Contracts/{Beneficiaries/BeneficiaryContracts,Lookups/BeneficiaryLookupContracts}.cs` (BS-W1: Needs
 * removed with the API's BS-A1) and
 * `Beneficiaries.Infrastructure/Endpoints/{BeneficiaryEndpoints,BeneficiaryLookupEndpoints}.cs`.
 * `BeneficiarySummary` is the same shape `data/reference`'s `MasterDataApiService` already reads —
 * reused from there, per the `data -> data/reference` boundary carve-out.
 */
export type { BeneficiarySummary, CaseTypeRef, PriorityRef } from '@data/reference/models/master-data.model';

export interface CreateBeneficiaryCommand {
  readonly fullNameAr: string;
  readonly nationalId?: string | null;
  readonly dateOfBirth?: string | null;
  readonly phone?: string | null;
  readonly socialStatusId: string;
  /** BS-A2: 1..10 distinct case types; a new one must be active (409 `CaseType.Inactive`), one already held may stay. */
  readonly caseTypeIds: readonly string[];
  /** BS-A2: optional; same active rule (409 `Priority.Inactive`). */
  readonly priorityId?: string | null;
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

/** BS-A2: `GET /api/beneficiary-priorities` (`Settings.View`) — `PrioritySummary`. */
export interface PrioritySummary {
  readonly id: string;
  readonly nameAr: string;
  /** 1..1000, unique (409 `Priority.RankTaken`); lower ranks first in `sort=priorityRank`. */
  readonly rank: number;
  readonly colorToken: string;
  readonly isActive: boolean;
}

/** BS-A2: the role-safe picker echo (`/api/beneficiaries/lookups/priorities`, `Inventory.Beneficiaries.View`). */
export type PriorityLookupItem = PrioritySummary;

/** `POST /api/beneficiary-priorities` (`Settings.Update`). */
export interface CreatePriorityCommand {
  readonly nameAr: string;
  readonly rank: number;
  readonly colorToken: string;
}

/** `PUT /api/beneficiary-priorities/{id}` — deactivating is `isActive: false`; there is no delete (BR-007). */
export interface UpdatePriorityRequest extends CreatePriorityCommand {
  readonly isActive: boolean;
}

/** BS-A2: the list's query (`GET /api/beneficiaries`): `caseTypeId` matches any of a beneficiary's case types. */
export interface BeneficiaryListQuery {
  readonly includeInactive?: boolean;
  readonly searchText?: string;
  readonly caseTypeId?: string;
  readonly priorityId?: string;
  readonly sort?: 'priorityRank';
}
