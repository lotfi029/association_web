// A fund that is short takes the rest from «صندوق الخير العام» (association_docs#157), and «تحويل بين الصناديق» (#217): live web proof,
// through the real /login, on desktop and phone at once.
//   Needs the API's half (accounts that serve every fund, `consent`, POST /api/finance/fund-transfers).
//   Data: KPROOF- through the API (UTF-8 from node; nothing deleted), for each width its own two funds and one box that holds 100 of
//   each and 5,000 of the general fund.
//   1  the form: the fund starts empty and an account does not fill it; a payment of 400 from a fund of 100 → the offer with its
//      figures, nothing posted; «أخذ الباقي وترحيل» posts both; the document names the transfer, and a press opens it over the page
//   2  «ليس الآن»: the window closes, the draft stays and is in «قائمة عملك»; no money moved
//   3  «عكس» of the first payment gives the general fund its part back
//   4  a fund that may go below zero: a second press, then the document says who confirmed; the fund shows «تحت الصفر»
//   5  «تحويل بين الصناديق» from «الصناديق» and from a fund's window, where the fund is filled in: the money changes fund, the box keeps
//      what it has; its page opens from the register's own list
//   6  who uses one fund alone: no offer, no figure of the general fund, and who can finish it is named; the draft stays
//   Every session: no failed call but the question itself, Arabic only, nothing scrolls sideways, no serious axe finding.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=… AMS_KPROOF_CONFIRM=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/fundshort.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, settled, visit } from './login.mjs';
import { newTag } from './r2lib.mjs';

