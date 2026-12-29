import { describe, expect, it } from 'vitest';
import { IA_PAGES, IaPage, IaTab, resolveTab } from '@core/nav/ia';
import { legacyTarget, legacyUrl, LEGACY_RULES } from './legacy-map';
import { OLD_ROUTES, OldRoute } from './legacy-routes.fixture';

/** Old paths that are not IA pages and keep living at the same URL. */
const KEPT = [
  '/login',
  '/change-password',
  '/not-authorized',
  '/design-system',
  '/kitchen/production/:orderId/report',
  '/kitchen/plans/:planId/report',
  '/kitchen/seasons/:seasonId/report',
];

/** RD2 (A4): the IA page a target path opens - its own path, or `<path>/<section>` of a `tabFromPath` page. */
function pageAt(path: string): { page: IaPage; section: string | null } | null {
  const exact = IA_PAGES.find((p) => p.path === path);
  if (exact) return { page: exact, section: null };
  const owner = IA_PAGES.find(
    (p) =>
      p.tabFromPath &&
      path.startsWith(p.path + '/') &&
      !path.slice(p.path.length + 1).includes('/'),
  );
  return owner ? { page: owner, section: path.slice(owner.path.length + 1) } : null;
}

/** INV3-W3 (WD4): the old record ids behind these pages were deleted by the INV3 reset, so `?open=` is dropped and the list
 * opens - never a record. */
const OPEN_DROPPED = ['/inventory/products', '/kitchen/plans', '/kitchen/production', '/kitchen/requests', '/finance/sponsorships', '/finance/assets', '/finance/payroll', '/finance/payroll/:id'];  // SPN: the old sponsorship ids are gone; RAP: so are the asset and payroll pages

/** #234: the inventory's tab of «التقارير» opens for the readers of its balance and its ledger too; each report there keeps its
 * own guard (`report-registry.ts`). */
const INVENTORY_REPORTS_TAB = ['Inventory.Reports.View', 'Inventory.Stock.View', 'Inventory.Transactions.View'];

/** INV3-W5: old pages whose V3 tab is guarded differently on purpose - the balances / ledger are reports, and purchase orders take no `Kitchen.Store.*` (WD3, G4). */
const INV3_REGATED: Readonly<Record<string, readonly string[]>> = {
  '/inventory/batches': INVENTORY_REPORTS_TAB,
  '/inventory/stock': INVENTORY_REPORTS_TAB,
  '/inventory/transactions': INVENTORY_REPORTS_TAB,
  '/inventory/reports/:key': INVENTORY_REPORTS_TAB,
  // #234: «حسب الصنف» is gone; its address opens the items.
  '/suppliers/catalogue': ['Inventory.Products.View'],
  // KD-3: a kitchen-raised PO is read by the finance approver and by the kitchen that approves / receives it.
  '/inventory/purchase-orders': ['Inventory.PurchaseOrders.View'],
  '/kitchen/purchase-orders': ['Kitchen.Purchases.Receive', 'Kitchen.Store.View'],
  // KPW-1: planning is gone - the old plans list lands on «طلبات الإنتاج».
  '/kitchen/plans': ['Kitchen.Production.View'],
  // KW0 (Kitchen V2, the prototype's IA): two old kitchen paths changed meaning - /kitchen/requests held production
  // requests (no longer material requests) and /kitchen/store the store by line; K-R1 moved them to «الإنتاج» and
  // «التوريد والمخزن».
  '/kitchen/requests': ['Kitchen.Production.View'],
  '/kitchen/store': ['Kitchen.Stock.View'],
  // K-R5 (fewer tabs): transfers live in the material-requests tab, write-offs in the returns tab, each behind a switch.
  '/kitchen/deliveries': ['Kitchen.Deliveries.View', 'Kitchen.MaterialRequests.View'],
  '/kitchen/returns': ['Kitchen.MaterialReturns.View', 'Kitchen.MaterialWriteOffs.View'],
  '/kitchen/write-offs': ['Kitchen.MaterialReturns.View', 'Kitchen.MaterialWriteOffs.View'],
  // K-R4 (dashboard B): «اليوم» opens on the production board, which a Production.View holder reads too.
  '/kitchen/dashboard': ['Kitchen.Dashboard.View', 'Kitchen.Production.View'],
  // #102: «ملخص المطبخ» sits beside the kitchen reports with a guard of its own, so the tab opens for its readers too.
  '/kitchen/reports/:key': ['Kitchen.Dashboard.View', 'Kitchen.Production.View', 'Kitchen.Reports.View'],
  // association_docs#162: the tab «صلاحيات الموظف» is gone - the old URL opens the list the profiles open from.
  '/permissions': ['HR.Employees.View'],
  // KST: kitchen staff are gone - the old staff URLs land on the kitchen's «اليوم» (the production board). The
  // password-policy section is gone (HR-REDESIGN), so the bare Settings URL opens its first remaining section.
  '/kitchen-staff': ['Kitchen.Dashboard.View', 'Kitchen.Production.View'],
  '/kitchen/staff': ['Kitchen.Dashboard.View', 'Kitchen.Production.View'],
  // FRD W7: the Finance sections left Settings for `fset`, so the bare Settings URL opens «بيانات الجمعية والترويسة»;
  // the old /finance/settings path is that page again and opens on its first tab, «بنود الإيرادات والمصروفات».
  '/settings': ['Settings.View'],
  // RR (roles redesign): each module's own settings have a permission of their own.
  '/beneficiaries/lookups': ['Beneficiaries.Settings.Manage'],
  '/inventory/settings': ['Inventory.Settings.Manage'],
  '/inventory/contribution-kinds': ['Inventory.Settings.Manage'],
  '/finance/settings': ['Finance.Categories.View'],
  // PNK (production without kitchens): kitchen stores are ordinary warehouses now, kitchens became the production
  // settings and seasons are gone - each old list lands on a page with its own guard.
  '/inventory/kitchen-stores': ['Inventory.PurchaseOrders.View'],
  '/kitchen/kitchens': ['Kitchen.Settings.View'],
  '/kitchen/seasons': ['Kitchen.Production.View'],
};

