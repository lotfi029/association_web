/**
 * M5. Wire shapes for `/api/inventory/kitchen-return-receipts`, read verbatim from
 * `Inventory.Contracts/KitchenReturns/KitchenReturnReceiptContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/KitchenReturnReceiptEndpoints.cs`. K6b — these receipts are
 * created automatically by Kitchen's own confirmed material return (M6's own screen); Inventory's
 * only action here is `receive` (Pending → Received), the same shortfall/discrepancy-reason shape
 * as a Transfer's own receive.
 */
export type KitchenReturnReceiptStatus = 'Pending' | 'Received';

export interface KitchenReturnReceiptItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly returnedQty: number;
  readonly receivedQty: number | null;
}

export interface KitchenReturnReceiptSummary {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly kitchenId: string;
  readonly sourceReturnNumber: string;
  readonly status: KitchenReturnReceiptStatus;
}

export interface KitchenReturnReceiptDetail extends KitchenReturnReceiptSummary {
  readonly discrepancyReason: string | null;
  readonly items: readonly KitchenReturnReceiptItemDetail[];
}

/** An item left out of `items` defaults to its own full `returnedQty` (K6's own precedent).
 * `discrepancyReason` is required only when at least one line falls short. */
export interface ReceiveKitchenReturnReceiptItemInput {
  readonly itemId: string;
  readonly receivedQty: number;
}

export interface ReceiveKitchenReturnReceiptRequest {
  readonly items?: readonly ReceiveKitchenReturnReceiptItemInput[] | null;
  readonly discrepancyReason?: string | null;
}
