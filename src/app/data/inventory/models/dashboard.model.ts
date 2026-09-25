/**
 * M5. `GET /api/inventory/dashboard` — read verbatim from
 * `Inventory.Contracts/Reports/ReportContracts.cs`. Every count/value is narrowed to the caller's
 * own warehouse scope, **except** `needsDueThisPeriod`, which is deliberately org-wide — a
 * `BeneficiaryNeed` carries no `WarehouseId` of its own.
 */
export interface InventoryDashboard {
  readonly totalStockValue: number;
  readonly productsBelowMinimum: number;
  readonly batchesExpiringSoon: number;
  readonly distributionsThisMonth: number;
  readonly beneficiariesServedThisMonth: number;
  readonly needsDueThisPeriod: number;
}
