/**
 * INV3-W1. The five V3 stock reports and the dashboard, copied from API
 * `Inventory.Contracts/Reports/StockReportContracts.cs` (API `inv-v3`). Quantities are in each item's stock unit,
 * values in money. Every report is warehouse-scoped; `?format=csv` needs `Inventory.Reports.Export`. Gates (AF-7):
 * the ledger `Reports.View` or `Transactions.View`; the balance and low stock `Reports.View` or `Stock.View`; the two
 * party reports `Reports.View`. Without `Reports.View` every rate and value is null (association_docs#249). Paging is 0-based (default 50 rows); the total is `X-Total-Count`.
 */

export interface StockLedgerRow {
  readonly id: string;
  readonly postingDate: string;
  readonly voucherType: string;
  /** The API's Arabic name of the voucher type - shown as is. */
  readonly voucherTypeAr: string;
  readonly voucherId: string;
  readonly voucherNo: string;
  readonly itemId: string;
  readonly itemCode: string;
  readonly itemNameAr: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
  readonly qty: number;
  readonly incomingRate: number | null;
  readonly valuationRate: number | null;
  readonly valueDifference: number | null;
  readonly qtyAfter: number;
  readonly valueAfter: number | null;
  readonly isReversal: boolean;
}

export interface StockLedgerReport {
  /** The filtered keys' balance before `from` (null without `from`). */
  readonly openingQty: number | null;
  readonly openingValue: number | null;
  readonly totalCount: number;
  readonly rows: readonly StockLedgerRow[];
}

export interface StockLedgerQuery {
  readonly itemId?: string;
  readonly templateId?: string;
  readonly warehouseId?: string;
  readonly voucherType?: string;
  readonly from?: string;
  readonly to?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export type StockBalanceGroupBy = 'item' | 'template' | 'group' | 'warehouse';

export interface StockBalanceRow {
  /** The item, template, group or warehouse the row groups. */
  readonly id: string;
  readonly code: string | null;
  readonly nameAr: string;
  readonly qty: number;
  readonly value: number | null;
  readonly rate: number | null;
  /** Set for groupBy=item only. */
  readonly minQty: number | null;
  readonly belowMinimum: boolean;
  /** INV3-UA (U11): the row's stock unit; a template row and every row of named items is one per unit (null = a
   * warehouse/group total that mixes items). Two rows can then share an `id`. */
  readonly stockUomId?: string | null;
  readonly stockUomNameAr?: string | null;
}

export interface StockBalanceReport {
  readonly asOf: string;
  readonly groupBy: StockBalanceGroupBy;
  readonly totalValue: number | null;
  readonly totalCount: number;
  readonly rows: readonly StockBalanceRow[];
}

export interface StockBalanceQuery {
  readonly warehouseId?: string;
  readonly groupId?: string;
  readonly belowMinimum?: boolean;
  readonly groupBy?: StockBalanceGroupBy;
  /** Before today the ledger is summed; today (or none) reads the balances. */
  readonly asOf?: string;
  /** INV3-W AF-10: only these items (≤ 200; a template id takes in its variants). */
  readonly itemIds?: readonly string[];
  readonly page?: number;
  readonly pageSize?: number;
}

export interface LowStockRow {
  readonly itemId: string;
  readonly itemCode: string;
  readonly itemNameAr: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string;
  readonly qty: number;
  readonly minQty: number;
  readonly shortfall: number;
  /** The item whose variant the row is about; null for the others (association_docs#235). */
  readonly templateId?: string | null;
  /** What confirmed purchase orders still bring to the warehouse, in the stock unit; a draft is not on order (association_docs#242). */
  readonly onOrder: number;
}

export interface IssuesByFamilyRow {
  readonly familyId: string;
  readonly familyNumber: string | null;
  readonly familyNameAr: string | null;
  readonly documents: number;
  readonly qty: number;
  readonly value: number;
}

export interface ReceiptsBySupplierRow {
  readonly supplierId: string;
  readonly supplierNameAr: string | null;
  readonly kind: 'Purchase' | 'Donation';
  readonly kindAr: string;
  readonly documents: number;
  readonly qty: number;
  readonly value: number;
}

/** `GET /api/inventory/dashboard` (V3). The five figures of «نظرة عامة» (association_docs#248) are each the number of rows of the list they
 * open: `itemCount`, `belowMinimum` (an item once), `devicesWithFamilies`, `receiptsThisMonth`, `issuesThisMonth`. The others: stock value in the
 * main warehouses and in kitchen stores, drafts per document type, transfers in transit, donations received this month. */
export interface InventoryDashboardV3 {
  readonly stockValue: number | null;
  readonly kitchenStoreValue: number | null;
  readonly belowMinimum: number;
  readonly draftsByType: Readonly<Record<string, number>>;
  readonly inTransit: number;
  readonly donationsThisMonth: number;
  readonly donationsThisMonthValue: number | null;
  readonly itemCount: number;
  readonly devicesWithFamilies: number;
  readonly receiptsThisMonth: number;
  readonly issuesThisMonth: number;
}
