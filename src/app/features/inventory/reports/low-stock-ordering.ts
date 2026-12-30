import { type Signal, type WritableSignal, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { inventoryOrderStores, kitchenOrderStores } from '@data/kitchen/purchase-order-stores';
import { ScopeStore } from '@data/reference/scope.store';
import type { LowStockStore } from './low-stock-order';

/** What «أمر شراء» needs to know of the report on screen. */
export interface OrderingReport {
  /** The report starts purchase orders, and it runs. */
  readonly starts: () => boolean;
  /** The warehouse it is filtered to, if any. */
  readonly warehouseId: () => string | undefined;
  readonly ready: () => boolean;
  /** The rows on screen, of `total`. */
  readonly rows: () => readonly unknown[];
  readonly total: () => number;
  /** Changes with the report and its filters. */
  readonly view: () => unknown;
}

export interface LowStockOrdering {
  /** The warehouses the caller may order for, each with the side its order is managed from. */
  readonly stores: Signal<ReadonlyMap<string, LowStockStore>>;
  /** `stores` is whole: every read behind it has ended. */
  readonly settled: Signal<boolean>;
  /** «أمر شراء» is offered. */
  readonly offered: Signal<boolean>;
  /** Its window is open; closed again whenever the report or its filters change. */
  readonly open: WritableSignal<boolean>;
}

/** «أمر شراء» of the low-stock report (its window: `LowStockOrder`): who is offered it, and for which warehouses. Call it in
 * an injection context. */
export function lowStockOrdering(report: OrderingReport): LowStockOrdering {
  const permissions = inject(PermissionService);
  const scope = inject(ScopeStore);
  const kitchen = kitchenOrderStores(report.starts);

  // By the check of the purchase-orders page. The inventory side also needs that page's `PurchaseOrders.View`: without it
  // the order could not open.
  const stores = computed<ReadonlyMap<string, LowStockStore>>(() => {
    const main = permissions.has(InventoryPermissions.PurchaseOrders.View) ? inventoryOrderStores(permissions, scope) : [];
    const all = new Map<string, LowStockStore>(main.map((s) => [s.id, { ...s, side: 'inventory' }]));
    for (const s of kitchen.stores()) if (!all.has(s.id)) all.set(s.id, { ...s, side: 'kitchen' });
    return all;
  });
  const settled = computed(() => !kitchen.isLoading() && (scope.warehouseScopeSettled() || !permissions.has(InventoryPermissions.PurchaseOrders.Manage)));
  const offered = computed(() => {
    if (!report.starts()) return false;
    const asked = report.warehouseId();
    if (asked ? !stores().has(asked) : stores().size === 0) return false;
    // Once the rows are in, one of them has to be in such a warehouse; the rows of the other pages are not known here.
    const rows = report.rows() as readonly LowStockRow[];
    return !report.ready() || rows.length < report.total() || rows.some((r) => stores().has(r.warehouseId));
  });
  const open = linkedSignal<unknown, boolean>({ source: report.view, computation: () => false });
  effect(() => {
    if (report.starts() && permissions.has(InventoryPermissions.PurchaseOrders.Manage)) untracked(() => scope.ensureWarehouseScopeLoaded());
  });
  return { stores, settled, offered, open };
}
