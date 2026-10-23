import type { BeneficiarySummary, UpdateBeneficiaryRequest } from '@data/beneficiaries/models/beneficiary.model';
import { isMoney } from '@util/money';

/** BS-A2: a family holds 1..10 case types. */
export const CASE_TYPES_MIN = 1;
export const CASE_TYPES_MAX = 10;

/** FAM-W1: the family-level fields as typed (create step 1, the «البيانات العامة» edit, a split's new family). */
export interface FamilyInfoDraft {
  readonly fullNameAr: string;
  readonly phone: string;
  readonly socialStatusId: string;
  readonly declaredHouseholdSize: number | null;
  readonly address: string;
  readonly notes: string;
  readonly caseTypeIds: readonly string[];
  readonly priorityId: string;
  readonly incomeStatusId: string;
  readonly monthlyIncome: number | null;
  readonly incomeSources: string;
}

export type FamilyInfoField = keyof FamilyInfoDraft;

export function emptyFamilyInfo(): FamilyInfoDraft {
  return {
    fullNameAr: '',
    phone: '',
    socialStatusId: '',
    declaredHouseholdSize: null,
    address: '',
    notes: '',
    caseTypeIds: [],
    priorityId: '',
    incomeStatusId: '',
    monthlyIncome: null,
    incomeSources: '',
  };
}

export function familyInfoOf(b: BeneficiarySummary): FamilyInfoDraft {
  return {
    fullNameAr: b.fullNameAr,
    phone: b.phone ?? '',
    socialStatusId: b.socialStatusId,
    declaredHouseholdSize: b.declaredHouseholdSize,
    address: b.address ?? '',
    notes: b.notes ?? '',
    caseTypeIds: b.caseTypes.map((c) => c.id),
    priorityId: b.priority?.id ?? '',
    incomeStatusId: b.incomeStatus?.id ?? '',
    monthlyIncome: b.monthlyIncome,
    incomeSources: b.incomeSources ?? '',
  };
}

/** The input-shape checks the API's validator also makes; everything else is the server's. */
export function familyInfoErrors(d: FamilyInfoDraft): Partial<Record<FamilyInfoField, string>> {
  const errors: Partial<Record<FamilyInfoField, string>> = {};
  if (!d.fullNameAr.trim()) errors.fullNameAr = 'اسم الأسرة مطلوب.';
  if (!d.socialStatusId) errors.socialStatusId = 'اختر الحالة الاجتماعية.';
  if (d.caseTypeIds.length < CASE_TYPES_MIN) errors.caseTypeIds = 'اختر نوع حالة واحدًا على الأقل.';
  else if (d.caseTypeIds.length > CASE_TYPES_MAX) errors.caseTypeIds = `أنواع الحالة ${CASE_TYPES_MAX} على الأكثر.`;
  if (d.declaredHouseholdSize !== null && (!Number.isInteger(d.declaredHouseholdSize) || d.declaredHouseholdSize < 0)) {
    errors.declaredHouseholdSize = 'عدد أفراد الأسرة رقم صحيح.';
  }
  if (d.monthlyIncome !== null && (d.monthlyIncome < 0 || !isMoney(d.monthlyIncome))) {
    errors.monthlyIncome = 'الدخل الشهري رقم غير سالب بخانتين عشريتين على الأكثر.';
  }
  return errors;
}

const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());

export function toFamilyRequest(d: FamilyInfoDraft): UpdateBeneficiaryRequest {
  return {
    fullNameAr: d.fullNameAr.trim(),
    phone: blank(d.phone),
    socialStatusId: d.socialStatusId,
    declaredHouseholdSize: d.declaredHouseholdSize,
    address: blank(d.address),
    notes: blank(d.notes),
    caseTypeIds: d.caseTypeIds,
    priorityId: d.priorityId || null,
    incomeStatusId: d.incomeStatusId || null,
    monthlyIncome: d.monthlyIncome,
    incomeSources: blank(d.incomeSources),
  };
}

// ─── FAM-W3a (E1 + D4): a split's new family ─────────────────────────────────────────────────────────────

/** A picker row as the family form reads it: its id, its name and whether it may be newly chosen. */
export interface FamilyLookupRow {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
}

export interface FamilyInfoLookupRows {
  readonly caseTypes: readonly FamilyLookupRow[];
  readonly priorities: readonly FamilyLookupRow[];
  readonly incomes: readonly FamilyLookupRow[];
}

/** The new family's starting values: the source's own, named after the new head; declared size and notes start empty. */
export function splitPrefill(source: BeneficiarySummary, newHeadName: string): FamilyInfoDraft {
  return { ...familyInfoOf(source), fullNameAr: newHeadName, declaredHouseholdSize: null, notes: '' };
}

/**
 * A NEW family may only take active classifications (the API checks them with no "held" set — `Restructure.cs:367`/`:370`):
 * every inactive case type, an inactive priority and an inactive income status are removed, and their names returned
 * for the note «تم استبعاد قيم غير مفعّلة: …». A value the rows don't know is kept (the server decides).
 */
export function dropInactive(d: FamilyInfoDraft, rows: FamilyInfoLookupRows): { readonly draft: FamilyInfoDraft; readonly dropped: readonly string[] } {
  const dropped: string[] = [];
  const inactive = (list: readonly FamilyLookupRow[], id: string): FamilyLookupRow | null => list.find((r) => r.id === id && !r.isActive) ?? null;
  const caseTypeIds = d.caseTypeIds.filter((id) => {
    const row = inactive(rows.caseTypes, id);
    if (row) dropped.push(row.nameAr);
    return !row;
  });
  let { priorityId, incomeStatusId } = d;
  const priority = priorityId ? inactive(rows.priorities, priorityId) : null;
  if (priority) {
    dropped.push(priority.nameAr);
    priorityId = '';
  }
  const income = incomeStatusId ? inactive(rows.incomes, incomeStatusId) : null;
  if (income) {
    dropped.push(income.nameAr);
    incomeStatusId = '';
  }
  return { draft: { ...d, caseTypeIds, priorityId, incomeStatusId }, dropped };
}

const DIFF_LABELS: readonly [FamilyInfoField, string][] = [
  ['fullNameAr', 'الاسم'],
  ['phone', 'الهاتف'],
  ['address', 'العنوان'],
  ['socialStatusId', 'الحالة الاجتماعية'],
  ['caseTypeIds', 'أنواع الحالة'],
  ['priorityId', 'الأولوية'],
  ['incomeStatusId', 'حالة الدخل'],
  ['monthlyIncome', 'الدخل الشهري'],
  ['incomeSources', 'مصادر الدخل'],
];

/** The labels of the fields where the new family differs from its source — the review's «يختلف عن الأسرة الأصلية». */
export function familyInfoDiff(d: FamilyInfoDraft, source: BeneficiarySummary): readonly string[] {
  const s = familyInfoOf(source);
  const same = (k: FamilyInfoField): boolean => {
    const a = d[k];
    const b = s[k];
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x) => b.includes(x));
    if (typeof a === 'string' && typeof b === 'string') return a.trim() === b.trim();
    return a === b;
  };
  return DIFF_LABELS.filter(([k]) => !same(k)).map(([, label]) => label);
}
