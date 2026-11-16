// W12 live sweep (docs/WEB-CHAIN-PLAN.md W12; D1: the v2 IA — every nav page and every tab it shows): as every role of
// the chain, through the real /login — the landing route (/home),
// every nav item the sidebar offers (module by module, `data-mod-id` / `data-nav-id`), the first row's drawer on each
// list page, and a forbidden-URL check. Every page and drawer gets the Latin-word check (KS-W1 gate); every step records
// /api/ statuses (zero 403, zero 5xx) and visible GUIDs. Writes the per-role walkthrough table to results/w12-roles.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNav, latinWords, hubTabs, launch, log, login, Proof, tabSel, ROLES, visit } from './login.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// Stored data, not interface text: the API finance proofs' bank name «KPROOF Bank»; the seeded admin's note «test login»;
// the API cloud seed's product description «CLOUD-0A test product»; the reason text W2's first proof runs gave their
// adjustments («KPROOF W2 association stock» — Arabic since W12; confirmed documents are not edited, BR-007).
// D0: 'suite' — the API's KPROOF fixture writes the warehouse note «KPROOF suite» (stored data, not UI text).
// KXW-5: the API's kx proof runs (FR-017, KXF-1…5) name their products «KPROOF-مكوّن زعفران KXF-a …» — stored data.
// BS-W0: the API cloud seed's notes «CLOUD-0A test donor» / «CLOUD-0A test data» (stored data; a freshly seeded database).
const ALLOW = ['Bank', 'test', 'login', 'product', 'donor', 'data', 'association', 'stock', 'suite', 'position', 'KXF-a', 'KXF-b', 'KXF-c', 'KXF-d', 'KXF-e', 'KXF-f', 'KXF-g'];
// One URL per role that its permissions don't reach (the guard sends it to /not-authorized).
// R2W9: a list per role — the original URL plus the rev. 2 pages the role may not open (loans, assets, payroll).
// KXW-5: «المواد الإضافية» for every role without Kitchen.Extras.View (only Admin, KitchenManager, Cook, FinanceManager hold it).
const FORBIDDEN = {
  Admin: [],
  HR: ['/finance/settings', '/finance/loans', '/finance/assets', '/finance/payroll', '/kitchen/production?tab=extras'],
  InventoryManager: ['/employees', '/finance/loans', '/finance/payroll', '/kitchen/production?tab=extras'],
  Storekeeper: ['/inventory/settings', '/finance/assets', '/kitchen/production?tab=extras'],
  KitchenManager: ['/employees', '/finance/loans', '/finance/payroll'],
  Cook: ['/finance/dashboard', '/finance/loans', '/finance/assets'],
  Accountant: ['/employees', '/kitchen/production?tab=extras'],
  KitchenAccountant: ['/inventory/documents', '/kitchen/production?tab=extras'], // INV3-W: V3 «المستندات» (INV2-S8: /inventory/stock-entries, now a redirect)
  FinanceManager: ['/employees'],
  LoansOfficer: ['/employees', '/finance/transactions', '/finance/assets', '/finance/payroll', '/kitchen/production?tab=extras'],
};

const roles = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ROLES);
const proof = new Proof('w12');
const browser = await launch();
const table = [];
const latinHits = [];

