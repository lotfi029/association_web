// A draft saved before it is complete (spec 131, stories 13 and 16): live web proof, through the real /login, on desktop and phone.
//   Needs the API's half (`DraftsMayWait`). Data: KPROOF-DR {tag} (UTF-8 from node; nothing deleted).
//   1  «قبض», «صرف», «تحويل»: «حفظ كمسودة» with nothing typed saves a Draft on the general fund and closes the window; its own
//      window says what is missing, in one main button «إكمال»
//   2  «ترحيل» with nothing typed is refused before any call and names what is missing
//   3  «حفظ بلا صرف» with no account: the loan waits, says it waits for the account, and «صرف القرض» asks for the account alone;
//      pressed without one it makes no call; with one it posts that same document, once
//   Every session: no failed call, no Latin outside dir="ltr", nothing scrolls sideways, no serious axe finding.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=… AMS_KPROOF_CONFIRM=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/draftwin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must } from './api.mjs';
import { finlib } from './chain.mjs';
import { failedCalls, latinWords, launch, login, plainText, Proof, settled, visit } from './login.mjs';
import { fillTerms, fundedAccount, LOAN_MAIN, loanWorld, newTag, nid, pickBorrower, pressNewLoan } from './r2lib.mjs';

const proof = new Proof('draftwin');
const TAG = newTag('DR');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const T = '/api/finance/transactions';
const LOANS = '/api/finance/loans';
const KINDS = [
  ['Income', 'incomes', 'الحساب البند المبلغ'],
  ['Expense', 'expenses', 'الحساب البند المبلغ'],
  ['Transfer', 'transfers', 'من حساب إلى حساب المبلغ'],
];

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const writes = (s, mark) => s.net.slice(mark).filter((c) => c.method !== 'GET' && c.path.startsWith('/api/finance/')).map((c) => `${c.status} ${c.method} ${c.path}`);
const mainIs = (page, action) => page.locator(`${LOAN_MAIN}[data-main="${action}"] button:not([disabled])`).waitFor({ timeout: 15000 });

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

