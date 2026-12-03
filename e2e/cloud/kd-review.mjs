// KD (kitchen as an independent department) - KW-4 review: every kitchen page, the request page's tabs and a kitchen-raised
// purchase order, as Admin / KitchenManager / Cook / FinanceManager at 1440 / 1024 / 768 / 390:
//   no /api call ≥ 400, no visible GUID, no Latin word, no placeholder, no Angular console error, no page wider than the screen.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/kd-review.mjs [roles…]
import { execFileSync } from 'node:child_process';
import { launch, login, log, latinWords, visibleGuids, visit } from './login.mjs';

const ROLES = process.argv.slice(2).length ? process.argv.slice(2) : ['Admin', 'KitchenManager', 'Cook', 'FinanceManager'];
const WIDTHS = [[1440, 900], [1024, 768], [768, 1024], [390, 844]];
const PG = ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-tAc'];
const sql = (q) => execFileSync('psql', [...PG, q], { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' } }).toString().trim();
const one = (table, where = 'true') => sql(`select "Id" from kit."${table}" where ${where} order by "CreatedAtUtc" desc limit 1`);

const TABS = [
  '/kitchen?tab=today', '/kitchen?tab=staff',
  // KPW-1: planning is gone - its old URL must still land somewhere clean.
  '/kitchen/planning?tab=season',
  '/kitchen/production?tab=lines', '/kitchen/production?tab=requests', '/kitchen/production?tab=lines&part=runs', '/kitchen/production?tab=runs', '/kitchen/production?tab=extras',
  '/kitchen/supply?tab=store', '/kitchen/supply?tab=material-requests', '/kitchen/supply?tab=material-requests&part=transfers', '/kitchen/supply?tab=transfers', '/kitchen/supply?tab=purchase-orders',
  '/kitchen/supply?tab=returns', '/kitchen/supply?tab=returns&part=write-offs', '/kitchen/supply?tab=write-offs',
  '/kitchen/meals?tab=batches', '/kitchen/meals?tab=distributions', '/kitchen/meals?tab=waste',
  '/kitchen/setup?tab=kitchens', '/kitchen/setup?tab=seasons', '/kitchen/setup?tab=meals',
  '/kitchen/setup?tab=categories', '/kitchen/setup?tab=destinations', '/kitchen/setup?tab=log',
];
const requestId = sql(`select r."Id" from kit."ProductionRequests" r where exists (select 1 from kit."ProductionLines" l where l."RequestId" = r."Id") order by r."CreatedAtUtc" desc limit 1`);
const poId = sql(`select "Id" from inv."PurchaseOrders" where "Source" = 6 order by ("Status" = 0) desc, "CreatedAtUtc" desc limit 1`);
const DETAILS = [
  // A line of a kitchen the test roles staff when there is one (a line of another kitchen is a correct 404 for them).
  `/kitchen/lines/${sql(`select "Id" from kit."ProductionLines" order by ("KitchenId" in (select "KitchenId" from kit."KitchenStaff")) desc, "CreatedAtUtc" desc limit 1`)}`,
  `/kitchen/runs/${one('ProductionRuns')}`,
  `/kitchen/masters/meals/${one('Meals')}`,
  `/kitchen/supply?tab=purchase-orders&open=${poId}`,
];
const REQUEST_TABS = ['lines', 'supply', 'history'];

const findings = [];
const browser = await launch();
try {
  for (const role of ROLES) {
    const { page, net, context } = await login(browser, role);
    const consoleErrors = [];
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    const inspect = async (label, before, consoleBefore, width) => {
      const problems = [
        ...net.slice(before).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} -> ${c.status}`),
        ...(await visibleGuids(page)).map((g) => `guid ${g}`),
        ...(await latinWords(page, 'main')).map((w) => `latin «${w}»`),
        ...consoleErrors.slice(consoleBefore).filter((e) => /ERROR|NG0/.test(e)).map((e) => `console ${e.slice(0, 140)}`),
      ];
      const text = await page.evaluate(() => document.body.innerText);
      if (text.includes('قيد الإعداد')) problems.push('placeholder');
      const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      if (sw > cw + 1) problems.push(`page ${sw}px wider than ${cw}px`);
      for (const p of new Set(problems)) findings.push(`${role} @${width} ${label}: ${p}`);
    };
    for (const [w, h] of WIDTHS) {
      await page.setViewportSize({ width: w, height: h });
      for (const path of [...TABS, ...DETAILS]) {
        const before = net.length, cb = consoleErrors.length;
        const at = await visit(page, path);
        if (at.startsWith('/not-authorized') || at === '/home' || at.startsWith('/login')) continue;
        await page.waitForTimeout(250);
        await inspect(path, before, cb, w);
      }
      const at = await visit(page, `/kitchen/requests/${requestId}`);
      if (!at.startsWith('/kitchen/requests')) continue;
      for (const t of REQUEST_TABS) {
        const before = net.length, cb = consoleErrors.length;
        const tab = page.locator(`#tab-kreq-${t}`);
        if (!(await tab.count())) {
          const sel = page.locator('select').filter({ has: page.locator(`option[value="${t}"]`) }).first();
          if (await sel.count()) await sel.selectOption(t); else continue;
        } else if (await tab.isVisible()) await tab.click();
        else {
          const sel = page.locator('select').filter({ has: page.locator(`option[value="${t}"]`) }).first();
          if (await sel.count()) await sel.selectOption(t); else continue;
        }
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(300);
        await inspect(`request/${t}`, before, cb, w);
      }
    }
    log(`${role}: done`);
    await context.close();
  }
} finally {
  await browser.close();
}
for (const f of findings) log(`FINDING ${f}`);
log(`kd-review: ${findings.length} finding(s)`);
process.exit(findings.length ? 1 : 0);
