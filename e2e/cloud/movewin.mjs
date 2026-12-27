// Stopping a fund with documents on it, and «تغيير الصندوق» for one document and for many (spec 131, stories 9 and 17, and the
// owner's follow-up): live web proof, through the real /login, on desktop and phone.
//   Needs the API's half (`POST /transactions/change-fund`, `confirmWaiting`). Data: KPROOF-MV {tag} (UTF-8 from node; nothing
//   deleted); for each width its own two funds.
//   1  one document: its window's «تغيير الصندوق» moves it; the window then asks for an account of the new fund, and it posts there
//   2  many: rows chosen in «الحركات»; the ones that can move do, and each other is listed with its reason
//   3  the fund's stop says how many wait; «إلغاء» stops nothing; «انقلها إلى صندوق آخر» moves them, and it then stops with no question
//   4  with one still waiting, «أوقف الصندوق» stops it: the draft stays, can't post, and posts once the fund runs again
//   Every session: no failed call but the one refusal asked for, no Latin outside dir="ltr", nothing scrolls sideways, no serious axe finding.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=… AMS_KPROOF_CONFIRM=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/movewin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must, tokenFor } from './api.mjs';
import { finlib } from './chain.mjs';
import { failedCalls, latinWords, launch, login, plainText, Proof, settled, visit } from './login.mjs';
import { newTag, today } from './r2lib.mjs';