/** 1 and 2 */
async function emptyDraft(s, size, general, [kind, path, lacks]) {
  const { page } = s;
  const label = `${size} ${kind}`;
  await visit(page, `/finance/transactions?tab=register&new=1&kind=${kind}`);
  await tid(page, 'dialog-save').waitFor({ timeout: 15000 });
  await settled(page);
  let mark = s.net.length;
  await tid(page, 'quick-second').locator('button').click();
  const said = flat(await tid(page, 'transaction-create-error').innerText());
  proof.check(`${label}: «ترحيل» names what is missing and calls nothing`, said.startsWith('ينقصه قبل الترحيل:') && writes(s, mark).length === 0, said);
  mark = s.net.length;
  const answer = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/finance/${path}`));
  await tid(page, 'dialog-save').locator('button').click();
  const { id } = await (await answer).json();
  await tid(page, 'dialog-save').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  const doc = await must('Admin', 'GET', `${T}/${id}`);
  proof.check(`${label}: a Draft on the general fund, with nothing in it`, doc.status === 'Draft' && doc.fundId === general && doc.amount === 0 && !doc.accountId && !doc.fromAccountId && !doc.categoryId, JSON.stringify([doc.status, doc.fundNameAr, doc.amount]));
  proof.check(`${label}: one call`, writes(s, mark).length === 1, writes(s, mark).join(', '));
  await visit(page, `/finance/transactions?tab=register&open=${id}`);
  await tid(page, 'submit-blocked').waitFor({ timeout: 15000 });
  await settled(page);
  const blocked = flat(await tid(page, 'submit-blocked').innerText());
  proof.check(`${label}: its window says what is missing`, blocked === `ينقصه قبل الترحيل: ${lacks}`, blocked);
  proof.check(`${label}: one main button, «إكمال»`, (await tid(page, 'tx-actions').locator('.ams-btn--primary').allInnerTexts()).map(flat).join() === 'إكمال', '');
  await page.screenshot({ path: join(OUT, `draftwin-${kind}-${size}.png`) });
  await clean(s, label);
}

/** 3 */
async function waitingLoan(s, size, world, accountName) {
  const { page } = s;
  const label = `${size} «حفظ بلا صرف» with no account`;
  await visit(page, '/finance/loans?tab=loans&new=1');
  await tid(page, 'new-loan-borrower').waitFor({ timeout: 15000 });
  await pickBorrower(page, world, nid(), { name: `KPROOF-بلا حساب ${TAG} ${size === 'phone' ? '2' : '1'}`, phone: '01012345678' });
  await fillTerms(page, world);
  await settled(page);
  await pressNewLoan(page);
  await mainIs(page, 'payout');
  await settled(page);
  const id = new URL(page.url()).searchParams.get('open');
  const read = () => must('Admin', 'GET', `${LOANS}/${id}`);
  const before = await read();
  proof.check(`${label}: the loan waits, its document has no account`, before.loan.status === 'PayoutPending' && !!before.payoutNumber && before.payoutAccountId === null, before.loan.status);
  const box = flat(await tid(page, 'loan-box').innerText());
  proof.check(`${label}: the window says it waits for the account`, box.includes('ينتظر اختيار الحساب'), box);
  await clean(s, label);

  const mark = s.net.length;
  await page.locator(`${LOAN_MAIN} button`).click();
  const form = tid(page, 'loan-payout-form');
  await form.waitFor();
  proof.check(`${label}: «صرف القرض» asks for the account alone`, (await form.locator('ams-field').count()) === 1, '');
  await tid(page, 'loan-payout-save').locator('button').click();
  proof.check(`${label}: without one, no call`, flat(await tid(page, 'loan-action-error').innerText()).includes('اختر الحساب') && writes(s, mark).length === 0, '');
  await page.screenshot({ path: join(OUT, `draftwin-loan-${size}.png`) });
  await clean(s, `${label}: the account asked`);
  const select = form.locator('select');
  const value = await select.locator('option').evaluateAll((els, name) => els.find((e) => e.textContent.includes(name))?.value, accountName);
  await select.selectOption(value);
  await tid(page, 'loan-payout-save').locator('button').dblclick();
  await mainIs(page, 'collect');
  await settled(page);
  const after = await read();
  proof.check(`${label}: the same document posted from it, in one call`, after.loan.status === 'Active' && after.payoutNumber === before.payoutNumber && after.payoutAccountId === value && writes(s, mark).length === 1, writes(s, mark).join(', '));
  await clean(s, `${label}: paid out`);
}

const fin = await finlib();
const general = fin.FUND.general();
// One for each width: two first loans of a new product at the same moment make one fail, which is not this proof's.
const worlds = { desktop: await loanWorld(`${TAG}-1`), phone: await loanWorld(`${TAG}-2`) };
const accounts = [];
for (const n of ['أ', 'ب']) {
  const id = await fundedAccount(`${TAG}${n}`, { label: 'خزينة', amount: 60000 });
  accounts.push((await must('Admin', 'GET', `/api/finance/accounts/${id}`)).nameAr);
}
const browser = await launch();
try {
  await Promise.all(WIDTHS.map(async ({ name, options }) => {
    const s = await login(browser, 'Admin', options);
    try {
      for (const kind of KINDS) await emptyDraft(s, name, general, kind);
      await waitingLoan(s, name, worlds[name], accounts[0]);
    } catch (e) {
      proof.fail(`${name} threw: ${e.stack ?? e}`);
      await s.page.screenshot({ path: join(OUT, `draftwin-crash-${name}.png`) }).catch(() => null);
    } finally {
      await s.context.close();
    }
  }));
} finally {
  await browser.close();
  proof.finish();
}
