// RVF review walk (read-only): every page/tab of Beneficiaries, Sponsors/Sponsorships and
// Inventory, per role. Records 403 / 5xx / visible GUIDs / foreign dates (Proof.step), Latin words, the first row's
// drawer, and (Admin) 390px overflow + axe. Nothing is saved: no form is submitted. Screenshots: out/rvf-walk/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, latinWords, log, login, Proof, visit } from './login.mjs';

const OUT = new URL('./out/rvf-walk/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const PAGES = [
  // Beneficiaries (families)
  ['ben', '/beneficiaries'],
  ['ben', '/beneficiaries/waiting'],
  ...['gov', 'centers', 'villages', 'ct', 'prio', 'is', 'social', 'edu', 'work', 'health', 'inc', 'exp', 'tree', 'doc'].map((t) => ['ben', `/beneficiaries/settings/${t}`]),
  // Sponsors / sponsorships / suppliers
  ['spon', '/sponsors'],
  ['spon', '/finance/sponsorships?tab=dashboard'],
  ['spon', '/finance/sponsorships?tab=sponsorships'],
  ['spon', '/suppliers?tab=list'],
  ['spon', '/suppliers?tab=catalogue'],
  // Inventory
  ['inv', '/inventory'],
  // INV3-W: the INV2 stock entries / stock counts lists are the V3 documents page (every tab).
  ...['all', 'ob', 'pr', 'si', 'st', 'sa'].map((t) => ['inv', `/inventory/documents?tab=${t}`]),
  ['inv', '/inventory/purchase-orders?tab=purchase-orders'],
  ['inv', '/inventory/purchase-orders?tab=kitchen-stores'],
  // INV3-W: «طلبات المطابخ» (requests and returns) is gone until the kitchen plan (WD3: no /api/inventory/kitchen-requests).
  ['inv', '/inventory/lending?tab=dash'],
  ['inv', '/inventory/lending?tab=lendings'],
  ['inv', '/inventory/lending?tab=units'],
  ['inv', '/inventory/lending?tab=retirement'],
  // INV3-W: stock / transactions are the V3 balance and ledger tabs; batches are gone (D12, no batches in V3).
  ['inv', '/inventory/stock?tab=balance'],
  ['inv', '/inventory/stock?tab=ledger'],
  // INV3-W: products / categories / units are the V3 items page (items, attributes, groups, uoms).
  ...['items', 'attributes', 'groups', 'uoms'].map((t) => ['inv', `/inventory/items?tab=${t}`]),
  ['inv', '/settings?s=warehouses'],
  // INV3-W: contribution kinds are gone in V3 (no replacement route); the tab id aliases to the inventory settings.
  ['inv', '/settings?s=inventory'],
  ['inv', '/reports?m=inventory'],
];
const ROLES = (process.argv.slice(2).length ? process.argv.slice(2) : ['Admin', 'InventoryManager', 'Storekeeper', 'KitchenManager', 'FinanceManager', 'Accountant']);
const proof = new Proof('rv-walk');
const browser = await launch();
const summary = [];

for (const role of ROLES) {
  const s = await login(browser, role);
  for (const [mod, url] of PAGES) {
    const name = `${role}-${url.replace(/[/?=&]+/g, '_').replace(/^_/, '')}`;
    try {
      await visit(s.page, url);
      await s.page.waitForLoadState('networkidle').catch(() => {});
      await s.page.waitForTimeout(500);
      const landed = new URL(s.page.url());
      const allowed = !/not-authorized|\/login/.test(landed.pathname) && (landed.pathname === url.split('?')[0] || landed.pathname.startsWith(url.split('?')[0]));
      if (!allowed) { summary.push({ role, mod, url, allowed: false, landed: landed.pathname }); continue; }
      const row = await proof.step(s, `${mod} ${url}`);
      const latin = await latinWords(s.page, 'main').catch(() => []);
      const empty = (await s.page.locator('main').innerText().catch(() => '')).trim().length < 20;
      const rec = { role, mod, url, allowed: true, statuses: row.statuses, forbidden: row.forbidden, guids: row.guids, dates: row.dates, latin, empty };
      if (role === 'Admin') await s.page.screenshot({ path: `${OUT}${name}.png`, fullPage: false });
      // the first row's drawer / detail
      const firstRow = s.page.locator('main tr.ams-table-row, main [role="row"][tabindex="0"]').first();
      if (await firstRow.count()) {
        await firstRow.click({ timeout: 5000 }).catch(() => {});
        await s.page.waitForLoadState('networkidle').catch(() => {});
        await s.page.waitForTimeout(700);
        const d = await proof.step(s, `${mod} ${url} → first row`);
        rec.drawer = { url: new URL(s.page.url()).pathname + new URL(s.page.url()).search, statuses: d.statuses, forbidden: d.forbidden, guids: d.guids, dates: d.dates, latin: await latinWords(s.page, 'body').catch(() => []) };
        if (role === 'Admin') await s.page.screenshot({ path: `${OUT}${name}-row.png`, fullPage: false });
        await s.page.keyboard.press('Escape').catch(() => {});
      }
      if (role === 'Admin') {
        await s.page.setViewportSize({ width: 390, height: 844 });
        await visit(s.page, url);
        await s.page.waitForLoadState('networkidle').catch(() => {});
        await s.page.waitForTimeout(400);
        rec.overflow390 = await s.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        await s.page.screenshot({ path: `${OUT}${name}-390.png`, fullPage: false });
        await s.page.setViewportSize({ width: 1440, height: 900 });
        await visit(s.page, url);
        await s.page.waitForLoadState('networkidle').catch(() => {});
        rec.axe = (await proof.axe(s, name).catch(() => [])).map((i) => i.id);
      }
      summary.push(rec);
    } catch (e) {
      summary.push({ role, mod, url, error: e.message.split('\n')[0] });
      log(`ERR ${role} ${url}: ${e.message.split('\n')[0]}`);
    }
  }
  await s.context.close();
}
await browser.close();
writeFileSync(`${OUT}summary.json`, JSON.stringify(summary, null, 2));
const bad = summary.filter((r) => r.error || (r.allowed && ((r.forbidden?.length) || (r.guids?.length) || (r.dates?.length) || (r.latin?.length) || Object.keys(r.statuses ?? {}).some((k) => +k >= 500) || r.drawer?.forbidden?.length || r.drawer?.guids?.length || r.drawer?.latin?.length || (r.overflow390 > 0) || r.axe?.length)));
log(`rv-walk: ${summary.length} page visits, ${summary.filter((r) => r.allowed).length} allowed, ${bad.length} with problems`);
for (const b of bad) log(`  ${b.role} ${b.url}: ${JSON.stringify({ e: b.error, f: b.forbidden, g: b.guids, d: b.dates, l: b.latin?.slice(0, 5), o: b.overflow390, a: b.axe, dr: b.drawer && { f: b.drawer.forbidden, g: b.drawer.guids, l: b.drawer.latin?.slice(0, 5) }, s: b.statuses })}`);
