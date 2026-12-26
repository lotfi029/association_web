/**
 * M2. Wire shapes for `/api/families`, `/api/social-statuses` and `/api/case-types`, read verbatim from
 * `Beneficiaries.Contracts/{Beneficiaries/BeneficiaryContracts,Lookups/BeneficiaryLookupContracts}.cs` (BS-W1: Needs
 * removed with the API's BS-A1) and
 * `Beneficiaries.Infrastructure/Endpoints/{BeneficiaryEndpoints,BeneficiaryLookupEndpoints}.cs`.
 * `BeneficiarySummary` is the same shape `data/reference`'s `MasterDataApiService` already reads —
 * reused from there, per the `data -> data/reference` boundary carve-out.
 */
export type {
  BeneficiarySummary,
  CaseTypeRef,
  FamilyHeadRef,
  FamilyStatus,
  IncomeStatusRef,
  MatchedBeneficiaryRef,
  MergedIntoRef,
  PriorityRef,
} from '@data/reference/models/master-data.model';
import type { FamilyStatus } from '@data/reference/models/master-data.model';
import type { FamilyMemberInput } from './family-member.model';

/** FAM-W1: the family-level fields (`UpdateBeneficiaryCommand` minus its id) — `PUT /api/families/{id}`. Members have
 * their own routes; status changes only through `setActive`. */
export interface UpdateBeneficiaryRequest {
  /** FC A1: the family's name (`nameAr`); the social status moved to the person. */
  readonly nameAr: string;
  readonly phone: string | null;
  readonly declaredHouseholdSize: number | null;
  readonly address: string | null;
  readonly notes: string | null;
  /** BS-A2: 1..10 distinct case types; a new one must be active (409 `CaseType.Inactive`), one already held may stay. */
  readonly caseTypeIds: readonly string[];
  /** BS-A2: optional; same active rule (409 `Priority.Inactive`). */
  readonly priorityId: string | null;
  readonly incomeStatusId: string | null;
  readonly monthlyIncome: number | null;
  readonly incomeSources: string | null;
  /** FC A2: the standard address (D6: the governorate is required on create) and the two case flags. */
  readonly governorateId: string | null;
  readonly centerId: string | null;
  readonly villageId: string | null;
  readonly benefitsFromFoodBank: boolean | null;
  readonly hasRationCard: boolean | null;
}

/** FC A1 (ERD rule 1): `POST /api/families {family, head, beneficiaries}` - the family and its head (and up to 30 other
 * people) in ONE request, one transaction. */
export interface CreateBeneficiaryCommand {
  readonly family: UpdateBeneficiaryRequest;
  readonly head: FamilyMemberInput;
  readonly beneficiaries: readonly FamilyMemberInput[];
}

/** FC A1 (schema v5 §6): the Arabic words of a family's state (the API's `statusAr`). */
export const FAMILY_STATUS_LABELS: Readonly<Record<FamilyStatus, string>> = {
  Active: 'نشطة',
  Waiting: 'قائمة انتظار',
  Suspended: 'موقوفة',
  Inactive: 'غير نشطة',
};

/** FC A1: `POST /api/families/{id}/status`; the reason is required for every state but Active. */
export interface FamilyStatusRequest {
  readonly status: FamilyStatus;
  readonly reason: string | null;
}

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

/** M9 F5/R7 (B1.2-2): the role-safe `/api/families/lookups/*` echoes —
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

/** BS-A2: `GET /api/beneficiary-priorities` (`Beneficiaries.Settings.Manage`) — `PrioritySummary`. */
export interface PrioritySummary {
  readonly id: string;
  readonly nameAr: string;
  /** 1..1000, unique (409 `Priority.RankTaken`); lower ranks first in `sort=priorityRank`. */
  readonly rank: number;
  readonly colorToken: string;
  readonly isActive: boolean;
}

/** BS-A2: the role-safe picker echo (`/api/families/lookups/priorities`, `Inventory.Beneficiaries.View`). */
export type PriorityLookupItem = PrioritySummary;

