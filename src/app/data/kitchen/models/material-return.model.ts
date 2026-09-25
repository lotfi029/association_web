/**
 * M6. Wire shapes for `/api/material-returns`, read verbatim from
 * `Kitchen.Contracts/Returns/KitchenMaterialReturnContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/KitchenMaterialReturnEndpoints.cs`. K6b — material returns from
 * a kitchen back to Inventory; confirming one creates the `KitchenReturnReceipt` M5's own
 * `kitchen-returns` screen reads and receives. Draft → Confirm or Cancel (Draft-only, its own
 * dedicated `.Cancel` permission).
 */
export type MaterialReturnStatus = 'Draft' | 'Confirmed' | 'Cancelled';

export interface MaterialReturnLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
}

export interface MaterialReturnSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly status: MaterialReturnStatus;
}

export interface MaterialReturnDetail extends MaterialReturnSummary {
  readonly lines: readonly MaterialReturnLineDetail[];
}

export interface CreateMaterialReturnCommand {
  readonly kitchenId: string;
}

export interface AddMaterialReturnLineRequest {
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
}
