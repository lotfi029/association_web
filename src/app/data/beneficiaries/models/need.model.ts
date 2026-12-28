/** NWF (association_docs needs-workflow 04-api): the needs tree, one need = one item with a type, its documents, expense
 *  lines → needs and the waiting list. The old need lines are gone (the API answers 410). */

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
  /** N4 «المتاح»: free stock of a Draft inventory need's item across every family warehouse (units for a lending); null
   *  otherwise. */
  readonly freeQty?: number | null;
  /** N4 «منتظرون على الصنف»: the Draft inventory needs on the same item (the caller's visible ones). */
  readonly waitingOnItem?: number | null;
  /** Whose turn the need is for the signed-in user (the work list's tabs). */
  readonly turn: NeedTurn;
  /** Whom it waits for when the turn is `Other`. */
  readonly waitsFor: 'Stock' | 'Finance' | 'Data' | null;
}

/** «ما يمكنني تنفيذه الآن» / «يحتاج خطوة مني» / «بانتظار غيري» / «منتهية». */
export type NeedTurn = 'Now' | 'Step' | 'Other' | 'Done';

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

/** N4: the need window's stock card (Draft inventory needs only). */
export interface NeedStockCard {
  readonly freeQty: number;
  readonly freeUnits: number;
  readonly warehouses: readonly { readonly warehouseId: string; readonly warehouseNameAr: string; readonly freeQty: number; readonly freeUnits: number }[];
  readonly openOrderNumbers: readonly string[];
}

export type NeedDocType = 'StockIssue' | 'Lending' | 'PurchaseOrder' | 'Expense';

/** N4: a document made from the need (Finance status: Draft | Posted | Reversed | Cancelled | Rejected). */
export interface NeedMadeDocument {
  readonly module: 'Inventory' | 'Finance';
  readonly docType: NeedDocType;
  readonly id: string;
  readonly number: string;
  readonly status: string;
}

export interface NeedDetail {
  readonly need: NeedDto;
  readonly documents: readonly NeedDocument[];
  readonly stock?: NeedStockCard | null;
  readonly madeDocuments?: readonly NeedMadeDocument[] | null;
}

/** N4 `GET /api/needs` filters (the facets take the same). */
export interface NeedBoardFilter {
  readonly familyId?: string | null;
  readonly beneficiaryId?: string | null;
  readonly kind?: NeedKind | 'Inventory' | null;
  readonly status?: NeedStatus | null;
  readonly tag?: NeedTag | null;
  readonly itemId?: string | null;
  readonly priority?: NeedPriority | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly search?: string | null;
  readonly turn?: NeedTurn | null;
}

/** N4 `GET /api/needs/facets`: status, tag and turn ignore their own filter. */
export interface NeedFacets {
  readonly byStatus: Readonly<Record<NeedStatus, number>>;
  readonly total: number;
  readonly available: number;
  readonly unavailable: number;
  readonly buying: number;
  readonly incomplete: number;
  readonly awaitingCompletion: number;
  readonly completedThisMonth: number;
  readonly byTurn: Readonly<Record<NeedTurn, number>>;
}

/** N2/N3 presses (`…/from-needs`). */
export type NeedPressKind = 'issue' | 'lend' | 'buy' | 'spend';

export interface NeedPressDocument {
  readonly docType: NeedDocType;
  readonly id: string;
  readonly number: string;
  readonly status: string;
  readonly needIds: readonly string[];
}

/** A need the press did not act on; `number` is null for a need the caller can't read. */
export interface NeedPressRefusal {
  readonly needId: string;
  readonly number: string | null;
  readonly code: string;
  readonly detail: string;
  readonly extensions?: Readonly<Record<string, unknown>> | null;
}

/** A need «عكس» reverses; one the caller can't read is `hidden` with nothing else. */
export interface NeedUndoNeed {
  readonly id: string | null;
  readonly number: string | null;
  readonly hidden: boolean;
  readonly itemId: string | null;
  readonly quantity: number | null;
  readonly amount: number | null;
}