const proof = new Proof('movewin');
const TAG = newTag('MV');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const WIDTHS = [
  { name: 'desktop', mark: 'D', options: {} },
  { name: 'phone', mark: 'P', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const T = '/api/finance/transactions';
const F = '/api/finance/funds';
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const read = (id) => must('Admin', 'GET', `${T}/${id}`);
const fund = (id) => must('Admin', 'GET', `${F}/${id}`);

async function clean(s, label, refused = []) {
  const failed = failedCalls(s.net).filter((c) => !refused.includes(c));
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
  await proof.axe(s, label);
  await proof.step(s, label);
}

async function world(fin, admin, mark) {
  const make = async (letter) => {
    const nameAr = `KPROOF-MV صندوق ${letter} ${TAG}${mark}`;
    const id = (await must('Admin', 'POST', F, { code: `${TAG}${mark}${letter === 'أ' ? 1 : 2}`, nameAr, notes: null }, [201])).id;
    const cash = await fin.createAccount(admin, { nameAr: `KPROOF-MV خزينة ${letter} ${TAG}${mark}`, fundId: id });
    return { id, cash, nameAr, cashName: `KPROOF-MV خزينة ${letter} ${TAG}${mark}` };
  };
  const a = await make('أ');
  const b = await make('ب');
  const take = (amount) => fin.income(admin, { accountId: a.cash, amount, notes: `KPROOF-MV قبض ${TAG}${mark}` });
  return { a, b, take };
}

/** The window «تغيير الصندوق»: the fund by its name, then «نقل». */
async function moveTo(s, target, label) {
  const { page } = s;
  const window = tid(page, 'change-fund');
  await window.waitFor({ timeout: 15000 });
  const select = window.locator('select');
  const options = (await select.locator('option').allInnerTexts()).map(flat);
  proof.check(`${label}: the fund they leave is not offered`, options.some((o) => o === flat(target.nameAr)) && !options.some((o) => o === flat(target.leaving)), `${options.length} offered`);
  await clean(s, `${label}: the window`);
  await select.selectOption(target.id);
  await window.getByRole('button', { name: 'نقل', exact: true }).click();
}

async function walk(s, size, w, fin, admin) {
  const { page } = s;
  const { a, b } = w;
  const toB = { ...b, leaving: a.nameAr };

  // 1
  let label = `${size} one document`;
  const one = await w.take(30);
  await visit(page, `/finance/transactions?tab=register&open=${one}`);
  await tid(page, 'tx-change-fund').waitFor({ timeout: 15000 });
  await settled(page);
  await tid(page, 'tx-change-fund').locator('button').click();
  await moveTo(s, toB, label);
  await tid(page, 'change-fund').waitFor({ state: 'detached', timeout: 15000 });
  await tid(page, 'submit-blocked').waitFor({ timeout: 15000 });
  await settled(page);
  let doc = await read(one);
  proof.check(`${label}: on the new fund, waiting for an account`, doc.fundId === b.id && doc.accountId === null && doc.amount === 30 && !!doc.categoryId && flat(await tid(page, 'submit-blocked').innerText()) === 'ينقصه قبل الترحيل: الحساب', flat(await tid(page, 'submit-blocked').innerText()));
  await page.screenshot({ path: join(OUT, `movewin-one-${size}.png`) });
  await clean(s, label);
  const account = page.locator('app-transaction-form app-account-picker');
  await account.locator('.ams-entity-picker__input').fill(b.cashName);
  await account.locator('[role="option"]', { hasText: b.cashName }).first().click();
  await settled(page);
  await tid(page, 'tx-post').locator('button').click();
  await proof.until(`${label}: it posts on the new fund`, async () => (await read(one)).status === 'Approved' && (await fund(b.id)).balance === 30 && (await fund(a.id)).balance === 0);
  await settled(page);
  await clean(s, `${label} posted`);

  // 2
  label = `${size} many`;
  const some = [await w.take(1), await w.take(2)];
  const across = (await must('Admin', 'POST', '/api/finance/transfers', { date: today(), amount: 3, fromAccountId: b.cash, toAccountId: a.cash, paymentMethod: null, reference: null, notes: `KPROOF-MV قبض ${TAG}` }, [201])).id;
  await visit(page, `/finance/transactions?tab=register&search=${encodeURIComponent(`KPROOF-MV قبض ${TAG}`)}&needsAction=true`);
  for (const id of [...some, across]) {
    await page.locator(`[data-row-id="${id}"] [role="checkbox"]`).waitFor({ timeout: 15000 });
    await page.locator(`[data-row-id="${id}"] [role="checkbox"]`).click();
  }
  await settled(page);
  proof.check(`${label}: choosing a row does not open it`, (await tid(page, 'tx-path').count()) === 0, '');
  await page.screenshot({ path: join(OUT, `movewin-chosen-${size}.png`) });
  await clean(s, `${label}: chosen`);
  await tid(page, 'tx-bulk-fund').locator('button').click();
  const window = tid(page, 'change-fund');
  await window.waitFor({ timeout: 15000 });
  await window.locator('select').selectOption(b.id);
  await window.getByRole('button', { name: 'نقل', exact: true }).click();
  await tid(page, 'change-fund-skipped').waitFor({ timeout: 15000 });
  await settled(page);
  const said = `${flat(await tid(page, 'change-fund-result').innerText())} ${flat(await tid(page, 'change-fund-skipped').innerText())}`;
  const left = await read(across);
  proof.check(`${label}: two moved; the transfer is listed with its reason`, said.includes('نُقل 2 من 3') && said.includes(left.number) && said.includes('صندوقا التحويل'), said);
  proof.check(`${label}: as the API has it`, (await Promise.all(some.map(read))).every((d) => d.fundId === b.id && d.accountId === null) && left.fundId === b.id && left.toFundId === a.id && left.status === 'Draft', '');
  await page.screenshot({ path: join(OUT, `movewin-many-${size}.png`) });
  await clean(s, label);
  await window.getByRole('button', { name: 'تم', exact: true }).click();
  await proof.until(`${label}: and nothing is chosen any more`, async () => (await window.count()) === 0 && (await tid(page, 'tx-bulk-fund').count()) === 0);
  await must('Admin', 'POST', `${T}/${across}/cancel`, { reason: `KPROOF ${TAG}` });

  // 3
  label = `${size} stop`;
  const waiting = [await w.take(4), await w.take(5)];
  const settingsOf = async () => {
    await visit(page, `/finance/funds?open=${a.id}`);
    await tid(page, 'fund-figures').waitFor({ timeout: 15000 });
    await page.locator('#tab-fund-settings').click();
    await tid(page, 'fund-stop').waitFor({ timeout: 15000 });
    await settled(page);
  };
  const ask = tid(page, 'fund-stop-ask');
  const stop = () => tid(page, 'fund-stop').locator('button').click();
  await settingsOf();
  await stop();
  await tid(page, 'fund-stop-waiting').waitFor({ timeout: 15000 });
  const question = flat(await tid(page, 'fund-stop-waiting').innerText());
  proof.check(`${label}: it says how many wait`, question.includes('وعددها 2'), question);
  await page.screenshot({ path: join(OUT, `movewin-stop-${size}.png`) });
  await clean(s, `${label}: the question`);
  await ask.getByRole('button', { name: 'إلغاء', exact: true }).click();
  proof.check(`${label}: «إلغاء» stops nothing`, (await fund(a.id)).isActive, '');
  await stop();
  await tid(page, 'fund-stop-move').locator('button').click();
  await moveTo(s, toB, `${label}: move what waits`);
  await tid(page, 'change-fund').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  proof.check(`${label}: all moved`, (await Promise.all(waiting.map(read))).every((d) => d.fundId === b.id) && (await fund(a.id)).waitingCount === 0, '');
  await stop();
  await tid(page, 'fund-start').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: and it stops with no question`, (await ask.count()) === 0 && !(await fund(a.id)).isActive, '');
  await tid(page, 'fund-start').locator('button').click();
  await tid(page, 'fund-stop').waitFor({ timeout: 15000 });

  // 4
  label = `${size} stopped with one waiting`;
  const late = await w.take(6);
  await settingsOf();
  await stop();
  await tid(page, 'fund-stop-waiting').waitFor({ timeout: 15000 });
  await ask.getByRole('button', { name: 'أوقف الصندوق', exact: true }).click();
  await tid(page, 'fund-start').waitFor({ timeout: 15000 });
  await settled(page);
  doc = await read(late);
  proof.check(`${label}: stopped, the draft as it was`, !(await fund(a.id)).isActive && doc.status === 'Draft' && doc.fundId === a.id, doc.status);
  const refused = [`409 ${T}/${late}/submit`];
  await visit(page, `/finance/transactions?tab=register&open=${late}`);
  await tid(page, 'tx-post').waitFor({ timeout: 15000 });
  await settled(page);
  await tid(page, 'tx-post').locator('button').click();
  await tid(page, 'transaction-error').waitFor({ timeout: 15000 });
  proof.check(`${label}: it can't post, and says the fund is stopped`, /الصندوق/.test(flat(await tid(page, 'transaction-error').innerText())) && (await read(late)).status === 'Draft', flat(await tid(page, 'transaction-error').innerText()));
  await clean(s, label, refused);
  await must('Admin', 'POST', `${F}/${a.id}/status`, { isActive: true });
  await fin.submit(admin, late);
  proof.check(`${label}: and posts once the fund runs again`, (await read(late)).status === 'Approved', '');
}

const fin = await finlib();
const admin = await tokenFor('Admin');
const worlds = {};
for (const { name, mark } of WIDTHS) worlds[name] = await world(fin, admin, mark);
const browser = await launch();
try {
  for (const { name, options } of WIDTHS) {
    const s = await login(browser, 'Admin', options);
    try {
      await walk(s, name, worlds[name], fin, admin);
    } catch (e) {
      await s.page.screenshot({ path: join(OUT, `movewin-crash-${name}.png`) }).catch(() => null);
      proof.fail(`${name} threw: ${e.stack ?? e}`);
    } finally {
      await s.context.close();
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
