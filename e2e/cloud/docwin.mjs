// One window for a finance document (ticket 148): live web proof, through the real /login, on desktop and phone at once.
//   Needs the API's half of the ticket (`reverseBlocked`, and `post` on the reversal).
//   Data: KPROOF-DW {tag} through the API (UTF-8 from node; nothing deleted). Shared: a receipt, two transfers (one fund, two
//   funds), a posted cash-count difference, a loan's payout with a collection on it, a reversal. One of each for each width:
//   a payment to reverse, a full draft, and the draft a supplier's receipt leaves with no account.
//   1  each kind opens in the one window: the path's words (from, through, to), the amount, the one line under it; the path is
//      the first thing in the window, the timeline comes before the full history, which still opens from its button
//   2  on a phone, at the height the window opens at (three quarters): the header is at most 64px high, its title has at least
//      half of the header's width and stands on one line, or on two when it is wider than its room (never cut to one); the
//      whole path is on screen. All measured, on a smaller phone too
//   3  «عكس»: the reason is asked in a window on top and is required; one call posts it; the window stays on the document,
//      whose timeline ends with the reversal, and both are posted in the API
//   4  what can't be reversed has no button and says the API's own reason: a reversal, a payout with collections, a document
//      already reversed. A reversal the balance refuses shows the message and leaves nothing behind (desktop)
//   5  a draft: what is missing, «إكمال» goes to the first field and becomes «ترحيل» once all is filled; one main button
//   6  print, the file (added, then under a step of the timeline and downloaded), the receipt and the loan links, the page
//   7  the kitchen-only accountant opens a general-fund document: no figure at all (desktop)
//   8  a draft with something typed and not saved: the X, Escape, a click outside and a link of its page ask first; staying
//      keeps the text, leaving saves nothing; no «فتح كصفحة» meanwhile. Nothing typed, or saved: no question
//   Every session: no failed call (≥ 400) but the refusals asked for, no GUID, no Latin outside dir="ltr", no foreign date,
//   nothing scrolls sideways, no serious axe finding.
//   Not proved: a starting balance. It is a line of the account's ledger with no document, so there is nothing to open.
//   Who may reverse but not post sees the button off: transaction-drawer.spec.ts; no proof user has that pair.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/docwin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { api, must, tokenFor } from './api.mjs';
import { chain, finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, readUntil, settled, visit } from './login.mjs';
import { loanWorld, newTag, payOut, registerLoan, today } from './r2lib.mjs';

const proof = new Proof('docwin');
const TAG = newTag('DW');
const FM = 'FinanceManager';
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const T = '/api/finance/transactions';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const read = (id) => must('Admin', 'GET', `${T}/${id}`);
const figure = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/** The record's window (the reason opens another one on top). */
const win = (page) => tid(page, 'drawer-window').first();
const stops = async (page) => (await tid(page, 'tx-path-stop').allInnerTexts()).map(flat);
const steps = (page) => page.locator('.tx-step').evaluateAll((els) => els.map((e) => e.getAttribute('data-step')));
const mainButtons = (page) => tid(page, 'tx-actions').locator('.ams-btn--primary').allInnerTexts();

async function openDoc(page, id) {
  await visit(page, `/finance/transactions?tab=register&open=${id}`);
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
}