const proof = new Proof('fundshort');
const TAG = newTag('FS');
const WIDTHS = [
  { name: 'desktop', mark: 'D', options: {} },
  { name: 'phone', mark: 'P', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const T = '/api/finance/transactions';
const F = '/api/finance/funds';

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
const read = (path) => must('Admin', 'GET', path);
const balance = (fund) => Number(lib.sql1(`select coalesce(sum("Amount"), 0) from fin."MoneyLedger" where "FundId" = '${fund}'`));
/** The general fund's part of this box: the fund itself is every run's. */
const generalIn = (w) => Number(lib.sql1(`select coalesce(sum("Amount"), 0) from fin."MoneyLedger" where "FundId" = '${fin.FUND.general()}' and "AccountId" = '${w.box.id}'`));
const shot = (page, name) => page.screenshot({ path: join(OUT, `fundshort-${name}.png`) });

async function clean(s, label, questions = 0) {
  const failed = failedCalls(s.net.splice(0));
  const asked = failed.filter((c) => /\/submit\b/.test(c) && /409/.test(c));
  proof.check(`${label}: no failed call but the question`, failed.length === asked.length && asked.length === questions, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
  await proof.axe(s, label);
}

const form = (page) => tid(page, 'transaction-form');
const group = (page, label) => form(page).locator('ams-field', { has: page.locator('label', { hasText: new RegExp(`^\\s*${label}\\s*$`) }) }).first();
const type = (page, label, value) => group(page, label).locator('input, textarea').first().fill(String(value));
const choose = (page, label, value) => group(page, label).locator('select').selectOption(value);
async function account(page, name) {
  const picker = form(page).locator('app-account-picker').first();
  await picker.locator('input').first().fill(name);
  const option = picker.locator('[role="option"]', { hasText: name }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
}
const press = async (page, id) => {
  await tid(page, id).last().locator('button').click();
  await settled(page);
};
const found = async (notes) => (await read(`${T}?search=${encodeURIComponent(notes)}&page=1&size=50`)).items;

async function payment(page, w, fund, amount, notes) {
  await visit(page, '/finance/transactions?tab=register&new=1&kind=Expense');
  await form(page).waitFor({ timeout: 15000 });
  await settled(page);
  await type(page, 'المبلغ', amount);
  await account(page, w.box.name);
  const empty = (await group(page, 'الصندوق').locator('select').inputValue()) === '';
  await choose(page, 'الصندوق', fund);
  await choose(page, 'البند', fin.categoryId('GENERAL-EXP'));
  await type(page, 'البيان', notes);
  return empty;
}
const offer = (page) => tid(page, 'fund-offer').waitFor({ timeout: 15000 });

async function world(admin, mark) {
  const tag = `${TAG}${mark}`;
  const make = async (letter) => {
    const nameAr = `KPROOF صندوق ${letter} ${tag}`;
    return { nameAr, id: (await must('Admin', 'POST', F, { code: `${tag}${letter === 'أ' ? 'A' : 'B'}`.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(-20), nameAr, notes: null }, [201])).id };
  };
  const [a, b] = [await make('أ'), await make('ب')];
  const box = { name: `KPROOF خزينة ${tag}` };
  box.id = await fin.createAccount(admin, { nameAr: box.name, fundId: a.id });
  for (const [fundId, amount] of [[a.id, 100], [b.id, 100], [fin.FUND.general(), 5000]]) await fin.submit(admin, await fin.income(admin, { accountId: box.id, fundId, amount, notes: `KPROOF ${tag}` }));
  return { tag, a, b, box };
}

async function walk(s, size, w) {
  const { page } = s;

  // 1
  let label = `${size} offer taken`;
  let notes = `KPROOF ${w.tag} مأخوذ`;
  proof.check(`${label}: the fund starts empty and stays so when an account is picked`, await payment(page, w, w.a.id, 400, notes), '');
  await press(page, 'quick-second');
  await offer(page);
  const figures = flat(await tid(page, 'fund-offer').innerText());
  proof.check(`${label}: the figures`, ['100.00', '400.00', '300.00', 'صندوق الخير العام'].every((x) => figures.includes(x)), figures);
  proof.check(`${label}: nothing moved before the answer`, balance(w.a.id) === 100 && generalIn(w) === 5000 && (await found(notes))[0].status === 'Draft', '');
  await shot(page, `offer-${size}`);
  await clean(s, `${label}: the question`, 1);
  await press(page, 'fund-offer-take');
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  const paid = (await found(notes)).find((d) => d.type === 'Expense');
  proof.check(`${label}: posted, the fund at zero and 300 less in the general fund`, paid.status === 'Approved' && balance(w.a.id) === 0 && generalIn(w) === 4700, `${paid.status} ${balance(w.a.id)} ${generalIn(w)}`);
  const rest = flat(await tid(page, 'tx-rest-from').innerText());
  proof.check(`${label}: the document says where the rest came from`, rest.includes('300.00') && rest.includes('صندوق الخير العام'), rest);
  await shot(page, `document-${size}`);
  await clean(s, `${label}: the document`);
  await tid(page, 'tx-rest-from').locator('button').click();
  await tid(page, 'tx-part-of').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the transfer names the payment`, flat(await tid(page, 'tx-part-of').innerText()).includes(paid.number), paid.number);
  await shot(page, `transfer-${size}`);
  await clean(s, `${label}: the transfer`);

  // 2
  label = `${size} not now`;
  notes = `KPROOF ${w.tag} لاحقا`;
  await payment(page, w, w.b.id, 250, notes);
  await press(page, 'quick-second');
  await offer(page);
  await press(page, 'fund-offer-decline');
  await form(page).waitFor({ state: 'detached', timeout: 15000 });
  const waiting = (await found(notes))[0];
  proof.check(`${label}: the draft stays and no money moved`, waiting.status === 'Draft' && balance(w.b.id) === 100 && generalIn(w) === 4700, waiting.status);
  await visit(page, '/home');
  await settled(page);
  proof.check(`${label}: it is in «قائمة عملك»`, await page.getByText(waiting.number).first().waitFor({ timeout: 10000 }).then(() => true, () => false), waiting.number);
  await clean(s, label, 1);

  // 3
  label = `${size} reversal`;
  await visit(page, `/finance/transactions?tab=register&open=${paid.id}`);
  await tid(page, 'tx-reverse').waitFor({ timeout: 15000 });
  await press(page, 'tx-reverse');
  await tid(page, 'reason-window').locator('textarea').fill('KPROOF');
  await tid(page, 'reason-window').locator('.ams-side-window__foot button').first().click();
  await page.locator('[data-testid="reversed-by-link"]').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: each fund has its own back`, balance(w.a.id) === 100 && generalIn(w) === 5000, `${balance(w.a.id)} ${generalIn(w)}`);
  await clean(s, label);

  // 4
  label = `${size} below zero`;
  notes = `KPROOF ${w.tag} سالب`;
  await must('Admin', 'PUT', `${F}/${w.b.id}/allow-negative`, { allowNegative: true });
  await payment(page, w, w.b.id, 150, notes);
  await press(page, 'quick-second');
  await offer(page);
  await press(page, 'fund-offer-ask-below');
  proof.check(`${label}: a second press says what it does`, flat(await tid(page, 'fund-offer').innerText()).includes('-50.00') && balance(w.b.id) === 100, '');
  await shot(page, `below-${size}`);
  await press(page, 'fund-offer-below');
  await tid(page, 'tx-below-zero').waitFor({ timeout: 15000 });
  const me = (await read('/api/employees/me')).displayName;
  proof.check(`${label}: the document says who confirmed`, flat(await tid(page, 'tx-below-zero').innerText()).includes(flat(me)) && balance(w.b.id) === -50 && generalIn(w) === 5000, `${balance(w.b.id)}`);
  await clean(s, label, 1);

  // 5
  label = `${size} between funds`;
  const [general, inBox] = [generalIn(w), Number((await read(`/api/finance/accounts/${w.box.id}`)).balance)];
  await visit(page, '/finance/funds');
  await press(page, 'funds-transfer');
  await form(page).waitFor({ timeout: 15000 });
  await choose(page, 'من صندوق', fin.FUND.general());
  await choose(page, 'إلى صندوق', w.b.id);
  await type(page, 'المبلغ', 80);
  await account(page, w.box.name);
  await shot(page, `between-${size}`);
  await clean(s, `${label}: the form`);
  await press(page, 'quick-second');
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  const now = await read(`/api/finance/accounts/${w.box.id}`);
  proof.check(`${label}: the money changed fund, the box has what it had`, generalIn(w) === general - 80 && balance(w.b.id) === 30 && Number(now.balance) === inBox, `${generalIn(w)} ${balance(w.b.id)} ${now.balance}`);
  await clean(s, `${label}: the document`);
  await visit(page, `/finance/funds?open=${w.a.id}`);
  await tid(page, 'fund-transfer').waitFor({ timeout: 15000 });
  await press(page, 'fund-transfer');
  await form(page).waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: from a fund's window it is filled in`, (await group(page, 'من صندوق').locator('select').inputValue()) === w.a.id, '');
  await clean(s, `${label}: from a fund`);
  await visit(page, '/finance/transactions?tab=register&type=FundTransfer');
  await page.locator('[data-row-id]').first().waitFor({ timeout: 15000 });
  await settled(page);
  const rows = (await page.locator('[data-row-id]').allInnerTexts()).map(flat);
  proof.check(`${label}: the register's own list has only them`, rows.length > 0 && rows.every((r) => r.includes('تحويل بين الصناديق')), `${rows.length}`);
  await clean(s, `${label}: the list`);
  await visit(page, `/finance/accounts?open=${w.box.id}`);
  await page.locator('[role="tab"]', { hasText: 'بيانات الحساب' }).first().click();
  await tid(page, 'account-funds').waitFor({ timeout: 15000 });
  const parts = flat(await tid(page, 'account-funds').innerText());
  proof.check(`${label}: the account says whose money it holds`, [w.a.nameAr, w.b.nameAr, 'صندوق الخير العام', '30.00'].every((x) => parts.includes(flat(x))), parts);
  await shot(page, `account-${size}`);
  await clean(s, `${label}: the account`);
}

/** Fund «أ» alone. */
async function one(s, size, w) {
  const { page } = s;
  const label = `${size} one fund`;
  const notes = `KPROOF ${w.tag} محدود`;
  await payment(page, w, w.a.id, 130, notes);
  const names = (await group(page, 'الصندوق').locator('option').allInnerTexts()).map(flat);
  proof.check(`${label}: no other fund is offered in the form`, !names.some((n) => n.includes('صندوق الخير العام') || n.includes(flat(w.b.nameAr))), names.join(', '));
  await press(page, 'quick-second');
  await offer(page);
  const said = flat(await tid(page, 'fund-offer').innerText());
  proof.check(`${label}: no offer, and who can finish it is named`, (await tid(page, 'fund-offer-take').count()) === 0 && (await tid(page, 'fund-offer-why').count()) === 1 && !/[45],\d00\.00/.test(said), said);
  await shot(page, `one-${size}`);
  await press(page, 'fund-offer-decline');
  proof.check(`${label}: the draft stays`, (await found(notes))[0].status === 'Draft', '');
  await clean(s, label, 1);
}

async function oneFundUser(funds) {
  const admin = await tokenFor('Admin');
  const who = { email: 'kproof.fundone@local', nationalId: '29001011239157' };
  let emp = await client.findEmployee(admin, who);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    await must('Admin', 'POST', '/api/employees', { firstNameAr: 'KPROOF-FS', lastNameAr: 'صندوق واحد', nationalId: who.nationalId, departmentId: department.id, hireDate: '2026-01-01', notes: 'KPROOF fundshort; no role', email: who.email }, [201]);
    emp = await client.findEmployee(admin, who);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? 'kproof.fundone', { grant: !emp.hasSystemAccess });
  for (const p of ['Transactions.View', 'Transactions.Create', 'Transactions.Submit', 'Funds.View', 'Accounts.View']) await fin.grantPermission(admin, emp, `Finance.${p}`);
  for (const fund of funds) await fin.setFundAccess(admin, fund, emp.id);
}

const fin = await finlib();
const admin = await tokenFor('Admin');
const worlds = {};
for (const { name, mark } of WIDTHS) worlds[name] = await world(admin, mark);
await oneFundUser(WIDTHS.map(({ name }) => worlds[name].a.id));
const browser = await launch();
try {
  await Promise.all(
    WIDTHS.map(async ({ name, options }) => {
      for (const [role, steps] of [['Admin', walk], ['FundOne', one]]) {
        const s = await login(browser, role, options);
        s.net.splice(0);
        try {
          await steps(s, name, worlds[name]);
        } catch (e) {
          proof.fail(`${name} ${role}: ${String(e.message ?? e).split('\n').slice(0, 3).join(' ')}`);
          await shot(s.page, `stopped-${name}-${role}`);
        } finally {
          await s.context.close();
        }
      }
    }),
  );
} finally {
  await browser.close();
  proof.finish();
  log(`tag ${TAG}`);
}
