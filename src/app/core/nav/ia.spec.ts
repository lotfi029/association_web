import { describe, expect, it } from 'vitest';
import * as catalogModule from '@core/permissions/permissions';
import { IA_GROUPS, IA_PAGES, type IaTab, MODULE_SETTINGS_PAGES, REPORT_CATEGORY_ICON, canOpen, pageAllowed, pageForPath, pageInMenu, pageLink, resolveTab, tabAllowed } from './ia';

const holder = (...perms: string[]) => (p: string) => perms.includes(p);
const page = (id: string) => IA_PAGES.find((p) => p.id === id)!;

/** D1 (design v2): the IA table — the nav items, page = union of tabs (N3), tab = its old guard, tab resolution. */
describe('IA (D1)', () => {
  it('has the design sidebar: Home + 27 module pages in 5 groups + Reports + Settings = 33 (LR: + الإعارة; R2W0: +3 Finance; RD2: + قائمة الانتظار, الكفلاء والمتبرعون, إعدادات الوحدة; INV2-S7: + حركات المخزون; INV2-S8: − المستندات + الجرد + أوامر الشراء = 34; INV3-W2: − حركات المخزون − الجرد − طلبات المطابخ + المستندات = 32; KW0: − الإنتاج − المواد − الوجبات والوصفات + تخطيط الموسم + طلبات الإنتاج + بنود الإنتاج + التوريد والشراء + الوجبات والوصفات + سجل الحذف = 35; J5: + إعداد المخزون = 36; K-R1: kitchen 10 → 6 pages)', () => {
    expect(IA_PAGES.length).toBe(30); // + دفتر حركة المخزون. Ticket 270: + الكفلاء. Ticket 234: − الأرصدة والحركات. + الصناديق (fin). BRD: − قائمة الانتظار − الكفلاء والمتبرعون. NWF N5: + الاحتياجات. FRD W7: + إعدادات الحسابات. KPW-1: − التخطيط; HR-REDESIGN: − الإجازات; K-R1: − 4 kitchen pages; RAP: − الأصول − الرواتب
    expect(IA_GROUPS.filter((g) => g.id).map((g) => g.id)).toEqual(['hr', 'inv', 'bensup', 'kit', 'fin']);
    expect(new Set(IA_PAGES.map((p) => p.id)).size).toBe(30);
    expect(IA_GROUPS.find((g) => g.id === 'bensup')!.pages.map((p) => p.label)).toEqual(['الأسر', 'الاحتياجات', 'الكفالات', 'الكفلاء', 'الإعدادات']);
    expect(IA_GROUPS.find((g) => g.id === 'inv')!.pages.map((p) => p.id)).toEqual(['invov', 'docs', 'ledger', 'invpo', 'lend', 'items', 'sups', 'invsetup']);
    expect(IA_GROUPS.find((g) => g.id === 'fin')!.pages.map((p) => p.id)).toEqual(['fov', 'ftx', 'facc', 'ffund', 'floan', 'fset']);
  });

  const inventoryMenu = (has: (p: string) => boolean) => IA_GROUPS.find((g) => g.id === 'inv')!.pages.filter((p) => pageInMenu(p, has));

  it('ticket 234: the inventory menu is eight pages (the ledger came back) named after the work; the ids stay, a pin on the server holds them', () => {
    expect(inventoryMenu(() => true).map((p) => [p.id, p.label, p.path])).toEqual([
      ['invov', 'نظرة عامة', '/inventory'],
      ['docs', 'المستندات', '/inventory/documents'],
      ['ledger', 'دفتر حركة المخزون', '/inventory/ledger'],
      ['invpo', 'أوامر الشراء', '/inventory/purchase-orders'],
      ['lend', 'الإعارة', '/inventory/lending'],
      ['items', 'الأصناف', '/inventory/items'],
      ['sups', 'الموردون', '/suppliers'],
      ['invsetup', 'الإعدادات', '/inventory/setup'],
    ]);
  });

  it('the stock ledger is a page of one tab, in the menu for a holder of either of its two permissions and of no other', () => {
    const ledger = page('ledger');
    expect([ledger.title, ledger.tabs.length, ledger.tabs[0].scope]).toEqual(['دفتر حركة المخزون', 1, 'warehouse']);
    expect(ledger.subtitle).toBe('كل حركة واردة أو صادرة على الأصناف، مع الرصيد بعدها.');
    const every: string[] = [];
    const walk = (o: unknown): void => {
      if (typeof o === 'string') every.push(o);
      else if (o && typeof o === 'object') Object.values(o).forEach(walk);
    };
    walk({ ...catalogModule });
    const openers = [...new Set(every)].filter((p) => inventoryMenu(holder(p)).some((x) => x.id === 'ledger'));
    expect(openers.sort()).toEqual(['Inventory.Reports.View', 'Inventory.Transactions.View']);
    expect(inventoryMenu(holder()).map((p) => p.id)).toEqual([]);
    expect(pageForPath('/inventory/ledger')?.id).toBe('ledger');
  });

  it('ticket 234: «الإعدادات» holds all the setup, each section by the guard it had; «الأصناف» and «الموردون» are one list each', () => {
    const tabs = (id: string) => page(id).tabs.map((t) => [t.id, t.label, t.anyOf.join()]);
    // ticket 243: lending opens on what it needs now; the tab ids stay, so stored links do.
    expect(tabs('lend')).toEqual([
      ['dash', 'المطلوب الآن', 'Inventory.Lending.View'],
      ['lendings', 'الإعارات', 'Inventory.Lending.View'],
      ['units', 'الأجهزة', 'Inventory.Lending.View'],
      ['retirement', 'التكهين', 'Inventory.Retirement.Request'],
    ]);
    expect(tabs('invsetup')).toEqual([
      ['warehouses', 'المخازن', 'Inventory.Warehouses.View'],
      ['categories', 'الفئات', 'Inventory.Warehouses.View'],
      ['groups', 'الأقسام', 'Inventory.Categories.View'],
      ['attributes', 'السمات', 'Inventory.ItemAttributes.View,Inventory.Products.View'],
      ['uoms', 'الوحدات والتحويل', 'Inventory.Units.View'],
      ['supplier-types', 'أنواع الموردين', 'Inventory.Suppliers.View'],
      ['settings', 'الإعدادات', 'Inventory.Settings.Manage'],
    ]);
    expect(tabs('items')).toEqual([['items', 'الأصناف', 'Inventory.Products.View']]);
    expect(tabs('sups')).toEqual([['list', 'الموردون', 'Inventory.Suppliers.View']]);
  });

  it('the finance pages and their tabs, in the order of the menu; the page ids stay, a pin and the saved views hold them', () => {
    const fin = IA_GROUPS.find((g) => g.id === 'fin')!;
    expect(fin.pages.map((p) => [p.id, p.title ?? p.label, p.path])).toEqual([
      ['fov', 'الحسابات', '/finance'],
      ['ftx', 'الحركات', '/finance/transactions'],
      ['facc', 'الخزائن والبنوك', '/finance/accounts'],
      ['ffund', 'الصناديق', '/finance/funds'],
      ['floan', 'القرض الحسن', '/finance/loans'],
      ['fset', 'إعدادات الحسابات', '/finance/settings'],
    ]);
    const tabs = (id: string) => page(id).tabs.map((t) => `${t.id} ${t.label}`);
    expect(tabs('fov')).toEqual(['overview نظرة عامة']);
    expect(tabs('ftx')).toEqual(['register الحركات']);
    expect(tabs('facc')).toEqual(['accounts الخزائن والحسابات', 'reconciliations الجرد والمطابقة']);
    expect(tabs('ffund')).toEqual(['funds الصناديق']);
    expect(tabs('floan')).toEqual(['dashboard المطلوب الآن', 'loans القروض', 'collections التحصيلات']);
    expect(tabs('fset')).toEqual([
      'categories بنود الإيرادات والمصروفات',
      'loan-types أنواع التمويل',
      'projects المشروعات',
      'centers المراكز والقرى',
      'settings إعدادات الحسابات',
    ]);
    expect(fin.pages.flatMap((p) => p.tabs.flatMap((t) => (t.badgeKeys ?? []).map((key) => `${p.id}.${t.id} ${key}`)))).toEqual(['ftx.register fRev', 'floan.dashboard lnLate']);
  });

  it('the funds and the finance settings: each page for who may open one of its tabs, linked with the first of them', () => {
    const opens = (...held: string[]) => ['ffund', 'fset'].filter((id) => pageAllowed(page(id), holder(...held)));
    expect(opens('Finance.Funds.View')).toEqual(['ffund']);
    expect(opens('Finance.Categories.View')).toEqual(['fset']);
    expect(opens('Finance.Loans.View')).toEqual(['fset']);
    expect(opens('Finance.Settings.Manage')).toEqual(['fset']);
    // RR: the app-wide settings permission no longer opens a module's settings.
    expect(opens('Settings.View')).toEqual([]);
    expect(pageLink(page('ffund'), holder('Finance.Funds.View'))).toEqual({ path: '/finance/funds', query: null });
    expect(pageLink(page('fset'), holder('Finance.Categories.View'))).toEqual({ path: '/finance/settings', query: { tab: 'categories' } });
    expect(pageLink(page('fset'), holder('Finance.Settings.Manage'))).toEqual({ path: '/finance/settings', query: { tab: 'settings' } });
    expect(pageLink(page('fset'), holder('Finance.Loans.View'))).toEqual({ path: '/finance/settings', query: { tab: 'loan-types' } });
    expect(pageForPath('/finance/funds/abc')?.id).toBe('ffund');
  });

  it('the finance settings are off the menu, for everybody; no other page is, and «إعدادات الوحدات» links to it', () => {
    const everything = () => true;
    expect(IA_PAGES.filter((p) => p.unlisted).map((p) => p.id)).toEqual(['fset']);
    expect(IA_GROUPS.find((g) => g.id === 'fin')!.pages.filter((p) => pageInMenu(p, everything)).map((p) => p.label)).toEqual([
      'الحسابات',
      'الحركات',
      'الخزائن والبنوك',
      'الصناديق',
      'القرض الحسن',
    ]);
    expect(MODULE_SETTINGS_PAGES).toContain('fset');
    expect(pageForPath('/finance/settings')?.id).toBe('fset');
    // Each section keeps the gate it had: the categories' own, the loans', the settings'.
    expect(page('fset').tabs.map((t) => t.anyOf.join())).toEqual(['Finance.Categories.View', 'Finance.Loans.View', 'Finance.Loans.View', 'Finance.Loans.View', 'Finance.Settings.Manage']);
    // Off the menu is not out of reach.
    expect(canOpen('/finance/settings', holder('Finance.Categories.View'), 'categories')).toBe(true);
    expect(pageInMenu(page('ksetup'), holder('Kitchen.Meals.View'))).toBe(true);
    expect(pageInMenu(page('ksetup'), holder())).toBe(false);
  });

  it('association_docs#88: the five kitchen pages and their tabs; the page ids stay, a pin on the server holds them', () => {
    const listed = (id: string) => page(id).tabs.filter((t) => !t.unlisted).map((t) => `${t.id} ${t.label}`);
    expect(IA_GROUPS.find((g) => g.id === 'kit')!.pages.map((p) => [p.id, p.label, p.path])).toEqual([
      ['ktoday', 'المطبخ', '/kitchen'],
      ['kprod', 'الإنتاج', '/kitchen/production'],
      ['ksupply', 'المواد', '/kitchen/supply'],
      ['kmeals', 'الوجبات', '/kitchen/meals'],
      ['ksetup', 'الإعدادات', '/kitchen/setup'],
    ]);
    expect(listed('ktoday')).toEqual(['now نظرة عامة']);
    expect(listed('kprod')).toEqual(['lines بنود الإنتاج', 'meals الوجبات والوصفات']);
    expect(listed('ksupply')).toEqual(['store المخزن', 'purchase-orders أوامر الشراء', 'returns الصادر']);
    expect(listed('kmeals')).toEqual(['batches الوجبات الجاهزة', 'distributions الصرف', 'waste الهدر']);
    expect(listed('ksetup')).toEqual(['categories تصنيفات الوجبات', 'production-settings المخازن والقيم الافتراضية', 'log سجل الحذف']);
  });

  it('#88: the material requests and transfers keep their address and guard, and bring no page to the menu', () => {
    expect(IA_PAGES.flatMap((p) => p.tabs.filter((t) => t.unlisted).map((t) => `${p.id}.${t.id}`))).toEqual(['ksupply.material-requests']);
    for (const permission of ['Kitchen.MaterialRequests.View', 'Kitchen.Deliveries.View']) {
      const has = holder(permission);
      expect(pageAllowed(page('ksupply'), has), permission).toBe(false);
      expect(resolveTab(page('ksupply'), 'material-requests', has)?.id, permission).toBe('material-requests');
      expect(resolveTab(page('ksupply'), 'transfers', has)?.id, permission).toBe('material-requests');
      expect(canOpen('/kitchen/supply', has, 'material-requests'), permission).toBe(true);
    }
    // With a listed tab as well, the bare address opens that one.
    expect(resolveTab(page('ksupply'), null, holder('Kitchen.MaterialRequests.View', 'Kitchen.MaterialReturns.View'))?.id).toBe('returns');
  });

  it('#88: each kitchen page is in the menu for who may open one of its tabs, and for nobody else', () => {
    const kitchen = IA_GROUPS.find((g) => g.id === 'kit')!.pages;
    const menu = (...held: string[]) => kitchen.filter((p) => pageAllowed(p, holder(...held))).map((p) => p.id);
    expect(menu('Kitchen.Dashboard.View')).toEqual(['ktoday']);
    expect(menu('Kitchen.Production.View')).toEqual(['ktoday', 'kprod']);
    expect(menu('Kitchen.Meals.View')).toEqual(['kprod', 'ksetup']);
    expect(menu('Kitchen.Stock.View')).toEqual(['ksupply', 'kmeals']);
    expect(menu('Kitchen.Purchases.Receive')).toEqual(['ksupply']);
    expect(menu('Kitchen.MealDistributions.View')).toEqual(['kmeals']);
    expect(menu('Kitchen.Settings.View')).toEqual(['ksetup']);
    expect(menu('Inventory.Stock.View')).toEqual([]);
    // Who may only read the meals starts there: the lines are not theirs.
    expect(pageLink(page('kprod'), holder('Kitchen.Meals.View'))).toEqual({ path: '/kitchen/production', query: { tab: 'meals' } });
  });

  it('«المطبخ» of «التقارير» opens, and is in the menu, for any holder of a permission one of its reports takes', () => {
    const reports = page('reports');
    for (const permission of ['Kitchen.Reports.View', 'Kitchen.Dashboard.View', 'Kitchen.Production.View']) {
      const has = holder(permission);
      expect(pageAllowed(reports, has), permission).toBe(true);
      expect(pageLink(reports, has), permission).toEqual({ path: '/reports', query: null });
      expect(reports.tabs.filter((t) => tabAllowed(t, has)).map((t) => t.id), permission).toEqual(['kitchen']);
      expect(resolveTab(reports, 'kitchen', has)?.id, permission).toBe('kitchen');
    }
    for (const permission of ['Kitchen.Costing.View', 'Kitchen.Stock.View', 'Kitchen.Reports.Export']) expect(pageAllowed(reports, holder(permission)), permission).toBe(false);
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

  it('keeps a stacked guard: a tab with `allOf` needs one of its `anyOf` and all of those', () => {
    const tab: IaTab = { id: 'x', label: 'x', anyOf: ['Inventory.Suppliers.View'], allOf: ['Inventory.SupplierProducts.View'], scope: null };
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
    expect(page('spn').tabs.filter((t) => tabAllowed(t, viewer)).map((t) => t.id)).not.toContain('settings');
  });

  it('ticket 270: «الكفلاء» is a page of its own, for who saw the tab; a sponsor\'s page belongs to it', () => {
    const sponsors = page('sponsors');
    expect([sponsors.label, sponsors.path, sponsors.icon]).toEqual(['الكفلاء', '/sponsors', 'users']);
    const menu = (...held: string[]) => IA_GROUPS.find((g) => g.id === 'bensup')!.pages.filter((p) => pageInMenu(p, holder(...held))).map((p) => p.label);
    expect(menu('Inventory.Suppliers.View')).toEqual(['الكفلاء']);
    expect(menu('Beneficiaries.Sponsorships.View')).toEqual(['الكفالات', 'الكفلاء']);
    expect(menu('Inventory.Beneficiaries.View')).toEqual(['الأسر', 'الاحتياجات']);
    expect(pageForPath('/sponsors')?.id).toBe('sponsors');
    expect(pageForPath('/sponsors/abc')?.id).toBe('sponsors');
    // «كفيل جديد» is that page's own button now.
    expect(page('spn').actions!.map((a) => a.label)).toEqual(['كفالة جديدة', 'تسجيل دفعة']);
  });

  it('«الكفالات» lists three tabs; the engine\'s other screens are sub-screens that keep their address', () => {
    const spn = page('spn');
    expect(spn.tabs.filter((t) => !t.under).map((t) => t.id)).toEqual(['now', 'sponsorships', 'reports']);
    const strip = new Set(spn.tabs.filter((t) => !t.under).map((t) => t.id));
    for (const t of spn.tabs.filter((x) => x.under)) expect(strip.has(t.under as string), t.id).toBe(true);
    const viewer = holder('Beneficiaries.Sponsorships.View');
    for (const id of ['due', 'orders', 'payments', 'dashboard', 'needs']) expect(resolveTab(spn, id, viewer)?.id).toBe(id);
    expect(canOpen('/sponsorships', viewer, 'orders')).toBe(true);
    expect(canOpen('/sponsorships', viewer, 'settings')).toBe(false);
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
    expect(pageForPath('/kitchen/masters/meals/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/operational-plans/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/recipe-versions/abc')?.id).toBe('kprod');
    expect(pageForPath('/kitchen/supply/purchase-orders/abc')?.id).toBe('ksupply');
    expect(pageForPath('/kitchen/setup')?.id).toBe('ksetup');
    expect(pageForPath('/inventory/documents/abc')?.id).toBe('docs');
    expect(pageForPath('/inventory/documents/new')?.id).toBe('docs');
    expect(pageForPath('/finance')?.id).toBe('fov');
    expect(pageForPath('/login')).toBeNull();
  });
});

/** D2 (design v2): the side-list hubs and the permission catalog (what Home can create: `create-types.spec.ts`). */
describe('IA (D2)', () => {
  it('lays out Settings as a side list and Reports as a catalog (UIA-R); the modules\' own settings are one section of links (#67)', () => {
    expect(IA_PAGES.filter((p) => p.layout === 'side').map((p) => p.id)).toEqual(['invsetup', 'bset', 'ksetup', 'fset', 'settings']);
    // RD2 (A4): the beneficiaries' settings moved out of the main hub into the module; «إعدادات الوحدات» links to them.
    expect(page('settings').tabs.map((t) => [t.id, t.label])).toEqual([
      ['letterhead', 'بيانات الجمعية'],
      ['password-policy', 'كلمة المرور'],
      ['audit', 'سجل التغييرات'],
      ['modules', 'إعدادات الوحدات'],
    ]);
    // The owner's rule (2026-12-24): opening one module's settings does not bring «الإعدادات» to the menu.
    const opened = (...held: string[]) => page('settings').tabs.filter((t) => tabAllowed(t, holder(...held))).map((t) => t.id);
    const others = MODULE_SETTINGS_PAGES.flatMap((id) => page(id).tabs.flatMap((t) => t.anyOf));
    expect(others).not.toContain('Settings.View');
    expect(opened(...others)).toEqual([]);
    expect(opened('Settings.View')).toEqual(['letterhead', 'password-policy', 'modules']);
    expect(opened('Identity.Audit.View')).toEqual(['audit']);
    expect(page('bset').tabFromPath).toBe(true);
    // BRD: one flat list - the fourteen lists under the module's own settings permission (RR), then the period types under the engine's own gate.
    const bset = page('bset').tabs;
    expect(bset.some((t) => !!t.group)).toBe(false);
    expect(bset.slice(0, 14).every((t) => t.anyOf.join() === 'Beneficiaries.Settings.Manage')).toBe(true);
    expect(bset.slice(14).map((t) => [t.id, t.anyOf.join()])).toEqual([['periods', 'Beneficiaries.Sponsorships.Settings']]);
    expect(IA_PAGES.filter((p) => p.layout === 'catalog').map((p) => p.id)).toEqual(['reports']);
    // UIA-R: each report category's icon is the sidebar icon of its module.
    expect(page('reports').tabs.map((t) => REPORT_CATEGORY_ICON[t.id])).toEqual(['package', 'chef', 'wallet']);
    expect(page('settings').tabs.some((t) => !!t.group)).toBe(false);
    const accountant = holder('Finance.Funds.View', 'Finance.Categories.View');
    // FRD W7: the Finance sections are pages of the module: `fset`, and `ffund` for the funds.
    expect(pageAllowed(page('settings'), accountant)).toBe(false);
    expect(page('fset').tabs.filter((t) => tabAllowed(t, accountant)).map((t) => t.id)).toEqual(['categories']);
    expect(page('ffund').tabs.filter((t) => tabAllowed(t, accountant)).map((t) => t.id)).toEqual(['funds']);
    expect(pageAllowed(page('settings'), holder('HR.Employees.View'))).toBe(false);
  });

  it('knows the whole permission catalog', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    expect(catalog.size).toBe(167); // ticket 296 of association_docs: + Notifications.Settings.Manage. − Finance.Entries.* (3), Finance.PartyAccounts.Move, SponsorOrders.ChargeAssociation. Finance.Funds.AllowNegative. Needs journey: + Beneficiaries.Needs.ViewMoney. NWF N1: + Inventory.Beneficiaries.Needs.Delete. RAP: − 6 Finance.Assets.* / Finance.Payroll.*. PTY P6: + Finance.PartyAccounts.Move, + Beneficiaries.SponsorOrders.ChargeAssociation (the live API catalog, 171). PO-6S: + Kitchen.Purchases.Manage. NOAPP: − the 10 Approve permissions (no approval engine). KLF: − Kitchen.Destinations.View / Manage, − Kitchen.Masters.Delete. KL: − Warehouses.AssignKeeper / OperateAll, − Stock.ViewAllWarehouses, − Kitchen.Extras.Approve. PNK: − 9 (kitchens, seasons and production requests removed). KST: − Kitchen.Kitchens.AssignStaff / ViewAll / OperateAll. KPC: − 4 Kitchen permissions that gated nothing. KPW: − 5 Kitchen.Plans.*, − Kitchen.Purchases.Approve. KD-3/KD-4: + Inventory.PurchaseOrders.FinanceApprove, Kitchen.Purchases.Approve / Receive. SPN: − 8 Finance.Sponsorships / Programs, + 9 Beneficiaries sponsorship engine (the API catalog, 204). SE-1: + 5 Finance.Programs. FIX-I3: + Identity.Audit.View. HR-REDESIGN: − 16 HR / Identity permissions. KW0: the API catalog on kitchen-v2 (+18 Kitchen Delete / Destinations / OverrideBatch). INV3-W0: the live catalog on API inv-v3 (+9, −2 Batches). INV2-S7: + 6 StockEntries + 3 StockCounts; INV2-S8: − 29 old document permissions = the API catalog (188). LR W1: + Inventory.Lending.View/Manage, Inventory.Retirement.Request/Approve. FC W4: the API catalog at 7f00945 (+ Inventory.Beneficiaries.Export)
  });
});

/** D4 (design v2): «مستند جديد» — each action opens an existing tab and is gated by a catalog permission. */
describe('IA (D4)', () => {
  it('points every header action at one of its page tabs, gated by a catalog permission', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    const withActions = IA_PAGES.filter((p) => p.actions?.length);
    expect(withActions.map((p) => p.id)).toEqual(['docs', 'lend', 'spn', 'kmeals']);
    for (const p of withActions) {
      for (const a of p.actions!) {
        expect(p.tabs.some((t) => t.id === a.tab), a.id).toBe(true);
        expect(catalog.has(a.permission), a.id).toBe(true);
      }
    }
  });
});