const latin = async (session, label) => {
  const words = await latinWords(session.page, 'body', { allow: ALLOW });
  if (words.length) latinHits.push({ role: session.role, where: label, words });
  proof.check(`Arabic-only: ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};

/** D1 (design v2): the nav links as rendered — every group's links are in the DOM, root items included. */
async function navLinks(page) {
  const nav = await collectNav(page);
  const links = [];
  for (const [mod, ids] of Object.entries(nav.items)) {
    for (const id of ids) if (nav.hrefs[id] && !links.some((l) => l.href === nav.hrefs[id])) links.push({ mod, id, href: nav.hrefs[id] });
  }
  return links;
}

try {
  for (const role of roles) {
    const s = await login(browser, role);
    const row = { role, landing: s.landing, pages: 0, drawers: 0, forbidden: null, r403: 0, guids: 0 };
    const before = proof.failures.length;
    await proof.step(s, `landing ${s.landing}`);
    // D1 (design v2, N2): every role lands on «الرئيسية».
    proof.check(`${role}: lands on /home`, s.landing === '/home', s.landing);
    const links = await navLinks(s.page);
    for (const link of links) {
      await visit(s.page, link.href);
      // D1: a hub page hosts several screens as tabs — every tab is a page of the sweep, as each was a nav item before.
      const tabs = await hubTabs(s.page);
      for (const [i, tab] of (tabs.length ? tabs : [null]).entries()) {
        if (i > 0) {
          await s.page.locator(tabSel(tab)).first().click();
          await s.page.waitForLoadState('networkidle');
          await s.page.waitForTimeout(300);
        }
        const where = new URL(s.page.url()).pathname + new URL(s.page.url()).search;
        // lists render after their httpResource settles: wait for a row or an empty state (up to 4 s)
        await s.page.locator('tr.ams-table-row, ams-empty').first().waitFor({ timeout: 4000 }).catch(() => {});
        const r = await proof.step(s, `nav ${link.mod}/${link.id}${tab ? ` › ${tab}` : ''}`);
        row.pages++;
        row.r403 += r.forbidden.length;
        row.guids += r.guids.length;
        await latin(s, `page ${where}`);
        // the first row's drawer, when the page lists rows that open one
        const first = s.page.locator('tr.ams-table-row').first();
        if (await first.count()) {
          await first.click().catch(() => {});
          // J (D-2): a V3 document row opens the floating record window - checked like a drawer, closed with Escape.
          const drawer = s.page.locator('.ams-drawer:visible, [data-testid="doc-record-window"]:visible').first();
          // INV3-W: a V3 inventory document opens as its own page (`/inventory/documents/<id>`), not a drawer - the
          // record page gets the same checks as a drawer, then the sweep goes back to the tab.
          const opened = await drawer.waitFor({ state: 'visible', timeout: 3000 }).then(() => true, () => false);
          const pageNow = new URL(s.page.url()).pathname;
          if (!opened && pageNow !== new URL(where, 'http://x').pathname) {
            await s.page.waitForLoadState('networkidle');
            await s.page.waitForTimeout(300);
            const d = await proof.step(s, `record page from ${where}`);
            row.drawers++;
            row.r403 += d.forbidden.length;
            row.guids += d.guids.length;
            await latin(s, `record page ${pageNow} from ${where}`);
            await visit(s.page, where);
          } else if (opened) {
            await s.page.waitForLoadState('networkidle');
            await s.page.waitForTimeout(300);
            const d = await proof.step(s, `drawer on ${where}`);
            row.drawers++;
            row.r403 += d.forbidden.length;
            row.guids += d.guids.length;
            await latin(s, `drawer on ${where}`);
            await s.page.keyboard.press('Escape').catch(() => {});
            // back to the tab's own list (closing the drawer drops ?open=) before the next tab
            await visit(s.page, where);
          }
        }
      }
    }
    const refused = [];
    for (const url of FORBIDDEN[role] ?? []) {
      const landed = await visit(s.page, url);
      refused.push(`${url} → ${landed}`);
      proof.check(`${role}: ${url} is refused (→ /not-authorized)`, landed.startsWith('/not-authorized'), landed);
      await proof.step(s, `forbidden ${url}`);
    }
    row.forbidden = refused.length ? refused.join('; ') : null;
    row.failures = proof.failures.length - before;
    table.push(row);
    log(`${role}: landing ${row.landing}, ${row.pages} pages, ${row.drawers} drawers, 403 ${row.r403}, GUIDs ${row.guids}, failures ${row.failures}`);
    await s.context.close();
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  mkdirSync(join(HERE, 'results'), { recursive: true });
  writeFileSync(join(HERE, 'results', 'w12-roles.json'), JSON.stringify({ table, latinHits }, null, 2));
  proof.finish();
}
