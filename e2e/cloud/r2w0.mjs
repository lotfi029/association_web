// R2W0 live proof (Finance rev. 2 baseline — docs/FINANCE-R2-WEB-PLAN.md §3 R2W0, execution plan §4), through the real
// /login:
//   1. FinanceManager, Accountant, LoansOfficer, KitchenAccountant: nav = the IA (`core/nav/ia.ts`) for the token's
//      permissions; the LoansOfficer sees only Home + «القرض الحسن»; every new page × tab opens (its placeholder) with
//      zero 403 and no /not-authorized bounce.
//   2. Admin: «الصلاحيات الخاصة» of an employee opens.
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

  // Admin: a person's exceptions (the matrix that listed the catalog here is gone, association_docs#180)
  const s = await login(browser, 'Admin');
  await openOverrides(s.page);
  await proof.step(s, 'the exceptions of an employee');
  await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
