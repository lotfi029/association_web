import type { KitchenStoreManagedFrom } from './inventory.model';

/**
 * W4 (KS-W1 W2/W3). `GET /api/inventory/kitchen-stores/overview?kitchenId=` — read verbatim from
 * `Inventory.Contracts/Warehouses/KitchenStoreContracts.cs` (KS-A1 S9). The two `canOperate…` flags are the
 * caller's own, evaluated with the server's write rule (S7); `managedFrom` is the live `KitchenStoreManagedFrom`.
 */
export interface KitchenStoreOverviewItem {
  readonly warehouseId: string;
  readonly code: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly kitchenId: string;
  readonly kitchenNameAr: string | null;
  readonly productsInStock: number;
  readonly lowStockCount: number;
  readonly expiringSoonCount: number;
  readonly expiredCount: number;
  readonly openMaterialRequests: number;
  readonly openPurchaseOrders: number;
  readonly ordersAwaitingPurchase: number;
  readonly lastReceiptDate: string | null;
  readonly canOperateFromInventory: boolean;
  readonly canOperateFromKitchen: boolean;
}

export interface KitchenStoreOverview {
  readonly managedFrom: KitchenStoreManagedFrom;
  readonly canOperateFromInventory: boolean;
  readonly canOperateFromKitchen: boolean;
  readonly stores: readonly KitchenStoreOverviewItem[];
}
