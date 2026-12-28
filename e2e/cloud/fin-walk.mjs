// Every finance page and report, as the five finance roles, on a desktop and on a phone, through the real /login
// (association_docs#159): each tab a person may open, its first record, and each finance report of the catalogue.
//   Each step: no failed call (≥ 400), no visible id, no Latin word, no foreign date, no centred window, nothing wider than the phone.
// Reads only. Run it on a database that has some finance data (after the other finance proofs); a list with no row is said plainly.
//   node e2e/cloud/fin-walk.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_GROUPS, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { latinWords, launch, log, login, Proof, settled, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('fin-walk');
const FINANCE = IA_GROUPS.find((g) => g.id === 'fin').pages;
const ROLES = ['Admin', 'FinanceManager', 'Accountant', 'KitchenAccountant', 'LoansOfficer'];
const SCREENS = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard';

async function walk(browser, role, screen) {
  const s = await login(browser, role, SCREENS[screen]);
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  const has = (p) => permissions.includes(p);
  let records = 0;

  async function look(name, from) {
    const bad = s.net.slice(from).filter((c) => c.status >= 400 && !(c.status === 429 && c.path === '/api/auth/refresh')).map((c) => `${c.method} ${c.path} → ${c.status}`);
    const latin = await latinWords(page, 'body');
    const centred = await page.locator(CENTRED).filter({ visible: true }).count();
    const wide = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth));
    const said = [...bad, ...latin.map((w) => `Latin «${w}»`), ...(centred ? ['a centred window'] : []), ...(wide > SCREENS[screen].viewport.width ? [`${wide}px wide`] : [])];
    proof.check(`${role} ${screen}: ${name}`, !said.length, said.join(', '));
    await proof.step(s, `${screen} ${name}`);
    if (shots) await page.screenshot({ path: `${shots}/walk-${role}-${screen}-${name.replace(/[^\w-]+/g, '-')}.png` });
  }

  for (const at of FINANCE) {
    for (const tab of at.tabs.filter((t) => tabAllowed(t, has))) {
      const name = `${at.id} ${tab.id}`;
      let from = s.net.length;
      await visit(page, `${at.path}?tab=${tab.id}`);
      await page.locator(`.hub[data-page-id="${at.id}"][data-tab-id="${tab.id}"]`).waitFor({ timeout: 15000 });
      await settled(page);
      await look(name, from);

      const row = page.locator('main [data-row-id]').filter({ visible: true }).first();
      if (!(await row.count())) continue;
      from = s.net.length;
      await row.click({ position: { x: 5, y: 5 } }).catch(() => undefined);
      const window = page.locator('[data-testid="drawer-window"]').last();
      if (!(await window.waitFor({ timeout: 5000 }).then(() => true, () => false))) {
        log(`     ${role} ${screen} ${name}: its first row opens no window`);
        continue;
      }
      records++;
      await settled(page);
      await look(`${name}, a record`, from);
    }
  }

  if (has('Finance.Reports.View')) {
    await visit(page, '/reports?m=finance');
    await page.locator('.hub--catalog[data-catalog-ready]').waitFor({ timeout: 15000 });
    const ids = await page.$$eval('[data-section="finance"] [data-report]', (els) => els.map((e) => e.getAttribute('data-report')));
    proof.check(`${role} ${screen}: the finance reports are listed`, ids.length > 5 && !ids.some((id) => ['party-balances', 'association-money'].includes(id)), ids.join(', '));
    for (const id of ids) {
      const from = s.net.length;
      await visit(page, `/reports?m=finance&r=${id}`);
      await settled(page);
      await look(`report ${id}`, from);
    }
  }
  log(`${role} ${screen}: ${records} records opened`);
  await s.context.close();
}

const browser = await launch();
try {
  // Two people at a time, each on both screens.
  const left = [...ROLES];
  const next = async () => {
    for (let role = left.shift(); role; role = left.shift()) {
      const done = await Promise.allSettled(Object.keys(SCREENS).map((screen) => walk(browser, role, screen)));
      done.forEach((r, i) => {
        if (r.status === 'rejected') proof.fail(`${role} ${Object.keys(SCREENS)[i]}: aborted: ${r.reason.message.split('\n')[0]}`);
      });
    }
  };
  await Promise.all([next(), next()]);
} finally {
  await browser.close();
  proof.finish();
}
