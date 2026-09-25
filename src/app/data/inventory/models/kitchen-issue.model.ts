/**
 * M5. Wire shapes for `/api/inventory/kitchen-issues`, read verbatim from
 * `Inventory.Contracts/KitchenIssues/KitchenIssueContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/KitchenIssueEndpoints.cs`. K5 — raw-material issues from
 * Inventory to a kitchen, the same Draft→Confirmed/Cancelled shape as every other N7/N8 document.
 */
export type KitchenIssueStatus = 'Draft' | 'Confirmed' | 'Cancelled';

export interface KitchenIssueItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly isBatchOverridden: boolean;
}

export interface KitchenIssueSummary {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly kitchenId: string;
  readonly requestId: string | null;
  readonly status: KitchenIssueStatus;
  readonly issuedByEmployeeId: string;
}

export interface KitchenIssueDetail extends KitchenIssueSummary {
  readonly cancelReason: string | null;
  readonly items: readonly KitchenIssueItemDetail[];
}

/** `requestId` is optional (D-KIT-10) — an urgent issue with no request is allowed. */
export interface CreateKitchenIssueCommand {
  readonly warehouseId: string;
  readonly kitchenId: string;
  readonly requestId?: string | null;
}

/** `overrideBatchId` requires `Inventory.Batches.OverrideAllocation` — when set, FEFO is bypassed
 * entirely and the line draws from exactly that batch. */
export interface AddKitchenIssueItemRequest {
  readonly productId: string;
  readonly quantity: number;
  readonly overrideBatchId?: string | null;
}
