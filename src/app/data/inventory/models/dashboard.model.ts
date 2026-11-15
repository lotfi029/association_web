/**
 * INV3-W5: `GET /api/inventory/dashboard` is the V3 shape - `InventoryDashboardV3` in `stock-report.model.ts` (stock value in
 * the main warehouses and the kitchen stores, item × warehouse keys below their minimum, drafts per document type,
 * transfers in transit, donations this month). Kept as an alias so older imports read one name.
 */
export type { InventoryDashboardV3 as InventoryDashboard } from './stock-report.model';
