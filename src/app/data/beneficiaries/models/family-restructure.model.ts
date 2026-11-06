/**
 * FAM-W2. Restructuring a family — head change, move / split, merge — and its history, read verbatim from association_api
 * `Beneficiaries.Contracts/Beneficiaries/FamilyRestructureContracts.cs`, `Domain/FamilyEnums.cs` and
 * `Endpoints/FamilyRestructureEndpoints.cs` (families branch @ 48d1c31). Every write route is
 * `Inventory.Beneficiaries.Restructure`; `GET /events` is `View`.
 */
import type { FamilyRelation } from './family-member.model';

/** `FamilyReasonKind` — every structural change needs one, plus a 3..500 character text. */
export type FamilyReasonKind = 'Death' | 'Divorce' | 'Marriage' | 'Travel' | 'Disability' | 'DataCorrection' | 'Other';

/** The API's own words (`FamilyLabels.ReasonAr`), in declaration order. */
export const REASON_KIND_LABELS: Readonly<Record<FamilyReasonKind, string>> = {
  Death: 'وفاة',
  Divorce: 'طلاق / انفصال',
  Marriage: 'زواج',
  Travel: 'سفر',
  Disability: 'عجز',
  DataCorrection: 'تصحيح بيانات',
  Other: 'أخرى',
};

export const REASON_TEXT_MIN = 3;
export const REASON_TEXT_MAX = 500;

/** `RelationInput` — a member's relation to the (new) head; never `Head`; `Other` needs `relationOther`. */
export interface RelationInput {
  readonly beneficiaryId: string;
  readonly relation: FamilyRelation;
  readonly relationOther: string | null;
}

export type OldHeadStatus = 'StaysMember' | 'Deceased' | 'Left';

export const OLD_HEAD_STATUS_LABELS: Readonly<Record<OldHeadStatus, string>> = {
  StaysMember: 'يبقى فردًا',
  Deceased: 'متوفى',
  Left: 'ترك الأسرة',
};

/** `POST /api/families/{familyId}/head` → 204. `relations` covers EVERY other active member (the old head
 * included), relative to the new head — a missing row is 400 `Family.RelationsIncomplete`. */
export interface ChangeHeadRequest {
  readonly newHeadMemberId: string;
  readonly oldHeadStatus: OldHeadStatus;
  readonly reasonKind: FamilyReasonKind;
  readonly reasonText: string;
  readonly relations: readonly RelationInput[];
  readonly updateFamilyName: boolean;
  readonly statusDate: string | null;
}

/** `NewFamilyInput` — the general fields of the family a split creates; `headMemberId` is one of the moved members. */
export interface NewFamilyInput {
  /** FC A1: the new family's name; the social status is personal (it stays on each moved person). */
  readonly nameAr: string;
  readonly phone: string | null;
  readonly declaredHouseholdSize: number | null;
  readonly address: string | null;
  readonly notes: string | null;
  readonly caseTypeIds: readonly string[];
  readonly priorityId: string | null;
  readonly incomeStatusId: string | null;
  readonly monthlyIncome: number | null;
  readonly incomeSources: string | null;
  readonly headMemberId: string;
}

/** Exactly one of the two. */
export interface MoveTarget {
  readonly existingFamilyId: string | null;
  readonly newFamily: NewFamilyInput | null;
}

/** `POST /{familyId}/members/move` → `MoveResult`. `relations`: every moved member except a split's new head;
 * moving the source's head needs `sourceNewHeadId` + `sourceRelations` for every member who stays. */
export interface MoveMembersRequest {
  readonly beneficiaryIds: readonly string[];
  readonly target: MoveTarget;
  readonly relations: readonly RelationInput[];
  readonly sourceNewHeadId: string | null;
  readonly sourceRelations: readonly RelationInput[] | null;
  readonly reasonKind: FamilyReasonKind;
  readonly reasonText: string;
}

export interface MoveResult {
  readonly targetFamilyId: string;
  readonly targetFamilyNumber: string;
}

/** `POST /{familyId}/merge` → 204. `relations` covers every active member of the source, relative to the TARGET's head. */
export interface MergeRequest {
  readonly intoFamilyId: string;
  readonly relations: readonly RelationInput[];
  readonly reasonKind: FamilyReasonKind;
  readonly reasonText: string;
}

/** `FamilyRestructureBlocker` (`GET /{familyId}/restructure-blockers`, also the 409s' `blockers[]` extension). */
export type RestructureBlockerCode = 'openLoan' | 'pendingPayee' | 'draftDistribution' | 'draftReturn' | 'draftMealLine';

export interface RestructureBlocker {
  readonly code: RestructureBlockerCode | string;
  readonly moduleAr: string;
  readonly kindAr: string;
  readonly count: number;
}

export type FamilyEventKind =
  | 'HeadChanged'
  | 'MembersMovedOut'
  | 'MembersMovedIn'
  | 'Split'
  | 'MergedInto'
  | 'MergedFrom'
  | 'MemberStatusChanged';

/** `FamilyEventDto` — newest first. `payload` is the stored jsonb: read only the keys `event-summary.ts` knows. */
export interface FamilyEvent {
  readonly id: string;
  readonly kind: FamilyEventKind | string;
  readonly kindAr: string;
  readonly reasonKind: string;
  readonly reasonAr: string;
  readonly reasonText: string;
  readonly payload: unknown;
  readonly actorId: string | null;
  readonly actorNameAr: string | null;
  readonly atUtc: string;
  /** LR (D-L5): `lending` for the lending events, `structure` for the rest; absent from older payloads. */
  readonly category?: 'lending' | 'structure';
  readonly categoryAr?: string;
}