/** HR-REDESIGN (D1): screens that were deleted - their old URLs land on Home. */
const REMOVED = ['/leaves', '/lookups'];
const expectedAnyOf = (old: OldRoute) => [...(INV3_REGATED[old.path] ?? old.anyOf ?? [])].sort();
/** With a record open, the guard of the page that record is on: the first tab of /finance/settings was the funds. */
const expectedAnyOfOpen = (old: OldRoute) => (old.path === '/finance/settings' ? ['Finance.Funds.View'] : expectedAnyOf(old));

const sample = (path: string) =>
  path.replace(/:(\w+)/g, (_, name: string) => (name === 'key' ? 'current-stock' : `x-${name}`));

function landing(
  old: OldRoute,
  query: Record<string, string> = {},
): { page: IaPage; tab: IaTab; query: Record<string, string> } {
  const path = sample(old.path);
  const target = legacyTarget(path, query) ?? { path, query };
  const at = pageAt(target.path);
  if (!at) throw new Error(`${old.path} → ${target.path}: no IA page`);
  const page = at.page;
  const tabId = at.section ?? target.query[page.tabParam];
  const wanted = tabId ? (page.tabAliases?.[tabId] ?? tabId) : null;
  const tab = wanted ? page.tabs.find((t) => t.id === wanted) : page.tabs[0];
  if (!tab) throw new Error(`${old.path} → ${target.path}?${page.tabParam}=${tabId}: no such tab`);
  return { page, tab, query: { ...target.query } };
}

/**
 * D1 (design v2, D-1 + N1 + N3): every leaf route of the pre-v2 router (`legacy-routes.fixture.ts`, generated from
 * `origin/master` by `scripts/old-routes.py`) lands on a new page + tab whose guard is exactly the old route's, with and
 * without `?open=`; nothing of the old URL space is dropped.
 */
