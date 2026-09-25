/**
 * M6. `GET /api/kitchen/stock` — read verbatim from `Kitchen.Contracts/Stock/KitchenStockContracts.cs`
 * and `Kitchen.Infrastructure/Endpoints/KitchenStockEndpoints.cs`. K2's own minimal slice (proves
 * `ApplyKitchenScope`) — no paging/filters beyond `kitchenId` yet; the full surface is K10 (M8).
 */
export interface KitchenStockItem {
  readonly kitchenId: string;
  readonly productId: string;
  readonly sourceBatchId: string;
  readonly warehouseId: string;
  readonly quantity: number;
  readonly batchNumber: string | null;
  readonly expiryDate: string | null;
  readonly isExpired: boolean;
}
