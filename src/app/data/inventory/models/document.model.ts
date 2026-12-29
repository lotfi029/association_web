/**
 * INV3-W1. The five V3 stock documents (OB, PR, SI, ST, SA), copied from API
 * `Inventory.Contracts/Documents/StockDocumentContracts.cs` (API `inv-v3`, see `inv3-baseline.ts`), camelCase on the
 * wire. One shape for every type; the route segment picks the type (`DOCUMENT_ROUTES`).
 */

export type DocType =
  'OpeningBalance' | 'PurchaseReceipt' | 'StockIssue' | 'StockTransfer' | 'StockAdjustment';
export type DocStatus = 'Draft' | 'Submitted' | 'InTransit' | 'Cancelled';
export type ReceiptKind = 'Purchase' | 'Donation';
/** SPN-R: `Sponsor` - a sponsorship order's goods to a sponsor (system-made only; `supplierId` names him). */
export type IssueTo = 'Family' | 'Kitchen' | 'Internal' | 'Sponsor';

/** `DocumentDetail.allowedActions` — lower case, exactly as the API writes them. */
export type DocAction =
  'edit' | 'delete' | 'submit' | 'dispatch' | 'cancel' | 'amend' | 'return' | 'receive';

/** The route segment of each type (`/api/inventory/<segment>`). */
export const DOCUMENT_ROUTES: Readonly<Record<DocType, string>> = {
  OpeningBalance: 'opening-balances',
  PurchaseReceipt: 'purchase-receipts',
  StockIssue: 'stock-issues',
  StockTransfer: 'stock-transfers',
  StockAdjustment: 'stock-adjustments',
};

/** The short code of each type (the prototype's OB / PR / SI / ST / SA, also the number prefix `OB-2026-0001`). */
export const DOC_CODES: Readonly<Record<DocType, string>> = {
  OpeningBalance: 'OB',
  PurchaseReceipt: 'PR',
  StockIssue: 'SI',
  StockTransfer: 'ST',
  StockAdjustment: 'SA',
};

export interface DocumentHeaderInput {
  readonly postingDate: string;
  readonly sourceWarehouseId: string | null;
  readonly targetWarehouseId: string | null;
  readonly receiptKind: ReceiptKind | null;
  readonly supplierId: string | null;
  readonly issueTo: IssueTo | null;
  readonly familyId: string | null;
  readonly beneficiaryId: string | null;
  readonly purchaseOrderId: string | null;
  readonly reason: string | null;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
}

/** A line. `qty` is in `uomId` (null = the stock unit). `rate` per line unit (OB / PR). SA uses `countedQty` (stock
 * unit). A lending item: `serialNumbers` (PR / OB, one per stock unit) or `autoNumber`; `unitIds` (ST). */
export interface DocumentLineInput {
  readonly itemId: string;
  readonly uomId: string | null;
  readonly qty: number;
  readonly rate: number | null;
  readonly countedQty: number | null;
  readonly returnAgainstLineId: string | null;
  readonly purchaseOrderLineId: string | null;
  readonly serialNumbers: readonly string[] | null;
  readonly autoNumber: boolean;
  readonly unitIds: readonly string[] | null;
  readonly notes: string | null;
  /** «تحديث سعر الصنف؟» of a purchase receipt: its price becomes the item's last price at this supplier. */
  readonly updatePrice?: boolean;
}

export interface DocumentLine {
  readonly id: string;
  readonly lineNo: number;
  readonly itemId: string;
  readonly itemCode: string;
  readonly itemNameAr: string;
  readonly uomId: string;
  readonly qty: number;
  readonly conversionFactor: number;
  readonly stockQty: number;
  readonly stockUomId: string;
  readonly rate: number | null;
  readonly valuationRate: number | null;
  readonly amount: number | null;
  readonly systemQty: number | null;
  readonly countedQty: number | null;
  readonly difference: number | null;
  readonly receivedQty: number | null;
  readonly shortfall: number | null;
  readonly returnAgainstLineId: string | null;
  readonly purchaseOrderLineId: string | null;
  readonly serialNumbers: readonly string[] | null;
  readonly unitIds: readonly string[] | null;
  /** association_docs#240, on one document only: the serial numbers of the devices in `unitIds`, without those that have none. */
  readonly unitSerials?: readonly string[] | null;
  readonly isLendable: boolean;
  readonly notes: string | null;
  readonly updatePrice?: boolean;
  /** association_docs#239, of a finished receipt or issue only: what a return may still take back of the line (stock unit); 0 of
   * received devices, which leave by retirement. */
  readonly leftToReturn?: number | null;
}

export interface DocumentAttachment {
  readonly id: string;
  readonly kind: string;
  readonly originalName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly uploadedByEmployeeId: string;
  readonly uploadedAtUtc: string;
}

