import type { Permission } from '@core/permissions/permissions';
import { tabAnyOf } from './ia';

/**
 * SFW-FIX-4: a record's own page (`<prefix>/<id>`, a `detail(...)` route in `app.pages.ts`) and the list tab that guards
 * it. The route's `canMatch` and the record window's «فتح كصفحة» both read the guard from here, so they never drift.
 * The kitchen side's purchase-order page has a narrower guard of its own (`KITCHEN_PO_PAGE_READ`).
 */
export const RECORD_PAGES = {
  transaction: { prefix: 'finance/transactions', pageId: 'ftx', tabId: 'register' },
  account: { prefix: 'finance/accounts', pageId: 'facc', tabId: 'accounts' },
  fund: { prefix: 'finance/funds', pageId: 'ffund', tabId: 'funds' },
  reconciliation: { prefix: 'finance/reconciliations', pageId: 'facc', tabId: 'reconciliations' },
  supplier: { prefix: 'suppliers', pageId: 'sups', tabId: 'list' },
  warehouse: { prefix: 'inventory/warehouses', pageId: 'invsetup', tabId: 'warehouses' },
  poInventory: { prefix: 'inventory/purchase-orders', pageId: 'invpo', tabId: 'purchase-orders' },
  lending: { prefix: 'inventory/lending', pageId: 'lend', tabId: 'lendings' },
  device: { prefix: 'inventory/lending/devices', pageId: 'lend', tabId: 'units' },
  retirement: { prefix: 'inventory/lending/retirement', pageId: 'lend', tabId: 'retirement' },
} as const;

export type RecordPageKind = keyof typeof RECORD_PAGES;

/** The permissions that open `kind`'s page: its list tab's any-of (`[]` if the tab is gone, so the button hides). */
export function recordPageAnyOf(kind: RecordPageKind): readonly Permission[] {
  const page = RECORD_PAGES[kind];
  return tabAnyOf(page.pageId, page.tabId);
}

/** The record's page, for a caller who may open it; else null (no «فتح كصفحة»). */
export function recordPageLink(kind: RecordPageKind, id: string | null | undefined, has: (permission: string) => boolean): string | null {
  return id && recordPageAnyOf(kind).some((p) => has(p)) ? `/${RECORD_PAGES[kind].prefix}/${id}` : null;
}

/** SFW: who may open a purchase order's page from the kitchen side (`/kitchen/supply/purchase-orders/<id>`) - the kitchen
 * permissions the API's `GET /api/inventory/purchase-orders/{id}` accepts. Narrower than the kitchen tab's any-of on
 * purpose: `Kitchen.Store.View` opens the list but not the read. The route guard, the window's «فتح كصفحة» and a line's
 * order numbers all use this one list, so they never drift. */
export const KITCHEN_PO_PAGE_READ = ['Kitchen.Purchases.Receive', 'Kitchen.Purchases.Manage', 'Kitchen.MaterialRequests.Submit'] as const;

/** Who the API's reads of the purchase orders let in, one and all: the inventory's readers and the kitchen's. */
export const PURCHASE_ORDER_READ: readonly Permission[] = ['Inventory.PurchaseOrders.View', ...KITCHEN_PO_PAGE_READ];

/** A purchase order's page on the kitchen side, for a caller who may open it; else null. */
export function kitchenOrderPageLink(id: string, has: (permission: string) => boolean): string | null {
  return KITCHEN_PO_PAGE_READ.some((p) => has(p)) ? `/kitchen/supply/purchase-orders/${id}` : null;
}
