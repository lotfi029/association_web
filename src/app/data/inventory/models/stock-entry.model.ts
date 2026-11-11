/**
 * INV2-S7. The stock entry (one movement document) and its reads — read verbatim from
 * `Inventory.Contracts/StockEntries/StockEntryContracts.cs` and `StockSourceContracts.cs` (INV2 plan §2.7). JSON is
 * camelCase; type, purpose, status and stock source travel as their enum names.
 */

export type StockEntryType = 'Receipt' | 'Issue' | 'Transfer';

/** Plan §2.2: Receipt → Donation, Purchase, FamilyReturn, KitchenReturn (system only); Issue → Family, Kitchen,
 * SupplierReturn, InternalUse, Loss; Transfer → Transfer. */
export type StockEntryPurpose =
  | 'Donation'
  | 'Purchase'
  | 'FamilyReturn'
  | 'KitchenReturn'
  | 'Family'
  | 'Kitchen'
  | 'SupplierReturn'
  | 'InternalUse'
  | 'Loss'
  | 'Transfer';

export type StockEntryStatus = 'Draft' | 'Submitted' | 'InTransit' | 'Cancelled';

export type StockSource = 'Any' | 'Supplier' | 'Association';

/** `AllowedActions` of the detail read — the buttons the caller may use on this entry, in its state. */
export type StockEntryAction = 'Receive' | 'Edit' | 'Delete' | 'Submit' | 'Cancel' | 'Amend' | 'Attach' | 'Print';

export type StockEntryAttachmentKind = 'Proof' | 'Signature' | 'Other';

/** `StockEntryLineInput`. `batchId` on an Issue/Transfer line = an explicit batch (`Inventory.Batches.OverrideAllocation`);
 * null = automatic (FEFO at submit). On a FamilyReturn line it is the issue's batch. Batch number / expiry / unit value
 * are receipt inputs; `serialNumbers` one per unit of a lendable receipt line. */
export interface StockEntryLineInput {
  readonly productId: string;
  readonly quantity: number;
  readonly batchId?: string | null;
  readonly batchNumber?: string | null;
  readonly expiryDate?: string | null;
  readonly unitValue?: number | null;
  readonly serialNumbers?: readonly string[] | null;
  readonly notes?: string | null;
  /** UOM: the line's unit; null = the item's default unit (the API refuses a line with neither). */
  readonly unitOfMeasureId?: string | null;
}

/** `StockEntryHeaderInput`, shared by create and update. `postingDate` is an ISO date, never in the future. */
export interface StockEntryHeaderInput {
  readonly entryType: StockEntryType;
  readonly purpose: StockEntryPurpose;
  readonly postingDate: string;
  readonly sourceWarehouseId: string | null;
  readonly targetWarehouseId: string | null;
  readonly supplierId: string | null;
  readonly familyId: string | null;
  readonly beneficiaryId: string | null;
  readonly kitchenId: string | null;
  readonly kitchenRequestId: string | null;
  readonly purchaseOrderId: string | null;
  readonly sourceEntryId: string | null;
  readonly stockSource: StockSource | null;
  readonly stockSourceSupplierId: string | null;
  readonly reason: string | null;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
}

/** `POST /api/inventory/stock-entries` body. `submit: true` = Save & Submit in one request (D1). */
export interface CreateStockEntryRequest {
  readonly header: StockEntryHeaderInput;
  readonly lines: readonly StockEntryLineInput[];
  readonly submit: boolean;
}

export interface UpdateStockEntryRequest {
  readonly header: StockEntryHeaderInput;
  readonly lines: readonly StockEntryLineInput[];
}

/** `StockEntryCreated` — create, submit and amend. */
export interface StockEntryCreated {
  readonly id: string;
  readonly number: string;
  readonly status: StockEntryStatus;
}

export interface ReceiveStockEntryItem {
  readonly itemId: string;
  readonly receivedQuantity: number;
}

/** `items: null` = everything as sent; a shortfall needs `reason`. */
export interface ReceiveStockEntryRequest {
  readonly items: readonly ReceiveStockEntryItem[] | null;
  readonly reason: string | null;
}

export interface StockEntrySummary {
  readonly id: string;
  readonly number: string;
  readonly entryType: StockEntryType;
  readonly purpose: StockEntryPurpose;
  readonly status: StockEntryStatus;
  readonly postingDate: string;
  readonly sourceWarehouseId: string | null;
  readonly targetWarehouseId: string | null;
  readonly supplierId: string | null;
  readonly familyId: string | null;
  readonly kitchenId: string | null;
  readonly partyNameAr: string | null;
  readonly lineCount: number;
  readonly totalQuantity: number;
  readonly createdByEmployeeId: string | null;
  readonly createdAtUtc: string;
}

/** `StockEntryPage`: one page plus the per-type counts of the whole filter (the type segment). */
export interface StockEntryPage {
  readonly items: readonly StockEntrySummary[];
  readonly totalCount: number;
  readonly countsByType: Readonly<Record<string, number>>;
}

