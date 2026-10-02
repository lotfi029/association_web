/**
 * M4. Wire shapes for `/api/inventory/adjustments`, read verbatim from
 * `Inventory.Contracts/Adjustments/AdjustmentContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/AdjustmentEndpoints.cs`. `TransitLoss` is system-generated
 * only (`ReceiveTransferHandler`'s own shortfall record) — deliberately excluded from the
 * create-form's reason options, matching the server's own rejection if it were sent by hand.
 */
export type AdjustmentReason = 'Damaged' | 'Lost' | 'Expired' | 'PhysicalCountDifference' | 'DataEntryError' | 'TransitLoss' | 'Other';
export type AdjustmentStatus = 'Draft' | 'Confirmed' | 'Cancelled';

export const ADJUSTMENT_SELECTABLE_REASONS: readonly AdjustmentReason[] = [
  'Damaged',
  'Lost',
  'Expired',
  'PhysicalCountDifference',
  'DataEntryError',
  'Other',
];

/** `batchId` is null for an untracked product's line — that line counts the whole product, summed
 * across every one of its own implicit batches, not one batch. */
export interface AdjustmentItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string | null;
  readonly systemQuantity: number;
  readonly countedQuantity: number;
}

export interface AdjustmentSummary {
  readonly id: string;
  readonly adjustmentNumber: string;
  readonly warehouseId: string;
  readonly adjustmentDate: string;
  readonly status: AdjustmentStatus;
  readonly reason: AdjustmentReason;
  readonly reasonText: string | null;
  readonly createdByEmployeeId: string;
  readonly confirmedByEmployeeId: string | null;
}

export interface AdjustmentDetail extends AdjustmentSummary {
  readonly items: readonly AdjustmentItemDetail[];
}

export interface CreateAdjustmentCommand {
  readonly warehouseId: string;
  readonly adjustmentDate: string;
  readonly reason: AdjustmentReason;
  readonly reasonText?: string | null;
}

/** `countedQuantity` is what the physical count found — the system's own current quantity is
 * captured automatically server-side, never supplied by the caller. `batchId` is required for a
 * batch-tracked product, rejected for an untracked one. */
export interface AddAdjustmentItemRequest {
  readonly productId: string;
  readonly batchId?: string | null;
  readonly countedQuantity: number;
}
