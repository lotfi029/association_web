import { describe, expect, it } from 'vitest';
import { canOpenPurchaseOrderPage, KITCHEN_PO_PAGE_READ, purchaseOrderPageLink } from './po-page';

const ID = '0193a000-0000-7000-8000-000000000042';
const holding = (...held: string[]) => (p: string) => held.includes(p);

/** SFW: each side's PO window opens its own page, and only for a caller the page (and the PO read) lets in. */
describe('purchase order page (SFW)', () => {
  it('links each side to its own page', () => {
    expect(purchaseOrderPageLink('inventory', ID)).toBe(`/inventory/purchase-orders/${ID}`);
    expect(purchaseOrderPageLink('kitchen', ID)).toBe(`/kitchen/supply/purchase-orders/${ID}`);
  });

  it('the kitchen side: one of the PO read’s kitchen permissions, never Store.View or the inventory grant alone', () => {
    expect(canOpenPurchaseOrderPage('kitchen', holding('Kitchen.Store.View'))).toBe(false);
    expect(canOpenPurchaseOrderPage('kitchen', holding('Inventory.PurchaseOrders.View'))).toBe(false);
    for (const p of KITCHEN_PO_PAGE_READ) expect(canOpenPurchaseOrderPage('kitchen', holding(p))).toBe(true);
  });

  it('the inventory side: the invpo tab’s guard', () => {
    expect(canOpenPurchaseOrderPage('inventory', holding('Inventory.PurchaseOrders.View'))).toBe(true);
    expect(canOpenPurchaseOrderPage('inventory', holding('Kitchen.Purchases.Manage'))).toBe(false);
  });
});
