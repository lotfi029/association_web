/**
 * M6. Wire shapes for `/api/kitchens`, read verbatim from `Kitchen.Contracts/Kitchens/KitchenContracts.cs`
 * and `Kitchen.Infrastructure/Endpoints/KitchenEndpoints.cs`. K2 — Kitchen CRUD plus staff
 * assign/remove, deliberately unscoped (K0 disagreement 6), mirroring Inventory's own
 * `WarehouseEndpoints` exactly.
 */
export interface KitchenSummary {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly location: string | null;
  readonly isActive: boolean;
}

/** `employeeNumber`/`fullNameAr` are resolved server-side through `Hr.Contracts.IEmployeeDirectory`
 * — a stale/missing employee id falls back to `''` for both. */
export interface KitchenStaffItem {
  readonly employeeId: string;
  readonly assignedOn: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
}

export interface CreateKitchenCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly location?: string | null;
}

export type UpdateKitchenRequest = CreateKitchenCommand;
