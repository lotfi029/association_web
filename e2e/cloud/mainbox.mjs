// A fund's main cash box, a starting balance's window, a supplier's money documents, and the two sponsorship figures (spec 131, the
// owner's follow-up): live web proof, through the real /login, on desktop and phone.
//   Needs the API's half (`POST /accounts/{id}/main`, `?supplierId=`, `dueTotal`, `realBalance`). Data: KPROOF-MB {tag} (UTF-8 from
//   node; nothing deleted). The mark on the loan fund's box is put back as it was at the end.
//   1  an account's window marks it the main box: its chip and the list say so, and the fund's other box loses the mark
//   2  a starting balance in the movements opens a window: amount, account, fund, date, who entered it
//   3  the collection window starts on the loan fund's main box, though another one was used last
//   4  «المستندات المالية» of a supplier: the API's documents, and a row opens its document over the page
//   5  a sponsorship's window: «في جيب البرنامج» is the fund's own balance and «المتبقي من المحصّل» the old figure; the report agrees;
//      «إجمالي المستحق» is money; a user who may not see the fund's money gets no «في جيب البرنامج»
//   Every session: no failed call, no Latin outside dir="ltr", nothing scrolls sideways, no serious axe finding.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=… AMS_KPROOF_CONFIRM=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/mainbox.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, login, plainText, Proof, settled, visit } from './login.mjs';
import { fundedAccount, loanWorld, newTag, payOut, registerLoan } from './r2lib.mjs';

