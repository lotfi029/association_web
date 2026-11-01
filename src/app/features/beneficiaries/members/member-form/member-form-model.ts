import type {
  FamilyMemberDto,
  FamilyMemberInput,
  FamilyRelation,
  IdType,
  MemberGender,
} from '@data/beneficiaries/models/family-member.model';
import { todayCairo } from '@util/date';
import { normalizeNationalId, parseNationalId } from '@util/national-id';

/**
 * FAM-W1. The one member form's editable state — every value a string or a flag, exactly as typed, so an error never
 * clears it. `mode` decides the rules the API applies: `add` (a new member, gender required) or `edit` (gender may stay
 * empty: the stored value is kept). `head` fixes the relation to «رب الأسرة».
 */
export interface MemberDraft {
  readonly fullNameAr: string;
  /** FC A1 (E1, rule 3) */
  readonly idType: IdType;
  readonly nickname: string;
  readonly socialStatusId: string;
  readonly relation: FamilyRelation | '';
  readonly relationOther: string;
  readonly gender: MemberGender | '';
  readonly nationalId: string;
  readonly dateOfBirth: string;
  readonly phone: string;
  readonly isOrphan: boolean;
  readonly educationStatusId: string;
  readonly educationDetail: string;
  readonly workStatusId: string;
  readonly occupation: string;
  readonly healthStatusId: string;
  readonly hasDisability: boolean;
  readonly healthNotes: string;
  readonly notes: string;
}

export type MemberFormMode = 'add' | 'edit';

export interface MemberRules {
  readonly mode: MemberFormMode;
  /** The family's head: relation fixed to `Head`. */
  readonly head: boolean;
}

export type MemberField = keyof MemberDraft;

export function emptyMember(head = false): MemberDraft {
  return {
    fullNameAr: '',
    idType: 'NationalId',
    nickname: '',
    socialStatusId: '',
    relation: head ? 'Head' : '',
    relationOther: '',
    gender: '',
    nationalId: '',
    dateOfBirth: '',
    phone: '',
    isOrphan: false,
    educationStatusId: '',
    educationDetail: '',
    workStatusId: '',
    occupation: '',
    healthStatusId: '',
    hasDisability: false,
    healthNotes: '',
    notes: '',
  };
}

/** The form state of a stored member (edit). Health is read as the API sent it — absent (no permission, or null) is empty. */
export function memberDraftOf(m: FamilyMemberDto): MemberDraft {
  return {
    fullNameAr: m.fullNameAr,
    idType: m.idType,
    nickname: m.nickname ?? '',
    socialStatusId: m.socialStatus?.id ?? '',
    relation: m.relation,
    relationOther: m.relationOther ?? '',
    gender: m.gender ?? '',
    nationalId: m.nationalId ?? '',
    dateOfBirth: m.dateOfBirth ?? '',
    phone: m.phone ?? '',
    isOrphan: m.isOrphan,
    educationStatusId: m.educationStatus?.id ?? '',
    educationDetail: m.educationDetail ?? '',
    workStatusId: m.workStatus?.id ?? '',
    occupation: m.occupation ?? '',
    healthStatusId: m.healthStatus?.id ?? '',
    hasDisability: m.hasDisability ?? false,
    healthNotes: m.healthNotes ?? '',
    notes: m.notes ?? '',
  };
}

/**
 * The client-side checks — only the input shape the API's validator also checks (name, relation, «أخرى» text, gender on
 * add). Uniqueness, head rules and blockers are the server's. Returns a message per field (empty = valid).
 */
export function memberErrors(d: MemberDraft, rules: MemberRules): Partial<Record<MemberField, string>> {
  const errors: Partial<Record<MemberField, string>> = {};
  if (!d.fullNameAr.trim()) errors.fullNameAr = 'اسم الفرد مطلوب.';
  if (!rules.head) {
    if (!d.relation) errors.relation = 'اختر صلة القرابة.';
    else if (d.relation === 'Head') errors.relation = 'لا تُختار «رب الأسرة» هنا.';
    else if (d.relation === 'Other' && !d.relationOther.trim()) errors.relationOther = 'اكتب صلة القرابة عند اختيار «أخرى».';
  }
  // FC A1 (ERD rule 3): the same identity rule as the API's IdentityRules.
  if (!d.nationalId.trim()) {
    errors.nationalId = 'رقم الهوية مطلوب.';
  } else if (d.idType === 'NationalId') {
    const parsed = parseNationalId(d.nationalId, todayCairo());
    if (parsed.error) errors.nationalId = `الرقم القومي غير صحيح: ${parsed.error}.`;
  } else {
    if (!d.dateOfBirth) errors.dateOfBirth = 'تاريخ الميلاد مطلوب لجواز السفر أو بطاقة اللاجئ.';
    else if (d.dateOfBirth > todayCairo()) errors.dateOfBirth = 'تاريخ الميلاد في المستقبل.';
    if (!d.gender) errors.gender = 'النوع مطلوب لجواز السفر أو بطاقة اللاجئ.';
  }
  void rules.mode;
  return errors;
}

export function hasMemberErrors(d: MemberDraft, rules: MemberRules): boolean {
  return Object.keys(memberErrors(d, rules)).length > 0;
}

const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/**
 * The API body. Without `Members.Health` the three health fields are not sent at all (the API would ignore them; the
 * web never sends health data it can't see). The national id is sent as typed — the server normalises it.
 */
export function toMemberInput(d: MemberDraft, rules: MemberRules, canHealth: boolean): FamilyMemberInput {
  const relation: FamilyRelation = rules.head ? 'Head' : (d.relation || 'Other');
  const base: FamilyMemberInput = {
    fullNameAr: d.fullNameAr.trim(),
    idType: d.idType,
    nickname: blank(d.nickname),
    socialStatusId: d.socialStatusId || null,
    relation,
    relationOther: relation === 'Other' ? blank(d.relationOther) : null,
    // FC A1: a national id derives the date of birth and gender (the API ignores sent values) - send them only for 2/3.
    gender: d.idType === 'NationalId' ? null : d.gender || null,
    nationalId: blank(d.nationalId),
    dateOfBirth: d.idType === 'NationalId' ? null : d.dateOfBirth || null,
    phone: blank(d.phone),
    isOrphan: d.isOrphan,
    educationStatusId: d.educationStatusId || null,
    educationDetail: blank(d.educationDetail),
    workStatusId: d.workStatusId || null,
    occupation: blank(d.occupation),
    notes: blank(d.notes),
  };
  if (!canHealth) return base;
  return { ...base, healthStatusId: d.healthStatusId || null, hasDisability: d.hasDisability, healthNotes: blank(d.healthNotes) };
}

/** Indexes (in the given list) of the drafts whose normalised national id repeats another's — where to place 400
 * `FamilyMember.NationalIdRepeated` (the server found it; this only locates the fields). */
export function repeatedNationalIdIndexes(drafts: readonly MemberDraft[]): readonly number[] {
  const seen = new Map<string, number[]>();
  drafts.forEach((d, i) => {
    const id = normalizeNationalId(d.nationalId);
    if (id) seen.set(id, [...(seen.get(id) ?? []), i]);
  });
  return [...seen.values()].filter((list) => list.length > 1).flat().sort((a, b) => a - b);
}
