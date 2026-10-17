/**
 * M5. `GET /api/inventory/dashboard` — read verbatim from
 * `Inventory.Contracts/Reports/ReportContracts.cs`. Every count/value is narrowed to the caller's
 * own warehouse scope. BS-W1: `needsDueThisPeriod` is gone with the API's Needs (BS-A1).
 */
export interface InventoryDashboard {
  readonly totalStockValue: number;
  readonly productsBelowMinimum: number;
  readonly batchesExpiringSoon: number;
  readonly distributionsThisMonth: number;
  readonly beneficiariesServedThisMonth: number;
}
