/**
 * FC W2 (association_api PROGRESS ## A2): the case-study data — the lookup lists (governorates, centres, villages, income /
 * expense / document types), the family's income and expense lines, housing and research.
 */
import type { NeedKind, NeedStatus } from './need.model';

export type CaseLookupKind = 'governorates' | 'centers' | 'villages' | 'income-types' | 'expense-types' | 'document-types';

/** One lookup row. `parentId`: a centre's governorate, a village's centre. `code`: a governorate's national-id code. */
export interface CaseLookupItem {
  readonly id: string;
  readonly nameAr: string;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly parentId: string | null;
  readonly code: string | null;
  /** The need category an expense type suggests (null for the other lists, or when none is set). */
  readonly needCategoryId: string | null;
}

export interface CaseLookupRequest {
  readonly nameAr: string;
  readonly sortOrder?: number | null;
  readonly parentId?: string | null;
  readonly code?: string | null;
  readonly needCategoryId?: string | null;
  readonly isActive?: boolean | null;
}

export type MoneyKind = 'incomes' | 'expenses';

/** D28: an expense line's state; a completed line no longer counts in the family's expenses. */
export type ExpenseLineStatus = 'Open' | 'Completed';

/** D27: a need made from an expense line. A health-hidden need is absent for a reader without Members.Health; a finance
 * need's `amount` is null without Finance.Transactions.View. */
export interface ExpenseLineNeed {
  readonly id: string;
  readonly number: string;
  readonly kind: NeedKind;
  readonly status: NeedStatus;
  readonly amount: number | null;
}

/** One income or expense line. `isRestricted`: a pre-NWF line tied to a medical need line and the caller has no
 * `Members.Health` — its note is hidden, and a save keeps it as stored. Expense lines also carry `status`, `statusDate`
 * and `needs` (D26-D28); income lines never do. */
export interface MoneyLine {
  readonly id: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly typeId: string;
  readonly typeAr: string;
  readonly amount: number;
  readonly note: string | null;
  readonly isRestricted: boolean;
  readonly status?: ExpenseLineStatus;
  readonly statusDate?: string | null;
  readonly needs?: readonly ExpenseLineNeed[];
}

export interface FamilyMoney {
  readonly lines: readonly MoneyLine[];
  readonly total: number;
}

export interface MoneyLineInput {
  readonly id: string | null;
  readonly beneficiaryId: string | null;
  readonly typeId: string;
  readonly amount: number;
  readonly note: string | null;
}

/** A place a family's address can name; the levels below the one found are null. */
export interface AddressPlace {
  readonly governorateId: string;
  readonly governorateAr: string;
  readonly centerId: string | null;
  readonly centerAr: string | null;
  readonly villageId: string | null;
  readonly villageAr: string | null;
}

export interface Housing {
  readonly dwellingType: string | null;
  readonly dwellingTypeAr: string | null;
  readonly tenure: string | null;
  readonly tenureAr: string | null;
  readonly floorsCount: number | null;
  readonly roomsCount: number | null;
  readonly bathroom: string | null;
  readonly bathroomAr: string | null;
  readonly roof: string | null;
  readonly roofAr: string | null;
  readonly walls: string | null;
  readonly wallsAr: string | null;
  readonly flooring: string | null;
  readonly flooringAr: string | null;
  readonly paint: string | null;
  readonly paintAr: string | null;
  readonly overallCondition: string | null;
  readonly overallConditionAr: string | null;
  readonly notes: string | null;
}

export interface HousingRequest {
  readonly dwellingType: string | null;
  readonly tenure: string | null;
  readonly floorsCount: number | null;
  readonly roomsCount: number | null;
  readonly bathroom: string | null;
  readonly roof: string | null;
  readonly walls: string | null;
  readonly flooring: string | null;
  readonly paint: string | null;
  readonly overallCondition: string | null;
  readonly notes: string | null;
}

export interface Research {
  readonly researcherName: string | null;
  readonly researchDate: string | null;
  readonly researcherOpinion: string | null;
  readonly researcherOpinionAr: string | null;
  readonly aidInKind: boolean;
  readonly aidCash: boolean;
  readonly researcherNotes: string | null;
  readonly reviewerName: string | null;
  readonly reviewDate: string | null;
  readonly reviewerNotes: string | null;
}

export type ResearchRequest = Omit<Research, 'researcherOpinionAr'>;

/** The Arabic words of the housing and research choices (the API's `*Ar` fields, schema v5 §6) — for the selects. */
export const HOUSING_CHOICES: Readonly<Record<keyof Pick<HousingRequest, 'dwellingType' | 'tenure' | 'bathroom' | 'roof' | 'walls' | 'flooring' | 'paint' | 'overallCondition'>, readonly (readonly [string, string])[]>> = {
  dwellingType: [['Apartment', 'شقة'], ['House', 'منزل'], ['Hut', 'عشة']],
  tenure: [['Owned', 'ملك'], ['Rented', 'إيجار'], ['Inherited', 'ورثة'], ['StateLand', 'أملاك دولة'], ['Shared', 'مشترك']],
  bathroom: [['Private', 'مستقل'], ['Shared', 'مشترك'], ['None', 'لا يوجد']],
  roof: [['Concrete', 'خرسانة'], ['Wood', 'خشب'], ['Reed', 'بوص'], ['None', 'بدون']],
  walls: [['RedBrick', 'طوب أحمر'], ['Block', 'بلوك'], ['Plastered', 'محارة']],
  flooring: [['Ceramic', 'سيراميك'], ['Tiles', 'بلاط'], ['Cement', 'أسمنت'], ['Mud', 'طين']],
  paint: [['Full', 'دهان كامل'], ['PlasterOnly', 'محارة فقط'], ['None', 'بدون']],
  overallCondition: [['Excellent', 'ممتاز'], ['Good', 'جيد'], ['Modest', 'متواضع'], ['VeryPoor', 'رديء جداً']],
};

export const RESEARCHER_OPINIONS: readonly (readonly [string, string])[] = [
  ['Deserving', 'تستحق'],
  ['NotDeserving', 'لا تستحق'],
  ['NeedsCompletion', 'تحتاج استكمال'],
];
