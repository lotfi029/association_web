/**
 * M5. `GET /api/inventory/kitchen-requests` — read verbatim from
 * `Inventory.Contracts/KitchenRequests/KitchenRequestContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/KitchenRequestEndpoints.cs`. Read-only from the Inventory
 * side — Inventory's own view of Kitchen's open material requests, the set a Storekeeper picks one
 * from to issue against (built in M6 for Kitchen's own create/submit screen).
 */
export interface OpenKitchenRequestLine {
  readonly productId: string;
  readonly requestedQty: number;
  readonly issuedQty: number;
}

export interface OpenKitchenRequestItem {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly neededBy: string;
  readonly status: string;
  readonly lines: readonly OpenKitchenRequestLine[];
}

export interface OpenKitchenRequestPage {
  readonly items: readonly OpenKitchenRequestItem[];
  readonly totalCount: number;
}