/** `refused`: the failed calls this session was made to get. */
async function clean(s, label, refused = []) {
  const failed = failedCalls(s.net).filter((c) => !refused.includes(c));
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  proof.check(`${label}: nothing scrolls sideways`, wide.sw <= wide.iw, `${wide.sw}/${wide.iw}`);
  await proof.step(s, label);
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function makeData() {
  const fin = await finlib();
  const admin = await tokenFor('Admin');
  const general = fin.FUND.general();
  const names = { cash: `KPROOF ${TAG} أ`, other: `KPROOF ${TAG} ب`, payee: `KPROOF مورد ${TAG}`, donor: `KPROOF متبرع ${TAG}` };
  const account = (nameAr, fundId, opening, more = {}) => fin.createAccount(admin, { nameAr, fundId, opening, ...more });
  const cash = await account(names.cash, general, 9000);
  const other = await account(names.other, general, 0);
  const kitchenFund = fin.FUND.kitchen();
  const spent = await account(`KPROOF ${TAG} د`, general, 0);
  const loans = await account(`KPROOF ${TAG} هـ`, fin.FUND.loan(), 30000);
  const counted = await account(`KPROOF ${TAG} و`, general, 1000, { date: lib.dayOffset(-10) });

  const document = async (path, body, post = true) => {
    const { id } = await must('Admin', 'POST', `/api/finance/${path}`, { date: today(), paymentMethod: null, reference: null, ...body });
    if (post) await must('Admin', 'POST', `${T}/${id}/submit`, {});
    return id;
  };
  const income = (accountId, amount, post) =>
    document('incomes', { amount, accountId, fundId: general, categoryId: fin.categoryId('DONATIONS'), sourceSupplierId: null, sourceText: names.donor, notes: `KPROOF قبض ${TAG}`, kitchenId: null, seasonId: null }, post);
  const expense = (accountId, amount) =>
    document('expenses', { amount, accountId, fundId: general, categoryId: fin.categoryId('GENERAL-EXP'), payeeSupplierId: null, payeeFamilyId: null, payeeText: names.payee, notes: `KPROOF صرف ${TAG}`, kitchenId: null, seasonId: null });
  const transfer = (toAccountId, amount) => document('transfers', { amount, fromAccountId: cash, toAccountId, fundId: general, notes: `KPROOF تحويل ${TAG}` });

  const ids = { income: await income(cash, 700), sameFund: await transfer(other, 40), twoFunds: await document('fund-transfers', { amount: 60, accountId: cash, fundId: general, toFundId: kitchenFund, notes: `KPROOF تحويل ${TAG}` }) };

  // A count of yesterday, 100 short.
  const count = (await must('Admin', 'POST', '/api/finance/reconciliations', { accountId: counted, kind: 'CashCount', asOfDate: lib.dayOffset(-1), notes: `KPROOF ${TAG}` })).id;
  await must('Admin', 'PUT', `/api/finance/reconciliations/${count}/cash-count`, { lines: [{ denomination: 100, count: 9 }] });
  ids.difference = (await must('Admin', 'POST', `/api/finance/reconciliations/${count}/submit`, { reason: `KPROOF ${TAG}` })).adjustmentTransactionId;

  // A payout with a collection on it.
  const { loan } = await registerLoan(FM, await loanWorld(TAG), { name: `KPROOF مقترض ${TAG}` });
  ids.payout = (await payOut(FM, loan, loans)).transactionId;
  await must(FM, 'POST', `/api/finance/loans/${loan}/collections`, { date: today(), amount: 900, accountId: loans, method: null, notes: `KPROOF ${TAG}` });

  // A reversal, in the one call.
  const undone = await expense(cash, 25);
  ids.reversal = (await must('Admin', 'POST', `${T}/${undone}/reverse`, { reason: `KPROOF ${TAG}`, post: true })).id;
  proof.check('data: one call made and posted the reversal', (await read(ids.reversal)).status === 'Approved' && (await read(undone)).reversedByTransactionId === ids.reversal, '');

  // Money that came in and is spent: its reversal has nothing to take.
  ids.spent = await income(spent, 100);
  await expense(spent, 100);

  // A supplier's receipt: the system's draft, with no account. (Inventory refuses a line with no price, so it has an amount.)
  const f = await chain();
  const product = await f.product('DW');
  const mine = {};
  for (const { name } of WIDTHS) {
    const receipt = await f.receipt(f.ids.main, [[product, 3]], { token: f.tokens.sk });
    const draft = await lib.waitFor(() => lib.sql1(`select "Id" from fin."FinancialTransactions" where "SourceReceiptId" = '${receipt}'`), 'the draft of the receipt');
    mine[name] = { pay: await expense(cash, name === 'phone' ? 330 : 320), draft: await income(cash, 210, false), receipt, incomplete: draft };
  }
  const lacking = await read(mine.phone.incomplete);
  const payFrom = `KPROOF ${TAG} ز`;
  await account(payFrom, lacking.fundId, 500);

  // The kitchen-only accountant.
  await fin.scopeKitchenAccountant(admin, await fin.ensureUser(admin, 'kproof.kitchenaccountant'));
  return { ids, mine, loan, names, payFrom, generalExpense: fin.categoryId('GENERAL-EXP') };
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1: every kind in the one window. */
async function kinds(s, name, d) {
  const { page } = s;
  const { cash, other, payee, donor } = d.names;
  const list = [
    ['a receipt', d.ids.income, (t) => [`من الطرف ${donor}`, `عبر الحساب ${cash}`, `إلى الصندوق ${t.fundNameAr}`]],
    ['a payment', d.mine[name].pay, (t) => [`من الصندوق ${t.fundNameAr}`, `عبر الحساب ${cash}`, `إلى الطرف ${payee}`]],
    ['a transfer in one fund', d.ids.sameFund, (t) => [`من الحساب ${cash}`, `عبر الصندوق ${t.fundNameAr}`, `إلى الحساب ${other}`]],
    ['a transfer between funds', d.ids.twoFunds, (t) => [`من الصندوق ${t.fundNameAr}`, `عبر الحساب ${cash}`, `إلى الصندوق ${t.toFundNameAr}`]],
    ['a difference', d.ids.difference, (t) => [`من الصندوق ${t.fundNameAr}`, `عبر الحساب ${t.accountNameAr}`, `إلى البند ${t.categoryNameAr}`]],
    ['a reversal', d.ids.reversal, (t) => [`من الطرف ${payee}`, `عبر الحساب ${cash}`, `إلى الصندوق ${t.fundNameAr}`]],
  ];
  for (const [what, id, path] of list) {
    const t = await read(id);
    const label = `${name} ${what}`;
    await openDoc(page, id);
    const said = await readUntil(() => stops(page), (now) => now.join('|') === path(t).join('|'));
    proof.check(`${label}: the path says from, through and to`, said.join('|') === path(t).join('|'), said.join(' ← '));
    const amount = flat(await tid(page, 'transaction-amount').innerText());
    proof.check(`${label}: the amount`, amount.startsWith(figure(t.amount)), amount);
    const line = flat(await tid(page, 'transaction-detail').innerText());
    const [y, m, day] = t.date.split('-');
    proof.check(`${label}: one line has the source, the category and the date`, line.startsWith('المصدر: ') && line.endsWith(`${day}/${m}/${y}`) && (!t.categoryNameAr || line.includes(t.categoryNameAr)), line);
    const order = await win(page).evaluate((w) => {
      const all = [...w.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
      return { first: w.querySelector('.ams-drawer__body').firstElementChild?.getAttribute('data-testid'), at: ['tx-path', 'transaction-detail', 'tx-steps', 'history-toggle'].map((id) => all.indexOf(id)) };
    });
    proof.check(`${label}: the path is first, then the line, the timeline and the full history's button`, order.first === 'tx-path' && order.at.every((n, i) => n >= 0 && (i === 0 || n > order.at[i - 1])), JSON.stringify(order));
    const done = await steps(page);
    proof.check(`${label}: the timeline starts at the creation and reaches the post`, done[0] === 'created' && done.includes('posted'), done.join(', '));
    if (what === 'a reversal') proof.check(`${label}: it leads to the document it reverses`, flat(await tid(page, 'reverses-link').innerText()) === t.reversesNumber, '');
    if (name === 'phone') await pathOnScreen(page, label);
    await proof.axe(s, label);
    await clean(s, label);
  }
  await page.screenshot({ path: join(OUT, `docwin-${name}.png`) });
  await tid(page, 'history-toggle').click();
  const { length } = await must('Admin', 'GET', `${T}/${d.ids.reversal}/history`);
  const rows = await readUntil(() => tid(page, 'transaction-history').locator('tbody tr').count(), (n) => n === length);
  proof.check(`${name}: the full history still lists every change`, rows === length && length > 0, `${rows}/${length}`);
}

const SMALL_PHONE = { width: 375, height: 667 };

/** 2: what a phone shows before any scroll, at the height the window opens at; then the same on a smaller phone. */
async function pathOnScreen(page, label) {
  const size = page.viewportSize();
  await firstScreen(page, label);
  await page.setViewportSize(SMALL_PHONE);
  await firstScreen(page, `${label}, ${SMALL_PHONE.width}x${SMALL_PHONE.height}`);
  await page.setViewportSize(size);
}

async function firstScreen(page, label) {
  await page.waitForTimeout(400); // the opening motion
  const m = await win(page).evaluate((w) => {
    const box = (sel) => w.querySelector(sel).getBoundingClientRect();
    const [body, path, head, title] = ['.ams-drawer__body', '[data-testid="tx-path"]', '.ams-drawer__head', '.ams-drawer__head h2'].map(box);
    const h2 = w.querySelector('.ams-drawer__head h2');
    const lineHeight = parseFloat(getComputedStyle(h2).lineHeight) || title.height;
    // How wide the title is on one line, beside the room it has.
    const words = document.createRange();
    words.selectNodeContents(h2);
    h2.style.whiteSpace = 'nowrap';
    const titleWidth = words.getBoundingClientRect().width;
    h2.style.whiteSpace = '';
    return { part: w.getBoundingClientRect().height / window.innerHeight, bodyTop: body.top, bodyEnd: body.bottom, pathTop: path.top, pathEnd: path.bottom, head: head.height, titleLines: title.height / lineHeight, titleWidth, titleRoom: title.width, headWidth: head.width };
  });
  const shown = Object.entries(m).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
  // The window shows its title whole: one wider than its room takes a second line (on one line it would be cut), any other does
  // not, and the header stays as low. The buttons beside it leave it half of the header at least.
  const lines = m.titleWidth > m.titleRoom ? 2 : 1;
  const whole = Math.abs(m.titleLines - lines) < 0.5 && m.titleRoom >= m.headWidth / 2;
  proof.check(`${label}: opens at three quarters, with a low header and its title whole`, m.part >= 0.73 && m.part <= 0.77 && m.head <= 64 && whole, shown);
  proof.check(`${label}: the whole path is on the first screen`, m.pathTop >= m.bodyTop - 1 && m.pathEnd <= m.bodyEnd + 1, shown);
}

const reasonWindow = (page) => tid(page, 'reason-window');
async function giveReason(page, text) {
  await reasonWindow(page).locator('textarea').fill(text);
  await reasonWindow(page).getByRole('button', { name: 'عكس', exact: true }).click();
}

/** 3: the reversal in one step. */
async function reverse(s, name, id) {
  const { page } = s;
  const label = `${name} «عكس»`;
  const before = await read(id);
  await openDoc(page, id);
  const mark = s.net.length;
  await tid(page, 'tx-reverse').click();
  await reasonWindow(page).locator('textarea').waitFor({ timeout: 10000 });
  const said = flat(await reasonWindow(page).innerText());
  const [y, m, day] = today().split('-');
  proof.check(`${label}: says it posts at once, with today's date`, said.includes('فورًا') && said.includes(`${day}/${m}/${y}`), said);
  await proof.axe(s, `${label} reason`);
  await giveReason(page, '   ');
  proof.check(`${label}: no reason, no call`, (await reasonWindow(page).count()) === 1 && !s.net.slice(mark).some((c) => c.method === 'POST'), '');
  await giveReason(page, `KPROOF سبب ${TAG}`);
  await settled(page);
  const made = s.net.slice(mark).filter((c) => c.method === 'POST').map((c) => `${c.status} ${c.path}`);
  proof.check(`${label}: one call`, made.length === 1 && /^20[01] /.test(made[0]) && made[0].endsWith(`${T}/${id}/reverse`), made.join(', '));
  const after = await read(id);
  const reversal = after.reversedByTransactionId ? await read(after.reversedByTransactionId) : null;
  proof.check(`${label}: posted, for the same amount`, reversal?.status === 'Approved' && reversal.amount === before.amount, `${reversal?.number} ${reversal?.status}`);
  proof.check(`${label}: the window stays on the document`, new URL(page.url()).searchParams.get('open') === id, page.url());
  await proof.until(`${label}: the timeline ends with the reversal, its reason under it`, async () => {
    const last = flat(await page.locator('.tx-step').last().innerText());
    return last.includes(`عُكس بالمستند ${reversal?.number}`) && last.includes(`السبب: KPROOF سبب ${TAG}`);
  }, async () => flat(await page.locator('.tx-step').last().innerText()));
  await refusal(s, `${label}: once reversed`, after);
  await clean(s, label);
  await tid(page, 'reversed-by-link').click();
  await proof.until(`${label}: the link opens the reversal`, async () => new URL(page.url()).searchParams.get('open') === reversal?.id && (await tid(page, 'reverses-link').count()) === 1);
  await settled(page);
}

/** 4: no button; the API's own reason in its place. */
async function refusal(s, label, t) {
  proof.check(`${label}: the API gives a reason in Arabic`, !!t.reverseBlocked?.message && /[\u0600-\u06ff]/.test(t.reverseBlocked.message), JSON.stringify(t.reverseBlocked));
  const said = tid(s.page, 'tx-reverse-blocked');
  await said.waitFor({ timeout: 10000 });
  proof.check(`${label}: no «عكس», and the reason is written`, (await tid(s.page, 'tx-reverse').count()) === 0 && flat(await said.innerText()) === flat(t.reverseBlocked?.message), flat(await said.innerText()));
}

async function refusals(s, name, d) {
  for (const [what, id] of [['a reversal', d.ids.reversal], ['a payout with collections', d.ids.payout]]) {
    await openDoc(s.page, id);
    await refusal(s, `${name} ${what}`, await read(id));
    await clean(s, `${name} ${what} refused`);
  }
  // Still on the payout: the loan opens from it.
  const link = s.page.locator('.ams-drawer [data-testid="tx-loan-link"]'); // the list behind the window has these links too
  proof.check(`${name}: the payout leads to its loan`, (await link.getAttribute('href')) === `/finance/loans/${d.loan}`, '');
}

/** 4, the last part: a reversal that can't be posted leaves nothing behind. */
async function refusedByBalance(s, id) {
  const { page } = s;
  const call = `409 ${T}/${id}/reverse`;
  await openDoc(page, id);
  await tid(page, 'tx-reverse').click();
  await giveReason(page, `KPROOF ${TAG}`);
  await settled(page);
  const said = tid(page, 'transaction-error');
  await said.waitFor({ timeout: 10000 });
  const t = await read(id);
  proof.check('a reversal with no money to take: the window says so and nothing was made', flat(await said.innerText()).includes('رصيد') && !t.reversedByTransactionId && t.reverseBlocked === null && (await steps(page)).at(-1) === 'posted', `${flat(await said.innerText())} ${JSON.stringify(t.reverseBlocked)}`);
  await clean(s, 'refused by the balance', [call]);
  return call;
}

/** 5: a draft the system left incomplete. */
async function incompleteDraft(s, name, d, refused) {
  const { page } = s;
  const { incomplete, receipt } = d.mine[name];
  const label = `${name} incomplete draft`;
  await openDoc(page, incomplete);
  const t = await read(incomplete);
  const missing = [!t.accountId && 'الحساب', !t.categoryId && 'البند', !(t.amount > 0) && 'المبلغ'].filter(Boolean);
  const said = async () => (await tid(page, 'submit-blocked').locator('li').allInnerTexts()).map(flat);
  proof.check(`${label}: lists what is missing`, missing.includes('الحساب') && (await said()).join('|') === missing.join('|'), (await said()).join('، '));
  proof.check(`${label}: one main button, «إكمال»`, (await mainButtons(page)).map(flat).join('|') === 'إكمال', (await mainButtons(page)).join('|'));
  if (name === 'phone') await pathOnScreen(page, label);
  proof.check(`${label}: the receipt opens from it`, (await tid(page, 'tx-receipt-link').getAttribute('href')) === `/inventory/documents/${receipt}`, '');
  await proof.axe(s, label);
  await clean(s, label, refused);

  await tid(page, 'tx-complete').click();
  proof.check(`${label}: «إكمال» goes to the account`, await page.evaluate(() => !!document.activeElement?.closest('app-account-picker')), '');
  const form = tid(page, 'transaction-form');
  await form.locator('app-account-picker .ams-entity-picker__input').first().fill(d.payFrom);
  await form.locator('app-account-picker [role="option"]', { hasText: d.payFrom }).first().click();
  const group = (title) => form.locator(`.ams-fgroup:has(label:text-is("${title}"))`).first();
  if (missing.includes('البند')) await group('البند').locator('select').selectOption(d.generalExpense);
  if (missing.includes('المبلغ')) await group('المبلغ').locator('input').fill('45');
  await proof.until(`${label}: filled, the list goes and the one main button is «ترحيل»`, async () => (await said()).length === 0 && (await mainButtons(page)).map(flat).join('|') === 'ترحيل');
  await tid(page, 'tx-post').click();
  await settled(page);
  const after = await read(incomplete);
  proof.check(`${label}: saved and posted`, after.status === 'Approved' && after.amount === (t.amount > 0 ? t.amount : 45), `${after.status} ${after.amount}`);
  const done = await readUntil(() => steps(page), (now) => now.at(-1) === 'posted');
  proof.check(`${label}: the timeline shows the edit, then the post`, done[0] === 'created' && done.includes('edited') && done.at(-1) === 'posted', done.join(', '));
  await clean(s, `${label} posted`, refused);
}

/** 6: a full draft gets its file and is posted; then the file, print and the page. */
async function fileAndPage(s, name, id, refused) {
  const { page } = s;
  const label = `${name} file`;
  const file = `KPROOF-${TAG}.png`;
  await openDoc(page, id);
  proof.check(`${label}: a full draft has one main button, «ترحيل», and no list`, (await mainButtons(page)).map(flat).join('|') === 'ترحيل' && (await tid(page, 'submit-blocked').count()) === 0, (await mainButtons(page)).join('|'));
  await win(page).locator('input[type="file"]').setInputFiles({ name: file, mimeType: 'image/png', buffer: PNG });
  await tid(page, 'transaction-attachment').waitFor({ timeout: 10000 });
  await settled(page);
  await tid(page, 'tx-post').click();
  await proof.until(`${label}: posted, the file is under one step, before the post`, async () => {
    const at = await page.locator('.tx-step').evaluateAll((els) => els.map((e) => ({ key: e.getAttribute('data-step'), file: !!e.querySelector('.tx-step__file') })));
    return at.filter((x) => x.file).length === 1 && at.findIndex((x) => x.file) < at.findIndex((x) => x.key === 'posted');
  }, async () => (await steps(page)).join(', '));
  await settled(page);
  const [download] = await Promise.all([page.waitForEvent('download'), tid(page, 'tx-file-download').locator('button').click()]);
  proof.check(`${label}: it downloads`, (await download.path()) !== null && download.suggestedFilename().length > 0, download.suggestedFilename());

  await page.evaluate(() => {
    window.__printed = 0;
    window.print = () => { window.__printed += 1; };
  });
  await tid(page, 'tx-print').click();
  await proof.until(`${name}: «طباعة» prints the voucher once`, async () => (await page.evaluate(() => window.__printed)) === 1 && (await tid(page, 'transaction-voucher').count()) === 1);
  await clean(s, label, refused);

  const inWindow = { stops: await stops(page), steps: await steps(page), line: flat(await tid(page, 'transaction-detail').innerText()) };
  await tid(page, 'drawer-page-link').click();
  await page.waitForURL(`**/finance/transactions/${id}`, { timeout: 15000 });
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  const onPage = { stops: await stops(page), steps: await steps(page), line: flat(await tid(page, 'transaction-detail').innerText()) };
  proof.check(`${name}: the page has the same content`, JSON.stringify(onPage) === JSON.stringify(inWindow) && (await tid(page, 'transaction-status').isVisible()), JSON.stringify(onPage));
  await proof.axe(s, `${name} page`);
  await clean(s, `${name} page`, refused);
}

/** 8: leaving with something typed. The draft goes on to `fileAndPage`. */
async function unsaved(s, name, id, refused) {
  const { page } = s;
  const label = `${name} unsaved`;
  const question = page.getByRole('dialog', { name: 'تغييرات لم تُحفظ' });
  const answer = async (button) => {
    await question.getByRole('button', { name: button, exact: true }).click();
    await question.waitFor({ state: 'detached' });
  };
  const notes = tid(page, 'transaction-form').getByLabel('البيان', { exact: true });
  const isOpen = async () => new URL(page.url()).searchParams.get('open') === id && (await tid(page, 'tx-path').count()) === 1;
  const closed = () => proof.until(`${label}: the window is closed, with no question left`, async () => !new URL(page.url()).searchParams.has('open') && (await tid(page, 'drawer-window').count()) === 0);
  const before = (await read(id)).notes;
  const typed = `${before} معدّل`;
  const ways = [
    ['the X', () => tid(win(page), 'drawer-close').click()],
    ['Escape', () => page.keyboard.press('Escape')],
    // The top right corner is outside the window at both widths.
    ['a click outside', () => page.mouse.click(page.viewportSize().width - 8, 8)],
  ];

  for (const [way, go] of ways) {
    await openDoc(page, id);
    await go();
    await closed();
  }
  proof.check(`${label}: nothing typed, nothing asked`, (await question.count()) === 0, '');

  await openDoc(page, id);
  proof.check(`${label}: «فتح كصفحة» is offered before anything is typed`, (await tid(page, 'drawer-page-link').count()) === 1, '');
  await notes.fill(typed);
  await proof.until(`${label}: and not while something is typed`, async () => (await tid(page, 'drawer-page-link').count()) === 0);
  for (const [way, go] of ways) {
    await go();
    await question.waitFor({ timeout: 10000 });
    if (way === 'the X') await proof.axe(s, `${label} question`);
    await answer('متابعة التعديل');
    proof.check(`${label}: ${way} asks, and staying keeps the text`, (await isOpen()) && (await notes.inputValue()) === typed, page.url());
  }
  const mark = s.net.length;
  await ways[0][1]();
  await answer('تجاهل التغييرات');
  await closed();
  proof.check(`${label}: leaving saved nothing`, !s.net.slice(mark).some((c) => c.method === 'PUT') && (await read(id)).notes === before, '');

  await openDoc(page, id);
  await notes.fill(typed);
  await tid(page, 'tx-save').click();
  await proof.until(`${label}: «حفظ المسودة» saved it`, async () => (await read(id)).notes === typed);
  await settled(page);
  await ways[0][1]();
  await closed();
  await clean(s, label, refused);

  const at = `/finance/transactions/${id}`;
  await visit(page, at);
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  await notes.fill(before);
  const back = page.locator('app-detail-page nav.crumbs a');
  await back.click();
  await question.waitFor({ timeout: 10000 });
  await answer('متابعة التعديل');
  proof.check(`${label}: its page asks, and staying keeps the text`, new URL(page.url()).pathname === at && (await notes.inputValue()) === before, page.url());
  await back.click();
  await answer('تجاهل التغييرات');
  await page.waitForURL((u) => u.pathname === '/finance/transactions');
  await settled(page);
  proof.check(`${label}: leaving the page saved nothing`, (await read(id)).notes === typed, '');
  await clean(s, `${label} page`, refused);
}

/** 7: a document of a fund the caller may not see. */
async function hiddenFund(browser, id) {
  const role = 'KitchenAccountant';
  const { status } = await api(role, 'GET', `${T}/${id}`);
  proof.check('hidden fund: the API says 404 to the kitchen-only accountant', status === 404, String(status));
  const s = await login(browser, role);
  await visit(s.page, `/finance/transactions?tab=register&open=${id}`);
  await tid(s.page, 'not-in-scope').waitFor({ timeout: 15000 });
  const text = flat(await win(s.page).innerText());
  proof.check('hidden fund: no figure, no path, no button', !/\d/.test(text) && (await tid(s.page, 'tx-path').count()) === 0 && (await tid(s.page, 'tx-actions').count()) === 0, text);
  await clean(s, 'hidden fund', [`404 ${T}/${id}`]);
  await s.context.close();
}

async function walk(s, name, d) {
  const refused = [];
  try {
    await kinds(s, name, d);
    await refusals(s, name, d);
    await reverse(s, name, d.mine[name].pay);
    if (name === 'desktop') refused.push(await refusedByBalance(s, d.ids.spent));
    await incompleteDraft(s, name, d, refused);
    await unsaved(s, name, d.mine[name].draft, refused);
    await fileAndPage(s, name, d.mine[name].draft, refused);
  } catch (e) {
    proof.fail(`${name} threw: ${e.stack ?? e}`);
  } finally {
    await s.context.close();
  }
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin', FM]) await tokenFor(role);
  const d = await makeData();
  await tokenFor('KitchenAccountant');
  log(`data ${TAG}: ${Object.keys(d.ids).join(', ')}`);
  log('NOT PROVEN: a starting balance has no document, so no window opens for it');
  const sessions = [];
  for (const { name, options } of WIDTHS) sessions.push([await login(browser, 'Admin', options), name]);
  await Promise.all(sessions.map(([s, name]) => walk(s, name, d)));
  await hiddenFund(browser, d.ids.income);
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
