import { describe, expect, it } from 'vitest';
import { IA_GROUPS, IA_PAGES, pageAllowed, pageForPath, pageLink, resolveTab, tabAllowed } from './ia';

const holder = (...perms: string[]) => (p: string) => perms.includes(p);
const page = (id: string) => IA_PAGES.find((p) => p.id === id)!;

/** D1 (design v2): the IA table — 25 nav items, page = union of tabs (N3), tab = its old guard, tab resolution. */
describe('IA (D1)', () => {
  it('has the design sidebar: Home + 22 module pages in 5 groups + Reports + Settings = 25', () => {
    expect(IA_PAGES.length).toBe(25);
    expect(IA_GROUPS.filter((g) => g.id).map((g) => g.id)).toEqual(['hr', 'inv', 'bensup', 'kit', 'fin']);
    expect(new Set(IA_PAGES.map((p) => p.id)).size).toBe(25);
  });

  it('shows a page when any of its tabs is allowed, and only those tabs', () => {
    const storekeeper = holder('Inventory.Receipts.View', 'Inventory.Transfers.View');
    expect(pageAllowed(page('invdocs'), storekeeper)).toBe(true);
    expect(page('invdocs').tabs.filter((t) => tabAllowed(t, storekeeper)).map((t) => t.id)).toEqual(['receipts', 'transfers']);
    expect(pageAllowed(page('ftx'), storekeeper)).toBe(false);
    expect(pageAllowed(page('home'), storekeeper)).toBe(true);
  });

  it('keeps a stacked old guard: the catalogue tab needs Suppliers.View AND SupplierProducts.View', () => {
    const tab = page('sups').tabs.find((t) => t.id === 'catalogue')!;
    expect(tabAllowed(tab, holder('Inventory.Suppliers.View'))).toBe(false);
    expect(tabAllowed(tab, holder('Inventory.SupplierProducts.View'))).toBe(false);
    expect(tabAllowed(tab, holder('Inventory.Suppliers.View', 'Inventory.SupplierProducts.View'))).toBe(true);
  });

  it('resolves a requested tab, falling back to the first allowed one', () => {
    const cook = holder('Kitchen.MealDistributions.View');
    expect(resolveTab(page('kmeals'), 'batches', cook)?.id).toBe('distributions');
    expect(resolveTab(page('kmeals'), null, cook)?.id).toBe('distributions');
    expect(resolveTab(page('kmeals'), 'waste', holder('Kitchen.MealWaste.View', 'Kitchen.Stock.View'))?.id).toBe('waste');
    expect(resolveTab(page('kmeals'), null, holder())).toBeNull();
  });

  it('links /kitchen/meals with its tab (the bare path is the old recipes URL)', () => {
    expect(pageLink(page('kmeals'), holder('Kitchen.MealWaste.View'))).toEqual({ path: '/kitchen/meals', query: { tab: 'waste' } });
    expect(pageLink(page('invdocs'), holder('Inventory.Receipts.View'))).toEqual({ path: '/inventory/documents', query: null });
  });

  it('finds the page of a path by the longest prefix', () => {
    expect(pageForPath('/kitchen')?.id).toBe('ktoday');
    expect(pageForPath('/kitchen/production/abc/report')?.id).toBe('kprod');
    expect(pageForPath('/inventory/documents')?.id).toBe('invdocs');
    expect(pageForPath('/finance')?.id).toBe('fov');
    expect(pageForPath('/login')).toBeNull();
  });
});
