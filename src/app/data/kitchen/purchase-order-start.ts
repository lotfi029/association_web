import { effect, inject, untracked } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions, type Permission } from '@core/permissions/permissions';
import { ScopeStore } from '@data/reference/scope.store';

/** What the rule asks of an order, listed (`PurchaseOrderSummary`) or read by itself (`PurchaseOrderDetail`). */
interface StartableOrder {
  readonly status: string;
  readonly source: string;
  readonly toKitchen: boolean;
  readonly warehouseId: string;
  /** Only the order's own read says it; it is what `source` means. */
  readonly kitchenRaised?: boolean;
  /** Not given: whether there is something on it is the caller's to say. */
  readonly lineCount?: number;
}

/** Without one of these nobody starts an order; `mayStartOrder` says which orders each one starts. */
export const ORDER_STARTERS: readonly Permission[] = [KitchenPermissions.MaterialRequests.Submit, InventoryPermissions.PurchaseOrders.Manage, KitchenPermissions.Purchases.Manage];

export const kitchenRaised = (o: Pick<StartableOrder, 'kitchenRaised' | 'source'>): boolean => o.kitchenRaised ?? o.source !== 'Manual';

/**
 * «بدء التنفيذ», as the API's `PUT /api/inventory/purchase-orders/{id}/send` lets it (`SendPurchaseOrderHandler`): the kitchen, for a
 * draft it raised; who manages the kitchen's orders, for one delivered to the kitchen; and who manages the inventory's, for one
 * delivered to a warehouse they operate.
 */
export function mayStartOrder(o: StartableOrder, has: (permission: string) => boolean, operates: (warehouseId: string) => boolean): boolean {
  if (o.status !== 'Draft' || o.lineCount === 0) return false;
  return (
    (kitchenRaised(o) && has(KitchenPermissions.MaterialRequests.Submit)) ||
    (o.toKitchen && has(KitchenPermissions.Purchases.Manage)) ||
    (has(InventoryPermissions.PurchaseOrders.Manage) && operates(o.warehouseId))
  );
}

/** `mayStartOrder` for the person signed in. The shell reads their warehouses only inside the inventory, so this asks for them, for
 * who needs them and while `serves()`. Call it in an injection context. */
export function injectMayStartOrder(serves: () => boolean = () => true): (o: StartableOrder) => boolean {
  const permissions = inject(PermissionService);
  const scope = inject(ScopeStore);
  effect(() => {
    if (serves() && permissions.has(InventoryPermissions.PurchaseOrders.Manage)) untracked(() => scope.ensureWarehouseScopeLoaded());
  });
  return (o) => mayStartOrder(o, (p) => permissions.has(p), (id) => scope.canOperateWarehouse(id));
}