/** `GET /api/inventory/stock-entries` filters; `page` is 1-based, `pageSize` ≤ 200. */
export interface StockEntryFilters {
  readonly type?: string | null;
  readonly purpose?: string | null;
  readonly status?: string | null;
  readonly warehouseId?: string | null;
  readonly supplierId?: string | null;
  readonly familyId?: string | null;
  readonly kitchenId?: string | null;
  readonly fromDate?: string | null;
  readonly toDate?: string | null;
  readonly q?: string | null;
  readonly page?: number;
  readonly pageSize?: number;
}

/** A user line (`lineNo`) and, after submit, the actual batch rows it became (split rows share `lineNo`). */
export interface StockEntryItemDetail {
  readonly id: string;
  readonly lineNo: number;
  readonly productId: string;
  readonly quantity: number;
  readonly batchId: string | null;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  readonly unitValue: number | null;
  readonly isBatchOverridden: boolean;
  readonly receivedQuantity: number | null;
  readonly serialNumbers: readonly string[] | null;
  readonly notes: string | null;
  /** UOM: the line's/row's own unit (a balance is per item AND unit). */
  readonly unitOfMeasureId?: string | null;
  readonly unitNameAr?: string | null;
  readonly allowsFractions?: boolean | null;
}

export interface StockEntryLedgerRow {
  readonly id: string;
  readonly productId: string;
  readonly warehouseId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly transactionType: string;
  readonly transactionDate: string;
  readonly reversalOfTransactionId: string | null;
}

export interface StockEntryAttachment {
  readonly id: string;
  readonly kind: StockEntryAttachmentKind;
  readonly originalName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly uploadedByEmployeeId: string;
  readonly createdAtUtc: string;
}

export interface StockEntryDetail {
  readonly id: string;
  readonly number: string;
  readonly entryType: StockEntryType;
  readonly purpose: StockEntryPurpose;
  readonly status: StockEntryStatus;
  readonly postingDate: string;
  readonly sourceWarehouseId: string | null;
  readonly targetWarehouseId: string | null;
  readonly supplierId: string | null;
  readonly familyId: string | null;
  readonly beneficiaryId: string | null;
  readonly kitchenId: string | null;
  readonly kitchenRequestId: string | null;
  readonly purchaseOrderId: string | null;
  readonly contributionKindId: string | null;
  readonly sourceEntryId: string | null;
  readonly externalRefType: string | null;
  readonly externalRefId: string | null;
  readonly externalRefNumber: string | null;
  readonly amendedFromId: string | null;
  readonly stockSource: StockSource | null;
  readonly stockSourceSupplierId: string | null;
  readonly reason: string | null;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
  readonly seasonId: string | null;
  readonly createdByEmployeeId: string | null;
  readonly submittedByEmployeeId: string | null;
  readonly submittedAtUtc: string | null;
  readonly receivedOn: string | null;
  readonly receivedByEmployeeId: string | null;
  readonly cancelledByEmployeeId: string | null;
  readonly cancelledAtUtc: string | null;
  readonly cancelReason: string | null;
  readonly items: readonly StockEntryItemDetail[];
  readonly ledger: readonly StockEntryLedgerRow[];
  readonly attachments: readonly StockEntryAttachment[];
  readonly allowedActions: readonly StockEntryAction[];
}

/** `GET …/allocation-preview` — the FEFO rows a quantity would draw now (the form's «المتاح / الدفعة» column). */
export interface AllocationPreviewRow {
  readonly batchId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly supplierId: string | null;
  readonly available: number;
  readonly take: number;
  readonly unitOfMeasureId?: string | null;
}

export interface AllocationPreview {
  readonly available: number;
  readonly shortfall: number;
  readonly rows: readonly AllocationPreviewRow[];
}

export interface AllocationPreviewQuery {
  readonly warehouseId: string;
  readonly productId: string;
  readonly quantity: number;
  readonly purpose?: string | null;
  readonly stockSource?: string | null;
  readonly stockSourceSupplierId?: string | null;
  readonly supplierId?: string | null;
  /** UOM: FEFO inside this unit. */
  readonly unitOfMeasureId?: string | null;
}

/** `StockSourceItem` — the Family issue's stock-source picker. `supplierType` null for the association's own stock. */
export interface StockSourceItem {
  readonly source: 'Supplier' | 'Association';
  readonly supplierId: string | null;
  readonly nameAr: string;
  readonly supplierType: string | null;
  readonly availableQuantity: number;
  readonly productCount: number;
}

/** `AvailableStockRow` — one batch the source allows, FEFO-ordered (the explicit-batch options). */
export interface AvailableStockRow {
  readonly productId: string;
  readonly batchId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly quantity: number;
  /** UOM: the line's/row's own unit (a balance is per item AND unit). */
  readonly unitOfMeasureId?: string | null;
  readonly unitNameAr?: string | null;
  readonly allowsFractions?: boolean | null;
}

/** `FamilyIssueHistoryItem` — one Family issue in a family's org-wide history (S8 reads it). */
export interface FamilyIssueHistoryItem {
  readonly id: string;
  readonly number: string;
  readonly familyId: string;
  readonly sourceWarehouseId: string | null;
  readonly postingDate: string;
  readonly status: StockEntryStatus;
  readonly createdByEmployeeId: string | null;
  readonly hasProof: boolean;
  readonly notes: string | null;
  readonly stockSource: StockSource | null;
  readonly stockSourceSupplierId: string | null;
}
