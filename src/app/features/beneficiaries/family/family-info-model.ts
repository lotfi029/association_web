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
