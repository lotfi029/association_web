import { describe, expect, it } from 'vitest';
import * as catalogModule from '@core/permissions/permissions';
import { IA_GROUPS, IA_PAGES, REPORT_CATEGORY_ICON, canOpen, pageAllowed, pageForPath, pageLink, resolveTab, tabAllowed } from './ia';
import { QUICK_ACTIONS } from './quick-actions';

const holder = (...perms: string[]) => (p: string) => perms.includes(p);
const page = (id: string) => IA_PAGES.find((p) => p.id === id)!;

/** D1 (design v2): the IA table — 25 nav items, page = union of tabs (N3), tab = its old guard, tab resolution. */
describe('IA (D1)', () => {
  it('has the design sidebar: Home + 27 module pages in 5 groups + Reports + Settings = 33 (LR: + الإعارة; R2W0: +3 Finance; RD2: + قائمة الانتظار, الكفلاء والمتبرعون, إعدادات الوحدة; INV2-S7: + حركات المخزون; INV2-S8: − المستندات + الجرد + أوامر الشراء = 34; INV3-W2: − حركات المخزون − الجرد − طلبات المطابخ + المستندات = 32; KW0: − الإنتاج − المواد − الوجبات والوصفات + تخطيط الموسم + طلبات الإنتاج + بنود الإنتاج + التوريد والشراء + الوجبات والوصفات + سجل الحذف = 35; J5: + إعداد المخزون = 36; K-R1: kitchen 10 → 6 pages)', () => {
    expect(IA_PAGES.length).toBe(30); // KPW-1: − التخطيط; HR-REDESIGN: − الإجازات; K-R1: − 4 kitchen pages
    expect(IA_GROUPS.filter((g) => g.id).map((g) => g.id)).toEqual(['hr', 'inv', 'bensup', 'kit', 'fin']);
    expect(new Set(IA_PAGES.map((p) => p.id)).size).toBe(30);
    expect(IA_GROUPS.find((g) => g.id === 'inv')!.pages.map((p) => p.id)).toEqual(['invov', 'docs', 'invpo', 'lend', 'stock', 'items', 'invsetup', 'sups']);
    expect(IA_GROUPS.find((g) => g.id === 'fin')!.pages.map((p) => p.id)).toEqual(['fov', 'ftx', 'floan', 'fasset', 'fpay', 'facc']);
    // K-R1 (navigation B): six kitchen pages by flow.
    expect(IA_GROUPS.find((g) => g.id === 'kit')!.pages.map((p) => p.id)).toEqual(['ktoday', 'kprod', 'ksupply', 'kmeals', 'ksetup']);
    expect(page('kprod').tabs.map((t) => t.id)).toEqual(['lines', 'requests', 'extras']);
    expect(page('ksupply').tabs.map((t) => t.id)).toEqual(['store', 'material-requests', 'purchase-orders', 'returns']);
    expect(page('ksetup').tabs.map((t) => t.id)).toEqual(['kitchens', 'seasons', 'meals', 'categories', 'destinations', 'log']);
  });

  it('UIA-S: no two pages in one module share an icon (the module\'s own icon and «نظرة عامة»\'s dashboard exempt)', () => {
    for (const group of IA_GROUPS.filter((g) => g.id)) {
      const icons = group.pages.map((p) => p.icon).filter((icon) => icon !== group.icon && icon !== 'dashboard');
      expect(new Set(icons).size, `${group.id}: ${icons.join(', ')}`).toBe(icons.length);
    }
    expect(page('emps').icon).toBe('user');
    expect(page('kprod').icon).toBe('flame');
    expect(page('fpay').icon).toBe('banknote');
  });

  it('R2W0: the loan tabs are unscoped (R3), entries/assets carry the header fund, payroll does not (C3)', () => {
    expect(page('floan').tabs.every((t) => t.scope === null)).toBe(true);
    expect(page('fpay').tabs.every((t) => t.scope === null)).toBe(true);
    expect(page('fasset').tabs.every((t) => t.scope === 'fund')).toBe(true);
    expect(page('ftx').tabs.filter((t) => t.id === 'entries' || t.id === 'open').every((t) => t.scope === 'fund')).toBe(true);
    const pending = page('floan').tabs.find((t) => t.id === 'pending')!;
    expect(tabAllowed(pending, holder('Finance.Transactions.Approve'))).toBe(false);
    expect(tabAllowed(pending, holder('Finance.Loans.View', 'Finance.Transactions.Approve'))).toBe(true);
    expect(pageForPath('/finance/loans/abc')?.id).toBe('floan');
    expect(pageForPath('/finance/payroll/abc')?.id).toBe('fpay');
  });

  it('KXW-3/KW0: «المواد الإضافية» is unscoped — the FinanceManager (Extras.View/Approve only) sees «الإنتاج» with that tab alone', () => {
    const fm = holder('Kitchen.Extras.View', 'Kitchen.Extras.Approve');
    const extras = page('kprod').tabs.find((t) => t.id === 'extras')!;
    expect(extras.scope).toBeNull();
    expect(extras.badgeKeys).toEqual(['xtrPend']);
    expect(pageAllowed(page('kprod'), fm)).toBe(true);
    expect(page('kprod').tabs.filter((t) => tabAllowed(t, fm)).map((t) => t.id)).toEqual(['extras']);
    expect(resolveTab(page('kprod'), null, fm)?.id).toBe('extras');
    expect(pageForPath('/kitchen/requests/abc')?.id).toBe('kprod');
  });

  it('FAM-W1 (V3): canOpen decides a cross-module link by the target page / tab', () => {
    const storekeeper = holder('Inventory.Beneficiaries.View');
    expect(canOpen('/beneficiaries/abc', storekeeper)).toBe(true);
    expect(canOpen('/sponsorships', storekeeper)).toBe(false);
    expect(canOpen('/sponsorships?tab=sponsorships&open=x', holder('Beneficiaries.Sponsorships.View'), 'sponsorships')).toBe(true);
    expect(canOpen('/no-such-page', storekeeper)).toBe(false);
  });

  it('shows a page when any of its tabs is allowed, and only those tabs', () => {
    const storekeeper = holder('Inventory.StockEntries.View', 'Inventory.PurchaseOrders.View');
    expect(pageAllowed(page('docs'), storekeeper)).toBe(true);
    // INV3-W2: a StockEntries-only keeper sees «الكل» and PR / SI / ST, never OB or SA.
    expect(page('docs').tabs.filter((t) => tabAllowed(t, storekeeper)).map((t) => t.id)).toEqual(['all', 'pr', 'si', 'st']);
    expect(page('invpo').tabs.filter((t) => tabAllowed(t, storekeeper)).map((t) => t.id)).toEqual(['purchase-orders']);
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

  it('BS-W6: a record link with no tab lands on the page drawerTab, a bare link on the first tab', () => {
    const viewer = holder('Beneficiaries.Sponsorships.View');
    expect(resolveTab(page('spn'), null, viewer)?.id).toBe('dashboard');
    expect(resolveTab(page('spn'), null, viewer, true)?.id).toBe('sponsorships');
    expect(resolveTab(page('spn'), 'dashboard', viewer, true)?.id).toBe('dashboard');
    expect(page('spn').tabs.filter((t) => tabAllowed(t, viewer)).map((t) => t.id)).not.toContain('settings');
  });

  it('links /kitchen/meals with its tab (the bare path is the old recipes URL)', () => {
    expect(pageLink(page('kmeals'), holder('Kitchen.MealWaste.View'))).toEqual({ path: '/kitchen/meals', query: { tab: 'waste' } });
    expect(pageLink(page('docs'), holder('Inventory.StockEntries.View'))).toEqual({ path: '/inventory/documents', query: null });
    expect(pageLink(page('invpo'), holder('Inventory.Stock.View'))).toEqual({ path: '/inventory/purchase-orders', query: null });
  });

  it('finds the page of a path by the longest prefix', () => {
    expect(pageForPath('/kitchen')?.id).toBe('ktoday');
    expect(pageForPath('/kitchen/lines/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/runs/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/masters/meals/abc')?.id).toBe('ksetup');
    expect(pageForPath('/kitchen/operational-plans/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/recipe-versions/abc')?.id).toBe('ksetup');
    expect(pageForPath('/kitchen/seasons/abc/report')?.id).toBe('ksetup');
    expect(pageForPath('/inventory/documents/abc')?.id).toBe('docs');
    expect(pageForPath('/inventory/documents/new')?.id).toBe('docs');
    expect(pageForPath('/finance')?.id).toBe('fov');
    expect(pageForPath('/login')).toBeNull();
  });
});

/** D2 (design v2): the side-list hubs and Home's quick actions. */
describe('IA (D2)', () => {
  it('lays out Settings as a side list and Reports as a catalog (UIA-R); every Settings section sits under a module group (D-11)', () => {
    expect(IA_PAGES.filter((p) => p.layout === 'side').map((p) => p.id)).toEqual(['bset', 'settings']);
    // RD2 (A4): the beneficiaries' settings moved out of the main hub into the module; a notice there points at them.
    expect(page('settings').tabs.some((t) => t.id === 'ben-lookups')).toBe(false);
    expect(page('settings').notice?.link).toBe('/beneficiaries/settings/gov');
    expect(page('bset').tabFromPath).toBe(true);
    expect(page('bset').tabs.every((t) => !!t.group && t.anyOf.join() === 'Settings.View')).toBe(true);
    expect(IA_PAGES.filter((p) => p.layout === 'catalog').map((p) => p.id)).toEqual(['reports']);
    // UIA-R: each report category's icon is the sidebar icon of its module.
    expect(page('reports').tabs.map((t) => REPORT_CATEGORY_ICON[t.id])).toEqual(['package', 'chef', 'wallet']);
    expect(page('settings').tabs.every((t) => !!t.group)).toBe(true);
    const accountant = holder('Finance.Funds.View', 'Finance.Categories.View');
    expect(page('settings').tabs.filter((t) => tabAllowed(t, accountant)).map((t) => t.id)).toEqual(['funds', 'categories']);
    expect(pageAllowed(page('settings'), holder('HR.Employees.View'))).toBe(false);
  });

  it('gates every quick action by a permission of the catalog', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    expect(catalog.size).toBe(194); // KST: − Kitchen.Kitchens.AssignStaff / ViewAll / OperateAll. KPC: − 4 Kitchen permissions that gated nothing. KPW: − 5 Kitchen.Plans.*, − Kitchen.Purchases.Approve. KD-3/KD-4: + Inventory.PurchaseOrders.FinanceApprove, Kitchen.Purchases.Approve / Receive. SPN: − 8 Finance.Sponsorships / Programs, + 9 Beneficiaries sponsorship engine (the API catalog, 204). SE-1: + 5 Finance.Programs. FIX-I3: + Identity.Audit.View. HR-REDESIGN: − 16 HR / Identity permissions. KW0: the API catalog on kitchen-v2 (+18 Kitchen Delete / Destinations / OverrideBatch). INV3-W0: the live catalog on API inv-v3 (+9, −2 Batches). INV2-S7: + 6 StockEntries + 3 StockCounts; INV2-S8: − 29 old document permissions = the API catalog (188). LR W1: + Inventory.Lending.View/Manage, Inventory.Retirement.Request/Approve. FC W4: the API catalog at 7f00945 (+ Inventory.Beneficiaries.Export)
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
    expect(withActions.map((p) => p.id)).toEqual(['docs', 'lend', 'kprod', 'kmeals', 'ksetup', 'ftx', 'floan', 'fasset', 'fpay']);
    for (const p of withActions) {
      for (const a of p.actions!) {
        expect(p.tabs.some((t) => t.id === a.tab), a.id).toBe(true);
        expect(catalog.has(a.permission), a.id).toBe(true);
      }
    }
  });
});
