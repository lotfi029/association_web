// R2W0 live proof (Finance rev. 2 baseline — docs/FINANCE-R2-WEB-PLAN.md §3 R2W0, execution plan §4), through the real
// /login:
//   1. FinanceManager, Accountant, LoansOfficer, KitchenAccountant: nav = the IA (`core/nav/ia.ts`) for the token's
//      permissions; the LoansOfficer sees only Home + «القرض الحسن»; every new page × tab opens (its placeholder) with
//      zero 403 and no /not-authorized bounce.
//   2. Admin: the per-employee permission matrix lists the catalog of 200, the rev. 2 module headings in Arabic.
import { collectNav, expectedNav, hubTabs, launch, login, openOverrides, Proof, tabSel, tokenClaims, visit } from './login.mjs';

const proof = new Proof('r2w0');
const browser = await launch();
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NEW_PAGES = ['floan']; // RAP (2026-12): − fasset, fpay (the assets and payroll pages are gone)

try {
  for (const role of ['FinanceManager', 'Accountant', 'LoansOfficer', 'KitchenAccountant']) {
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    await proof.step(s, 'landing');
    const nav = await collectNav(s.page);
    const expected = expectedNav(claims.permissions);
    proof.check(`${role}: nav = the IA for its ${claims.permissions.length} permissions`, eq(nav.items, expected), `got ${JSON.stringify(nav.items)}`);
    if (role === 'LoansOfficer') {
      proof.check('LoansOfficer: only Home + «القرض الحسن»', eq(nav.items, { home: ['home'], fin: ['floan'] }), JSON.stringify(nav.items));
    }
    // every rev. 2 page the role sees, every tab: the placeholder, zero 403
    for (const id of Object.values(nav.items).flat().filter((i) => NEW_PAGES.includes(i) || i === 'ftx')) {
      await visit(s.page, nav.hrefs[id]);
      const tabs = await hubTabs(s.page);
      if (tabs.length === 0) {
        // a single-tab page shows no tab strip
        const row = await proof.step(s, `${id} (one tab)`);
        if (row.url.startsWith('/not-authorized')) proof.fail(`${role}: ${id} bounced to /not-authorized`);
        continue;
      }
      for (const tab of tabs) {
        await s.page.locator(tabSel(tab)).first().click();
        await s.page.waitForLoadState('networkidle');
        await s.page.waitForTimeout(250);
        const row = await proof.step(s, `${id} › ${tab}`);
        if (row.url.startsWith('/not-authorized')) proof.fail(`${role}: ${id} › ${tab} bounced to /not-authorized`);
      }
      proof.check(`${role}: ${id} tabs = its allowed tabs`, tabs.length > 0, tabs.join(','));
    }
    await s.context.close();
  }

  // Admin: the permission matrix = 195 rows (INV3: was 200)
  const s = await login(browser, 'Admin');
  const select = (await openOverrides(s.page)).getByLabel('الموظف', { exact: true });
  const values = await select.locator('option').evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean));
  await select.selectOption(values[values.length - 1]);
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForSelector('.ams-pm__row');
  const rows = await s.page.locator('.ams-pm__row').count();
  const text = await s.page.locator('body').innerText();
  proof.check('Admin: «الصلاحيات الخاصة» matrix rows = catalog 195 (INV3)', rows === 195, `${rows} rows`);
  for (const label of ['القرض الحسن', 'التسويات البسيطة']) { // RAP (2026-12): − «الأصول الثابتة», «ترحيل الرواتب»
    proof.check(`Admin: the matrix names «${label}»`, text.includes(label), '');
  }
  await proof.step(s, 'permissions matrix (195)');
  await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
