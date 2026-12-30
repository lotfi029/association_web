// The five kitchen pages' live proof (association_docs#88), through the real /login. Nothing is saved.
//   1. As Admin, KitchenManager and Cook, on a desktop and a phone: the kitchen's part of the menu is exactly the pages the role
//      may open one tab of, named «المطبخ», «الإنتاج», «المواد», «الوجبات» and «الإعدادات»; each page lists exactly the role's tabs,
//      and every tab, and each list with no tab, opens with no failed call, no visible id, no Latin word, no foreign date and
//      nothing wider than the screen.
//   2. Every old address and stored link opens its new page, tab and list; the material requests and the transfers have no
//      tab, and still open by their addresses.
//   3. The bell, the menu and «الرئيسية» count the same work, as each role.
//   4. The windows opened by an address or by «تصفية» are the side window (a bottom sheet on a phone), inside the screen. The
//      records' windows, and what may open on top of one, are kwin.mjs.
//   node e2e/cloud/kmenu.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_GROUPS, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { expectedNav, hubTabs, latinWords, launch, log, login, Proof, tokenClaims, visit, todaysBell } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kmenu');
const KITCHEN = IA_GROUPS.find((g) => g.id === 'kit').pages;
const id = (t) => `[data-testid="${t}"]`;

/** An old address → the page it opens, its tab and, behind the tab's switch, the list. */
const OLD = [
  ['/kitchen?tab=today', '/kitchen/production', 'lines'],
  ['/kitchen?tab=board', '/kitchen/production', 'lines'],
  ['/kitchen/dashboard', '/kitchen', null],
  ['/kitchen/lines', '/kitchen/production', 'lines'],
  ['/kitchen/production?tab=runs', '/kitchen/production', 'lines', 'runs'],
  ['/kitchen/production?tab=lines&part=runs', '/kitchen/production', 'lines', 'runs'],
  ['/kitchen/setup?tab=meals', '/kitchen/production', 'meals'],
  ['/kitchen/setup?tab=destinations', '/kitchen/production', 'meals'],
  ['/kitchen/recipes', '/kitchen/production', 'meals'],
  ['/kitchen/meals', '/kitchen/production', 'meals'],
  ['/kitchen/masters', '/kitchen/production', 'meals'],
  ['/kitchen/masters?tab=categories', '/kitchen/setup', 'categories'],
  ['/kitchen/setup?tab=kitchens', '/kitchen/setup', 'production-settings'],
  ['/kitchen/setup?tab=kitchen-warehouses', '/kitchen/setup', 'production-settings'],
  ['/kitchen/deletion-log', '/kitchen/setup', 'log'],
  ['/kitchen/store', '/kitchen/supply', 'store'],
  ['/kitchen/purchase-orders', '/kitchen/supply', 'purchase-orders'],
  ['/kitchen/supply?tab=material-requests', '/kitchen/supply', 'material-requests'],
  ['/kitchen/supply?tab=material-requests&part=transfers', '/kitchen/supply', 'material-requests', 'transfers'],
  ['/kitchen/supply?tab=transfers', '/kitchen/supply', 'material-requests', 'transfers'],
  ['/kitchen/deliveries', '/kitchen/supply', 'material-requests', 'transfers'],
  ['/kitchen/supply?tab=returns&part=write-offs', '/kitchen/supply', 'returns', 'write-offs'],
  ['/kitchen/write-offs', '/kitchen/supply', 'returns', 'write-offs'],
  ['/kitchen/returns', '/kitchen/supply', 'returns', 'returns'],
  ['/kitchen/meal-batches', '/kitchen/meals', 'batches'],
  ['/kitchen/distributions', '/kitchen/meals', 'distributions'],
  ['/kitchen/waste', '/kitchen/meals', 'waste'],
];

/** Windows opened by their address (`null`), or by a button of the page. */
const WINDOWS = [
  ['line-create', '/kitchen/production?tab=lines&new=1', null],
  ['meal-create', '/kitchen/production?tab=meals&new=1', null],
  ['write-off-create', '/kitchen/supply?tab=returns&part=write-offs&new=1', null],
  ['distribution-create', '/kitchen/meals?tab=distributions&new=1', null],
  ['waste-create', '/kitchen/meals?tab=waste&new=1', null],
  ['lines-filters', '/kitchen/production?tab=lines', id('filters-open')],
];
/** The lists that left the menu: nothing creates a request or a transfer any more, and the old ones open by their addresses. */
const NO_TAB = [
  ['/kitchen/supply?tab=material-requests&part=material-requests', 'Kitchen.MaterialRequests.View'],
  ['/kitchen/supply?tab=material-requests&part=transfers', 'Kitchen.Deliveries.View'],
];
const DEVICES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard';

const totals = (page) =>
  page.evaluate(() => {
    const sum = (selector) => [...document.querySelectorAll(selector)].reduce((n, e) => n + Number(e.textContent.trim()), 0);
    return { bell: sum('.tb__pop-count'), pages: sum('.sb__sub .sb__badge'), modules: sum('[data-mod-id] .sb__badge'), home: sum('[data-nav-id="home"] .sb__badge') };
  });

