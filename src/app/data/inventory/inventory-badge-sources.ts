import { inject } from '@angular/core';
import { map } from 'rxjs';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { totalCount } from '@util/server-paging';
import { DocumentsApiService } from './documents-api.service';
import { OPEN_PURCHASE_ORDER_STATUSES } from './models/purchase-order.model';
import { PurchaseOrdersApiService } from './purchase-orders-api.service';

/**
 * M9 F12/C2. Registered into `NAV_BADGE_SOURCES` from `app.config.ts`. INV3-W1: the V3 documents; each count is the
 * list's `X-Total-Count` at `pageSize: 1` (0-based `page: 0`):
 * - `dDoc` Draft documents of every type the caller can view (`/api/inventory/documents`);
 * - `trDoc` transfers in transit (`/stock-transfers?status=InTransit`);
 * - `dSa` Draft stock adjustments (a subset of `dDoc`, for the adjustments tab);
 * - `openPo` open purchase orders - `PurchaseOrders.View` only (V3 accepts no `Kitchen.Store.*` here, C3).
 * The INV2 `pendKrr` (kitchen returns) and `openReq` (kitchen requests) are gone with the kitchen link (WD3).
 */
export function inventoryBadgeSources(): readonly NavBadgeSource[] {
  const documentsApi = inject(DocumentsApiService);
  const purchaseOrdersApi = inject(PurchaseOrdersApiService);
  const one = { page: 0, pageSize: 1 } as const;

  return [
    {
      key: 'dDoc',
      permission: [
        InventoryPermissions.StockEntries.View,
        InventoryPermissions.StockCounts.View,
        InventoryPermissions.OpeningBalances.View,
      ],
      load: () =>
        documentsApi
          .listAll({ status: 'Draft', ...one })
          .pipe(map((res) => totalCount(res.headers, res.body?.length ?? 0))),
    },
    {
      key: 'trDoc',
      permission: [InventoryPermissions.StockEntries.View],
      load: () =>
        documentsApi
          .list('StockTransfer', { status: 'InTransit', ...one })
          .pipe(map((res) => totalCount(res.headers, res.body?.length ?? 0))),
    },
    {
      key: 'dSa',
      permission: [InventoryPermissions.StockCounts.View],
      load: () =>
        documentsApi
          .list('StockAdjustment', { status: 'Draft', ...one })
          .pipe(map((res) => totalCount(res.headers, res.body?.length ?? 0))),
    },
    {
      key: 'openPo',
      permission: [InventoryPermissions.PurchaseOrders.View],
      load: () =>
        purchaseOrdersApi
          .list({ kind: 'All' })
          .pipe(
            map(
              (rows) => rows.filter((r) => OPEN_PURCHASE_ORDER_STATUSES.includes(r.status)).length,
            ),
          ),
    },
  ];
}
