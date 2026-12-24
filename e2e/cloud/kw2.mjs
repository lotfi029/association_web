// KWZ (KITCHEN-V2-WEB-PLAN §5): the Kitchen V2 screens against the live API.
//   1. every kitchen tab and detail page, as each role: no /api call ≥ 400 (zero 403), no visible GUID, no Latin word, no
//      placeholder («قيد الإعداد»), no Angular error in the console;
//   2. old kitchen URLs land on their new page and tab.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/kw2.mjs [roles…]
import { execFileSync } from 'node:child_process';
import { launch, login, log, latinWords, visibleGuids, visit, WEB_URL } from './login.mjs';

const ROLES = process.argv.slice(2).length ? process.argv.slice(2) : ['Admin', 'KitchenManager', 'Cook', 'FinanceManager', 'InventoryManager', 'Storekeeper'];
const PG = ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-tAc'];
const sql = (q) => execFileSync('psql', [...PG, q], { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' } }).toString().trim();
const one = (table, where = 'true') => sql(`select "Id" from kit."${table}" where ${where} order by "CreatedAtUtc" desc limit 1`);

const TABS = [
  '/kitchen?tab=today', '/kitchen?tab=staff',
  '/kitchen/planning?tab=season', '/kitchen/planning?tab=operational', '/kitchen/planning?tab=schedule',
  '/kitchen/production?tab=lines', '/kitchen/production?tab=requests',
  '/kitchen/production?tab=runs', '/kitchen/production?tab=extras',
  '/kitchen/supply?tab=store', '/kitchen/supply?tab=material-requests', '/kitchen/supply?tab=transfers', '/kitchen/supply?tab=purchase-orders',
  '/kitchen/meals?tab=batches', '/kitchen/meals?tab=distributions', '/kitchen/meals?tab=waste',
  '/kitchen/supply?tab=returns', '/kitchen/supply?tab=write-offs',
  '/kitchen/setup?tab=kitchens', '/kitchen/setup?tab=seasons', '/kitchen/setup?tab=meals',
  '/kitchen/setup?tab=categories', '/kitchen/setup?tab=destinations', '/kitchen/setup?tab=log',
  '/reports?m=kitchen&r=missed', '/reports?m=kitchen&r=distribution',
];
const details = () => [
  `/kitchen/requests/${one('ProductionRequests')}`,
  `/kitchen/lines/${one('ProductionLines', `"RunCount" > 0`)}`,
  `/kitchen/runs/${one('ProductionRuns')}`,
  `/kitchen/operational-plans/${one('OperationalPlans')}`,
  `/kitchen/meal-plans/${one('SeasonMealPlans')}`,
  `/kitchen/masters/meals/${one('Meals')}`,
  `/kitchen/recipe-versions/${one('RecipeVersions')}`,
  `/kitchen/meal-distributions/${one('MealDistributions', `"Status" = 4`)}`,
  `/kitchen/seasons/${one('Seasons', `"Status" = 2`)}/report`,
];
const REDIRECTS = [
  ['/kitchen/production?tab=plans', '/kitchen/planning', 'operational'],
  ['/kitchen/production?tab=orders', '/kitchen/production', 'lines'],
  ['/kitchen/lines', '/kitchen/production', 'lines'],
  ['/kitchen/requests?tab=extras', '/kitchen/production', 'extras'],
  ['/kitchen/store', '/kitchen/supply', 'store'],
  ['/kitchen/masters?tab=categories', '/kitchen/setup', 'categories'],
  ['/kitchen/deletion-log', '/kitchen/setup', 'log'],
  ['/kitchen/materials?tab=deliveries', '/kitchen/supply', 'transfers'],
  ['/kitchen/materials?tab=requests', '/kitchen/supply', 'material-requests'],
  ['/kitchen/materials?tab=stock', '/kitchen/supply', 'store'],
  ['/kitchen/recipes', '/kitchen/production', 'meals'],
  ['/kitchen/meals', '/kitchen/production', 'meals'],
  ['/kitchen/store?tab=purchase-orders', '/kitchen/supply', 'purchase-orders'],
];

let failed = 0;
const check = (ok, what) => {
  log(`${ok ? 'PASS' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};

const browser = await launch();
try {
  const pages = [...TABS, ...details()];
  for (const role of ROLES) {
    const { page, net, context } = await login(browser, role);
    const consoleErrors = [];
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    let opened = 0;
    for (const path of role === 'Admin' ? pages : TABS) {
      const before = net.length;
      const consoleBefore = consoleErrors.length;
      const at = await visit(page, path);
      if (at.startsWith('/not-authorized') || at === '/home' || at.startsWith('/login')) continue; // a page the role may not open
      opened++;
      const bad = net.slice(before).filter((c) => c.status >= 400);
      const guids = await visibleGuids(page);
      const latin = await latinWords(page, 'main');
      const text = await page.evaluate(() => document.querySelector('main')?.innerText ?? '');
      const errs = consoleErrors.slice(consoleBefore).filter((e) => /ERROR|NG0/.test(e));
      const problems = [
        ...bad.map((c) => `${c.method} ${c.path} -> ${c.status}`),
        ...guids.map((g) => `guid ${g}`),
        ...latin.map((w) => `latin «${w}»`),
        ...(text.includes('قيد الإعداد') ? ['placeholder'] : []),
        ...errs.map((e) => `console ${e.slice(0, 120)}`),
      ];
      if (problems.length) {
        failed++;
        log(`FAIL ${role} ${path}: ${problems.slice(0, 6).join('; ')}`);
      }
    }
    check(opened > 0, `${role}: opened ${opened} kitchen page(s) clean (failures above if any)`);
    await context.close();
  }

  const { page, context } = await login(browser, 'Admin');
  for (const [from, path, tab] of REDIRECTS) {
    await page.goto(`${WEB_URL}${from}`);
    await page.waitForLoadState('networkidle');
    const u = new URL(page.url());
    check(u.pathname === path && u.searchParams.get('tab') === tab, `${from} → ${u.pathname}${u.search}`);
  }
  await context.close();
} finally {
  await browser.close();
}
log(failed ? `kw2: ${failed} failed` : 'kw2: all pass');
process.exit(failed ? 1 : 0);
