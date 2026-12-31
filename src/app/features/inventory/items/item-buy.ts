import { type Signal, inject } from '@angular/core';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { lowStockOrdering } from '../reports/low-stock-ordering';

export interface ItemBuying {
  /** There is a warehouse the caller may order for. */
  readonly offered: () => boolean;
  /** `offered` is known: until then the warehouses are still being read. */
  readonly settled: Signal<boolean>;
  /** The shortages «شراء» may start an order for. */
  readonly buyable: (rows: readonly LowStockRow[]) => readonly LowStockRow[];
  /** Opens a new order filled with these shortages, starting at `warehouseId` when one is named. */
  readonly buy: (rows: readonly LowStockRow[], warehouseId?: string) => void;
}

/** «شراء» on an item under «حد الطلب» (association_docs#242): who is offered it, by the rule of the low-stock report, and the order it
 * opens. `changed` runs once the order is written, and after what is done in its window. Call it in an injection context. */
export function itemBuying(rows: () => readonly LowStockRow[], changed: () => void): ItemBuying {
  const orders = inject(PURCHASE_ORDER_WINDOW);
  const { stores, settled } = lowStockOrdering({
    starts: () => rows().length > 0,
    warehouseId: () => undefined,
    ready: () => true,
    rows,
    total: () => rows().length,
    view: () => null,
  });
  return {
    offered: () => stores().size > 0,
    settled,
    buyable: (all) => all.filter((r) => stores().has(r.warehouseId)),
    buy: (shortages, warehouseId) => orders.buy(shortages, { stores: [...stores().values()], warehouseId, changed }),
  };
}
