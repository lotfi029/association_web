/**
 * M3. Wire shapes for `/api/inventory/receipts`, read verbatim from
 * `Inventory.Contracts/Receiving/ReceivingContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReceivingEndpoints.cs` — the receiving document type is
 * named "Receiving" in C# but exposed at `/api/inventory/receipts`, tagged `Inventory.Receipts`.
 */
export type ReceiptStatus = 'Draft' | 'Confirmed' | 'Cancelled';

export interface StockReceiptSummary {
  readonly id: string;
  readonly receiptNumber: string;
  readonly supplierId: string;
  readonly warehouseId: string;
  readonly contributionKindId: string;
  readonly receiptDate: string;
  readonly referenceNumber: string | null;
  readonly status: ReceiptStatus;
  readonly receivedByEmployeeId: string;
  readonly notes: string | null;
  /** KS-A2 (P9): the purchase order this receipt receives against. */
  readonly purchaseOrderId?: string | null;
}

export interface StockReceiptItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly quantity: number;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  readonly unitValue: number | null;
  readonly notes: string | null;
  /** LR (D5): a lendable product's serials, one per unit (optional). */
  readonly serialNumbers?: readonly string[] | null;
}

export interface StockReceiptDetail extends StockReceiptSummary {
  readonly confirmedByEmployeeId: string | null;
  readonly cancelledByEmployeeId: string | null;
  readonly cancelReason: string | null;
  readonly items: readonly StockReceiptItemDetail[];
}

export interface CreateStockReceiptCommand {
  readonly supplierId: string;
  readonly warehouseId: string;
  readonly contributionKindId: string;
  readonly receiptDate: string;
  readonly referenceNumber?: string | null;
  readonly notes?: string | null;
  /** KS-A2 (P9): receive against a Sent / PartiallyReceived purchase order of the same store
   * (400 `Receipt.PurchaseOrderMismatch` otherwise — also when the PO is no longer open). */
  readonly purchaseOrderId?: string | null;
}

export type UpdateReceiptHeaderRequest = CreateStockReceiptCommand;

export interface AddReceiptItemRequest {
  readonly productId: string;
  readonly quantity: number;
  readonly batchNumber?: string | null;
  readonly expiryDate?: string | null;
  readonly unitValue?: number | null;
  readonly notes?: string | null;
  readonly serialNumbers?: readonly string[] | null;
}

/** PUT `/api/inventory/receipts/items/{itemId}` — no `productId` (immutable once added, same
 * convention as Products' `sku`/`isBatchTracked`). */
export interface UpdateReceiptItemRequest {
  readonly quantity: number;
  readonly batchNumber?: string | null;
  readonly expiryDate?: string | null;
  readonly unitValue?: number | null;
  readonly notes?: string | null;
}