/** An address as a person meets it: what was asked for all came, in Arabic, with the app's dates, inside the screen. */
async function opens(s, who, path) {
  const from = s.net.length;
  await visit(s.page, path);
  const bad = s.net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} → ${c.status}`);
  const latin = await latinWords(s.page, 'main');
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${who}: ${path}: no failed call, no Latin word, nothing wider than the screen`, !bad.length && !latin.length && wide <= 0, [...bad, ...latin, ...(wide > 0 ? [`${wide}px wider`] : [])].join(', '));
  // The visible ids and the foreign dates are the step's own checks.
  await proof.step(s, `${who}: ${path}`, { expectUrl: path });
}

async function menu(browser, role, device) {
  const who = `${role} (${device})`;
  const s = await login(browser, role, { viewport: DEVICES[device] });
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  const has = (p) => permissions.includes(p);
  // On a phone the menu holds one module, the one in use.
  await visit(page, device === 'phone' ? '/kitchen' : '/home');
  const shown = await page.$$eval('[data-group-id="kit"] [data-nav-id]', (els) =>
    els.map((e) => [e.getAttribute('data-nav-id'), e.querySelector('.sb__label')?.textContent.trim() ?? e.textContent.trim()]),
  );
  const wanted = (expectedNav(permissions).kit ?? []).map((pageId) => [pageId, KITCHEN.find((p) => p.id === pageId).label]);
  proof.check(`${who}: the kitchen's menu is the pages the role may open`, wanted.length > 0 && JSON.stringify(shown) === JSON.stringify(wanted), JSON.stringify(shown));
  const all = await totals(page);
  const t = device === 'phone' ? { bell: all.bell, home: all.home } : all;
  proof.check(`${who}: the bell, the menu and «الرئيسية» count the same work`, new Set(Object.values(t)).size === 1, JSON.stringify(t));
  if (shots) await page.screenshot({ path: `${shots}/kmenu-${role}-${device}.png` });

  for (const [pageId] of wanted) {
    const at = KITCHEN.find((p) => p.id === pageId);
    const tabs = at.tabs.filter((x) => !x.unlisted && tabAllowed(x, has)).map((x) => x.id);
    for (const [i, tab] of tabs.entries()) {
      await opens(s, who, `${at.path}?tab=${tab}`);
      if (i === 0) {
        // A tab that left the menu is listed only while work waits in it, and then says how much.
        const extra = at.tabs.filter((x) => x.unlisted).map((x) => x.id);
        const strip = await hubTabs(page);
        const waits = await page.$$eval('.hub [role="tab"]', (els) => els.filter((e) => e.querySelector('.ams-tabs__count')).map((e) => e.getAttribute('data-tab-id')));
        const listed = strip.filter((x) => !(extra.includes(x) && waits.includes(x)));
        // A page of one tab («المطبخ») has no strip.
        proof.check(`${who}: «${at.label}» lists the role's tabs`, JSON.stringify(listed) === JSON.stringify(at.tabs.length > 1 ? tabs : []), strip.join(' '));
      }
    }
  }
  for (const [path, permission] of NO_TAB) if (has(permission)) await opens(s, who, path);
  await s.context.close();
}

async function oldAddresses(browser) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  for (const [from, path, tab, part = null] of OLD) {
    await visit(page, from);
    const u = new URL(page.url());
    const on = await page.locator('.hub').first().getAttribute('data-tab-id');
    const ok = u.pathname === path && (tab === null || (u.searchParams.get('tab') === tab && on === tab)) && (part === null || u.searchParams.get('part') === part);
    proof.check(`${from} opens its new place`, ok, u.pathname + u.search);
    await proof.step(s, from);
  }
  await s.context.close();
}

async function windows(browser, device) {
  const viewport = DEVICES[device];
  const s = await login(browser, 'Admin', { viewport });
  const { page } = s;
  for (const [name, url, opener] of WINDOWS) {
    try {
      await visit(page, url);
      if (opener) await page.locator(opener).first().click();
      const win = page.locator(id('drawer-window')).last();
      await win.waitFor({ timeout: 10000 });
      await page.waitForTimeout(500); // the opening motion
      const box = await win.boundingBox();
      const seen = await page.evaluate((sel) => ({ centred: document.querySelectorAll(sel).length, wide: document.documentElement.scrollWidth - innerWidth }), CENTRED);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${device}.png` });
      const inside = box.x >= 0 && box.x + box.width <= viewport.width + 1 && box.y >= 0 && box.y + box.height <= viewport.height + 1;
      const place = device === 'phone' ? box.width >= viewport.width - 24 && box.y + box.height >= viewport.height - 16 : box.x <= 24;
      proof.check(`${name} (${device}): a side window inside the screen`, !seen.centred && inside && place && seen.wide <= 0, JSON.stringify({ ...seen, box }));
    } catch (e) {
      proof.check(`${name} (${device}): opens`, false, String(e).split('\n')[0]);
    }
  }
  await s.context.close();
}

todaysBell(); // the counts read below are on that bell (association_docs#293)
const browser = await launch();
try {
  // Independent sessions, each in its own context.
  const done = await Promise.allSettled([
    ...['Admin', 'KitchenManager', 'Cook'].flatMap((role) => Object.keys(DEVICES).map((device) => menu(browser, role, device))),
    oldAddresses(browser),
    windows(browser, 'desk'),
    windows(browser, 'phone'),
  ]);
  for (const r of done) {
    if (r.status === 'rejected') {
      proof.fail(`aborted: ${r.reason.message.split('\n')[0]}`);
      log(r.reason.stack);
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
