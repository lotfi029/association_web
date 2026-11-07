import { inject } from '@angular/core';
import { forkJoin, map } from 'rxjs';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { KitchenRequestsApiService } from './kitchen-requests-api.service';
import { OPEN_PURCHASE_ORDER_STATUSES } from './models/purchase-order.model';
import { PurchaseOrdersApiService } from './purchase-orders-api.service';
import { StockCountsApiService } from './stock-counts-api.service';
import { StockEntriesApiService } from './stock-entries-api.service';

/** The read gates of the stock entries / counts lists (and of `/api/inventory/kitchen-requests`). */
const ENTRIES_READ = [InventoryPermissions.StockEntries.View, KitchenPermissions.Store.View];
const COUNTS_READ = [InventoryPermissions.StockCounts.View, KitchenPermissions.Store.View];

/** M9 F12/C2. Registered into `NAV_BADGE_SOURCES` from `app.config.ts` (the one `app-root` file
 * allowed to import a `data/<module>` service directly). Every source reuses the exact endpoint + permission its own list
 * page reads — no new API surface. INV2-S8: the stock entries and counts lists are server-paged, so each count is the
 * filter's `totalCount` at `pageSize: 1`:
 * - `dEnt` Draft stock entries except Draft `KitchenReturn` ones (those are `pendKrr`; the API list has no "not this
 *   purpose" filter, so it is the Draft total minus the Draft KitchenReturn total), `trEnt` transfers in transit, `pendKrr` kitchen returns waiting (Draft `KitchenReturn`
 *   entries), `dCnt` Draft counts, `openReq` open kitchen requests; `openPo` open purchase orders. */
export function inventoryBadgeSources(): readonly NavBadgeSource[] {
  const entriesApi = inject(StockEntriesApiService);
  const countsApi = inject(StockCountsApiService);
  const purchaseOrdersApi = inject(PurchaseOrdersApiService);
  const kitchenRequestsApi = inject(KitchenRequestsApiService);

  return [
    {
      key: 'dEnt',
      permission: ENTRIES_READ,
      load: () =>
        forkJoin([entriesApi.list({ status: 'Draft', pageSize: 1 }), entriesApi.list({ purpose: 'KitchenReturn', status: 'Draft', pageSize: 1 })]).pipe(
          map(([all, kitchenReturns]) => Math.max(0, all.totalCount - kitchenReturns.totalCount)),
        ),
    },
    { key: 'trEnt', permission: ENTRIES_READ, load: () => entriesApi.list({ status: 'InTransit', pageSize: 1 }).pipe(map((page) => page.totalCount)) },
    {
      key: 'pendKrr',
      permission: ENTRIES_READ,
      load: () => entriesApi.list({ purpose: 'KitchenReturn', status: 'Draft', pageSize: 1 }).pipe(map((page) => page.totalCount)),
    },
    { key: 'dCnt', permission: COUNTS_READ, load: () => countsApi.list({ status: 'Draft', pageSize: 1 }).pipe(map((page) => page.totalCount)) },
    {
      key: 'openReq',
      permission: ENTRIES_READ,
      load: () => kitchenRequestsApi.list({ pageSize: 1 }).pipe(map((page) => page.totalCount)),
    },
    // W5 (KS-W2 W8): open purchase orders (Draft / Sent / PartiallyReceived) in the caller's scope, on «أوامر الشراء» in
    // both modules — the list page's own read (`kind=All`), `PurchaseOrders.View` OR `Kitchen.Store.View`.
    {
      key: 'openPo',
      permission: [InventoryPermissions.PurchaseOrders.View, KitchenPermissions.Store.View],
      load: () =>
        purchaseOrdersApi.list({ kind: 'All' }).pipe(map((rows) => rows.filter((r) => OPEN_PURCHASE_ORDER_STATUSES.includes(r.status)).length)),
    },
  ];
}