const proof = new Proof('mainbox');
const TAG = newTag('MB');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const WIDTHS = [
  { name: 'desktop', mark: 'D', options: {} },
  { name: 'phone', mark: 'P', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const A = '/api/finance/accounts';
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
const figure = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const read = (path) => must('Admin', 'GET', path);
const kpi = async (page, key) => flat((await page.locator(`[data-kpi="${key}"]`).first().innerText()));

async function clean(s, label) {
  const failed = failedCalls(s.net);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
  await proof.axe(s, label);
  await proof.step(s, label);
}

/** The sponsorship whose fund's own balance differs most plainly from what is left of the collected money. */
async function sponsorship() {
  const id = lib.sql1(`select "Id" from spn."Sponsorships" where "Id" in (select "SponsorshipId" from spn."Payments") order by "CreatedAtUtc" desc limit 1`);
  return { id, money: await read(`/api/spn/sponsorships/${id}/money`) };
}

async function world(fin, admin, mark) {
  const tag = `${TAG}${mark}`;
  const nameAr = `KPROOF-MB صندوق ${tag}`;
  const fund = (await must('Admin', 'POST', '/api/finance/funds', { code: `${tag}`.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20), nameAr, notes: null }, [201])).id;
  const box = (letter) => fin.createAccount(admin, { nameAr: `KPROOF-MB خزينة ${letter} ${tag}`, fundId: fund, opening: 250, date: lib.dayOffset(-3) });
  const [first, second] = [await box('أ'), await box('ب')];
  const vendor = (await must('Admin', 'POST', '/api/suppliers', { nameAr: `KPROOF-MB مورد ${tag}`, nameEn: null, supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF' }, [200, 201])).id;
  const docs = [
    await fin.expense(admin, { accountId: first, amount: 12, payeeSupplierId: vendor, payeeText: null, notes: `KPROOF-MB شراء ${tag}` }),
    await fin.expense(admin, { accountId: first, amount: 13, payeeSupplierId: vendor, payeeText: null, notes: `KPROOF-MB شراء ثان ${tag}` }),
  ];
  await fin.submit(admin, docs[0]);
  const loans = await loanWorld(tag);
  const [main, other] = [await fundedAccount(tag, { label: 'خزينة رئيسية', amount: 20000 }), await fundedAccount(tag, { label: 'خزينة أخرى', amount: 20000 })];
  const loan = (await registerLoan('Admin', loans, { name: `KPROOF-مقترض ${tag}` })).loan;
  await payOut('Admin', loan, main);
  return { tag, nameAr, first, second, vendor, docs, main, other, loan };
}

async function walk(s, size, w, spn) {
  const { page } = s;

  // 1
  let label = `${size} main box`;
  proof.check(`${label}: a fund's first box takes no mark: the association has its main one`, !(await read(`${A}/${w.first}`)).isMain && !(await read(`${A}/${w.second}`)).isMain, '');
  await visit(page, `/finance/accounts?open=${w.second}`);
  await page.locator('[role="tab"]', { hasText: 'بيانات الحساب' }).first().click();
  await tid(page, 'account-set-main').waitFor({ timeout: 15000 });
  await settled(page);
  await tid(page, 'account-set-main').locator('button').click();
  await page.getByText('إلغاء كونها الرئيسية').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the mark moved`, !(await read(`${A}/${w.first}`)).isMain && (await read(`${A}/${w.second}`)).isMain, '');
  proof.check(`${label}: its window says so`, flat(await tid(page, 'drawer-window').first().innerText()).includes('الخزينة الرئيسية'), '');
  await page.screenshot({ path: join(OUT, `mainbox-window-${size}.png`) });
  await clean(s, label);
  await visit(page, '/finance/accounts');
  await page.locator('[data-testid="accounts-table"] input, .frd-tools__search input').first().fill(w.tag);
  await tid(page, 'account-main').first().waitFor({ timeout: 15000 });
  await settled(page);
  const marked = await page.locator('[data-testid="accounts-table"] tr, [data-testid="accounts-table"] [data-row-id]').evaluateAll((rows) => rows.filter((r) => r.querySelector('[data-testid="account-main"]')).map((r) => r.textContent));
  proof.check(`${label}: the list marks that box and not the other`, marked.some((t) => t.includes('خزينة ب')) && !marked.some((t) => t.includes('خزينة أ') && !t.includes('خزينة أخرى')), `${marked.length}`);
  await page.screenshot({ path: join(OUT, `mainbox-list-${size}.png`) });
  await clean(s, `${label}: the list`);

  // 2
  label = `${size} starting balance`;
  await visit(page, `/finance/accounts?open=${w.second}`);
  await tid(page, 'account-movements').locator('tbody tr button').first().click();
  await tid(page, 'opening-balance-detail').waitFor({ timeout: 15000 });
  await settled(page);
  const said = flat(await tid(page, 'opening-balance-detail').innerText());
  const me = (await must('Admin', 'GET', '/api/employees/me')).displayName;
  const parts = ['250.00', `KPROOF-MB خزينة ب ${w.tag}`, w.nameAr, lib.dayOffset(-3).split('-').reverse().join('/'), me].map(flat);
  proof.check(`${label}: amount, account, fund, date and who`, parts.every((p) => said.includes(p)), said);
  await page.screenshot({ path: join(OUT, `mainbox-opening-${size}.png`) });
  await clean(s, label);

  // 3
  label = `${size} collect`;
  await must('Admin', 'POST', `${A}/${w.main}/main`, { isMain: true });
  await page.evaluate((id) => Object.keys(localStorage).filter((k) => k.startsWith('ams.loans.collect.account.')).forEach((k) => localStorage.setItem(k, id)), w.other);
  await visit(page, `/finance/loans?tab=loans&open=${w.loan}`);
  await page.locator('[data-testid="loan-main"][data-main="collect"] button').click();
  await tid(page, 'collect-preview').waitFor({ timeout: 15000 });
  await settled(page);
  const chosen = () => page.locator('[data-testid="collect-dialog"] select').evaluateAll((all) => all.map((x) => x.value));
  proof.check(`${label}: starts on the main box`, (await chosen()).includes(w.main), (await chosen()).join());
  await page.locator('[data-testid="collect-dialog"] select').first().selectOption(w.other);
  await settled(page);
  await tid(page, 'dialog-save').last().locator('button').click();
  await tid(page, 'collect-dialog').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  await visit(page, `/finance/loans?tab=loans&open=${w.loan}`);
  await page.locator('[data-testid="loan-main"][data-main="collect"] button').click();
  await tid(page, 'collect-preview').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: and again on it, though the other was used last`, (await chosen()).includes(w.main), (await chosen()).join());
  await page.screenshot({ path: join(OUT, `mainbox-collect-${size}.png`) });
  await clean(s, label);

  // 4
  label = `${size} supplier's documents`;
  await visit(page, `/suppliers?open=${w.vendor}`);
  await page.locator('[role="tab"]', { hasText: 'المستندات المالية' }).first().click();
  await page.locator('[data-testid="supplier-money"] tbody tr').first().waitFor({ timeout: 15000 });
  await settled(page);
  const ids = await page.locator('[data-testid="supplier-money"] tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-row-id')));
  proof.check(`${label}: the two of this supplier`, [...ids].sort().join() === [...w.docs].sort().join(), `${ids.length}`);
  await page.screenshot({ path: join(OUT, `mainbox-supplier-${size}.png`) });
  await clean(s, label);
  const number = (await read(`/api/finance/transactions/${w.docs[1]}`)).number;
  await page.locator(`[data-testid="supplier-money"] [data-row-id="${w.docs[1]}"] button`).click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: a row opens its document`, flat(await tid(page, 'drawer-window').last().innerText()).includes(number) && page.url().includes('/suppliers'), number);
  await clean(s, `${label}: the document`);

  // 5
  label = `${size} sponsorship`;
  await visit(page, `/sponsorships?tab=sponsorships&open=${spn.id}`);
  await tid(page, 'spn-money-as-of').waitFor({ timeout: 15000 });
  await settled(page);
  const asOf = flat(await tid(page, 'spn-money-as-of').innerText());
  proof.check(`${label}: «في جيب البرنامج» is the fund's own`, spn.money.fund.realBalance !== null && asOf.includes('في جيب البرنامج') && asOf.includes(figure(spn.money.fund.realBalance)), `${asOf} / ${JSON.stringify(spn.money.fund)}`);
  const left = await kpi(page, 'balance');
  proof.check(`${label}: the old figure under its own name`, left.includes('المتبقي من المحصّل') && left.includes(figure(spn.money.fund.balance)), left);
  await page.screenshot({ path: join(OUT, `mainbox-spn-${size}.png`) });
  await clean(s, label);
  const answer = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/spn/due' && r.ok());
  await visit(page, '/sponsorships?tab=due');
  await page.locator('[data-kpi="total"]').first().waitFor({ timeout: 15000 });
  await settled(page);
  const due = await (await answer).json();
  const total = await kpi(page, 'total');
  proof.check(`${label}: «إجمالي المستحق» is money`, total.includes('إجمالي المستحق') && total.includes(figure(due.dueTotal)) && (due.dueTotal !== due.total || !due.total), `${total} / ${due.dueTotal}${due.total ? `, ${due.total} rows` : ' (no row is due: only the empty total was looked at)'}`);
  await clean(s, `${label}: due`);
}

/** A user who sees the sponsorship and not the fund's money. */
async function reader(s, size, spn) {
  const { page } = s;
  const label = `${size} sponsorship, no money permission`;
  await visit(page, `/sponsorships?tab=sponsorships&open=${spn.id}`);
  await tid(page, 'spn-money-as-of').waitFor({ timeout: 15000 });
  await settled(page);
  const text = flat(await tid(page, 'drawer-window').first().innerText());
  proof.check(`${label}: no «في جيب البرنامج», and the rest is there`, !text.includes('في جيب البرنامج') && text.includes('المتبقي من المحصّل'), '');
  await clean(s, label);
}

const fin = await finlib();
const admin = await tokenFor('Admin');
const LOAN_MAIN = `select coalesce(max("Id"::text), '') from fin."FinancialAccounts" where "IsMain" and "FundId" = (select "FundId" from fin."FinancialAccounts" where "Id" = '%')`;
const worlds = {};
let before = null;
for (const { name, mark } of WIDTHS) {
  worlds[name] = await world(fin, admin, mark);
  before ??= lib.sql1(LOAN_MAIN.replace('%', worlds[name].main));
}
const spn = await sponsorship();
const browser = await launch();
try {
  for (const { name, options } of WIDTHS) {
    for (const [role, steps] of [['Admin', (s) => walk(s, name, worlds[name], spn)], ['PtyReader', (s) => reader(s, name, spn)]]) {
      const s = await login(browser, role, options);
      try {
        await steps(s);
      } catch (e) {
        await s.page.screenshot({ path: join(OUT, `mainbox-crash-${name}-${role}.png`) }).catch(() => null);
        proof.fail(`${name} ${role} threw: ${e.stack ?? e}`);
      } finally {
        await s.context.close();
      }
    }
  }
} finally {
  const now = worlds.phone.main;
  await must('Admin', 'POST', `${A}/${before || now}/main`, { isMain: !!before }).catch((e) => proof.fail(`the loan fund's mark was not put back: ${e}`));
  await browser.close();
  proof.finish();
}
