import type { StoreSide } from './store-side';

/** SFW: who may open a purchase order's page from the kitchen side (`/kitchen/supply/purchase-orders/<id>`) - the kitchen
 * permissions the API's `GET /api/inventory/purchase-orders/{id}` accepts. Narrower than the kitchen tab's any-of on
 * purpose: `Kitchen.Store.View` opens the list but not the read. The route guard and the window's «فتح كصفحة» both use
 * this one list, so they never drift. */
export const KITCHEN_PO_PAGE_READ = ['Kitchen.Purchases.Receive', 'Kitchen.Purchases.Manage', 'Kitchen.MaterialRequests.Submit'] as const;

/** SFW: the purchase order's page on each side. */
export function purchaseOrderPageLink(side: StoreSide, id: string): string {
  return side === 'kitchen' ? `/kitchen/supply/purchase-orders/${id}` : `/inventory/purchase-orders/${id}`;
}

/** SFW: may this caller open the PO's page from `side`'s window? The kitchen side needs one of `KITCHEN_PO_PAGE_READ` (a
 * Store.View-only or Inventory-only caller gets no button there); the inventory side the `invpo` tab's guard. */
export function canOpenPurchaseOrderPage(side: StoreSide, has: (permission: string) => boolean): boolean {
  return side === 'kitchen' ? KITCHEN_PO_PAGE_READ.some((p) => has(p)) : has('Inventory.PurchaseOrders.View');
}
