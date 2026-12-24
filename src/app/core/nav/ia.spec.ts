import { describe, expect, it } from 'vitest';
import * as catalogModule from '@core/permissions/permissions';
import { IA_GROUPS, IA_PAGES, MODULE_SETTINGS_PAGES, REPORT_CATEGORY_ICON, canOpen, pageAllowed, pageForPath, pageLink, resolveTab, tabAllowed } from './ia';

const holder = (...perms: string[]) => (p: string) => perms.includes(p);
const page = (id: string) => IA_PAGES.find((p) => p.id === id)!;

/** D1 (design v2): the IA table — 25 nav items, page = union of tabs (N3), tab = its old guard, tab resolution. */
describe('IA (D1)', () => {
  it('has the design sidebar: Home + 27 module pages in 5 groups + Reports + Settings = 33 (LR: + الإعارة; R2W0: +3 Finance; RD2: + قائمة الانتظار, الكفلاء والمتبرعون, إعدادات الوحدة; INV2-S7: + حركات المخزون; INV2-S8: − المستندات + الجرد + أوامر الشراء = 34; INV3-W2: − حركات المخزون − الجرد − طلبات المطابخ + المستندات = 32; KW0: − الإنتاج − المواد − الوجبات والوصفات + تخطيط الموسم + طلبات الإنتاج + بنود الإنتاج + التوريد والشراء + الوجبات والوصفات + سجل الحذف = 35; J5: + إعداد المخزون = 36; K-R1: kitchen 10 → 6 pages)', () => {
    expect(IA_PAGES.length).toBe(28); // BRD: − قائمة الانتظار − الكفلاء والمتبرعون. NWF N5: + الاحتياجات. FRD W7: + إعدادات الحسابات. KPW-1: − التخطيط; HR-REDESIGN: − الإجازات; K-R1: − 4 kitchen pages; RAP: − الأصول − الرواتب
    expect(IA_GROUPS.filter((g) => g.id).map((g) => g.id)).toEqual(['hr', 'inv', 'bensup', 'kit', 'fin']);
    expect(new Set(IA_PAGES.map((p) => p.id)).size).toBe(28);
    expect(IA_GROUPS.find((g) => g.id === 'bensup')!.pages.map((p) => p.label)).toEqual(['الأسر', 'الاحتياجات', 'الكفالات', 'الإعدادات']);
    expect(IA_GROUPS.find((g) => g.id === 'inv')!.pages.map((p) => p.id)).toEqual(['invov', 'docs', 'invpo', 'lend', 'stock', 'items', 'invsetup', 'sups']);
    expect(IA_GROUPS.find((g) => g.id === 'fin')!.pages.map((p) => p.id)).toEqual(['fov', 'ftx', 'floan', 'facc', 'fset']);
    // K-R1 (navigation B): six kitchen pages by flow.
    expect(IA_GROUPS.find((g) => g.id === 'kit')!.pages.map((p) => p.id)).toEqual(['ktoday', 'kprod', 'ksupply', 'kmeals', 'ksetup']);
    expect(page('kprod').tabs.map((t) => t.id)).toEqual(['lines']);
    expect(page('ksupply').tabs.map((t) => t.id)).toEqual(['store', 'material-requests', 'purchase-orders', 'returns']);
    expect(page('ksetup').tabs.map((t) => t.id)).toEqual(['meals', 'categories', 'production-settings', 'kitchen-warehouses', 'log']);
  });

  it('UIA-S: no two pages in one module share an icon (the module\'s own icon and «نظرة عامة»\'s dashboard exempt)', () => {
    for (const group of IA_GROUPS.filter((g) => g.id)) {
      const icons = group.pages.map((p) => p.icon).filter((icon) => icon !== group.icon && icon !== 'dashboard');
      expect(new Set(icons).size, `${group.id}: ${icons.join(', ')}`).toBe(icons.length);
    }
    expect(page('emps').icon).toBe('user');
    expect(page('kprod').icon).toBe('flame');
  });

  it('R2W0: the loan tabs are unscoped (R3), entries carry the header fund (RAP: the assets and payroll pages are gone)', () => {
    expect(page('floan').tabs.every((t) => t.scope === null)).toBe(true);
    expect(page('ftx').tabs.filter((t) => t.id === 'entries' || t.id === 'open').every((t) => t.scope === 'fund')).toBe(true);
    // NOAPP: the loans «بانتظار الاعتماد» tab is gone (no approval engine).
    expect(page('floan').tabs.some((t) => t.id === 'pending')).toBe(false);
    expect(pageForPath('/finance/loans/abc')?.id).toBe('floan');
    expect(IA_PAGES.some((p) => p.id === 'fasset' || p.id === 'fpay')).toBe(false);
    expect(page('settings').tabs.some((t) => t.id === 'asset-categories')).toBe(false);
  });

  it('KL: «المواد الإضافية» is no tab any more — an old `tab=extras` link lands on the lines', () => {
    expect(page('kprod').tabs.some((t) => t.id === 'extras')).toBe(false);
    expect(page('kprod').tabAliases?.['extras']).toBe('lines');
  });

  it('FAM-W1 (V3): canOpen decides a cross-module link by the target page / tab', () => {
    const storekeeper = holder('Inventory.Beneficiaries.View');
    expect(canOpen('/beneficiaries/abc', storekeeper)).toBe(true);
    expect(canOpen('/sponsorships', storekeeper)).toBe(false);
    expect(canOpen('/sponsorships?tab=sponsorships&open=x', holder('Beneficiaries.Sponsorships.View'), 'sponsorships')).toBe(true);
    expect(canOpen('/no-such-page', storekeeper)).toBe(false);
    const accountant = holder('Beneficiaries.Needs.ViewMoney');
    expect(['bens', 'bneeds', 'spn'].filter((id) => pageAllowed(page(id), accountant))).toEqual(['bneeds']);
    expect(canOpen('/beneficiaries/abc', accountant)).toBe(false);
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
    expect(resolveTab(page('spn'), null, viewer)?.id).toBe('now');
    expect(resolveTab(page('spn'), null, viewer, true)?.id).toBe('sponsorships');
    expect(resolveTab(page('spn'), 'dashboard', viewer, true)?.id).toBe('dashboard');
    // BRD: who only sees suppliers keeps the sponsors, now a tab.
    expect(resolveTab(page('spn'), null, holder('Inventory.Suppliers.View'))?.id).toBe('people');
    expect(pageForPath('/sponsors/abc')?.id).toBe('spn');
    expect(page('spn').tabs.filter((t) => tabAllowed(t, viewer)).map((t) => t.id)).not.toContain('settings');
  });

  it('BRD: «الكفالات» lists four tabs; the engine\'s other screens are sub-screens that keep their address', () => {
    const spn = page('spn');
    expect(spn.tabs.filter((t) => !t.under).map((t) => t.id)).toEqual(['now', 'sponsorships', 'people', 'reports']);
    const strip = new Set(spn.tabs.filter((t) => !t.under).map((t) => t.id));
    for (const t of spn.tabs.filter((x) => x.under)) expect(strip.has(t.under as string), t.id).toBe(true);
    const viewer = holder('Beneficiaries.Sponsorships.View');
    for (const id of ['due', 'orders', 'payments', 'dashboard', 'needs']) expect(resolveTab(spn, id, viewer)?.id).toBe(id);
    expect(canOpen('/sponsorships', viewer, 'orders')).toBe(true);
    expect(canOpen('/sponsorships', viewer, 'settings')).toBe(false);
    // The sponsors tab keeps the sponsors list's own gate.
    expect(resolveTab(spn, null, holder('Inventory.Suppliers.View'))?.id).toBe('people');
    expect(pageForPath('/sponsorships/0f8fad5b-d9cb-469f-a165-70867728950e')?.id).toBe('spn');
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
    expect(pageForPath('/inventory/documents/abc')?.id).toBe('docs');
    expect(pageForPath('/inventory/documents/new')?.id).toBe('docs');
    expect(pageForPath('/finance')?.id).toBe('fov');
    expect(pageForPath('/login')).toBeNull();
  });
});

