// SPN web review: every «الكفالات» tab as Admin - no failed /api call, no console error, no Latin, no GUID; opens one
// floating window per tab and checks it the same way.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, login, log, visit, visibleGuids, latinWords } from './login.mjs';

// Screenshots: $SHOTS when set, else e2e/cloud/out/spn-sweep/ (gitignored). Unset used to write to ./undefined/.
const SHOTS = process.env.SHOTS || join(dirname(fileURLToPath(import.meta.url)), 'out', 'spn-sweep');
mkdirSync(SHOTS, { recursive: true });

const TABS = ['dashboard', 'needs', 'sponsorships', 'due', 'orders', 'payments', 'reports', 'settings'];
const browser = await launch();
const s = await login(browser, 'Admin');
const errors = [];
s.page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
s.page.on('pageerror', (e) => errors.push(String(e)));
let bad = 0;
for (const t of TABS) {
  const from = s.net.length; errors.length = 0;
  await visit(s.page, `/sponsorships?tab=${t}`);
  const report = async (where) => {
    const failed = s.net.slice(from).filter((r) => r.status >= 400);
    const latin = await latinWords(s.page); const guids = await visibleGuids(s.page);
    const ok = !failed.length && !errors.length && !latin.length && !guids.length;
    if (!ok) bad++;
    log(`${ok ? 'PASS' : 'FAIL'} ${where} failed=${JSON.stringify(failed)} console=${JSON.stringify(errors.slice(0,3))} latin=${latin} guids=${guids.length}`);
  };
  await report(t);
  // open the first window the tab offers: a primary button (not «عرض»), else a link button in a table
  const btn = s.page.locator('main ams-button[variant="primary"] button:not([disabled]), main .linkbtn').first();
  if (await btn.count()) {
    const label = (await btn.innerText()).trim();
    await btn.click(); await s.page.waitForLoadState('networkidle'); await s.page.waitForTimeout(400);
    const dlg = await s.page.locator('[role="dialog"]').count();
    log(`  ${t}: clicked «${label}» dialog=${dlg}`);
    await report(`${t}/window`);
    await s.page.screenshot({ path: join(SHOTS, `${t}.png`), fullPage: true });
    await s.page.keyboard.press('Escape');
  } else log(`  ${t}: nothing to open`);
  // a clickable table row opens its floating window (or its page) with no failed call
  await visit(s.page, `/sponsorships?tab=${t}`);
  const row = s.page.locator('main ams-table tbody tr[tabindex="0"]').first();
  if (await row.count()) {
    const at = s.net.length; errors.length = 0;
    await row.click(); await s.page.waitForLoadState('networkidle'); await s.page.waitForTimeout(400);
    const dlg = await s.page.locator('[role="dialog"]').count();
    log(`  ${t}: row opened dialog=${dlg} url=${new URL(s.page.url()).search}`);
    const failed = s.net.slice(at).filter((r) => r.status >= 400);
    if (failed.length || errors.length) { bad++; log(`FAIL ${t}/row failed=${JSON.stringify(failed)} console=${JSON.stringify(errors.slice(0,3))}`); }
    await s.page.keyboard.press('Escape');
  }
}
await browser.close();
log(bad ? `${bad} FAIL` : 'ALL PASS');
process.exit(bad ? 1 : 0);
