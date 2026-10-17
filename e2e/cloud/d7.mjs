// D7 live proof (design v2: Finance — docs/DESIGN-V2-PLAN.md §2 D7, R3), through the real /login; KPROOF data through the
// API (Node fetch, UTF-8).
//   1. FinOverview — «الحسابات»: the cash / bank stat cards = the dashboard read, the fund cards, «تحتاج انتباهك» (each
//      row only linking to a tab the role may open), «تسجيل حركة» only with Finance.Transactions.Create.
//   2. «تسجيل حركة › مصروف» opens the register's «مصروف جديد» drawer (`new` / `kind` dropped from the URL).
//   3. FinSponsorship — a row of «الكفالات» opens /finance/sponsorships/:id (header «كفالة» + number, the sponsorship
//      drawer inline, its schedule); `?open=` keeps the drawer; the KitchenAccountant (kitchen fund only) opening a
//      General-fund sponsorship reads «غير موجود أو خارج صناديقك» (R3).
//   4. Sweep 390/768/1440 + axe; 1440 screenshots; zero 403 (the out-of-fund 404 is the API's), no GUID, Arabic only.
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const proof = new Proof('d7');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;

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
  const spn = (await lib.api('POST', '/api/finance/sponsorships', acc, {
    sponsorSupplierId: f.ids.donor, beneficiaryId: f.ids.beneficiary, fundId: null, categoryId: null, amount: 300, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: lib.today(), endDate: lib.dayOffset(150), purpose: `KPROOF-D7 كفالة ${f.tag}`, notes: null,
  }, [201])).id;
  await lib.api('POST', `/api/finance/sponsorships/${spn}/activate`, acc, undefined, [204]);
  const spnDetail = await lib.api('GET', `/api/finance/sponsorships/${spn}`, acc);
  numbers.sponsorship = spnDetail.number;
  log(`data ${f.tag}: sponsorship ${numbers.sponsorship} (fund ${spnDetail.fundNameAr ?? spnDetail.fundId})`);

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
    const want = [['approvals', d.pendingApprovals], ['overdue', d.overdueInstallments], ['drafts', d.draftsAwaitingAccount], ['review', d.needsReview]].filter(([, n]) => n > 0).map(([id]) => id);
    proof.check(`${role} «تحتاج انتباهك» = the non-zero counts`, JSON.stringify(att) === JSON.stringify(want), att.join(','));
    const apprLink = await s.page.locator('[data-attention-id="approvals"] a').count();
    if (want.includes('approvals')) proof.check(`${role}: the approvals row links only with Finance.Transactions.Approve`, (apprLink > 0) === has('Finance.Transactions.Approve'));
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
      const dh = await s.page.locator('.ams-scrim .ams-drawer h2').first().innerText({ timeout: 10000 }).catch(() => '');
      proof.check('Accountant «تسجيل حركة › مصروف» → the «مصروف جديد» drawer (`new`, `kind` dropped)', dh.trim() === 'مصروف جديد', dh);
      await proof.step(s, 'new expense from the overview');
      await s.page.keyboard.press('Escape');
    }

    // ─── 3. the sponsorship page ───────────────────────────────────────────────────────────────────────────────────
    if (role === 'Accountant') {
      await visit(s.page, '/finance/sponsorships?tab=sponsorships');
      const row = s.page.locator('tr.ams-table-row', { hasText: numbers.sponsorship }).first();
      await row.waitFor({ timeout: 15000 });
      await row.click();
      await s.page.waitForURL(new RegExp(`/finance/sponsorships/${spn}$`));
      await s.page.locator('[data-testid="detail-page"]', { hasText: numbers.sponsorship }).waitFor({ timeout: 10000 });
      const pageBox = s.page.locator('.ams-drawer--page');
      await pageBox.waitFor();
      const ptext = await pageBox.innerText();
      proof.check(`Accountant: a row opens the sponsorship page (${numbers.sponsorship}), the drawer inline with its schedule`,
        (await s.page.locator('.ams-scrim').count()) === 0 && /القسط|الأقساط|جدول/.test(ptext), ptext.replace(/\s+/g, ' ').slice(0, 120));
      await proof.step(s, `sponsorship page ${numbers.sponsorship}`);
      await latin(s, 'the sponsorship page');
      await shoot(s, 'd7-sponsorship-page');
      await visit(s.page, `/finance/sponsorships?open=${spn}`);
      proof.check('`/finance/sponsorships?open=` still opens the drawer', await s.page.locator('.ams-scrim .ams-drawer').waitFor({ timeout: 10000 }).then(() => true, () => false));
      await proof.step(s, 'sponsorship ?open=');
    }

    if (role === 'KitchenAccountant' && has('Finance.Sponsorships.View')) {
      const inScope = (await lib.request('GET', `/api/finance/sponsorships/${spn}`, { token })).status;
      await visit(s.page, `/finance/sponsorships/${spn}`);
      if (inScope === 404) {
        const msg = await s.page.locator('.missing').innerText({ timeout: 10000 }).catch(() => '');
        proof.check('KitchenAccountant: a sponsorship outside its funds reads «غير موجود أو خارج صناديقك» (R3)', msg.includes('غير موجود أو خارج صناديقك'), msg);
        await proof.step(s, 'out-of-fund sponsorship page (the API 404)');
      } else {
        proof.check('KitchenAccountant: the sponsorship is in its funds — the page renders', await s.page.locator('.ams-drawer--page').waitFor({ timeout: 10000 }).then(() => true, () => false), `${inScope}`);
      }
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
