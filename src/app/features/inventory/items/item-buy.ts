import { Component, input, output, type Signal } from '@angular/core';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { NOT_THE_PAGE } from '@ui/drawer/drawer';
import type { ReadAllRows } from '@ui/report-shell/report-view-model';
import { LowStockOrder, type LowStockStore } from '../reports/low-stock-order';
import { lowStockOrdering } from '../reports/low-stock-ordering';

export interface ItemBuying {
  /** The warehouses the caller may order for. */
  readonly stores: Signal<ReadonlyMap<string, LowStockStore>>;
  /** The shortages «شراء» may start an order for. */
  readonly buyable: (rows: readonly LowStockRow[]) => readonly LowStockRow[];
}

/** Who is offered «شراء» on an item under «حد الطلب», by the rule of the low-stock report. Call it in an injection context. */
export function itemBuying(rows: () => readonly LowStockRow[]): ItemBuying {
  const { stores } = lowStockOrdering({
    starts: () => rows().length > 0,
    warehouseId: () => undefined,
    ready: () => true,
    rows,
    total: () => rows().length,
    view: () => null,
  });
  return { stores, buyable: (all) => all.filter((r) => stores().has(r.warehouseId)) };
}

/** «شراء»: the window that orders from the low-stock report, for the shortages of one item (association_docs#242 gives the item an order
 * of its own). It opens on top, also on the item's own page. */
@Component({
  selector: 'app-item-buy',
  imports: [LowStockOrder],
  providers: NOT_THE_PAGE,
  template: `
    @if (rows()) {
      <app-low-stock-order [stores]="stores()" [readAll]="readAll" (closed)="closed.emit()" />
    }
  `,
})
export class ItemBuy {
  /** What to order; null = closed. */
  readonly rows = input.required<readonly LowStockRow[] | null>();
  readonly stores = input.required<ReadonlyMap<string, LowStockStore>>();
  readonly closed = output<void>();

  protected readonly readAll: ReadAllRows = () => {
    const rows = this.rows() ?? [];
    return Promise.resolve({ tables: [{ columns: [], rows }], loaded: rows.length, total: rows.length });
  };
}
