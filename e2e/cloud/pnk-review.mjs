// PNK (production without kitchens) - every page the change touched, as Admin / KitchenManager / Cook / FinanceManager /
// InventoryManager at 1440 / 1024 / 768 / 390: no /api call ≥ 400, no visible GUID, no Latin word, no placeholder, no
// Angular console error, no page wider than the screen. Old kitchen / season / request URLs must land on a page.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/pnk-review.mjs [roles…]
import { execFileSync } from 'node:child_process';
import { launch, login, log, latinWords, visibleGuids, visit } from './login.mjs';

const ROLES = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['Admin', 'KitchenManager', 'Cook', 'FinanceManager', 'InventoryManager'];
const WIDTHS = [[1440, 900], [1024, 768], [768, 1024], [390, 844]];
const PG = ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-tAc'];
const sql = (q) => execFileSync('psql', [...PG, q], { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' } }).toString().trim();
const one = (table) => sql(`select "Id" from kit."${table}" order by "CreatedAtUtc" desc limit 1`);

const TABS = [
  '/kitchen?tab=now', '/kitchen?tab=board',
  '/kitchen/production?tab=lines', '/kitchen/production?tab=extras',
  '/kitchen/supply?tab=store', '/kitchen/supply?tab=material-requests', '/kitchen/supply?tab=purchase-orders', '/kitchen/supply?tab=returns',
  '/kitchen/meals?tab=batches', '/kitchen/meals?tab=distributions', '/kitchen/meals?tab=waste',
  '/kitchen/setup?tab=meals', '/kitchen/setup?tab=categories', '/kitchen/setup?tab=destinations',
  '/kitchen/setup?tab=production-settings', '/kitchen/setup?tab=log',
  '/inventory/setup?tab=warehouses', '/inventory/setup?tab=categories', '/suppliers?tab=types',
  '/finance/transactions', '/reports',
  // Old URLs: each must land somewhere clean.
  '/kitchen?tab=home',
  '/kitchen/requests', '/kitchen/seasons', '/kitchen/kitchens', '/kitchen/production?tab=requests', '/inventory/kitchen-stores',
];
const DETAILS = [
  `/kitchen/lines/${one('ProductionLines')}`,
  `/kitchen/masters/meals/${one('Meals')}`,
];

const findings = [];
const browser = await launch();
try {
  for (const role of ROLES) {
    const { page, net, context } = await login(browser, role);
    const consoleErrors = [];
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    for (const [w, h] of WIDTHS) {
      await page.setViewportSize({ width: w, height: h });
      for (const path of [...TABS, ...DETAILS]) {
        const before = net.length, cb = consoleErrors.length;
        const at = await visit(page, path);
        if (at.startsWith('/not-authorized') || at === '/home' || at.startsWith('/login')) continue;
        await page.waitForTimeout(250);
        const problems = [
          ...net.slice(before).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} -> ${c.status}`),
          ...(await visibleGuids(page)).map((g) => `guid ${g}`),
          ...(await latinWords(page, 'main')).map((x) => `latin «${x}»`),
          ...consoleErrors.slice(cb).filter((e) => /ERROR|NG0/.test(e)).map((e) => `console ${e.slice(0, 140)}`),
        ];
        const text = await page.evaluate(() => document.body.innerText);
        if (text.includes('قيد الإعداد')) problems.push('placeholder');
        const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
        if (sw > cw + 1) problems.push(`page ${sw}px wider than ${cw}px`);
        for (const p of new Set(problems)) findings.push(`${role} @${w} ${path} (${at}): ${p}`);
      }
    }
    log(`${role}: done`);
    await context.close();
  }
} finally {
  await browser.close();
}
for (const f of findings) log(`FINDING ${f}`);
log(`pnk-review: ${findings.length} finding(s)`);
process.exit(findings.length ? 1 : 0);
