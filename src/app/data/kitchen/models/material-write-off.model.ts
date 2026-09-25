/**
 * M6. Wire shapes for `/api/material-write-offs`, read verbatim from
 * `Kitchen.Contracts/WriteOffs/MaterialWriteOffContracts.cs`,
 * `Kitchen.Infrastructure/Endpoints/MaterialWriteOffEndpoints.cs`, and
 * `Kitchen.Domain/Enums/MaterialWriteOffReason.cs`. Draft → Confirm; **Draft-only cancel** gated on
 * `.Create` (no dedicated `.Cancel` permission — N8's own asymmetry, ported). Each line names one
 * exact `KitchenStock` row (`productId`/`sourceBatchId`/`warehouseId`).
 *
 * `reason` is a fixed enum on the wire (confirmed live: a free-text value 400s with
 * `"'Reason' must be a valid write-off reason."`) — unlike Inventory's own `AdjustmentReason.Other`,
 * there is no companion free-text field even for `Other`.
 */
export type MaterialWriteOffStatus = 'Draft' | 'Confirmed' | 'Cancelled';
export type MaterialWriteOffReason = 'Expired' | 'Spoiled' | 'Damaged' | 'Other';

export interface MaterialWriteOffLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
}

export interface MaterialWriteOffSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly reason: MaterialWriteOffReason;
  readonly status: MaterialWriteOffStatus;
}

export interface MaterialWriteOffDetail extends MaterialWriteOffSummary {
  readonly confirmedByEmployeeId: string | null;
  readonly lines: readonly MaterialWriteOffLineDetail[];
}

export interface CreateMaterialWriteOffCommand {
  readonly kitchenId: string;
  readonly reason: MaterialWriteOffReason;
}

export interface AddMaterialWriteOffLineRequest {
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
}
