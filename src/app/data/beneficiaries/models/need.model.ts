/** FC W3 (association_api PROGRESS ## A3): the needs tree, needs, lines, documents and the waiting list. */
import type { PriorityRef } from '@data/reference/models/master-data.model';

export type NeedLineStatus = 'Open' | 'Waiting' | 'InProgress' | 'Fulfilled' | 'Cancelled';
export type NeedFrequency = 'OneTime' | 'Monthly' | 'Yearly';
export type NeedPriority = 'Urgent' | 'Normal';
export type NeedTarget = 'Family' | 'Beneficiary' | 'Either';

export interface NeedCategoryNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly nameAr: string;
  readonly level: number;
  readonly target: NeedTarget | null;
  readonly targetAr: string | null;
  readonly isSensitive: boolean;
  readonly minAge: number | null;
  readonly socialStatusIds: readonly string[];
  readonly isSelectable: boolean;
  readonly defaultUnit: string | null;
  readonly defaultUnitCost: number | null;
  readonly sortOrder: number;
  readonly isActive: boolean;
  readonly children: readonly NeedCategoryNode[];
  /** SPM (plan §4.5): «قابل للكفالة» - set on roots only (the rules live on the root); its selectable descendants are the
   *  «نوع الكفالة» options of «إضافة بند كفالة». */
  readonly isSponsorable?: boolean;
}

export interface NeedCategoryRequest {
  readonly parentId: string | null;
  readonly nameAr: string;
  readonly target: NeedTarget | null;
  readonly isSensitive: boolean;
  readonly minAge: number | null;
  readonly socialStatusIds: readonly string[] | null;
  readonly isSelectable: boolean;
  readonly defaultUnit: string | null;
  readonly defaultUnitCost: number | null;
  readonly sortOrder: number | null;
  /** SPM: root only (the API ignores it below a root). */
  readonly isSponsorable: boolean;
}

export interface NeedLine {
  readonly id: string;
  readonly categoryId: string;
  readonly categoryAr: string;
  readonly categoryPathAr: string;
  readonly description: string | null;
  readonly quantity: number;
  readonly unit: string | null;
  readonly unitCost: number;
  readonly totalCost: number;
  readonly frequency: NeedFrequency;
  readonly frequencyAr: string;
  readonly startDate: string | null;
  readonly neededBy: string | null;
  readonly providerOrPlace: string | null;
  readonly priority: NeedPriority;
  readonly priorityAr: string;
  readonly status: NeedLineStatus;
  readonly statusAr: string;
  readonly statusDate: string;
  readonly statusNote: string | null;
  readonly notes: string | null;
}

export interface NeedDocument {
  readonly id: string;
  readonly needLineId: string | null;
  readonly attachmentId: string;
  readonly title: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly isImage: boolean;
  readonly documentTypeId: string;
  readonly documentTypeAr: string;
  readonly documentDate: string | null;
  readonly note: string | null;
}

export interface Need {
  readonly id: string;
  readonly needNumber: string;
  readonly familyId: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly rootId: string;
  readonly rootAr: string;
  readonly isSensitive: boolean;
  readonly status: NeedLineStatus;
  readonly statusAr: string;
  readonly priority: NeedPriority;
  readonly priorityAr: string;
  readonly requestedOn: string;
  readonly oneTimeCost: number;
  readonly monthlyCost: number;
  readonly linesCount: number;
  readonly openLinesCount: number;
  readonly notes: string | null;
  readonly lines: readonly NeedLine[];
  readonly documents: readonly NeedDocument[];
}

export interface NeedLineInput {
  readonly rootId: string;
  readonly beneficiaryId: string | null;
  readonly categoryId: string;
  readonly description: string | null;
  readonly quantity: number | null;
  readonly unit: string | null;
  readonly unitCost: number | null;
  readonly frequency: NeedFrequency;
  readonly startDate: string | null;
  readonly neededBy: string | null;
  readonly providerOrPlace: string | null;
  readonly priority: NeedPriority;
  readonly status: NeedLineStatus | null;
  readonly notes: string | null;
  /** FC-FIX-2 (R-M1, the prototype): an add as Waiting carries the waiting prompt's two marks. */
  readonly markBeneficiaryWaiting?: boolean;
  readonly markFamilyWaiting?: boolean;
}

export type NeedLineEdit = Omit<NeedLineInput, 'rootId' | 'beneficiaryId' | 'status' | 'markBeneficiaryWaiting' | 'markFamilyWaiting'>;

export interface AddNeedLineResult {
  readonly needId: string;
  readonly needNumber: string;
  readonly created: boolean;
  readonly lineId: string;
}

export interface NeedLineStatusRequest {
  readonly status: NeedLineStatus;
  readonly note: string | null;
  readonly markBeneficiaryWaiting?: boolean;
  readonly markFamilyWaiting?: boolean;
}

export type WaitingKind = 'family' | 'beneficiary' | 'line';

export interface WaitingItem {
  readonly kind: WaitingKind;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly needId?: string | null;
  readonly needLineId?: string | null;
  readonly needNumber?: string | null;
  readonly categoryAr?: string | null;
  readonly since: string | null;
  readonly reason: string | null;
  readonly daysWaiting: number;
  /** FC-FIX-2: the family's priority (absent when it has none). */
  readonly priority?: PriorityRef | null;
  /** FC-FIX-2: a line's own priority (lines only) - the line list's first order. */
  readonly linePriority?: NeedPriority | null;
}

export interface WaitingCounts {
  readonly families: number;
  readonly beneficiaries: number;
  readonly lines: number;
  readonly total: number;
}

/** The Arabic words of a line's status, frequency and priority (the API's `*Ar`, schema v5 §6) — for the selects. */
export const NEED_LINE_STATUS_LABELS: Readonly<Record<NeedLineStatus, string>> = {
  Open: 'مفتوح',
  Waiting: 'انتظار',
  InProgress: 'قيد التنفيذ',
  Fulfilled: 'تم',
  Cancelled: 'ملغى',
};
export const NEED_FREQUENCY_LABELS: Readonly<Record<NeedFrequency, string>> = { OneTime: 'مرة واحدة', Monthly: 'شهري', Yearly: 'سنوي' };
export const NEED_PRIORITY_LABELS: Readonly<Record<NeedPriority, string>> = { Urgent: 'عاجل', Normal: 'عادي' };
export const NEED_TARGET_LABELS: Readonly<Record<NeedTarget, string>> = { Family: 'المستفيد', Beneficiary: 'فرد', Either: 'أيٌّ منهما' };
