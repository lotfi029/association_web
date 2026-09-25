/**
 * M2. Wire shapes for `/api/beneficiaries`, `/api/needs`, `/api/social-statuses` and
 * `/api/case-types`, read verbatim from `Beneficiaries.Contracts/{Beneficiaries/BeneficiaryContracts,
 * Beneficiaries/NeedContracts,Lookups/BeneficiaryLookupContracts}.cs` and
 * `Beneficiaries.Infrastructure/Endpoints/{BeneficiaryEndpoints,BeneficiaryLookupEndpoints}.cs`.
 * `BeneficiarySummary` is the same shape `data/reference`'s `MasterDataApiService` already reads —
 * reused from there, per the `data -> data/reference` boundary carve-out.
 */
export type { BeneficiarySummary } from '@data/reference/models/master-data.model';

export interface CreateBeneficiaryCommand {
  readonly fullNameAr: string;
  readonly fullNameEn?: string | null;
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

/**
 * `NeedSummary` — no entitlement/issued-so-far field exists here (confirmed against the real
 * contract): that data lives in a separate Inventory-module report
 * (`GET /api/inventory/reports/needs-fulfilment`, gated on `InventoryPermissions.Reports.View`, a
 * different permission than `Needs.View`) — out of scope for this screen; the prototype's own
 * "issued in period" meter is not rendered here as a result. `frequency`/`status` travel as plain
 * strings (enum `.ToString()` server-side).
 */
export interface NeedSummary {
  readonly id: string;
  readonly beneficiaryId: string;
  readonly productId: string;
  readonly requiredQuantity: number;
  readonly frequency: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly status: string;
  readonly notes: string | null;
}

/** M9 F8/F22 (B1.2-4): `GET /api/needs` — a flat, paged, filterable list joined against
 * `Beneficiary` in-module, read verbatim from `NeedContracts.cs`'s `NeedListItem`/`NeedListPage`. */
export interface NeedListItem {
  readonly id: string;
  readonly beneficiaryId: string;
  readonly beneficiaryNumber: string;
  readonly beneficiaryFullNameAr: string;
  readonly productId: string;
  readonly requiredQuantity: number;
  readonly frequency: string;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly status: string;
  readonly notes: string | null;
}

export interface NeedListPage {
  readonly items: readonly NeedListItem[];
  readonly totalCount: number;
}

export interface CreateNeedCommand {
  readonly beneficiaryId: string;
  readonly productId: string;
  readonly requiredQuantity: number;
  readonly frequency: string;
  readonly startDate: string;
  readonly endDate?: string | null;
  readonly notes?: string | null;
}

/** PUT `/api/needs/{id}` — only quantity/end date/notes are updatable; `beneficiaryId`,
 * `productId`, `frequency` and `startDate` are not part of this body. */
export interface UpdateNeedRequest {
  readonly requiredQuantity: number;
  readonly endDate?: string | null;
  readonly notes?: string | null;
}

export interface SocialStatusSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly isActive: boolean;
}

export interface CaseTypeSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly isActive: boolean;
}

/** M9 F5/R7 (B1.2-2): the role-safe `/api/beneficiaries/lookups/*` echoes carry no `nameEn` —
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
  readonly nameEn?: string | null;
}

/** Shared by both `/api/social-statuses/{id}` and `/api/case-types/{id}` — `isActive` travels on
 * the same update body, no separate activate/deactivate route (unlike Suppliers/Beneficiaries). */
export interface UpdateBeneficiaryLookupRequest {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly isActive: boolean;
}
