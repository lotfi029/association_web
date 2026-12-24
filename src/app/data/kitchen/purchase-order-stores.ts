import { type Signal, computed, inject } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import type { ScopeStore } from '@data/reference/scope.store';
import { safeHttpResource } from '@util/safe-resource';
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

/** The kitchen side (PO-6S): the active ones of «مخازن المطبخ», read while `wanted` and only with `Kitchen.Purchases.Manage`;
 * none until they are in. Call it in an injection context. */
export function kitchenOrderStores(wanted: () => boolean): { readonly stores: Signal<readonly PurchaseOrderStore[]>; readonly isLoading: Signal<boolean> } {
  const permissions = inject(PermissionService);
  const warehouses = safeHttpResource<readonly KitchenWarehouseItem[]>(() =>
    wanted() && permissions.has(KitchenPermissions.Purchases.Manage) ? '/api/kitchen/warehouses' : undefined,
  );
  const stores = computed(() =>
    (warehouses.value() ?? []).filter((w) => w.warehouseIsActive).map((w) => ({ id: w.warehouseId, nameAr: w.warehouseNameAr ?? '—' })),
  );
  return { stores, isLoading: warehouses.isLoading };
}
