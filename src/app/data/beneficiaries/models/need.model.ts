/** NWF (association_docs needs-workflow 04-api): the needs tree, one need = one item with a type, its documents, expense
 *  lines → needs and the waiting list. The old need lines are gone (the API answers 410). */
import type { PriorityRef } from '@data/reference/models/master-data.model';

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

/** The kind fixed at create (04): an inventory need is Issue, or Lending when its item is lendable. */
export type NeedKind = 'Issue' | 'Lending' | 'Finance';
/** The create window's two choices (`NeedInput.kind`); the server picks Issue / Lending from the item. */
export type NeedType = 'Inventory' | 'Finance';
export type NeedStatus = 'Draft' | 'Completed' | 'Cancelled' | 'Reversed' | 'Returned';
/** Live tags, computed by the server on read (01-product "Tags"). */
export type NeedTag = 'Available' | 'Unavailable' | 'Buying' | 'Incomplete' | 'AwaitingCompletion' | 'PartlyReturned';
/** A lending need's period (`NeedLendingPeriod`): open-ended or a fixed term set when the lending is made. */
export type LendingPeriod = 'Open' | 'Fixed';

/** `NeedDto`. `amount` is null for a caller without Finance.Transactions.View (show «—», never 0). */
export interface NeedDto {
  readonly id: string;
  readonly number: string;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly categoryId: string;
  readonly categoryAr: string;
  readonly categoryPathAr: string;
  readonly rootId: string;
  readonly isSensitive: boolean;
  readonly kind: NeedKind;
  readonly kindAr: string;
  readonly itemId: string | null;
  readonly itemNameAr: string | null;
  readonly unitNameAr: string | null;
  readonly quantity: number | null;
  readonly warehouseId: string | null;
  readonly receiverName: string | null;
  readonly receiverNationalId: string | null;
  readonly receiverPhone: string | null;
  readonly periodType: string | null;
  readonly amount: number | null;
  readonly accountId: string | null;
  readonly fundId: string | null;
  readonly expenseCategoryId: string | null;
  readonly description: string | null;
  readonly priority: NeedPriority;
  readonly priorityAr: string;
  readonly neededBy: string | null;
  readonly status: NeedStatus;
  readonly statusAr: string;
  readonly statusDate: string;
  readonly statusReason: string | null;
  readonly completedByDocType: string | null;
  readonly completedByDocId: string | null;
  readonly completedByDocNumber: string | null;
  readonly notes: string | null;
  readonly createdAtUtc: string;
  readonly tags: readonly NeedTag[];
  /** The Arabic names of the fields still missing («بيانات ناقصة»); empty when complete. */
  readonly missing: readonly string[];
  /** D27: the expense line the need was converted from (null when made directly or when the line was deleted). */
  readonly sourceExpenseLine: { readonly id: string; readonly typeNameAr: string } | null;
}

export interface NeedDocument {
  readonly id: string;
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

export interface NeedDetail {
  readonly need: NeedDto;
  readonly documents: readonly NeedDocument[];
}

/** `NeedInput` (create and edit). A final need may change only `notes` (D15). The source expense line is never input. */
export interface NeedInput {
  readonly beneficiaryId: string | null;
  readonly categoryId: string;
  readonly kind: NeedType;
  readonly itemId: string | null;
  readonly quantity: number | null;
  readonly warehouseId: string | null;
  readonly receiverName: string | null;
  readonly receiverNationalId: string | null;
  readonly receiverPhone: string | null;
  readonly periodType: string | null;
  readonly amount: number | null;
  readonly accountId: string | null;
  readonly expenseCategoryId: string | null;
  readonly description: string | null;
  readonly priority: NeedPriority | null;
  readonly neededBy: string | null;
  readonly notes: string | null;
}

export interface NeedCreated {
  readonly id: string;
  readonly number: string;
}

/** D28: what happens to the expense line when it becomes a need. */
export type AfterConvert = 'Keep' | 'CompleteNow' | 'CompleteWithNeed';

export interface ExpenseToNeedLine {
  readonly expenseLineId: string;
  readonly need: NeedInput;
  readonly afterConvert: AfterConvert;
}

/** A refused conversion: the problem's `extensions.rows` (every refused row, by its index in the request). */
export interface ConvertRefusedRow {
  readonly index: number;
  readonly code: string;
}

export type WaitingKind = 'family' | 'beneficiary' | 'need';

export interface WaitingItem {
  readonly kind: WaitingKind;
  readonly familyId: string;
  readonly familyNumber: string;
  readonly familyNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly needId?: string | null;
  readonly needNumber?: string | null;
  readonly categoryAr?: string | null;
  readonly since: string | null;
  readonly reason: string | null;
  readonly daysWaiting: number;
  /** The family's priority (absent when it has none). */
  readonly priority?: PriorityRef | null;
  /** NWF: a need's own priority (needs only). */
  readonly needPriority?: NeedPriority | null;
}

export interface WaitingCounts {
  readonly families: number;
  readonly beneficiaries: number;
  /** NWF (Q1): Draft inventory needs tagged «غير متاح». */
  readonly needs: number;
  readonly total: number;
}

export const NEED_TARGET_LABELS: Readonly<Record<NeedTarget, string>> = { Family: 'المستفيد', Beneficiary: 'فرد', Either: 'أيٌّ منهما' };
