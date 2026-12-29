/** `GET /api/inventory/dashboard` (`Inventory.Dashboard.View`), API `StockReportContracts.cs`: the five figures of «نظرة عامة»
 * (association_docs#248), each the number of rows of the list it opens. */
export interface InventoryDashboard {
  readonly itemCount: number;
  /** An item once, however many warehouses or variants. */
  readonly belowMinimum: number;
  readonly devicesWithFamilies: number;
  /** Finished this month up to today, returns too. */
  readonly receiptsThisMonth: number;
  readonly issuesThisMonth: number;
}
