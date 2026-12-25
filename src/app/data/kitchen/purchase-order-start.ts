import { KitchenPermissions } from '@core/permissions/permissions';

/** What the rule asks of an order (`PurchaseOrderSummary`). */
interface StartableOrder {
  readonly status: string;
  readonly lineCount: number;
  readonly source: string;
  readonly toKitchen: boolean;
}

/**
 * «بدء التنفيذ» from the kitchen's own screens, as the API's `PUT /api/inventory/purchase-orders/{id}/send` lets it: who manages
 * the kitchen's orders, for one delivered to the kitchen; and the kitchen itself, for a draft it raised.
 */
export function mayStartKitchenOrder(o: StartableOrder, has: (permission: string) => boolean): boolean {
  if (o.status !== 'Draft' || o.lineCount === 0) return false;
  return (o.toKitchen && has(KitchenPermissions.Purchases.Manage)) || (o.source !== 'Manual' && has(KitchenPermissions.MaterialRequests.Submit));
}
