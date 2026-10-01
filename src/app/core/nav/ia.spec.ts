import { describe, expect, it } from 'vitest';
import * as catalogModule from '@core/permissions/permissions';
import { IA_GROUPS, IA_PAGES, pageAllowed, pageForPath, pageLink, resolveTab, tabAllowed } from './ia';
import { QUICK_ACTIONS } from './quick-actions';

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
    expect(page('invdocs').tabs.filter((t) => tabAllowed(t, storekeeper)).map((t) => t.id)).toEqual(['all', 'receipts', 'transfers']);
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
    expect(pageForPath('/kitchen/plans/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/plans/abc/report')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/seasons/abc/report')?.id).toBe('ksetup');
    expect(pageForPath('/inventory/documents')?.id).toBe('invdocs');
    expect(pageForPath('/finance')?.id).toBe('fov');
    expect(pageForPath('/login')).toBeNull();
  });
});

/** D2 (design v2): the side-list hubs and Home's quick actions. */
describe('IA (D2)', () => {
  it('lays out Reports and Settings as side lists; every Settings section sits under a module group (D-11)', () => {
    expect(IA_PAGES.filter((p) => p.layout === 'side').map((p) => p.id)).toEqual(['reports', 'settings']);
    expect(page('settings').tabs.every((t) => !!t.group)).toBe(true);
    const accountant = holder('Finance.Funds.View', 'Finance.Categories.View');
    expect(page('settings').tabs.filter((t) => tabAllowed(t, accountant)).map((t) => t.id)).toEqual(['funds', 'categories']);
    expect(pageAllowed(page('settings'), holder('HR.Employees.View'))).toBe(false);
  });

  it('gates every quick action by a permission of the catalog', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    expect(catalog.size).toBe(184);
    for (const q of QUICK_ACTIONS) expect(catalog.has(q.permission), q.id).toBe(true);
    expect(new Set(QUICK_ACTIONS.map((q) => q.id)).size).toBe(QUICK_ACTIONS.length);
  });
});

/** D4 (design v2): «مستند جديد» — each action opens an existing tab and is gated by a catalog permission. */
describe('IA (D4)', () => {
  it('points every header action at one of its page tabs, gated by a catalog permission', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    const withActions = IA_PAGES.filter((p) => p.actions?.length);
    expect(withActions.map((p) => p.id)).toEqual(['invdocs', 'kprod', 'kmat', 'ftx']);
    for (const p of withActions) {
      for (const a of p.actions!) {
        expect(p.tabs.some((t) => t.id === a.tab), a.id).toBe(true);
        expect(catalog.has(a.permission), a.id).toBe(true);
      }
    }
  });
});
