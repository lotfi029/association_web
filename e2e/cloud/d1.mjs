// D1 live proof (design v2: shell + IA + redirects — docs/DESIGN-V2-PLAN.md §2 D1, owner notes N1–N4), through the real
// /login. The expected nav, tabs and old-URL targets come from the app's own tables (`core/nav/ia.ts`,
// `core/router/legacy-map.ts`, `legacy-routes.fixture.ts` = the old router of origin/master), read via type stripping.
//   1. N2 + nav + N3 — each of the 9 roles lands on /home; its sidebar = the IA for its permissions; on every page it
//      sees, the tab strip = exactly the tabs whose old route guard it holds, and opening each tab costs zero 403.
//   2. N1 — every leaf route of the old router (68), with and without `?open=`, as Admin: the URL lands on the page +
//      tab `legacy-map` names (the open id carried), and that page renders its screen. Auth pages anonymously.
//   3. N4 — each D-4 feature is reachable for a role holding it: the meal-cost tab, R1 and R2, the old HR kitchen-staff
//      URL (redirect), the per-employee overrides, the Inventory kitchen-store view and its POs, the catalogue by product,
//      /design-system.
//   4. Chrome: the Cairo date chip, the bell (each item links to its tab), Home's greeting and quick actions.
//   5. D-5 responsive: 1440 full sidebar, 1024 icon rail, 390 off-canvas drawer from the menu button; no horizontal
//      scroll at 390/768/1440 on /home and a hub page; axe 0 serious; screenshots at 1440 for the artboard comparison.
import { sql1 } from './crlib.mjs'; // INV3-W: existing KPROOF kitchen data (the produce chain needs a kitchen issue - WD3)
import {
  axeCheck, collectNav, expectedNav, hubTabs, launch, legacyUrl, log, login, Proof, tabSel, ROLES, tokenClaims, visit, WEB_URL,
} from './login.mjs';
import { IA_PAGES, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { QUICK_ACTIONS } from '../../src/app/core/nav/quick-actions.ts';
import { legacyTarget } from '../../src/app/core/router/legacy-map.ts';
import { OLD_ROUTES } from '../../src/app/core/router/legacy-routes.fixture.ts';

const proof = new Proof('d1');
const browser = await launch();
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const numbers = {};
const table = [];

async function hubState(page) {
  const tabs = await hubTabs(page);
  return page.evaluate((tabs) => {
    const hub = document.querySelector('.hub');
    return {
      page: hub?.getAttribute('data-page-id') ?? null,
      tab: hub?.getAttribute('data-tab-id') ?? null,
      tabs,
      panel: !!document.querySelector('.hub__panel')?.children.length,
    };
  }, tabs);
}

try {
  // ─── data (KPROOF): a produced order (meal cost, R1) and an Active season (R2) ──────────────────────────────────
  // INV3-W: the produce chain (receipt into the kitchen store → kitchen request → issue → receive → produce) can't run in
  // V3 until the kitchen plan - an issue to a kitchen is refused (Issue.KitchenNotAvailable, WD3). The N4 checks below are
  // reachability checks, so they read an existing KPROOF Produced order and Active KPROOF season in a kitchen the
  // KitchenManager is staffed on (psql read only, never a write) instead of building fresh ones.
  const km0 = `select k."KitchenId" from kit."KitchenStaff" k join hr."AspNetUsers" u on u."Id" = k."EmployeeId" where u."Email" = '${ROLES.KitchenManager}'`;
  const [produced, orderNumber] = sql1(`select o."Id", o."Number" from kit."ProductionOrders" o join kit."MealBatches" b on b."ProductionOrderId" = o."Id" where o."Status" = 2 and o."KitchenId" in (${km0}) order by o."CreatedAtUtc" desc limit 1`).split('|');
  const season = sql1(`select s."Id" from kit."Seasons" s where s."Status" = 2 and s."NameAr" like 'KPROOF-موسم%' and s."KitchenId" in (${km0}) order by s."CreatedAtUtc" desc limit 1`);
  if (!produced || !season) throw new Error(`no KPROOF produced order / Active season for ${ROLES.KitchenManager} (order «${produced}», season «${season}»)`);
  numbers.order = orderNumber;
  numbers.season = season;
  log(`data: produced ${numbers.order}, season ${season}`);

  // ─── 1. every role: landing, nav, tabs = old guards, zero 403 per tab ─────────────────────────────────────────────
  for (const role of Object.keys(ROLES)) {
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    const has = (p) => claims.permissions.includes(p);
    proof.check(`${role}: lands on /home (N2)`, s.landing === '/home', s.landing);
    await s.page.locator('#home-greeting').waitFor({ timeout: 10000 });
    const greeting = await s.page.locator('#home-greeting').innerText();
    proof.check(`${role}: Home greets by the token's name`, greeting.startsWith('مرحبًا،') && greeting.length > 8, greeting);
    await proof.step(s, 'home');
    const nav = await collectNav(s.page);
    const expected = expectedNav(claims.permissions);
    proof.check(`${role}: nav = the IA for its ${claims.permissions.length} permissions`, eq(nav.items, expected), `got ${JSON.stringify(nav.items)} expected ${JSON.stringify(expected)}`);
    const quick = await s.page.$$eval('[data-quick-id]', (els) => els.map((e) => e.getAttribute('data-quick-id')));
    const navPages = Object.values(expected).flat().filter((id) => id !== 'home');
    // D2: the quick actions the role may create, else (none) its own pages (N2).
    const wantQuick = QUICK_ACTIONS.filter((q) => has(q.permission)).map((q) => q.id);
    const wantAny = wantQuick.length ? wantQuick : navPages;
    proof.check(`${role}: Home's quick actions = its create actions, else its own pages`, eq([...quick].sort(), [...wantAny].sort()), quick.join(' '));

    let tabsOpened = 0;
    let t403 = 0;
    for (const id of navPages) {
      const page = IA_PAGES.find((p) => p.id === id);
      await visit(s.page, nav.hrefs[id]);
      const st = await hubState(s.page);
      const want = page.tabs.filter((t) => tabAllowed(t, has)).map((t) => t.id);
      if (page.tabs.length > 1) proof.check(`${role}: ${id} shows exactly its allowed tabs (N3)`, eq(st.tabs, want), `got ${st.tabs.join(',')} want ${want.join(',')}`);
      for (const tab of want) {
        if (page.tabs.length > 1 && st.tab !== tab) {
          await s.page.locator(tabSel(tab)).first().click();
          await s.page.waitForLoadState('networkidle');
          await s.page.waitForTimeout(300);
        }
        const r = await proof.step(s, `${id} › ${tab}`);
        t403 += r.forbidden.length;
        tabsOpened++;
      }
    }
    // N3: a URL naming a tab of a visible page that this role may not open is refused like its old route
    const partial = IA_PAGES.find((pg) => navPages.includes(pg.id) && pg.tabs.some((t) => !tabAllowed(t, has)));
    if (partial) {
      const denied = partial.tabs.find((t) => !tabAllowed(t, has));
      const landed = await visit(s.page, `${partial.path}?${partial.tabParam}=${denied.id}`);
      proof.check(`${role}: ${partial.path}?${partial.tabParam}=${denied.id} (not its tab) → /not-authorized (N3)`, landed.startsWith('/not-authorized'), landed);
    }
    // the bell: every item opens its page/tab
    await visit(s.page, '/home');
    await s.page.click('[data-testid="bell"]');
    const bellItems = await s.page.$$eval('[data-bell-key]', (els) => els.map((e) => ({ key: e.getAttribute('data-bell-key'), href: e.getAttribute('href') })));
    const homeBadge = await s.page.locator('[data-nav-id="home"] .sb__badge').innerText().catch(() => '');
    const bellSum = (await s.page.$$eval('.tb__pop-count', (els) => els.map((e) => Number(e.textContent)))).reduce((a, b) => a + b, 0);
    proof.check(`${role}: the bell's counts add up to Home's badge (D-3)`, String(bellSum || '') === homeBadge.trim(), `bell ${bellSum}, home badge «${homeBadge}»`);
    for (const item of bellItems) {
      const landed = await visit(s.page, item.href);
      const st = await hubState(s.page);
      proof.check(`${role}: bell «${item.key}» opens its tab`, !!st.page && landed.startsWith(item.href.split('?')[0]), `${item.href} → ${landed} (${st.page}/${st.tab})`);
    }
    // the date chip is today's Cairo date
    const chip = (await s.page.locator('[data-testid="topbar-date"]').innerText()).trim();
    const today = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
    proof.check(`${role}: the date chip = today in Cairo`, chip === today, `«${chip}» vs «${today}»`);
    // axe on /home and the role's first hub page
    await visit(s.page, '/home');
    await proof.axe(s, `/home`);
    if (navPages[0]) {
      await visit(s.page, nav.hrefs[navPages[0]]);
      await proof.axe(s, nav.hrefs[navPages[0]]);
    }
    table.push({ role, landing: s.landing, navItems: Object.values(nav.items).flat().length, tabs: tabsOpened, r403: t403, bell: bellItems.length });
    await s.context.close();
  }

  // ─── 2. N1: the whole old router, ± ?open= ─────────────────────────────────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  const sample = (path) =>
    path
      .replace('/inventory/reports/:key', '/inventory/reports/current-stock')
      .replace('/kitchen/reports/:key', '/kitchen/reports/stock')
      .replace(':orderId', produced)
      .replace(':planId', 'none')
      .replace(':seasonId', numbers.season);
  const ANON = ['/login', '/change-password', '/not-authorized', '/design-system'];
  let covered = 0;
  for (const old of OLD_ROUTES) {
    if (ANON.includes(old.path)) continue;
    for (const withOpen of [false, true]) {
      if (withOpen && old.path.includes(':')) continue; // the report pages take no drawer
      const url = sample(old.path) + (withOpen ? '?open=d1-legacy' : '');
      const expected = legacyUrl(url);
      const landed = await visit(adm.page, url);
      const target = new URL(expected, 'http://x');
      const got = new URL(landed, 'http://x');
      const st = await hubState(adm.page);
      const pathOk = got.pathname === target.pathname;
      const queryOk = [...target.searchParams].every(([k, v]) => got.searchParams.get(k) === v || (k === 'tab' && st.tab === v));
      const page = IA_PAGES.find((p) => p.path === target.pathname);
      // INV3-W (not inventory): a tab-less `?open=` lands on the page's `drawerTab` (BS-W5, «لوحة الكفالات» first).
      const wantTab = page ? (target.searchParams.get(page.tabParam) ?? (target.searchParams.has('open') ? page.drawerTab : undefined) ?? page.tabs[0]?.id) : null;
      const renders = page ? st.page === page.id && st.tab === wantTab && st.panel : (await adm.page.locator('main').innerText()).trim().length > 0;
      proof.check(`N1 ${url} → ${expected}`, pathOk && queryOk && renders, `landed ${landed}; page ${st.page}/${st.tab} panel ${st.panel}`);
      if (pathOk && queryOk && renders) covered++;
    }
  }
  numbers.oldRoutes = OLD_ROUTES.length;
  numbers.oldUrlsChecked = covered;
  await proof.step(adm, 'N1 old router sweep', { allow403: false });
  // anonymous: the auth pages and /design-system keep their URLs
  const anon = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const ap = await anon.newPage();
  for (const path of ANON) {
    await ap.goto(`${WEB_URL}${path}`);
    await ap.waitForLoadState('networkidle');
    const landed = new URL(ap.url()).pathname;
    const expectPath = path; // outside the Shell, as before: each renders at its own URL
    const body = (await ap.locator('body').innerText()).trim();
    proof.check(`N1 anonymous ${path} → ${expectPath}`, landed === expectPath && body.length > 0, landed);
    if (landed === expectPath) numbers.oldUrlsChecked++;
  }
  await anon.close();

  // ─── 3. N4: the D-4 features ───────────────────────────────────────────────────────────────────────────────────────
  const reach = [];
  // meal cost (KitchenManager holds Kitchen.Costing.View)
  const km = await login(browser, 'KitchenManager');
  await visit(km.page, `/kitchen/production?open=${produced}`);
  const costTab = km.page.locator('.ams-drawer').first().getByRole('tab', { name: 'تكلفة الوجبة' });
  const costOk = await costTab.waitFor({ timeout: 10000 }).then(() => true, () => false);
  if (costOk) await costTab.click();
  const perMeal = await km.page.locator('[data-testid="money-per-meal"]').waitFor({ timeout: 10000 }).then(() => true, () => false);
  reach.push(['meal-cost tab', 'KitchenManager', `/kitchen/production?open=… › تكلفة الوجبة`, costOk && perMeal]);
  await proof.step(km, 'N4 meal cost tab');
  // R1 (production report) and R2 (season report)
  await visit(km.page, `/kitchen/production/${produced}/report`);
  const r1 = (await km.page.locator('main').innerText()).includes(numbers.order);
  reach.push(['R1 production report', 'KitchenManager', `/kitchen/production/${numbers.order}/report`, r1]);
  await proof.step(km, 'N4 R1');
  await visit(km.page, `/kitchen/seasons/${numbers.season}/report`);
  const r2 = (await km.page.locator('main').innerText()).includes('KPROOF-موسم');
  reach.push(['R2 season report', 'KitchenManager', '/kitchen/seasons/<season>/report', r2]);
  await proof.step(km, 'N4 R2');
  // the Reports hub lists the kitchen reports for the role
  await visit(km.page, '/reports');
  const hubReports = await hubState(km.page);
  reach.push(['Reports hub (kitchen)', 'KitchenManager', '/reports', hubReports.page === 'reports' && hubReports.panel]);
  await proof.step(km, 'N4 reports hub');
  await km.context.close();
  // HR kitchen staff
  const hr = await login(browser, 'HR');
  // HR-REDESIGN: the HR kitchen-staff tab is gone; its old URL lands on the kitchen's own «الموظفون» tab.
  await visit(hr.page, '/employees?tab=kitchen-staff');
  const hrStaffUrl = new URL(hr.page.url());
  reach.push(['old HR «موظفو المطبخ» URL → /kitchen?tab=staff (or /home without kitchen access)', 'HR', '/employees?tab=kitchen-staff',
    (hrStaffUrl.pathname === '/kitchen' && hrStaffUrl.searchParams.get('tab') === 'staff') || hrStaffUrl.pathname === '/home']);
  await proof.step(hr, 'N4 old HR kitchen staff URL');
  await hr.context.close();
  // overrides, Inventory kitchen-store + POs, catalogue — Admin holds them all
  await visit(adm.page, '/employees?tab=permissions');
  const overrides = await adm.page.getByLabel('الموظف', { exact: true }).waitFor({ timeout: 10000 }).then(() => true, () => false);
  reach.push(['per-employee overrides', 'Admin', '/employees?tab=permissions', overrides]);
  await proof.step(adm, 'N4 overrides');
  const im = await login(browser, 'InventoryManager');
  const imClaims = await tokenClaims(im.page);
  for (const [label, url, tab] of [
    // INV2-S8: «المستندات» is gone — both tabs live on the purchase-orders page now (legacy-map).
    // INV3-W: the kitchen-store tab is kept (it shows «متاح بعد ربط المطبخ» until the kitchen plan, WD3) - still reachable.
    ['Inventory kitchen-store view', '/inventory/purchase-orders?tab=kitchen-stores', 'kitchen-stores'],
    ['Inventory purchase orders', '/inventory/purchase-orders?tab=purchase-orders', 'purchase-orders'],
    ['catalogue by product', '/suppliers?tab=catalogue', 'catalogue'],
  ]) {
    const holder = tab === 'catalogue' && !imClaims.permissions.includes('Inventory.SupplierProducts.View') ? adm : im;
    await visit(holder.page, url);
    const st = await hubState(holder.page);
    reach.push([label, holder.role, url, st.tab === tab && st.panel]);
    await proof.step(holder, `N4 ${label}`);
  }
  await im.context.close();
  const ds = await browser.newContext();
  const dsp = await ds.newPage();
  await dsp.goto(`${WEB_URL}/design-system`);
  await dsp.waitForLoadState('networkidle');
  reach.push(['/design-system', 'anonymous', '/design-system', (await dsp.locator('ams-tabs').count()) > 0]);
  await ds.close();
  for (const [feature, role, url, ok] of reach) proof.check(`N4 ${feature} reachable (${role})`, ok, url);
  numbers.reach = reach.map(([feature, role, url, ok]) => ({ feature, role, url, ok }));

  // ─── 5. responsive + screenshots ───────────────────────────────────────────────────────────────────────────────────
  await visit(adm.page, '/home');
  await adm.page.screenshot({ path: new URL('./out/d1-home-1440.png', import.meta.url).pathname });
  await proof.sweep(adm, 'd1-home', {});
  await visit(adm.page, '/inventory/documents?tab=pr'); // INV3-W: the receipts list is the documents page's «الاستلام» tab
  await adm.page.screenshot({ path: new URL('./out/d1-docs-1440.png', import.meta.url).pathname });
  await proof.sweep(adm, 'd1-docs', { table: true });
  await adm.page.setViewportSize({ width: 1024, height: 800 });
  await adm.page.waitForTimeout(300);
  const railW = await adm.page.locator('app-sidebar').evaluate((e) => e.getBoundingClientRect().width);
  proof.check('D-5: < 1200px the sidebar is the 72px icon rail', Math.round(railW) === 72, `${railW}`);
  await adm.page.setViewportSize({ width: 390, height: 844 });
  await adm.page.waitForTimeout(300);
  const offBefore = await adm.page.locator('app-sidebar').evaluate((e) => e.getBoundingClientRect().left >= window.innerWidth - 1);
  await adm.page.click('.tb__menu');
  await adm.page.waitForTimeout(400);
  const onAfter = await adm.page.locator('app-sidebar').evaluate((e) => Math.round(e.getBoundingClientRect().right) === window.innerWidth);
  proof.check('D-5: < 900px the sidebar is off-canvas and the menu button opens it', offBefore && onAfter, `off ${offBefore}, open ${onAfter}`);
  await adm.page.click('[data-nav-id="home"]');
  await adm.page.waitForTimeout(400);
  const closed = await adm.page.locator('app-sidebar').evaluate((e) => e.getBoundingClientRect().left >= window.innerWidth - 1);
  proof.check('D-5: following a link closes the drawer', closed);
  await adm.page.setViewportSize({ width: 1440, height: 900 });
  await adm.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  console.table(table);
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ table, numbers });
  proof.finish();
}
