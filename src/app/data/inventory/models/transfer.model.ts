/**
 * M4. Wire shapes for `/api/inventory/transfers`, read verbatim from
 * `Inventory.Contracts/Transfers/TransferContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/TransferEndpoints.cs`. Two-step: Dispatch decrements the
 * source now; Receive increments the destination by the *actual* received quantity later — the
 * quantity is in transit, belonging to neither warehouse's available stock, in between.
 */
export type TransferStatus = 'Draft' | 'Dispatched' | 'Received' | 'Cancelled';

export interface TransferItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string;
  readonly dispatchedQuantity: number;
  readonly receivedQuantity: number | null;
}

export interface TransferSummary {
  readonly id: string;
  readonly transferNumber: string;
  readonly sourceWarehouseId: string;
  readonly destinationWarehouseId: string;
  readonly status: TransferStatus;
  readonly dispatchDate: string | null;
  readonly receiptDate: string | null;
  readonly notes: string | null;
}

export interface TransferDetail extends TransferSummary {
  readonly dispatchedByEmployeeId: string | null;
  readonly receivedByEmployeeId: string | null;
  readonly discrepancyReason: string | null;
  readonly items: readonly TransferItemDetail[];
}

export interface CreateTransferCommand {
  readonly sourceWarehouseId: string;
  readonly destinationWarehouseId: string;
  readonly notes?: string | null;
}

/** FEFO-allocated server-side against the source warehouse's current stock — no explicit batch
 * override, matching Distribution lines' own shape. */
export interface AddTransferItemRequest {
  readonly productId: string;
  readonly quantity: number;
}

/** A line left out of `items` is treated as fully received (its dispatched quantity, unchanged). */
export interface ReceiveTransferItem {
  readonly transferItemId: string;
  readonly receivedQuantity: number;
}

export interface ReceiveTransferRequest {
  readonly items?: readonly ReceiveTransferItem[] | null;
  readonly discrepancyReason?: string | null;
}
