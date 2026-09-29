import { inject } from '@angular/core';
import { map } from 'rxjs';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { AdjustmentsApiService } from './adjustments-api.service';
import { DistributionsApiService } from './distributions-api.service';
import { KitchenReturnReceiptsApiService } from './kitchen-return-receipts-api.service';
import { KitchenRequestsApiService } from './kitchen-requests-api.service';
import { OPEN_PURCHASE_ORDER_STATUSES } from './models/purchase-order.model';
import { PurchaseOrdersApiService } from './purchase-orders-api.service';
import { ReceiptsApiService } from './receipts-api.service';
import { TransfersApiService } from './transfers-api.service';

/** M9 F12/C2. Registered into `NAV_BADGE_SOURCES` from `app.config.ts` (the one `app-root` file
 * allowed to import a `data/<module>` service directly). Every source here reuses the exact
 * endpoint + permission its own list page already reads — no new API surface. Five of the six
 * (`dRcv`/`dDst`/`dTrf`/`dAdj`/`pendKrr`) hit an **unpaged**, status-filterable list endpoint, so
 * the count is the filtered array's own length; only `openReq` is genuinely server-paged
 * (`OpenKitchenRequestPage.totalCount`), so that one alone uses `pageSize: 1`. */
export function inventoryBadgeSources(): readonly NavBadgeSource[] {
  const receiptsApi = inject(ReceiptsApiService);
  const purchaseOrdersApi = inject(PurchaseOrdersApiService);
  const distributionsApi = inject(DistributionsApiService);
  const transfersApi = inject(TransfersApiService);
  const adjustmentsApi = inject(AdjustmentsApiService);
  const kitchenReturnReceiptsApi = inject(KitchenReturnReceiptsApiService);
  const kitchenRequestsApi = inject(KitchenRequestsApiService);

  return [
    { key: 'dRcv', permission: InventoryPermissions.Receipts.View, load: () => receiptsApi.list({ status: 'Draft' }).pipe(map((rows) => rows.length)) },
    {
      key: 'dDst',
      permission: InventoryPermissions.Distributions.View,
      load: () => distributionsApi.list({ status: 'Draft' }).pipe(map((rows) => rows.length)),
    },
    { key: 'dTrf', permission: InventoryPermissions.Transfers.View, load: () => transfersApi.list({ status: 'Draft' }).pipe(map((rows) => rows.length)) },
    {
      key: 'dAdj',
      permission: InventoryPermissions.Adjustments.View,
      load: () => adjustmentsApi.list({ status: 'Draft' }).pipe(map((rows) => rows.length)),
    },
    {
      key: 'pendKrr',
      permission: InventoryPermissions.KitchenReturns.View,
      load: () => kitchenReturnReceiptsApi.list({ status: 'Pending' }).pipe(map((rows) => rows.length)),
    },
    {
      key: 'openReq',
      permission: InventoryPermissions.KitchenIssues.View,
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