/** `…/undo-need` and its preview: every document and need reversed together. `finishes` false: the reversal stays a Draft. */
export interface NeedUndoResult {
  readonly documents: readonly { readonly docType: NeedDocType; readonly id: string; readonly number: string }[];
  readonly needs: readonly NeedUndoNeed[];
  readonly finishes: boolean;
  /** The Draft reversal already there, or the one just made. */
  readonly waitingNumber: string | null;
}

export interface NeedPressResult {
  readonly made: readonly NeedPressDocument[];
  readonly refused: readonly NeedPressRefusal[];
}

/** One document a press would make (`…/from-needs/preview`). Stock documents carry the warehouse and `lines`; an expense
 *  carries the account, the amount and `needIds`. */
export interface NeedPressPlan {
  readonly docType: NeedDocType;
  /** Finished in the press; false = it stays a Draft. */
  readonly finishes: boolean;
  /** The only thing that keeps the caller from finishing it (null for none). */
  readonly requiredFile?: 'DistributionProof' | 'Pledge' | null;
  readonly warehouseId?: string;
  readonly warehouseNameAr?: string;
  readonly lines?: readonly { readonly needId: string; readonly qty: number; readonly before: number | null; readonly after: number | null }[];
  readonly accountId?: string;
  readonly accountNameAr?: string;
  readonly categoryNameAr?: string;
  readonly amount?: number;
  readonly before?: number;
  readonly after?: number;
  readonly needIds?: readonly string[];
}

/** `FundShort` of `data/finance/fund-short.ts`, declared here because one data module may not import another's. */
export interface NeedFundShort {
  readonly fundName: string;
  readonly has: number | null;
  readonly needed: number | null;
  readonly missing: number | null;
  readonly after: number | null;
  readonly canTakeRest: boolean;
  readonly canGoBelowZero: boolean;
  readonly reason: 'NoAccess' | 'GeneralShort' | 'IsGeneral' | 'NotPayment' | null;
  readonly generalName: string;
  readonly generalHas: number | null;
  readonly generalAfter: number | null;
  readonly generalBelowZero: boolean;
}

export interface NeedPressPreview {
  /** Money needs: their fund lacks money for the total; the fields of 409 `Finance.FundShort` (association_docs#157). */
  readonly fundShort?: NeedFundShort | null;
  readonly planned: readonly NeedPressPlan[];
  readonly refused: readonly NeedPressRefusal[];
  /** Stock presses: the warehouses the caller may choose. */
  readonly warehouses?: readonly { readonly id: string; readonly nameAr: string }[] | null;
}

/** The answer to a short fund, sent with a money press or its reversal. */
export interface NeedFundConsent {
  readonly missing: number;
  readonly fromGeneral: boolean;
  readonly generalBelowZero?: boolean;
}

/** The confirmation's choice per need, in place of the need's own warehouse or account. */
export interface NeedPressChoices {
  readonly warehouses?: readonly { readonly needId: string; readonly warehouseId: string }[];
  readonly accounts?: readonly { readonly needId: string; readonly accountId: string }[];
  readonly consent?: NeedFundConsent;
}

/** N3/N5 chips on another module's document window: a hidden need has no id and no number («احتياج محجوب»). */
export interface DocumentNeedChip {
  readonly id: string | null;
  readonly number: string | null;
  readonly hidden: boolean;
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

/** `GET /api/needs/defaults`: what a need starts with when the form sends none; names only, null = none set. */
export interface NeedDefaults {
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly accountId: string | null;
  readonly accountNameAr: string | null;
  readonly expenseCategoryId: string | null;
  readonly expenseCategoryNameAr: string | null;
}

/** `GET /api/inventory/needs/supply`: what each warehouse can give of an item now (`freeUnits` for a lendable one). */
export interface NeedItemStock {
  readonly itemId: string;
  readonly warehouses: readonly { readonly warehouseId: string; readonly freeQty: number; readonly freeUnits: number }[];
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

export const NEED_TARGET_LABELS: Readonly<Record<NeedTarget, string>> = { Family: 'المستفيد', Beneficiary: 'فرد', Either: 'أيٌّ منهما' };
