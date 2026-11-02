/**
 * FAM-W1. A family's members — read verbatim from association_api `Beneficiaries.Contracts/Beneficiaries/
 * FamilyMemberContracts.cs`, `Beneficiaries.Domain/FamilyEnums.cs` and `Endpoints/FamilyMemberEndpoints.cs`
 * (families branch @ 48d1c31).
 */

/** `FamilyRelation` (the enum names on the wire), relative to the family's CURRENT head. `Other` needs `relationOther`. */
export type FamilyRelation =
  | 'Head'
  | 'Husband'
  | 'Wife'
  | 'Son'
  | 'Daughter'
  | 'Father'
  | 'Mother'
  | 'Brother'
  | 'Sister'
  | 'Grandson'
  | 'Granddaughter'
  | 'Other';

/** The API's own words (`FamilyLabels.RelationAr`). */
export const RELATION_LABELS: Readonly<Record<FamilyRelation, string>> = {
  Head: 'رب الأسرة',
  Husband: 'زوج',
  Wife: 'زوجة',
  Son: 'ابن',
  Daughter: 'ابنة',
  Father: 'أب',
  Mother: 'أم',
  Brother: 'أخ',
  Sister: 'أخت',
  Grandson: 'حفيد',
  Granddaughter: 'حفيدة',
  Other: 'أخرى',
};

/** Every relation a member other than the head can hold (`Head` is refused there — 400 `RelationHeadNotAllowed`). */
export const NON_HEAD_RELATIONS: readonly FamilyRelation[] = [
  'Wife',
  'Husband',
  'Son',
  'Daughter',
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Grandson',
  'Granddaughter',
  'Other',
];

export type MemberGender = 'Male' | 'Female';

export const GENDER_LABELS: Readonly<Record<MemberGender, string>> = { Male: 'ذكر', Female: 'أنثى' };

/** `MemberStatus`: a member is never deleted in normal use — death or leaving is a status with a date and a reason. */
export type MemberStatus = 'Active' | 'Deceased' | 'Left';

export const MEMBER_STATUS_LABELS: Readonly<Record<MemberStatus, string>> = {
  Active: 'نشط',
  Deceased: 'متوفى',
  Left: 'ترك الأسرة',
};

/** `FamilyMemberInput` — one member to add or edit. `gender` is required on add (optional on edit: empty keeps the
 * stored value). The three health fields are applied only with `Inventory.Beneficiaries.Members.Health`; the web
 * never sends them without it. */
/** FC A1 (decision E1): how a person is identified. A national id derives the date of birth and gender; the other two
 * need them typed. */
export type IdType = 'NationalId' | 'Passport' | 'RefugeeCard';

export const ID_TYPE_LABELS: Readonly<Record<IdType, string>> = {
  NationalId: 'رقم قومي',
  Passport: 'جواز سفر',
  RefugeeCard: 'بطاقة لاجئ',
};

export interface FamilyMemberInput {
  readonly fullNameAr: string;
  /** FC A1: default `NationalId`. */
  readonly idType?: IdType;
  readonly nickname?: string | null;
  /** FC A1 (S1): the social status is personal. */
  readonly socialStatusId?: string | null;
  readonly relation: FamilyRelation;
  readonly relationOther: string | null;
  readonly gender: MemberGender | null;
  readonly nationalId: string | null;
  readonly dateOfBirth: string | null;
  readonly phone: string | null;
  readonly isOrphan: boolean;
  readonly educationStatusId: string | null;
  readonly educationDetail: string | null;
  readonly workStatusId: string | null;
  readonly occupation: string | null;
  readonly healthStatusId?: string | null;
  readonly hasDisability?: boolean | null;
  readonly healthNotes?: string | null;
  readonly notes: string | null;
}

export interface LookupRef {
  readonly id: string;
  readonly nameAr: string;
}

/** `FamilyMemberDto`. `identityComplete` false = the id doesn't parse (a warning, never a rejection); `age` is whole
 * years today. The health fields are omitted for a caller without `Members.Health` AND whenever they are null — decide
 * by the permission, never by the key. */
export interface FamilyMemberDto {
  readonly id: string;
  readonly familyId: string;
  readonly beneficiaryNumber: string;
  readonly fullNameAr: string;
  readonly relation: FamilyRelation;
  readonly relationAr: string;
  readonly relationOther: string | null;
  readonly isHead: boolean;
  readonly nickname: string | null;
  readonly idType: IdType;
  readonly idTypeAr: string;
  readonly gender: MemberGender | null;
  readonly nationalId: string | null;
  /** FC A1: false = a row from before the identity rule (no or an invalid number) - completed on its next edit. */
  readonly identityComplete: boolean;
  readonly dateOfBirth: string | null;
  readonly ageYears: number | null;
  readonly socialStatus: LookupRef | null;
  readonly phone: string | null;
  readonly isOrphan: boolean;
  readonly educationStatus: LookupRef | null;
  readonly educationDetail: string | null;
  readonly workStatus: LookupRef | null;
  readonly occupation: string | null;
  readonly healthStatus?: LookupRef | null;
  readonly hasDisability?: boolean | null;
  readonly healthNotes?: string | null;
  readonly status: MemberStatus;
  readonly statusAr: string;
  readonly statusDate: string | null;
  readonly statusReason: string | null;
  /** FC A1 (rule 12): the person's own waiting flag. */
  readonly isWaiting: boolean;
  readonly waitingSince: string | null;
  readonly waitingReason: string | null;
  readonly notes: string | null;
}

/** FC A1: `POST /api/families/{familyId}/beneficiaries/{id}/waiting`. */
export interface SetWaitingRequest {
  readonly isWaiting: boolean;
  readonly reason: string | null;
}

/** `POST /members/{id}/status` — `reason` 3..500; `reasonKind` goes on the family's history event. */
export interface ChangeMemberStatusRequest {
  readonly status: MemberStatus;
  readonly date: string | null;
  readonly reason: string;
  readonly reasonKind: string | null;
}

/** One row of 409 `FamilyMember.HasLiveSponsorship`'s `liveUsages` extension. */
export interface LiveMemberUsage {
  readonly moduleAr: string;
  readonly kindAr: string;
  readonly count: number;
  readonly numbers: readonly string[];
}

/** 409 `FamilyMember.NationalIdTaken`'s `existingMember` extension (args in the same order). */
export interface ExistingMemberRef {
  readonly beneficiaryNumber: string;
  readonly memberName: string;
  readonly relationAr: string;
  readonly familyNumber: string;
  readonly familyName: string;
  readonly headName: string;
}

/** The API's caps: up to 30 extra members on create (`members[]`). */
export const MAX_CREATE_MEMBERS = 30;