describe('legacy routes (D1)', () => {
  it('enumerates the whole old router (68 leaf routes; RAP: + the 3 removed assets / payroll routes)', () => {
    expect(OLD_ROUTES.length).toBe(71);
  });

  for (const old of OLD_ROUTES) {
    if (KEPT.includes(old.path)) {
      it(`${old.path} is kept as it is`, () => {
        expect(legacyTarget(sample(old.path))).toBeNull();
      });
      continue;
    }
    if (REMOVED.includes(old.path)) {
      it(`${old.path} (deleted, HR-REDESIGN) lands on Home`, () => {
        expect(legacyUrl(old.path)).toBe('/home');
        expect(legacyUrl(`${old.path}?open=abc`)).toBe('/home');
      });
      continue;
    }

    it(`${old.path} → a new page and a tab guarded like the old route`, () => {
      const { tab } = landing(old);
      expect([...tab.anyOf].sort()).toEqual(expectedAnyOf(old));
      expect([...(tab.allOf ?? [])].sort()).toEqual(INV3_REGATED[old.path] ? [] : [...(old.allOf ?? [])].sort());
    });

    it(`${old.path}?open=… keeps the deep link`, () => {
      const { query, tab } = landing(old, { open: 'abc' });
      expect(query['open']).toBe(OPEN_DROPPED.includes(old.path) ? undefined : 'abc');
      expect([...tab.anyOf].sort()).toEqual(expectedAnyOfOpen(old));
    });
  }

  it('BRD: the waiting list is a ready list of the families', () => {
    expect(legacyUrl('/beneficiaries/waiting')).toBe('/beneficiaries?f.onWaitingList=yes');
    expect(legacyUrl('/families?tab=waiting')).toBe('/beneficiaries?f.onWaitingList=yes');
    expect(legacyUrl('/families')).toBe('/beneficiaries');
  });

  it.each([
    ['/sponsorships?tab=people', '/sponsors'],
    ['/sponsorships?tab=people&new=1', '/sponsors?new=1'],
    ['/sponsorships?tab=people&f.money=late&f.supplierType=Government&page=3&pageSize=50', '/sponsors?f.money=late&f.supplierType=Government&page=3&pageSize=50'],
    // The page, a sponsor beside it, a sponsor's own page and the sponsorships are no old addresses.
    ['/sponsors', '/sponsors'],
    ['/sponsors?f.kitchen=yes&new=1', '/sponsors?f.kitchen=yes&new=1'],
    ['/sponsors?open=s1', '/sponsors?open=s1'],
    ['/sponsors/s1', '/sponsors/s1'],
    ['/sponsorships', '/sponsorships'],
    ['/sponsorships?tab=payments&new=1&supplierId=s1', '/sponsorships?tab=payments&new=1&supplierId=s1'],
  ])('ticket 270: the sponsors left «الكفالات»: %s → %s', (from, to) => {
    expect(legacyUrl(from)).toBe(to);
  });

  it('RD2 (A4): the old beneficiaries settings land on «إعدادات الوحدة», the old section param dropped', () => {
    expect(legacyUrl('/settings?s=ben-lookups')).toBe('/beneficiaries/settings/gov');
    expect(legacyUrl('/settings?s=ben-lookups&x=1')).toBe('/beneficiaries/settings/gov?x=1');
    expect(legacyUrl('/beneficiaries/lookups')).toBe('/beneficiaries/settings/gov');
    // FRD W7: the Finance sections moved to «إعدادات الحسابات».
    expect(legacyUrl('/settings?s=finance')).toBe('/finance/settings?tab=settings');
    expect(legacyUrl('/settings?s=funds')).toBe('/finance/funds');
    expect(legacyUrl('/settings?s=categories')).toBe('/finance/settings?tab=categories');
    // J5 (D-5): inventory setup is a page of the inventory.
    expect(legacyUrl('/settings?s=warehouses')).toBe('/inventory/setup?tab=warehouses');
    expect(legacyUrl('/settings?s=inventory')).toBe('/inventory/setup?tab=settings');
    expect(legacyUrl('/settings?s=contribution-kinds')).toBe('/inventory/setup?tab=settings');
    expect(legacyUrl('/inventory/setup?tab=warehouses')).toBe('/inventory/setup?tab=warehouses');
    expect(legacyUrl('/inventory/warehouses')).toBe('/inventory/setup?tab=warehouses');
    expect(legacyUrl('/inventory/items?tab=items')).toBe('/inventory/items?tab=items');
  });

  it.each([
    // The funds: a page of their own.
    ['/finance/funds', '/finance/funds'],
    ['/finance/funds?open=f1', '/finance/funds?open=f1'],
    ['/finance/funds/f1', '/finance/funds/f1'],
    ['/settings?s=funds', '/finance/funds'],
    ['/settings?s=funds&open=f1', '/finance/funds?open=f1'],
    ['/finance/settings?tab=funds', '/finance/funds'],
    ['/finance/settings?tab=funds&open=f1', '/finance/funds?open=f1'],
    ['/finance/settings?tab=funds&new=1', '/finance/funds?new=1'],
    // No tab, but a record or a form: the first tab was the funds.
    ['/finance/settings?open=f1', '/finance/funds?open=f1'],
    ['/finance/settings?new=1', '/finance/funds?new=1'],
    // The bare address names its tab; with a tab it is left alone, a category open or not.
    ['/finance/settings', '/finance/settings?tab=categories'],
    ['/finance/settings?tab=categories', '/finance/settings?tab=categories'],
    ['/finance/settings?tab=categories&open=c1', '/finance/settings?tab=categories&open=c1'],
    ['/finance/settings?tab=settings', '/finance/settings?tab=settings'],
    ['/settings?s=categories&open=c1', '/finance/settings?open=c1&tab=categories'],
    ['/settings?s=finance', '/finance/settings?tab=settings'],
    ['/finance/categories', '/finance/settings?tab=categories'],
    ['/finance/categories?open=c1', '/finance/settings?open=c1&tab=categories'],
    ['/finance/loans?tab=setup', '/finance/settings?tab=loan-types'],
    ['/finance/settings?tab=projects&new=1', '/finance/settings?tab=projects&new=1'],
  ])('the funds and the finance settings: %s → %s, and it stays there', (from, to) => {
    expect(legacyUrl(from)).toBe(to);
    expect(legacyUrl(to)).toBe(to);
  });

  it.each([
    ['/finance/transactions?tab=entries', '/finance/transactions?tab=register'],
    ['/finance/transactions?tab=entries&open=e1', '/finance/transactions?tab=register'],
    ['/finance/transactions?tab=entries&new=1&status=Draft', '/finance/transactions?tab=register'],
    ['/finance/transactions?tab=open', '/finance/transactions?tab=register'],
    ['/finance/transactions?tab=parties&open=p1&view=statement', '/finance/transactions?tab=register'],
    ['/finance/entries/e1', '/finance/transactions?tab=register'],
    // The register keeps its own record and its own form.
    ['/finance/transactions?tab=register&open=t1', '/finance/transactions?tab=register&open=t1'],
    ['/finance/transactions?open=t1', '/finance/transactions?open=t1'],
  ])('the simple entries, the open amounts and the party accounts are gone: %s → %s, and it stays there', (from, to) => {
    expect(legacyUrl(from)).toBe(to);
    expect(legacyUrl(to)).toBe(to);
  });

  it('carries every other query parameter (filters, a request to issue from, report filters)', () => {
    expect(legacyUrl('/inventory/kitchen-issues?kitchenId=k1')).toBe(
      '/inventory/documents?kitchenId=k1&tab=si',
    );
    expect(legacyUrl('/finance/reports?r=fund&from=2026-01-01')).toBe(
      '/reports?r=fund&from=2026-01-01&m=finance',
    );
    expect(legacyUrl('/inventory/reports/expiring?days=30')).toBe(
      '/reports?days=30&m=inventory&r=expiring',
    );
    expect(legacyUrl('/kitchen/reports/stock')).toBe('/reports?m=kitchen&r=stock');
  });

  it('keeps /kitchen/meals for the old recipes list and the new ready-meals page apart', () => {
    expect(legacyUrl('/kitchen/meals')).toBe('/kitchen/production?tab=meals');
    expect(legacyUrl('/kitchen/meals?open=m1')).toBe('/kitchen/production?open=m1&tab=meals');
    expect(legacyUrl('/kitchen/meals?tab=batches&open=b1')).toBe(
      '/kitchen/meals?tab=batches&open=b1',
    );
    expect(IA_PAGES.find((p) => p.path === '/kitchen/meals')?.requiresTab).toBe(true);
  });

  it('K-R1 (navigation B): the KV2 kitchen pages land on the six new pages, a tab carried', () => {
    expect(legacyUrl('/kitchen/lines')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen/lines?tab=runs')).toBe('/kitchen/production?tab=runs');
    expect(legacyUrl('/kitchen/requests')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen/requests?tab=extras&open=x1')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen/store')).toBe('/kitchen/supply?tab=store');
    expect(legacyUrl('/kitchen/store?tab=write-offs')).toBe('/kitchen/supply?tab=write-offs');
    expect(legacyUrl('/kitchen/masters?tab=destinations')).toBe('/kitchen/production?tab=meals');
    expect(legacyUrl('/kitchen/masters')).toBe('/kitchen/production?tab=meals');
    expect(legacyUrl('/kitchen/deletion-log')).toBe('/kitchen/setup?tab=log');
    expect(legacyUrl('/kitchen/extras/e1')).toBe('/kitchen/production?tab=lines');
    // The KV1 «الإنتاج» shared the path: its old tabs (or none) land on the lines, the new tabs are the page.
    expect(legacyUrl('/kitchen/production')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen/production?tab=orders&open=o1')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen/production?tab=plans')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen/production?tab=extras')).toBe('/kitchen/production?tab=extras');
    expect(legacyUrl('/kitchen/production?tab=runs')).toBe('/kitchen/production?tab=runs');
    // Detail pages keep their URLs.
    expect(legacyUrl('/kitchen/lines/l1')).toBe('/kitchen/lines/l1');
    expect(legacyUrl('/kitchen/masters/meals/m1')).toBe('/kitchen/masters/meals/m1');
    // No rule's target is itself redirected (a conditional rule never fires on another rule's output).
    for (const rule of LEGACY_RULES.filter((r) => r.from.startsWith('/kitchen'))) {
      const target = legacyTarget(rule.from.replace(/:(\w+)/g, 'x'), {});
      if (!target) continue;
      const again = legacyTarget(target.path, target.query);
      expect(again === null || (again.path === target.path && again.query['tab'] === target.query['tab']), rule.from).toBe(true);
    }
  });

  /** Where an address ends: the redirect, then the page's own tab aliases (`HubPage` keeps the old id as `part`). */
  const opens = (url: string): string => {
    const at = new URL(legacyUrl(url), 'http://x');
    const page = IA_PAGES.find((p) => p.path === at.pathname)!;
    const asked = at.searchParams.get(page.tabParam);
    const id = asked ? (page.tabAliases?.[asked] ?? asked) : null;
    const tab = id ? page.tabs.find((t) => t.id === id) : page.tabs[0];
    const part = asked !== id ? asked : at.searchParams.get('part');
    return `${page.id}.${tab?.id ?? 'NO SUCH TAB'}${part ? `/${part}` : ''}`;
  };

  // «القرض الحسن»: three lists; «المطلوب الآن» kept the id of the board it replaced.
  it.each([
    ['/finance/loans', 'floan.dashboard'],
    ['/finance/loans?tab=dashboard&center=c1&village=v1', 'floan.dashboard'],
    ['/finance/loans?tab=loans&status=Late', 'floan.loans'],
    ['/finance/loans?tab=pending', 'floan.loans/pending'],
    ['/finance/loans?tab=collections', 'floan.collections'],
    // Its setup is among the module's settings.
    ['/finance/loans?tab=setup', 'fset.loan-types'],
  ])('the loans page: %s opens %s', (url, place) => {
    expect(opens(url)).toBe(place);
  });

  it.each([
    // «المطبخ»
    ['/kitchen', 'ktoday.now'],
    ['/kitchen?tab=home', 'reports.kitchen'],
    ['/kitchen?tab=now', 'ktoday.now'],
    // association_docs#103: the board is gone; its addresses open the lines, on their first list «اليوم».
    ['/kitchen?tab=today', 'kprod.lines'],
    ['/kitchen?tab=board', 'kprod.lines'],
    ['/kitchen/dashboard', 'ktoday.now'],
    // «الإنتاج»: the lines, the runs behind their switch, and the meals that moved here from the setup page
    ['/kitchen/production?tab=lines', 'kprod.lines'],
    ['/kitchen/production?tab=lines&part=runs', 'kprod.lines/runs'],
    ['/kitchen/production?tab=runs', 'kprod.lines/runs'],
    ['/kitchen/lines?tab=runs', 'kprod.lines/runs'],
    ['/kitchen/production?tab=meals', 'kprod.meals'],
    ['/kitchen/setup?tab=meals', 'kprod.meals'],
    ['/kitchen/setup?tab=destinations', 'kprod.meals'],
    ['/kitchen/recipes', 'kprod.meals'],
    ['/kitchen/meals', 'kprod.meals'],
    ['/kitchen/masters?tab=meals', 'kprod.meals'],
    ['/kitchen/masters?tab=destinations', 'kprod.meals'],
    // «المواد»: the requests and transfers left the menu, not their addresses
    ['/kitchen/supply?tab=store', 'ksupply.store'],
    ['/kitchen/supply?tab=material-requests', 'ksupply.material-requests'],
    ['/kitchen/supply?tab=material-requests&part=transfers', 'ksupply.material-requests/transfers'],
    ['/kitchen/supply?tab=transfers', 'ksupply.material-requests/transfers'],
    ['/kitchen/deliveries', 'ksupply.material-requests/transfers'],
    ['/kitchen/materials', 'ksupply.material-requests'],
    ['/kitchen/materials?tab=deliveries', 'ksupply.material-requests/transfers'],
    ['/kitchen/purchase-orders', 'ksupply.purchase-orders'],
    ['/kitchen/supply?tab=returns&part=write-offs', 'ksupply.returns/write-offs'],
    ['/kitchen/supply?tab=write-offs', 'ksupply.returns/write-offs'],
    ['/kitchen/store?tab=write-offs', 'ksupply.returns/write-offs'],
    // #98: one list, «الصادر». The addresses of the two old lists open it on their kind (`part`).
    ['/kitchen/supply?tab=returns', 'ksupply.returns'],
    ['/kitchen/write-offs', 'ksupply.returns/write-offs'],
    ['/kitchen/materials?tab=write-offs', 'ksupply.returns/write-offs'],
    ['/kitchen/returns', 'ksupply.returns/returns'],
    ['/kitchen/store?tab=returns', 'ksupply.returns/returns'],
    ['/kitchen/materials?tab=returns', 'ksupply.returns/returns'],
    // «الوجبات»
    ['/kitchen/meals?tab=batches', 'kmeals.batches'],
    ['/kitchen/meals?tab=distributions', 'kmeals.distributions'],
    ['/kitchen/waste', 'kmeals.waste'],
    // «الإعدادات»
    ['/kitchen/setup?tab=categories', 'ksetup.categories'],
    ['/kitchen/masters?tab=categories', 'ksetup.categories'],
    ['/kitchen/setup?tab=production-settings', 'ksetup.production-settings'],
    ['/kitchen/setup?tab=kitchens', 'ksetup.production-settings/kitchens'],
    ['/kitchen/setup?tab=seasons', 'ksetup.production-settings/seasons'],
    ['/kitchen/setup?tab=kitchen-warehouses', 'ksetup.production-settings/kitchen-warehouses'],
    ['/kitchen/kitchens', 'ksetup.production-settings'],
    ['/kitchen/deletion-log', 'ksetup.log'],
  ])('#88: %s opens %s', (url, place) => {
    expect(opens(url)).toBe(place);
  });

  it('the old address of the insights opens «ملخص المطبخ»; one with a line open still opens that line', () => {
    expect(legacyUrl('/kitchen?tab=home')).toBe('/reports?m=kitchen&r=overview');
    expect(legacyUrl('/kitchen/reports/overview')).toBe('/reports?m=kitchen&r=overview');
    expect(legacyUrl('/kitchen?tab=home&open=l1&at=cost')).toBe('/kitchen?open=l1&at=cost');
    expect(legacyUrl('/kitchen')).toBe('/kitchen');
    expect(legacyUrl('/kitchen?tab=now')).toBe('/kitchen?tab=now');
  });

  it('an old address of the board with a line open opens that line', () => {
    expect(legacyUrl('/kitchen?tab=board')).toBe('/kitchen/production?tab=lines');
    expect(legacyUrl('/kitchen?tab=today&open=l1&at=cost')).toBe('/kitchen/production?tab=lines&open=l1&at=cost');
    expect(legacyUrl('/kitchen?open=l1&at=cost')).toBe('/kitchen?open=l1&at=cost');
  });

  it('#88: a stored link to the meals keeps the rest of its address', () => {
    expect(legacyUrl('/kitchen/setup?tab=meals&new=1')).toBe('/kitchen/production?tab=meals&new=1');
    expect(legacyUrl('/kitchen/masters?tab=meals&page=2')).toBe('/kitchen/production?tab=meals&page=2');
  });

  it('INV3-W2 (WD4): every old document URL lands on a tab of the V3 «المستندات» page', () => {
    expect(legacyUrl('/inventory/receipts?open=d1')).toBe('/inventory/documents?open=d1&tab=pr');
    expect(legacyUrl('/inventory/distributions')).toBe('/inventory/documents?tab=si');
    expect(legacyUrl('/inventory/transfers')).toBe('/inventory/documents?tab=st');
    expect(legacyUrl('/inventory/adjustments?open=a1')).toBe('/inventory/documents?open=a1&tab=sa');
    expect(legacyUrl('/inventory/kitchen-returns?open=r1')).toBe(
      '/inventory/documents?open=r1&tab=pr',
    );
    expect(legacyUrl('/inventory/kitchen-requests?tab=returns')).toBe(
      '/inventory/documents?tab=si',
    );
    expect(legacyUrl('/inventory/kitchen-stores')).toBe(
      '/inventory/purchase-orders?tab=purchase-orders',
    );
    expect(legacyUrl('/inventory/stock-entries?type=Receipt&purpose=Donation')).toBe(
      '/inventory/documents?tab=pr',
    );
    expect(legacyUrl('/inventory/stock-entries?type=Issue')).toBe('/inventory/documents?tab=si');
    expect(legacyUrl('/inventory/stock-entries?status=Draft')).toBe(
      '/inventory/documents?status=Draft',
    );
    expect(legacyUrl('/inventory/stock-counts')).toBe('/inventory/documents?tab=sa');
    expect(legacyUrl('/inventory/documents?tab=receipts')).toBe('/inventory/documents?tab=pr');
    expect(legacyUrl('/inventory/documents?tab=adjustments')).toBe('/inventory/documents?tab=sa');
    expect(legacyUrl('/inventory/documents?tab=purchase-orders')).toBe(
      '/inventory/purchase-orders?tab=purchase-orders',
    );
    // The V3 page's own tabs are left alone.
    expect(legacyUrl('/inventory/documents?tab=pr')).toBe('/inventory/documents?tab=pr');
    expect(legacyUrl('/inventory/documents')).toBe('/inventory/documents');
  });

  it("INV3-W4: the old «سجل إعارات الصنف» report lands on the item page's «العُهدة», or the items list without an item", () => {
    expect(
      legacyUrl('/reports?m=inventory&r=product-lending-history&f.productId=i1&f.from=2026-01-01'),
    ).toBe('/inventory/items/i1?section=lending');
    expect(legacyUrl('/reports?m=inventory&r=product-lending-history')).toBe('/inventory/items');
    // Every other report stays where it is.
    expect(legacyUrl('/reports?m=inventory&r=lending-utilisation')).toBe(
      '/reports?m=inventory&r=lending-utilisation',
    );
  });

  it('INV3-W5 (WD6): the INV2 inventory reports land on the nearest V3 report', () => {
    expect(legacyUrl('/reports?m=inventory&r=current-stock')).toBe(
      '/reports?m=inventory&r=stock-balance',
    );
    expect(legacyUrl('/reports?m=inventory&r=transfers')).toBe(
      '/reports?m=inventory&r=stock-ledger&f.voucherType=StockTransfer',
    );
    expect(legacyUrl('/reports?m=inventory&r=distributions&f.from=2026-01-01')).toBe(
      '/reports?m=inventory&r=issues-by-family&f.from=2026-01-01',
    );
    expect(legacyUrl('/inventory/reports/stock-movement')).toBe(
      '/reports?m=inventory&r=stock-ledger',
    );
    expect(legacyUrl('/reports?m=inventory&r=stock-balance')).toBe(
      '/reports?m=inventory&r=stock-balance',
    );
  });

  it.each([
    // «الأرصدة والحركات» is two reports: its tabs, the older ids of them, and what was filtered.
    ['/inventory/stock', '/reports?m=inventory&r=stock-balance'],
    ['/inventory/stock?tab=balance', '/reports?m=inventory&r=stock-balance'],
    ['/inventory/stock?tab=stock', '/reports?m=inventory&r=stock-balance'],
    ['/inventory/stock?tab=batches', '/reports?m=inventory&r=stock-balance'],
    ['/inventory/stock?tab=ledger', '/reports?m=inventory&r=stock-ledger'],
    ['/inventory/stock?tab=transactions', '/reports?m=inventory&r=stock-ledger'],
    ['/inventory/stock?tab=ledger&f.itemId=i1&page=2', '/reports?f.itemId=i1&page=2&m=inventory&r=stock-ledger'],
    ['/inventory/stock?tab=balance&part=batches&f.belowMinimum=true', '/reports?f.belowMinimum=true&m=inventory&r=stock-balance'],
    ['/inventory/batches', '/reports?m=inventory&r=stock-balance'],
    ['/inventory/transactions', '/reports?m=inventory&r=stock-ledger'],
  ])('ticket 234: %s → %s, and it stays there', (from, to) => {
    expect(legacyUrl(from)).toBe(to);
    expect(legacyUrl(to)).toBe(to);
  });

  it.each([
    // «الأصناف» is the list; what stood beside it is setup. The ids of the older pages of the same name too.
    ['/inventory/items?tab=attributes', '/inventory/setup?tab=attributes'],
    ['/inventory/items?tab=groups', '/inventory/setup?tab=groups'],
    ['/inventory/items?tab=categories', '/inventory/setup?tab=groups'],
    ['/inventory/items?tab=categories-units', '/inventory/setup?tab=groups'],
    ['/inventory/items?tab=uoms', '/inventory/setup?tab=uoms'],
    ['/inventory/items?tab=units', '/inventory/setup?tab=uoms'],
    ['/inventory/categories-units', '/inventory/setup?tab=groups'],
    ['/inventory/products?tab=units&open=p1', '/inventory/setup?tab=uoms'],
    ['/inventory/products?tab=categories', '/inventory/setup?tab=groups'],
    ['/inventory/products?tab=products&open=p1', '/inventory/items?tab=products'],
    ['/suppliers?tab=types', '/inventory/setup?tab=supplier-types'],
    // «حسب الصنف»: the items.
    ['/suppliers?tab=catalogue', '/inventory/items'],
    ['/suppliers/catalogue', '/inventory/items'],
    ['/reports?m=inventory&r=supplier-catalogue', '/inventory/items'],
    ['/inventory/reports/supplier-catalogue', '/inventory/items'],
    // What stays where it was, with what its address opens.
    ['/inventory/items?tab=items&group=g1', '/inventory/items?tab=items&group=g1'],
    ['/inventory/items?new=1', '/inventory/items?new=1'],
    ['/inventory/setup?tab=warehouses&open=w1', '/inventory/setup?tab=warehouses&open=w1'],
    ['/inventory/setup?tab=categories', '/inventory/setup?tab=categories'],
    ['/inventory/setup?tab=groups', '/inventory/setup?tab=groups'],
    ['/inventory/setup?tab=attributes', '/inventory/setup?tab=attributes'],
    ['/inventory/setup?tab=uoms', '/inventory/setup?tab=uoms'],
    ['/inventory/setup?tab=settings', '/inventory/setup?tab=settings'],
    ['/suppliers?tab=list&open=s1', '/suppliers?tab=list&open=s1'],
    ['/suppliers?open=s1', '/suppliers?open=s1'],
  ])('ticket 234, setup and suppliers: %s → %s, and it stays there', (from, to) => {
    expect(legacyUrl(from)).toBe(to);
    expect(legacyUrl(to)).toBe(to);
  });

  it('«الموظفون» has no permissions tab, and both of its old addresses open the list', () => {
    const page = IA_PAGES.find((p) => p.id === 'emps')!;
    expect(page.tabs.map((t) => t.id)).toEqual(['list']);
    expect(legacyUrl('/permissions')).toBe('/employees');
    expect(resolveTab(page, 'permissions', () => true)?.id).toBe('list');
  });

  it('the kitchen-staff tab of «الموظفون» opens the kitchen, and the removed sections of «الإعدادات» open Home', () => {
    expect(legacyUrl('/employees?tab=kitchen-staff')).toBe('/kitchen');
    for (const section of ['password', 'hr-lookups', 'leave-policy']) expect(legacyUrl(`/settings?s=${section}`), section).toBe('/home');
    // These two are still there.
    for (const section of ['password-policy', 'audit']) expect(legacyUrl(`/settings?s=${section}`), section).toBe(`/settings?s=${section}`);
  });

  it('leaves current URLs alone', () => {
    for (const page of IA_PAGES) {
      if (page.requiresTab) continue;
      expect(legacyUrl(page.path)).toBe(page.path);
    }
  });

  it('points every rule at an IA page (or a kept route)', () => {
    for (const rule of LEGACY_RULES) {
      // A `?name` segment (INV3-W4) names a record of that page: the page itself is the path before it.
      const to = rule.to.replace(/\/\?[^/]+$/, '');
      expect(pageAt(to) !== null, rule.from).toBe(true);
    }
  });

  it('gives every old screen a home: each old guard appears on some tab', () => {
    const tabs = IA_PAGES.flatMap((p) => p.tabs);
    for (const old of OLD_ROUTES) {
      if (KEPT.includes(old.path) || REMOVED.includes(old.path) || !old.anyOf || INV3_REGATED[old.path]) continue;
      expect(
        tabs.some((t) => t.anyOf.join() === old.anyOf!.join()),
        old.path,
      ).toBe(true);
    }
  });
});
