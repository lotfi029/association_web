import type { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { ScopeStore } from '@data/reference/scope.store';
import type { KitchenWarehouseItem } from './models/kv2.model';

/** A store a new purchase order may be for. */
export interface PurchaseOrderStore {
  readonly id: string;
  readonly nameAr: string;
}

/** The inventory side: the active main warehouses the caller operates (`PurchaseOrders.Manage`). */
export function inventoryOrderStores(permissions: PermissionService, scope: ScopeStore): readonly PurchaseOrderStore[] {
  if (!permissions.has(InventoryPermissions.PurchaseOrders.Manage)) return [];
  return scope
    .warehouseScope()
    .warehouses.filter((w) => w.isActive && !w.isKitchenStore && scope.canOperateWarehouse(w.id))
    .map((w) => ({ id: w.id, nameAr: w.nameAr }));
}

/** The kitchen side (PO-6S): the active ones of «مخازن المطبخ» (`GET /api/kitchen/warehouses`), with `Kitchen.Purchases.Manage`. */
export function kitchenOrderStores(permissions: PermissionService, warehouses: readonly KitchenWarehouseItem[]): readonly PurchaseOrderStore[] {
  if (!permissions.has(KitchenPermissions.Purchases.Manage)) return [];
  return warehouses.filter((w) => w.warehouseIsActive).map((w) => ({ id: w.warehouseId, nameAr: w.warehouseNameAr ?? '—' }));
}
