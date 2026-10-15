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
  /** KXW-0 (KXF-4 N2): set only on a kitchen extra's request (`purpose` = `Extra`). */
  readonly purpose?: string;
  readonly extra?: KitchenRequestExtraInfo;
}

/** `Kitchen.Contracts` `MaterialRequestExtraInfo`, re-declared here (data/inventory may not import data/kitchen — the
 * same shape the Kitchen model carries). `reasonCategory` is the `extraReason` enum name. */
export interface KitchenRequestExtraInfo {
  readonly number: string;
  readonly mealNameAr: string;
  readonly reasonCategory: string;
  readonly reasonText: string;
}

export interface OpenKitchenRequestPage {
  readonly items: readonly OpenKitchenRequestItem[];
  readonly totalCount: number;
}
