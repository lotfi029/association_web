// RETIRED (FRD, 2026-12-20): this proof drove the old Finance overview (stat cards, «تحتاج انتباهك», «تسجيل حركة»),
// which the FRD home «ابدأ بالمهمة» replaced. frd.mjs (part home) proves the new page: task tiles, the action queue,
// the KPI row against /api/finance/dashboard and the per-role gating. Kept as history; it exits without running.
console.log('d7.mjs is retired (FRD) - the Finance overview it drove was replaced by the FRD home; run frd.mjs.');
process.exit(0);
// D7 live proof (design v2: Finance — docs/DESIGN-V2-PLAN.md §2 D7, R3), through the real /login; KPROOF data through the
// API (Node fetch, UTF-8).
//   1. FinOverview — «الحسابات»: the cash / bank stat cards = the dashboard read, the fund cards, «تحتاج انتباهك» (each
//      row only linking to a tab the role may open), «تسجيل حركة» only with Finance.Transactions.Create.
//   2. «تسجيل حركة › مصروف» opens the register's «مصروف جديد» drawer (`new` / `kind` dropped from the URL).
//   3. (removed 2026-12-19) The old Finance sponsorship page (/finance/sponsorships/:id) and its API are gone since the
//      sponsorship engine rebuild (SPN). The old URLs redirect to /sponsorships (legacy-routes.spec.ts, the ng test gate);
//      the SPN screens are proved by spn-sweep.mjs and pty.mjs. Porting part 3 to /api/spn would only repeat them.
//   4. Sweep 390/768/1440 + axe; 1440 screenshots (e2e/cloud/out/, gitignored); zero 403, no GUID, Arabic only.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const proof = new Proof('d7');
const browser = await launch();
const numbers = {};
// fileURLToPath + join: URL.pathname gives /D:/… on Windows (ENOENT).
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(OUT, { recursive: true });
const out = (name) => join(OUT, name);

async function latin(session, what) {
  const words = await latinWords(session.page, 'main', { allow: ['KPROOF', 'D7', 'SPN', 'EXP'] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}
async function shoot(session, name, opts = {}) {
  await session.page.waitForTimeout(600);
  await session.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
  await proof.axe(session, name);
  await proof.sweep(session, name, opts);
}

try {
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const acc = ff.tokens.accountant;
  log(`data ${f.tag}: finance fixture (scoped)`);

  // ─── 1. FinOverview per finance role ─────────────────────────────────────────────────────────────────────────────
  for (const role of ['FinanceManager', 'Accountant', 'KitchenAccountant']) {
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    const has = (p) => claims.permissions.includes(p);
    const token = role === 'FinanceManager' ? ff.tokens.financemanager : role === 'Accountant' ? acc : ff.tokens.kitchenaccountant;
    await visit(s.page, '/finance');
    await s.page.locator('ams-stat-card').first().waitFor({ timeout: 10000 });
    const d = await lib.api('GET', '/api/finance/dashboard', token);
    const stats = (await s.page.locator('ams-stat-card').allInnerTexts()).map((x) => x.replace(/[\s,]+/g, ''));
    const plain = (n) => Number(n).toFixed(2).replace(/,/g, '');
    proof.check(`${role} «الحسابات»: cash / bank cards = the dashboard read`, stats.length === 2 && stats[0].includes(plain(d.cashTotal)) && stats[1].includes(plain(d.bankTotal)), stats.join(' | '));
    const main = await s.page.locator('main').innerText();
    proof.check(`${role}: every fund in its scope has its card`, d.funds.every((x) => main.includes(x.fundNameAr)), d.funds.map((x) => x.fundNameAr).join(' / '));
    const att = await s.page.$$eval('[data-testid="fin-attention"] [data-attention-id]', (els) => els.map((e) => e.getAttribute('data-attention-id')));
    // The dashboard builds approvals / drafts / review (no overdue row); each links to the register iff its tab opens.
    const want = [['approvals', d.pendingApprovals], ['drafts', d.draftsAwaitingAccount], ['review', d.needsReview]].filter(([, n]) => n > 0).map(([id]) => id);
    proof.check(`${role} «تحتاج انتباهك» = the non-zero counts`, JSON.stringify(att) === JSON.stringify(want), att.join(','));
    for (const id of want) {
      const link = await s.page.locator(`[data-attention-id="${id}"] a`).count();
      proof.check(`${role}: the «${id}» row links iff the register opens (Finance.Transactions.View)`, (link > 0) === has('Finance.Transactions.View'));
    }
    const menu = await s.page.locator('.pagehead ams-menu-button').count();
    proof.check(`${role}: «تسجيل حركة» iff Finance.Transactions.Create`, (menu > 0) === has('Finance.Transactions.Create'));
    await proof.step(s, 'finance overview');
    await latin(s, '«الحسابات»');
    if (role === 'FinanceManager') await shoot(s, 'd7-finance-overview');

    // ─── 2. «تسجيل حركة › مصروف» ───────────────────────────────────────────────────────────────────────────────────
    if (role === 'Accountant' && menu) {
      await s.page.locator('.pagehead ams-menu-button button').click();
      await s.page.locator('.pagehead ams-menu-button [data-action-id="expense"]').click();
      await s.page.waitForURL((u) => u.pathname === '/finance/transactions' && !u.searchParams.has('new') && !u.searchParams.has('kind'), { timeout: 15000 });
      // The create is a floating window now (ams-quick-create, testId transaction-create), no longer a side drawer.
      const dh = await s.page.locator('[data-testid="transaction-create"] [id^="ams-dialog-title-"]').first().innerText({ timeout: 10000 }).catch(() => '');
      proof.check('Accountant «تسجيل حركة › مصروف» → the «مصروف جديد» window (`new`, `kind` dropped)', dh.trim() === 'مصروف جديد', dh);
      await proof.step(s, 'new expense from the overview');
      await s.page.keyboard.press('Escape');
    }

    await s.context.close();
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
