/**
 * W5 (KS-W2 W8). `/api/inventory/purchase-orders` — read verbatim from
 * `Inventory.Contracts/Purchasing/PurchaseOrderContracts.cs` (KS-A2 P7/P8, SE-A3, FIX-1 A1). Quantities only, no prices
 * (D4); `estimatedUnitCost` is SE-A3's read-only estimate (null = «بلا سعر», hidden). Status and source travel as names.
 */
/** PO-6S (2026-12-11, owner): the six BRD statuses only - no «أُرسل» and no kitchen approval. API value 2 = InProgress. */
export type PurchaseOrderStatus =
  'Draft' | 'InProgress' | 'PartiallyReceived' | 'Received' | 'Cancelled' | 'ClosedShort';
export type PurchaseOrderSource =
  'Manual' | 'KitchenMealCheck' | 'KitchenPlanRelease' | 'KitchenExtra' | 'KitchenLine' | 'KitchenRequest';

/** PO-6S: Draft / InProgress / PartiallyReceived — the open statuses (API `PurchaseOrderStatuses.Open`). */
export const OPEN_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = ['Draft', 'InProgress', 'PartiallyReceived'];

export interface PurchaseOrderLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly productNameAr: string | null;
  readonly quantity: number;
  readonly receivedQuantity: number;
  readonly notes: string | null;
  readonly estimatedUnitCost?: number | null;
  /** INV3: the line's unit (null = the item's stock unit) and its frozen factor; quantities are in this unit. */
  readonly uomId?: string | null;
  readonly conversionFactor?: number | null;
}

export interface PurchaseOrderSummary {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string | null;
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
  readonly source: PurchaseOrderSource;
  readonly status: PurchaseOrderStatus;
  readonly lineCount: number;
  readonly orderedQuantity: number;
  readonly receivedQuantity: number;
  readonly createdAtUtc: string;
  readonly toKitchen: boolean;
  /** Null on an order the system raised from the kitchen. */
  readonly createdByEmployeeId?: string | null;
  /** The date the goods are needed by (`YYYY-MM-DD`); null = none was given. */
  readonly requestedDeliveryDate: string | null;
}

export interface PurchaseOrderDetail {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string | null;
  /** The fund that serves the kitchen or the store: the order's receipts are paid from it. */
  readonly fundId: string | null;
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
  readonly source: PurchaseOrderSource;
  readonly status: PurchaseOrderStatus;
  readonly notes: string | null;
  readonly cancelReason: string | null;
  readonly createdAtUtc: string;
  readonly sentAtUtc: string | null;
  readonly lines: readonly PurchaseOrderLineDetail[];
  /** True when the order delivers into a kitchen warehouse («مخازن المطبخ») or the retired kitchen store. */
  readonly toKitchen: boolean;
  /** The production line a production purchase serves (the first one), with its number. */
  readonly kitchenLineId: string | null;
  readonly kitchenLineNumber: string | null;
  readonly requestedDeliveryDate: string | null;
  readonly sentByEmployeeId: string | null;
  /** Raised from a production line (or delivered to a kitchen warehouse). */
  readonly kitchenRaised?: boolean;
  /** NWF N3: the needs a «شراء» order was made for (a hidden one has no id or number). */
  readonly needs?: readonly { readonly id: string | null; readonly number: string | null; readonly hidden: boolean }[] | null;
}

/** KD-3: the kitchen's approval - the vendor (required on the order before or with it) and optional line estimates. */
export interface KitchenApprovePurchaseOrderRequest {
  readonly supplierId: string | null;
  readonly lines: readonly { readonly lineId: string; readonly estimatedUnitCost: number | null }[] | null;
}

/** PO-6S (G2/G3): `GET /purchase-orders/{id}/money` (`Finance.Transactions.View`) - the order's money and its fund. */
export interface PurchaseOrderMoneyDocument {
  readonly id: string;
  readonly number: string;
  /** `Expense` = a receipt, `Income` = a purchase return. */
  readonly type: string;
  readonly status: string;
  readonly amount: number;
  readonly needsReview: boolean;
  readonly reversed: boolean;
  readonly sourceReceiptId: string | null;
  readonly date: string;
}

export interface PurchaseOrderMoney {
  readonly purchaseOrderId: string;
  readonly estimated: number | null;
  readonly remainingEstimated: number | null;
  readonly unpricedLines: number;
  readonly receivedValue: number;
  readonly returnedValue: number;
  readonly fundId: string | null;
  readonly fundNameAr: string | null;
  readonly fundBalance: number | null;
  readonly fundPendingExpenses: number | null;
  /** The remaining estimate is above the fund's balance net of its waiting expenses (a warning, never a block). */
  readonly exceedsBalance: boolean;
  readonly documents: readonly PurchaseOrderMoneyDocument[];
}

export interface PurchaseOrderFilters {
  readonly status?: string;
  readonly warehouseId?: string;
  /** Main | Kitchen | All — the API's default here is All. */
  readonly kind?: string;
  readonly supplierId?: string;
  readonly source?: string;
  /** PO-6S: 'true' = orders the kitchen raised or delivered to a kitchen warehouse. */
  readonly kitchen?: string;
  /** Part of the order's number or of its supplier's name. */
  readonly search?: string;
  /** True = confirmed and not wholly received; false = the others. */
  readonly awaitingReceipt?: boolean;
  /** The Cairo days the order was written on (`YYYY-MM-DD`), both included. */
  readonly from?: string;
  readonly to?: string;
  /** The orders with a line of this item or of one of its variants. */
  readonly itemId?: string;
}

export interface CreatePurchaseOrderCommand {
  readonly warehouseId: string;
  readonly supplierId?: string | null;
  readonly notes?: string | null;
  /** The date the goods are needed by. In an edit: left out, the order keeps its own (the kitchen's); null clears it. */
  readonly requestedDeliveryDate?: string | null;
}

export type UpdatePurchaseOrderHeaderRequest = CreatePurchaseOrderCommand;

export interface AddPurchaseOrderLineRequest {
  readonly productId: string;
  readonly quantity: number;
  readonly notes?: string | null;
  /** INV3-W5 (AF-9): the line's unit; null = the item's stock unit. */
  readonly uomId?: string | null;
}

export interface UpdatePurchaseOrderLineRequest {
  readonly quantity: number;
  readonly notes?: string | null;
}
