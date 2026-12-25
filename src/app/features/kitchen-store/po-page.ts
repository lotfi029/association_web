import { KITCHEN_PO_PAGE_READ, RECORD_PAGES, recordPageAnyOf } from '@core/nav/record-pages';
import type { StoreSide } from './store-side';

export { KITCHEN_PO_PAGE_READ };

/** SFW: the purchase order's page on each side. */
export function purchaseOrderPageLink(side: StoreSide, id: string): string {
  return side === 'kitchen' ? `/kitchen/supply/purchase-orders/${id}` : `/${RECORD_PAGES.poInventory.prefix}/${id}`;
}

/** SFW: may this caller open the PO's page from `side`'s window? The kitchen side needs one of `KITCHEN_PO_PAGE_READ` (a
 * Store.View-only or Inventory-only caller gets no button there); the inventory side the `invpo` tab's guard, the same
 * list as its route (`RECORD_PAGES.poInventory`, SFW-FIX-4). */
export function canOpenPurchaseOrderPage(side: StoreSide, has: (permission: string) => boolean): boolean {
  return side === 'kitchen' ? KITCHEN_PO_PAGE_READ.some((p) => has(p)) : recordPageAnyOf('poInventory').some((p) => has(p));
}
