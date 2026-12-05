/**
 * W5 (KS-W2 W8). `/api/inventory/purchase-orders` — read verbatim from
 * `Inventory.Contracts/Purchasing/PurchaseOrderContracts.cs` (KS-A2 P7/P8, SE-A3, FIX-1 A1). Quantities only, no prices
 * (D4); `estimatedUnitCost` is SE-A3's read-only estimate (null = «بلا سعر», hidden). Status and source travel as names.
 */
export type PurchaseOrderStatus =
  'Draft' | 'KitchenApproved' | 'Sent' | 'PartiallyReceived' | 'Received' | 'Cancelled' | 'ClosedShort';
export type PurchaseOrderSource =
  'Manual' | 'KitchenMealCheck' | 'KitchenPlanRelease' | 'KitchenExtra' | 'KitchenLine' | 'KitchenRequest';

/** Draft / Sent / PartiallyReceived — the prototype's `openPo`. */
export const OPEN_PURCHASE_ORDER_STATUSES: readonly PurchaseOrderStatus[] = [
  'Draft',
  'KitchenApproved',
  'Sent',
  'PartiallyReceived',
];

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
  readonly fundId: string | null;
  readonly supplierId: string | null;
  readonly supplierNameAr: string | null;
  readonly source: PurchaseOrderSource;
  readonly status: PurchaseOrderStatus;
  readonly lineCount: number;
  readonly orderedQuantity: number;
  readonly receivedQuantity: number;
  readonly createdAtUtc: string;
  readonly toKitchen: boolean;
  /** KL-A3 (Q4): when the kitchen sent its draft to finance - «أُرسل للاعتماد». */
  readonly sentForApprovalAtUtc?: string | null;
  /** KL-A3: a kitchen-raised draft that was sent for approval and waits for finance. */
  readonly awaitsFinance?: boolean;
}

export interface PurchaseOrderDetail {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string | null;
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
  /** PNK: true when the order delivers into a warehouse outside the main stock (a kitchen store). */
  readonly toKitchen: boolean;
  /** The production line a production purchase serves (the first one), with its number. */
  readonly kitchenLineId: string | null;
  readonly kitchenLineNumber: string | null;
  readonly requestedDeliveryDate: string | null;
  readonly sentByEmployeeId: string | null;
  /** KL-A3 (Q4): when and by whom the kitchen sent its draft to finance. */
  readonly sentForApprovalAtUtc?: string | null;
  readonly sentForApprovalByEmployeeId?: string | null;
  readonly awaitsFinance?: boolean;
  /** Raised from a production line: finance can send it only after it was sent for approval. */
  readonly kitchenRaised?: boolean;
}

/** KD-3: the kitchen's approval - the vendor (required on the order before or with it) and optional line estimates. */
export interface KitchenApprovePurchaseOrderRequest {
  readonly supplierId: string | null;
  readonly lines: readonly { readonly lineId: string; readonly estimatedUnitCost: number | null }[] | null;
}

export interface PurchaseOrderFilters {
  readonly status?: string;
  readonly warehouseId?: string;
  /** Main | Kitchen | All — the API's default here is All. */
  readonly kind?: string;
  readonly kitchenId?: string;
  readonly supplierId?: string;
  readonly source?: string;
  /** KL-A3: 'true' = only kitchen drafts sent for approval. */
  readonly awaitsFinance?: string;
}

export interface CreatePurchaseOrderCommand {
  readonly warehouseId: string;
  readonly supplierId?: string | null;
  readonly notes?: string | null;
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
