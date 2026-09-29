/**
 * M3. Wire shapes for `/api/inventory/distributions`, read verbatim from
 * `Inventory.Contracts/Distribution/DistributionContracts.cs` (folder/namespace is singular) and
 * `Inventory.Infrastructure/Endpoints/DistributionEndpoints.cs`.
 */
export type DistributionStatus = 'Draft' | 'Confirmed' | 'Cancelled';

/** W2 (DS-W W1). DS-A: where a distribution's batches come from — `Any` (FEFO across every batch, the default),
 * `Supplier` (only batches received from `sourceSupplierId`), `Association` (only unattributed batches). Travels as the
 * enum name. */
export type DistributionSource = 'Any' | 'Supplier' | 'Association';

export interface DistributionSummary {
  readonly id: string;
  readonly distributionNumber: string;
  readonly beneficiaryId: string;
  readonly warehouseId: string;
  readonly distributionDate: string;
  readonly status: DistributionStatus;
  readonly issuedByEmployeeId: string;
  readonly hasProof: boolean;
  readonly notes: string | null;
  /** DS-A (A4), appended: `Any` for every distribution made before DS-A. */
  readonly source: DistributionSource;
  readonly sourceSupplierId: string | null;
}

/** `batchId` is always populated — FEFO (or an explicit override) resolves it the moment a line is
 * added, not left pending until confirm. */
export interface DistributionItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string;
  readonly quantity: number;
  readonly needId: string | null;
}

export interface DistributionDetail extends DistributionSummary {
  readonly proofFileId: string | null;
  readonly entitlementOverrideReason: string | null;
  readonly cancelReason: string | null;
  readonly items: readonly DistributionItemDetail[];
  /** M9 F5/R8 (B1.2-3): the live `Inventory.RequireDistributionProof` setting value, read
   * server-side at fetch time — replaces the client's own `Settings.View`-gated re-read (which
   * also compared the wrong casing). */
  readonly requiresProof: boolean;
}

export interface CreateDistributionCommand {
  readonly beneficiaryId: string;
  readonly warehouseId: string;
  readonly distributionDate: string;
  readonly notes?: string | null;
  /** DS-A (A4): default `Any`. `Supplier` requires `supplierId` (an active supplier); the others require it null. */
  readonly source?: DistributionSource;
  readonly supplierId?: string | null;
}

/** DS-A (A11): a warehouse or source change on a Draft with lines re-allocates its non-overridden lines at once
 * (409 `Distribution.InsufficientStockFromSource` / `OverrideBatchNotFromSource`, header unchanged). */
export type UpdateDistributionHeaderRequest = CreateDistributionCommand;

/** DS-A (A5) `DistributionSourceItem`: a source with stock > 0 (non-expired, FIX-3 C1) in the warehouse; suppliers
 * first by name, the association's unattributed stock last. `supplierType` is null for `Association`. */
export interface DistributionSourceItem {
  readonly source: Exclude<DistributionSource, 'Any'>;
  readonly supplierId: string | null;
  readonly nameAr: string;
  readonly supplierType: string | null;
  readonly availableQuantity: number;
  readonly productCount: number;
}

/** DS-A (A6) `AvailableStockRow`: batch-level stock > 0 (non-expired) the source rule allows, FEFO-ordered. The line
 * picker sums them per product; the rows are also the override-batch options. */
export interface AvailableStockRow {
  readonly productId: string;
  readonly batchId: string;
  readonly batchNumber: string;
  readonly expiryDate: string | null;
  readonly quantity: number;
}

/** `overrideBatchId` requires `Inventory.Batches.OverrideAllocation` and bypasses FEFO entirely
 * for that line — not exposed in this screen's UI (a rare admin-only action); every line here goes
 * through the default FEFO path (`overrideBatchId` always omitted). */
export interface AddDistributionItemRequest {
  readonly productId: string;
  readonly quantity: number;
  readonly needId?: string | null;
  readonly overrideBatchId?: string | null;
}

/** PUT `/{id}/confirm` — only required when a line's quantity exceeds its linked Need's remaining
 * entitlement for the period AND the caller holds `Inventory.Distributions.OverrideEntitlement`;
 * supplying it otherwise has no effect (server's own contract doc comment). */
export interface ConfirmDistributionRequest {
  readonly entitlementOverrideReason?: string | null;
}