/** `POST /api/beneficiary-priorities` (`Beneficiaries.Settings.Manage`). */
export interface CreatePriorityCommand {
  readonly nameAr: string;
  readonly rank: number;
  readonly colorToken: string;
}

/** `PUT /api/beneficiary-priorities/{id}` — deactivating is `isActive: false`; there is no delete (BR-007). */
export interface UpdatePriorityRequest extends CreatePriorityCommand {
  readonly isActive: boolean;
}

/** The list's query (`GET /api/families`): `caseTypeId` matches any of a family's case types; FAM-A2 adds income,
 * orphans, disabled (403 without `Members.Health` — never sent then), education (any active member) and merged-into;
 * `page` is 0-based (no page = the whole list). */
export interface BeneficiaryListQuery {
  readonly includeInactive?: boolean;
  readonly searchText?: string;
  readonly caseTypeId?: string;
  readonly priorityId?: string;
  readonly sort?: 'priorityRank' | 'membersCount' | 'netIncome' | 'openNeedsCost';
  readonly incomeStatusId?: string;
  readonly hasOrphans?: boolean;
  readonly hasDisabledMember?: boolean;
  readonly educationStatusId?: string;
  readonly mergedIntoId?: string;
  /** FC A1 */
  readonly status?: FamilyStatus;
  readonly missingIdentity?: boolean;
  /** FC W3 (A3 list filters). */
  readonly governorateId?: string;
  readonly needRootId?: string;
  readonly hasOpenNeeds?: boolean;
  readonly hasWaitingLines?: boolean;
  readonly researcherOpinion?: string;
  /** FC-FIX-2 (W-H2, plan §4): the rest of the API's list filters. */
  readonly centerId?: string;
  readonly villageId?: string;
  readonly noStandardAddress?: boolean;
  readonly netIncomeMin?: number;
  readonly netIncomeMax?: number;
  readonly incomePerCapitaMin?: number;
  readonly incomePerCapitaMax?: number;
  readonly needCategoryId?: string;
  readonly hasOpenMarriageNeed?: boolean;
  readonly page?: number;
  readonly pageSize?: number;
}

/** BS-A3: `GET /api/families/{id}/attachments` (`Inventory.Beneficiaries.Attachments.View`), newest first, ≤ 50 —
 * `BeneficiaryAttachmentItem`. `uploadedByNameAr` is null when the employee no longer resolves («—», never the id). */
export interface BeneficiaryAttachmentItem {
  readonly id: string;
  readonly title: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly isImage: boolean;
  readonly uploadedByEmployeeId: string;
  readonly uploadedByNameAr: string | null;
  readonly uploadedAtUtc: string;
}

/** BS-A3 limits, the API's own: 50 per beneficiary (409), 10 MB (413), these extensions (400), a title of 1..150. */
export const ATTACHMENT_LIMIT = 50;
export const ATTACHMENT_MAX_MB = 10;
export const ATTACHMENT_TITLE_MAX = 150;
export const ATTACHMENT_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.doc', '.docx', '.xls', '.xlsx'] as const;

/** BS-A4: one row of a 409 `Beneficiary.InUse`'s `usages` (a top-level ProblemDetails member): which module holds how many
 * links of which kind, `cancelled` of them cancelled or rejected (they still block). */
export interface BeneficiaryUsage {
  readonly moduleAr: string;
  readonly kindAr: string;
  readonly count: number;
  readonly cancelled: number;
}

/**
 * FAM-W1: the four family lookups — `/api/{education,work,health,income}-statuses` (admin, `Beneficiaries.Settings.Manage`,
 * rename + activate on the same body, never a delete) and their role-safe pickers
 * `/api/families/lookups/{…}-statuses` (`Inventory.Beneficiaries.View`). One shape for all four
 * (`EducationStatusSummary` … `IncomeStatusLookupItem`).
 */
export type FamilyLookupKind = 'education' | 'work' | 'health' | 'income';

export interface FamilyLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}
