/**
 * M4. Wire shapes for `/api/inventory/returns`, read verbatim from
 * `Inventory.Contracts/Returns/ReturnContracts.cs` and
 * `Inventory.Infrastructure/Endpoints/ReturnEndpoints.cs`. `FromBeneficiary` increases stock;
 * `ToSupplier` decreases it — exactly one of `beneficiaryId`/`supplierId` is set, matching the
 * direction (`Return.PartyMismatch` otherwise).
 */
export type ReturnDirection = 'FromBeneficiary' | 'ToSupplier';
export type ReturnStatus = 'Draft' | 'Confirmed' | 'Cancelled';

export interface ReturnItemDetail {
  readonly id: string;
  readonly productId: string;
  readonly batchId: string;
  readonly quantity: number;
}

export interface ReturnSummary {
  readonly id: string;
  readonly returnNumber: string;
  readonly direction: ReturnDirection;
  readonly beneficiaryId: string | null;
  readonly supplierId: string | null;
  readonly warehouseId: string;
  readonly returnDate: string;
  readonly status: ReturnStatus;
  readonly reason: string;
  readonly notes: string | null;
}

export interface ReturnDetail extends ReturnSummary {
  readonly performedByEmployeeId: string;
  readonly sourceDistributionId: string | null;
  readonly confirmedByEmployeeId: string | null;
  readonly cancelledByEmployeeId: string | null;
  readonly cancelReason: string | null;
  readonly items: readonly ReturnItemDetail[];
}

export interface CreateReturnCommand {
  readonly direction: ReturnDirection;
  readonly beneficiaryId?: string | null;
  readonly supplierId?: string | null;
  readonly warehouseId: string;
  readonly returnDate: string;
  readonly reason: string;
  readonly sourceDistributionId?: string | null;
  readonly notes?: string | null;
}

/** `batchId` optional — a `FromBeneficiary` return defaults to the batch the source distribution
 * actually issued where known; a `ToSupplier` return allocates FEFO against current stock unless
 * an explicit batch is given. */
export interface AddReturnItemRequest {
  readonly productId: string;
  readonly quantity: number;
  readonly batchId?: string | null;
}
