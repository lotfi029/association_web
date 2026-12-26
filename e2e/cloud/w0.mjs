// W0 live proof (docs/WEB-CHAIN-PLAN.md §3 W0.8): each of the 8 roles (+ the Kitchen-only accountant) logs in through
// the real /login; for each: the nav equals the app's IA for that role's permissions (D1, design v2: `core/nav/ia.ts`
// replaced prototype v3.5's `MODS`), the landing route is «الرئيسية» (N2), every nav page — and every tab it shows —
// opens with zero 403, zero 5xx, zero visible GUID and no /not-authorized bounce. Admin: the permission matrix shows the 165-permission catalog, the R1 supplier lookup
// resolves names for a Kitchen role, the HR regression pages render, and the N5 responsive sweep passes.
import { collectNav, expectedNav, hubTabs, launch, log, login, openOverrides, Proof, tabSel, tokenClaims, visit } from './login.mjs';
import { api } from './api.mjs';

const ROLES = ['Admin', 'HR', 'InventoryManager', 'Storekeeper', 'KitchenManager', 'Cook', 'Accountant', 'KitchenAccountant', 'FinanceManager'];

const PATHS = {}; // nav id -> path, read from the app's own nav config below
const proof = new Proof('w0');
const browser = await launch();

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const summary = [];

try {
  for (const role of ROLES) {
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    const expected = expectedNav(claims.permissions);
    await proof.step(s, `login (landing ${s.landing})`);
    const nav = await collectNav(s.page);
    const navOk = eq(nav.items, expected);
    proof.check(`${role}: nav = the IA for its ${claims.permissions.length} permissions`, navOk,
      navOk ? `${Object.values(nav.items).flat().length} items in ${nav.modules.length} groups` : `got ${JSON.stringify(nav.items)} expected ${JSON.stringify(expected)}`);

    // every nav page and each tab it shows: no 403, no GUID, no not-authorized bounce
    let opened = 0;
    for (const id of Object.values(nav.items).flat()) {
      const href = nav.hrefs[id];
      PATHS[id] = href;
      await visit(s.page, href);
      const row = await proof.step(s, `open ${id}`, { expectUrl: href.split('?')[0] });
      if (row.url.startsWith('/not-authorized')) proof.fail(`${role}: ${id} bounced to /not-authorized`);
      opened++;
      const tabs = await hubTabs(s.page);
      for (const tab of tabs.slice(1)) {
        await s.page.locator(tabSel(tab)).first().click();
        await s.page.waitForLoadState('networkidle');
        await s.page.waitForTimeout(300);
        await proof.step(s, `open ${id} › ${tab}`);
        opened++;
      }
    }
    // N2: every role lands on «الرئيسية»
    proof.check(`${role}: landing = /home`, s.landing === '/home', `landing ${s.landing}`);
    summary.push({ role, landing: s.landing, groups: nav.modules.length, items: Object.values(nav.items).flat().length, opened, permissions: claims.permissions.length });

    if (role === 'Admin') {
      // The per-employee permission matrix lists the whole catalog
      const select = (await openOverrides(s.page)).getByLabel('الموظف', { exact: true });
      const values = await select.locator('option').evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean));
      await select.selectOption(values[values.length - 1]);
      await s.page.waitForLoadState('networkidle');
      // The matrix opens with every module collapsed (`[hidden]` bodies): the rows are rendered, not visible.
      await s.page.waitForSelector('.ams-pm__row', { state: 'attached' });
      const rows = await s.page.locator('.ams-pm__row').count();
      const heads = await s.page.locator('.ams-pm__module-name').allInnerTexts();
      const catalog = await api('Admin', 'GET', '/api/permissions/catalog');
      const total = catalog.data?.length;
      proof.check('Admin: «الصلاحيات الخاصة» matrix rows = the live catalog', !!total && rows === total, `${rows} rows, catalog ${total}; modules ${heads.join(' / ')}`);
      // The catalog itself is pinned: 165 (CLAUDE.md, the four count files). A matrix that agrees with a grown catalog fails here.
      proof.check('Admin: the permission catalog is 165', total === 165, `${total}`);
      proof.check('Admin: permission matrix module headings are Arabic', heads.length > 0 && heads.every((h) => !/[A-Za-z]/.test(h)), heads.join(' / '));
      await proof.step(s, `permissions matrix (${total})`);

      // HR regression + N5 sweep on the three HR pages and a finance placeholder. /employees is a card grid since
      // HR-REDESIGN, so its sweep checks the grid instead of a table.
      for (const [path, table] of [['/employees', '[data-testid="employees-grid"]'], ['/departments', null], ['/roles', null], ['/finance/dashboard', null]]) {
        await visit(s.page, path);
        await proof.step(s, `HR regression / sweep ${path}`, { expectUrl: path });
        await proof.sweep(s, `w0-admin${path.replaceAll('/', '-')}`, table ? { table } : {});
      }
      // The role detail shows the catalog too (HR-REDESIGN: /roles is a card grid — a card shows its detail below)
      await visit(s.page, '/roles');
      await s.page.locator('.rcard').first().click();
      await s.page.waitForLoadState('networkidle');
      await proof.sweep(s, 'w0-admin-role-detail', {});
      await proof.step(s, 'role detail');
    }
    await s.context.close();
  }

  // R1: a Kitchen role resolves supplier names through /api/suppliers/lookup (no /api/suppliers → 403)
  const listForKm = await api('KitchenManager', 'GET', '/api/suppliers');
  const lookup = await api('KitchenManager', 'GET', '/api/suppliers/lookup?search=KPROOF');
  // ≤ 150 ids per request, as the web batches them (reference-store.ts BATCH_CHUNK_SIZE): the API accepts 200, but 200
  // GUIDs pass Kestrel's 8 KB request line (414) — the dev data holds more than 200 KPROOF suppliers since D6
  const ids = (lookup.data ?? []).map((r) => r.id).slice(0, 150);
  const byIds = await api('KitchenManager', 'GET', `/api/suppliers/lookup?activeOnly=false&${ids.map((i) => `ids=${i}`).join('&')}`);
  proof.check('R1: KitchenManager GET /api/suppliers is 403 (why the web must not call it)', listForKm.status === 403, `${listForKm.status}`);
  proof.check('R1: KitchenManager GET /api/suppliers/lookup?ids= resolves names', byIds.status === 200 && byIds.data.length === ids.length,
    `${byIds.status}: ${(byIds.data ?? []).map((r) => r.nameAr).join(', ')}`);
  const fm = await api('FinanceManager', 'GET', `/api/suppliers/lookup?${ids.map((i) => `ids=${i}`).join('&')}`);
  proof.check('R1: FinanceManager GET /api/suppliers/lookup?ids= = 200', fm.status === 200, `${fm.status}`);
} finally {
  await browser.close();
  console.table(summary);
  proof.finish();
}
