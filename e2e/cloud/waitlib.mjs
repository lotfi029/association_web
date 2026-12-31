// The work that waits for a person (association_docs#72), by the API's own lists: what the menu, «الرئيسية» and the page tabs must say. Read
// here a second time, apart from the app's code (`core/nav/waiting-work.ts`), so that a proof never compares the app with itself.
import { IA_GROUPS, pageAllowed, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { must } from './api.mjs';

const length = (path, keep = () => true) => async (role) => (await must(role, 'GET', path)).filter(keep).length;
/** Each count: one of these permissions reads it, and how. A list asked for with no page is whole. */
const COUNTS = {
  dDoc: [['Inventory.StockEntries.View', 'Inventory.StockCounts.View', 'Inventory.OpeningBalances.View'], length('/api/inventory/documents?status=Draft')],
  trDoc: [['Inventory.StockEntries.View'], length('/api/inventory/stock-transfers?status=InTransit')],
  dSa: [['Inventory.StockCounts.View'], length('/api/inventory/stock-adjustments?status=Draft')],
  openPo: [['Inventory.PurchaseOrders.View'], length('/api/inventory/purchase-orders?kind=All', (o) => ['Draft', 'InProgress', 'PartiallyReceived'].includes(o.status))],
  needsNow: [['Inventory.Beneficiaries.View', 'Beneficiaries.Needs.ViewMoney'], async (role) => (await must(role, 'GET', '/api/needs/facets')).byTurn.Now],
  readyLn: [['Kitchen.Production.View'], length('/api/kitchen/production-lines?status=Ready')],
  pendTrf: [['Kitchen.Deliveries.View'], length('/api/kitchen/transfers', (t) => t.status === 'InTransit')],
  expMeals: [['Kitchen.Stock.View'], length('/api/kitchen/meal-batches?status=Expired')],
  draftKmd: [['Kitchen.MealDistributions.View'], length('/api/kitchen/meal-distributions', (d) => ['Draft', 'Approved'].includes(d.status))],
  fRev: [['Finance.Transactions.View'], async (role) => (await must(role, 'GET', '/api/finance/transactions?status=Draft&needsReview=true&page=1&size=1')).totalCount],
  lnLate: [['Finance.Loans.View'], async (role) => (await must(role, 'GET', '/api/finance/loans/dashboard')).month.lateBorrowers],
};

/**
 * One row for each kind of work that waits for `role`, in menu order: `{ key, count, module, page, tab, strip, href }`. A count belongs to the
 * first page of the menu whose tab the person may open (`strip`: the page shows its tabs); the draft adjustments are not counted again among
 * the draft documents.
 */
export async function waitingRows(role, permissions) {
  const held = new Set(permissions);
  const has = (p) => held.has(p);
  const places = new Map();
  for (const group of IA_GROUPS) {
    for (const page of group.pages.filter((p) => pageAllowed(p, has))) {
      for (const tab of page.tabs.filter((t) => tabAllowed(t, has))) {
        for (const key of tab.badgeKeys ?? []) if (!places.has(key)) places.set(key, { group, page, tab });
      }
    }
  }
  const rows = [];
  for (const [key, { group, page, tab }] of places) {
    if (!COUNTS[key]) throw new Error(`waitlib.mjs does not know how to read the count «${key}»`);
    const [anyOf, read] = COUNTS[key];
    if (!anyOf.some(has)) continue;
    const several = page.tabs.length > 1;
    const href = several || page.requiresTab ? `${page.path}?${page.tabParam}=${tab.id}` : page.path;
    rows.push({ key, count: await read(role), module: group.id, page: page.id, tab: tab.id, strip: several, href });
  }
  const adjustments = rows.find((r) => r.key === 'dSa');
  const documents = rows.find((r) => r.key === 'dDoc');
  if (adjustments && documents) documents.count -= adjustments.count;
  return rows.filter((r) => r.count > 0);
}

export const sumOf = (rows) => rows.reduce((n, r) => n + r.count, 0);

const NOTHING = 'لا شيء مطلوب منك الآن';
/** Whether the greeting of «الرئيسية» says this total (one and two are said in words). */
export const greets = (line, n) => (n === 0 ? line === NOTHING : n === 1 ? line.startsWith('أمر واحد') : n === 2 ? line.startsWith('أمران') : line.startsWith(`${n} `));
/** The greeting's line about the work; '' while a count is not in. */
export const greeting = async (page) => (await page.locator('[data-testid="home-waiting"]').allInnerTexts())[0] ?? '';

/** The counts of the open menu: its pages, its modules and «الرئيسية», each added up. On a phone it holds one module. */
export const menuTotals = (page) =>
  page.evaluate(() => {
    const sum = (selector) => [...document.querySelectorAll(selector)].reduce((n, e) => n + Number(e.textContent.trim()), 0);
    return { pages: sum('.sb__sub .sb__badge'), modules: sum('[data-mod-id] .sb__badge'), home: sum('[data-nav-id="home"] .sb__badge') };
  });