/** D2 (design v2): the side-list hubs and the permission catalog (what Home can create: `create-types.spec.ts`). */
describe('IA (D2)', () => {
  it('lays out Settings as a side list and Reports as a catalog (UIA-R); the modules\' own settings are one section of links (#67)', () => {
    expect(IA_PAGES.filter((p) => p.layout === 'side').map((p) => p.id)).toEqual(['bset', 'settings']);
    // RD2 (A4): the beneficiaries' settings moved out of the main hub into the module; «إعدادات الوحدات» links to them.
    expect(page('settings').tabs.map((t) => [t.id, t.label])).toEqual([
      ['letterhead', 'بيانات الجمعية'],
      ['password-policy', 'كلمة المرور'],
      ['audit', 'سجل التغييرات'],
      ['modules', 'إعدادات الوحدات'],
    ]);
    // The owner's rule (2026-12-24): opening one module's settings does not bring «الإعدادات» to the menu.
    const opened = (...held: string[]) => page('settings').tabs.filter((t) => tabAllowed(t, holder(...held))).map((t) => t.id);
    const others = MODULE_SETTINGS_PAGES.flatMap((id) => page(id).tabs.flatMap((t) => t.anyOf)).filter((p) => p !== 'Settings.View');
    expect(opened(...others)).toEqual([]);
    expect(opened('Settings.View')).toEqual(['letterhead', 'password-policy', 'modules']);
    expect(opened('Identity.Audit.View')).toEqual(['audit']);
    expect(page('bset').tabFromPath).toBe(true);
    // BRD: one flat list - the fourteen lists under Settings.View, then the period types under the engine's own gate.
    const bset = page('bset').tabs;
    expect(bset.some((t) => !!t.group)).toBe(false);
    expect(bset.slice(0, 14).every((t) => t.anyOf.join() === 'Settings.View')).toBe(true);
    expect(bset.slice(14).map((t) => [t.id, t.anyOf.join()])).toEqual([['periods', 'Beneficiaries.Sponsorships.Settings']]);
    expect(IA_PAGES.filter((p) => p.layout === 'catalog').map((p) => p.id)).toEqual(['reports']);
    // UIA-R: each report category's icon is the sidebar icon of its module.
    expect(page('reports').tabs.map((t) => REPORT_CATEGORY_ICON[t.id])).toEqual(['package', 'chef', 'wallet']);
    expect(page('settings').tabs.some((t) => !!t.group)).toBe(false);
    const accountant = holder('Finance.Funds.View', 'Finance.Categories.View');
    // FRD W7: the Finance sections are the `fset` page now, reached from the module.
    expect(pageAllowed(page('settings'), accountant)).toBe(false);
    expect(page('fset').tabs.filter((t) => tabAllowed(t, accountant)).map((t) => t.id)).toEqual(['funds', 'categories']);
    expect(pageAllowed(page('settings'), holder('HR.Employees.View'))).toBe(false);
  });

  it('knows the whole permission catalog', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    expect(catalog.size).toBe(167); // Needs journey: + Beneficiaries.Needs.ViewMoney. NWF N1: + Inventory.Beneficiaries.Needs.Delete. RAP: − 6 Finance.Assets.* / Finance.Payroll.*. PTY P6: + Finance.PartyAccounts.Move, + Beneficiaries.SponsorOrders.ChargeAssociation (the live API catalog, 171). PO-6S: + Kitchen.Purchases.Manage. NOAPP: − the 10 Approve permissions (no approval engine). KLF: − Kitchen.Destinations.View / Manage, − Kitchen.Masters.Delete. KL: − Warehouses.AssignKeeper / OperateAll, − Stock.ViewAllWarehouses, − Kitchen.Extras.Approve. PNK: − 9 (kitchens, seasons and production requests removed). KST: − Kitchen.Kitchens.AssignStaff / ViewAll / OperateAll. KPC: − 4 Kitchen permissions that gated nothing. KPW: − 5 Kitchen.Plans.*, − Kitchen.Purchases.Approve. KD-3/KD-4: + Inventory.PurchaseOrders.FinanceApprove, Kitchen.Purchases.Approve / Receive. SPN: − 8 Finance.Sponsorships / Programs, + 9 Beneficiaries sponsorship engine (the API catalog, 204). SE-1: + 5 Finance.Programs. FIX-I3: + Identity.Audit.View. HR-REDESIGN: − 16 HR / Identity permissions. KW0: the API catalog on kitchen-v2 (+18 Kitchen Delete / Destinations / OverrideBatch). INV3-W0: the live catalog on API inv-v3 (+9, −2 Batches). INV2-S7: + 6 StockEntries + 3 StockCounts; INV2-S8: − 29 old document permissions = the API catalog (188). LR W1: + Inventory.Lending.View/Manage, Inventory.Retirement.Request/Approve. FC W4: the API catalog at 7f00945 (+ Inventory.Beneficiaries.Export)
  });
});

/** D4 (design v2): «مستند جديد» — each action opens an existing tab and is gated by a catalog permission. */
describe('IA (D4)', () => {
  it('points every header action at one of its page tabs, gated by a catalog permission', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    const withActions = IA_PAGES.filter((p) => p.actions?.length);
    expect(withActions.map((p) => p.id)).toEqual(['docs', 'lend', 'spn', 'kprod', 'kmeals', 'ksetup', 'ftx', 'floan']);
    for (const p of withActions) {
      for (const a of p.actions!) {
        expect(p.tabs.some((t) => t.id === a.tab), a.id).toBe(true);
        expect(catalog.has(a.permission), a.id).toBe(true);
      }
    }
  });
});