export interface DocumentSummary {
  readonly id: string;
  readonly number: string;
  readonly docType: DocType;
  readonly status: DocStatus;
  readonly postingDate: string;
  readonly sourceWarehouseId: string | null;
  readonly targetWarehouseId: string | null;
  readonly receiptKind: ReceiptKind | null;
  readonly supplierId: string | null;
  readonly issueTo: IssueTo | null;
  readonly familyId: string | null;
  readonly isReturn: boolean;
  readonly returnAgainstId: string | null;
  readonly amendedFromId: string | null;
  readonly lineCount: number;
  readonly totalValue: number | null;
  readonly createdByEmployeeId: string | null;
  readonly createdAtUtc: string;
  readonly submittedAtUtc: string | null;
  /** INV3-W AF-5: an SA's or an internal SI's reason (the list's «الطرف / السبب»). */
  readonly reason: string | null;
  /** association_docs#237, on the lists only: why a draft cannot be finished, in the words of its preview; null when it can. */
  readonly blockedReason?: string | null;
  /** On the lists only: the one step the caller may take now («edit» for a draft that cannot be finished yet), or null. */
  readonly nextAction?: DocAction | null;
}

export interface DocumentDetail {
  readonly header: DocumentSummary;
  readonly beneficiaryId: string | null;
  readonly purchaseOrderId: string | null;
  readonly reason: string | null;
  readonly shortfallReason: string | null;
  readonly referenceNumber: string | null;
  readonly notes: string | null;
  readonly cancelReason: string | null;
  readonly twoStep: boolean;
  readonly lines: readonly DocumentLine[];
  readonly attachments: readonly DocumentAttachment[];
  readonly allowedActions: readonly DocAction[];
  /** INV3-W AF-8: the row's version - sent back as `If-Match` on the next write. */
  readonly version: string | null;
  /** association_docs#239: the copy that corrects this cancelled document, when there is one the reader may see. */
  readonly amendedById?: string | null;
  /** NWF N3: the needs an issue was made for (a hidden one has no id or number). */
  readonly needs?: readonly { readonly id: string | null; readonly number: string | null; readonly hidden: boolean }[] | null;
}

/** The prototype's «الأثر على المخزون»: per (item, warehouse) quantity and value before and after. */
export interface DocumentPreviewRow {
  readonly itemId: string;
  readonly warehouseId: string;
  readonly qtyBefore: number;
  readonly qtyChange: number;
  readonly qtyAfter: number;
  /** The rates and values are null for a reader without `Inventory.Reports.View` (association_docs#249). */
  readonly rateBefore: number | null;
  readonly rateAfter: number | null;
  readonly valueBefore: number | null;
  readonly valueChange: number | null;
  readonly valueAfter: number | null;
}

export interface DocumentPreview {
  readonly canSubmit: boolean;
  readonly rows: readonly DocumentPreviewRow[];
  /** The API's Arabic sentences — shown as is. */
  readonly problems: readonly string[];
  readonly adjustmentValue: number | null;
  /** association_docs#238: the lines that cannot be done, each with its own reason; `rows` is then what the others do. */
  readonly lineProblems: readonly DocumentLineProblem[];
  /** association_docs#239, of a count only: what the warehouse has now of the item of each line (stock unit), counted or not. */
  readonly lineBalances: readonly { readonly lineNo: number; readonly qty: number }[];
}

export interface DocumentLineProblem {
  /** From 1, in the order of the lines. */
  readonly lineNo: number;
  /** The API's Arabic sentence — shown as is. */
  readonly message: string;
  /** In the stock unit; only when the balance is short. */
  readonly available: number | null;
}

export interface DocumentCreated {
  readonly id: string;
  readonly number: string;
  readonly status: DocStatus;
}

export interface DocumentListQuery {
  readonly status?: DocStatus;
  /** association_docs#237: what waits for an action - drafts and transfers on their way. */
  readonly waiting?: boolean;
  readonly warehouseId?: string;
  readonly from?: string;
  readonly to?: string;
  readonly search?: string;
  readonly supplierId?: string;
  readonly familyId?: string;
  readonly isReturn?: boolean;
  /** INV3-W AF-5: PR receipts against one purchase order; Purchase or Donation. */
  readonly purchaseOrderId?: string;
  readonly receiptKind?: ReceiptKind;
  /** Only what the caller created. */
  readonly createdByMe?: boolean;
  /** 0-based on the wire. */
  readonly page?: number;
  readonly pageSize?: number;
}

export interface ReceiveLineInput {
  readonly lineId: string;
  readonly receivedQty: number;
}

/** INV3-W AF-4: one of a family's issues (or a return of one), org-wide - `GET /api/inventory/families/{id}/issues`
 * (`StockEntries.View`). Quantity and value are the document's own ledger rows: an issue negative, a return positive. */
export interface FamilyIssueItem {
  readonly id: string;
  readonly number: string;
  readonly status: DocStatus;
  readonly postingDate: string;
  readonly isReturn: boolean;
  readonly warehouseId: string | null;
  readonly beneficiaryId: string | null;
  readonly lineCount: number;
  readonly qty: number;
  /** Null for a reader without `Inventory.Reports.View` (association_docs#249). */
  readonly value: number | null;
  readonly hasProof: boolean;
  readonly notes: string | null;
  readonly createdByEmployeeId: string | null;
  readonly submittedAtUtc: string | null;
}
