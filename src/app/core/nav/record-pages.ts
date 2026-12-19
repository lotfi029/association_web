import type { Permission } from '@core/permissions/permissions';
import { tabAnyOf } from './ia';

/**
 * SFW-FIX-4: a record's own page (`<prefix>/<id>`, a `detail(...)` route in `app.pages.ts`) and the list tab that guards
 * it. The route's `canMatch` and the record window's «فتح كصفحة» both read the guard from here, so they never drift.
 * The kitchen side's purchase-order page has a narrower guard of its own (`KITCHEN_PO_PAGE_READ` in
 * `features/kitchen-store/po-page.ts`).
 */
export const RECORD_PAGES = {
  transaction: { prefix: 'finance/transactions', pageId: 'ftx', tabId: 'register' },
  entry: { prefix: 'finance/entries', pageId: 'ftx', tabId: 'entries' },
  account: { prefix: 'finance/accounts', pageId: 'facc', tabId: 'accounts' },
  fund: { prefix: 'finance/funds', pageId: 'settings', tabId: 'funds' },
  reconciliation: { prefix: 'finance/reconciliations', pageId: 'facc', tabId: 'reconciliations' },
  supplier: { prefix: 'suppliers', pageId: 'sups', tabId: 'list' },
  warehouse: { prefix: 'inventory/warehouses', pageId: 'invsetup', tabId: 'warehouses' },
  poInventory: { prefix: 'inventory/purchase-orders', pageId: 'invpo', tabId: 'purchase-orders' },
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
