// W0 live proof (docs/WEB-CHAIN-PLAN.md §3 W0.8): each of the 8 roles (+ the Kitchen-only accountant) logs in through
// the real /login; for each: the nav equals prototype v3.5's items for that role's permissions (minus HR `dash`,
// M0.1-7), the landing route is the first of them, every nav route opens with zero 403, zero 5xx, zero visible GUID and
// no /not-authorized bounce. Admin: the permission matrix shows the 184-permission catalog, the R1 supplier lookup
// resolves names for a Kitchen role, the HR regression pages render, and the N5 responsive sweep passes.
import { collectNav, expectedNav, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';
import { api } from './api.mjs';

const ROLES = ['Admin', 'HR', 'InventoryManager', 'Storekeeper', 'KitchenManager', 'Cook', 'Accountant', 'KitchenAccountant', 'FinanceManager'];
const EXCLUDE = ['dash']; // prototype HR `dash`: no HR dashboard route (M0.1-7), a recorded decision

const PATHS = {}; // nav id -> path, read from the app's own nav config below
const proof = new Proof('w0');
const browser = await launch();

const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const summary = [];

try {
  for (const role of ROLES) {
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    const expected = expectedNav(claims.permissions, { exclude: EXCLUDE });
    const firstExpected = Object.values(expected)[0]?.[0];
    await proof.step(s, `login (landing ${s.landing})`);
    const nav = await collectNav(s.page);
    const navOk = eq(nav.items, expected);
    proof.check(`${role}: nav = prototype v3.5 for its ${claims.permissions.length} permissions`, navOk,
      navOk ? `${Object.values(nav.items).flat().length} items in ${nav.modules.length} modules` : `got ${JSON.stringify(nav.items)} expected ${JSON.stringify(expected)}`);

    // every nav item's route: no 403, no GUID, no not-authorized bounce
    let opened = 0;
    for (const [mod, ids] of Object.entries(nav.items)) {
      await s.page.click(`[data-mod-id="${mod}"]`);
      await s.page.waitForLoadState('networkidle');
      for (const id of ids) {
        const href = await s.page.getAttribute(`[data-nav-id="${id}"]`, 'href');
        PATHS[id] = href;
        await visit(s.page, href);
        const row = await proof.step(s, `open ${id}`, { expectUrl: href.split('?')[0] });
        if (row.url.startsWith('/not-authorized')) proof.fail(`${role}: ${id} bounced to /not-authorized`);
        opened++;
      }
    }
    // landing = the first nav item the role can open
    const landingOk = PATHS[firstExpected] && s.landing === PATHS[firstExpected].split('?')[0];
    proof.check(`${role}: landing = first nav item (${firstExpected})`, !!landingOk, `landing ${s.landing}, expected ${PATHS[firstExpected]}`);
    summary.push({ role, landing: s.landing, modules: nav.modules.length, items: Object.values(nav.items).flat().length, opened, permissions: claims.permissions.length });

    if (role === 'Admin') {
      // Catalog 184 in the per-employee permission matrix
      await visit(s.page, '/permissions');
      const select = s.page.getByLabel('الموظف');
      const values = await select.locator('option').evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean));
      await select.selectOption(values[values.length - 1]);
      await s.page.waitForLoadState('networkidle');
      await s.page.waitForSelector('.ams-pm__row');
      const rows = await s.page.locator('.ams-pm__row').count();
      const heads = await s.page.locator('.ams-pm__module h3').allInnerTexts();
      proof.check('Admin: /permissions matrix rows = catalog 184', rows === 184, `${rows} rows; modules ${heads.join(' / ')}`);
      proof.check('Admin: permission matrix module headings are Arabic', heads.every((h) => !/[A-Za-z]/.test(h)), heads.join(' / '));
      await proof.step(s, 'permissions matrix (184)');

      // HR regression + N5 sweep on the three HR pages and a finance placeholder
      for (const [path, table] of [['/employees', true], ['/leaves', null], ['/roles', true], ['/finance/dashboard', null]]) {
        await visit(s.page, path);
        await proof.step(s, `HR regression / sweep ${path}`, { expectUrl: path });
        await proof.sweep(s, `w0-admin${path.replaceAll('/', '-')}`, table ? { table } : {});
      }
      // Role editor drawer shows the catalog too
      await visit(s.page, '/roles');
      await s.page.locator('table tbody tr').first().click();
      await s.page.waitForLoadState('networkidle');
      await proof.sweep(s, 'w0-admin-role-drawer', { drawer: '.ams-drawer, [role="dialog"]' });
      await proof.step(s, 'role drawer');
    }
    await s.context.close();
  }

  // R1: a Kitchen role resolves supplier names through /api/suppliers/lookup (no /api/suppliers → 403)
  const listForKm = await api('KitchenManager', 'GET', '/api/suppliers');
  const lookup = await api('KitchenManager', 'GET', '/api/suppliers/lookup?search=KPROOF');
  const ids = (lookup.data ?? []).map((r) => r.id);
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
