import type { LowStockRow } from './models/stock-report.model';

/** What «شراء» needs to know of an item under «حد الطلب» in one warehouse. */
export type Shortage = Pick<LowStockRow, 'warehouseId' | 'qty' | 'minQty' | 'onOrder'>;

/** «حد الطلب» less the balance less what is on order, in the stock unit; null when what is on order covers it. */
export function quantityToBuy(row: Shortage, allowsFractions: boolean): number | null {
  // Three decimals, as the API keeps a quantity: 0.3 - 0.1 is 0.19999999999999998 here.
  const lacks = Math.round((row.minQty - row.qty - row.onOrder) * 1000) / 1000;
  if (lacks <= 0) return null;
  return allowsFractions ? lacks : Math.ceil(lacks);
}

/** Where «شراء» starts: the first warehouse with nothing on order, else the first that still lacks something. */
export function firstToBuy<T extends Shortage>(rows: readonly T[]): T | undefined {
  return rows.find((r) => r.onOrder === 0) ?? rows.find((r) => quantityToBuy(r, true) !== null) ?? rows[0];
}
