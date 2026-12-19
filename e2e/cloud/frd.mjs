// FRD (Finance redesign, direction C) live web proof, through the real /login, on the API of association_api's branch
// (lotfi029/association_api#89: needsAction, counterpartyNameAr, notes, pendingIn/Out, lastReconciledOn, late rows' names).
//   Data: KPROOF-FRD {tag} through the API as Admin (UTF-8 from node; nothing deleted).
//   Parts (run all, or name them: `node e2e/cloud/frd.mjs register home …`):
//     register - saved views: every fixed view's count = the list's totalCount under the same fund; a saved view is keyed per
//                user and survives a reload; «ترحيل الآن» from the create window and «ترحيل» from the record window post a
//                KPROOF document and the balance moves by exactly what «ماذا بعد؟» showed (a transfer's two lines too);
//                a PendingApproval row offers «ترحيل», a system draft with no account «أكمل البيانات» (the list answer is
//                patched in the browser: NOAPP left no way to make either through the API); «طباعة الإيصال» opens the
//                record window and prints from there.
//   Every step: no failed call (≥ 400), no GUID, no Latin outside dir="ltr", no foreign date.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/frd.mjs
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { api, must, tokenFor } from './api.mjs';
import { lib, finlib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('frd');
const browser = await launch();
const TAG = Date.now().toString(36).toUpperCase();
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const fin = await finlib();
const today = lib.today();
const PARTS = process.argv.slice(2);
const want = (part) => PARTS.length === 0 || PARTS.includes(part);

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const num = (text) => Number(String(text).replace(/[^\d.\u2212-]/g, '').replace('\u2212', '-'));
async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}
/** No failed call, no Latin, since `from`; GUIDs and dates are checked by proof.step. */
async function clean(s, label, from = 0) {
  const failed = s.net.slice(from).filter((r) => r.status >= 400);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.map((f) => `${f.method} ${f.path} ${f.status}`).join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}
const fieldGroup = (scope, label) => scope.locator(`.ams-fgroup:has(label:text-is("${label}"))`).first();
async function fill(scope, label, value) {
  const g = fieldGroup(scope, label);
  await g.waitFor({ timeout: 10000 });
  if (await g.locator('select').count()) await g.locator('select').selectOption({ label: String(value) });
  else await g.locator('input, textarea').first().fill(String(value));
}
async function pickAccount(scope, name, nth = 0) {
  const picker = scope.locator('app-account-picker').nth(nth);
  await picker.locator('.ams-entity-picker__input').fill(name);
  const option = picker.locator('[role="option"]', { hasText: name }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
}
const effectFigures = async (scope) => (await tid(scope, 'effect-figure').allInnerTexts()).map((t) => t.trim());
const balanceFrom = (figure) => num(figure.split('\n').pop());

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const GEN = fin.FUND.general();
const admin = await tokenFor('Admin');
const cashName = `KPROOF-FRD خزينة ${TAG}`;
const bankName = `KPROOF-FRD بنك ${TAG}`;
const cash = await fin.createAccount(admin, { nameAr: cashName, fundId: GEN, opening: 0 });
const bank = await fin.createAccount(admin, { nameAr: bankName, type: 'Bank', fundId: GEN, opening: 0, bankName: 'KPROOF', accountNumber: TAG });
const seed = (await must('Admin', 'POST', '/api/finance/incomes', {
  date: today, amount: 10000, accountId: cash, categoryId: fin.categoryId('DONATIONS'), paymentMethod: null, sourceSupplierId: null,
  sourceText: null, reference: null, notes: `KPROOF-FRD تبرع ${TAG}`, kitchenId: null, seasonId: null }, [201])).id;
await must('Admin', 'POST', `/api/finance/transactions/${seed}/submit`, undefined, [204]);
log(`data ${TAG}: «${cashName}» 10000, «${bankName}» 0`);

try {
  if (want('register')) await register();
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}

async function register() {
  const s = await login(browser, 'Admin');
  const { page } = s;
  await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed ?? 0) + 1; }; });
  await visit(page, '/finance/transactions?tab=register');
  await settle(page);
  await tid(page, 'saved-views').waitFor();
  await clean(s, 'register opens', s.net.findIndex((c) => c.path.startsWith('/api/auth/login')) + 1);

  // 1. counts: each fixed view's chip = the list's totalCount for the same query (Admin: «كل الصناديق», no fundId).
  const monthStart = `${today.slice(0, 8)}01`;
  const VIEWS = { action: 'needsAction=true', all: '', monthIn: `from=${monthStart}&to=${today}&type=Income`, monthOut: `from=${monthStart}&to=${today}&type=Expense` };
  for (const [id, q] of Object.entries(VIEWS)) {
    const chip = page.locator(`[data-view="${id}"]`);
    await chip.click();
    await settle(page);
    const shown = num(await chip.locator('[data-testid="view-count"]').innerText());
    const r = await api('Admin', 'GET', `/api/finance/transactions?${q}${q ? '&' : ''}page=1&size=1`);
    const listed = num((await page.locator('ams-pager, [data-testid="pager-total"]').first().innerText().catch(() => '')) || 'NaN');
    proof.check(`view «${id}» count = the list's totalCount`, shown === r.data.totalCount, `chip ${shown}, list ${r.data.totalCount}${Number.isNaN(listed) ? '' : `, pager ${listed}`} (${q || 'all'})`);
  }

  // 2. a saved view, keyed per user, survives a reload.
  const mark0 = s.net.length;
  await page.locator('[data-view="all"]').click();
  await settle(page);
  await page.locator('.frd-tools__search input').fill(TAG);
  await page.waitForTimeout(700);
  await settle(page);
  await tid(page, 'view-save').click();
  const nameDialog = tid(page, 'view-name-dialog');
  await nameDialog.locator('input').first().fill(`KPROOF-عرض ${TAG}`);
  await nameDialog.locator('[data-testid="dialog-save"]').click();
  await settle(page);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ams.views.')));
  const me = await must('Admin', 'GET', '/api/auth/me').catch(() => null);
  proof.check('saved views are stored per user', keys.some((k) => /^ams\.views\.[0-9a-f-]{36}\.ftx\.register$/.test(k)), keys.join(', '));
  if (me?.id) proof.check('…under this user\'s id', keys.some((k) => k.includes(me.id)), '');
  await page.reload();
  await settle(page);
  const own = page.locator('[data-testid="saved-views"] [data-view]', { hasText: `KPROOF-عرض ${TAG}` });
  proof.check('the saved view survives a reload', (await own.count()) === 1, '');
  await own.click();
  await settle(page);
  proof.check('picking it sets the search', new URL(page.url()).searchParams.get('search') === TAG || (await page.locator('.frd-tools__search input').inputValue()) === TAG, page.url());
  await clean(s, 'saved view', mark0);

  // 3. create window: «صرف» → «ترحيل الآن»; the balance moves by what «ماذا بعد؟» showed.
  let mark = s.net.length;
  await page.locator('[data-testid="register-actions"] ams-button', { hasText: 'صرف' }).click();
  const create = tid(page, 'transaction-create');
  await create.waitFor();
  await pickAccount(create, cashName);
  await fill(create, 'البند', (await api('Admin', 'GET', '/api/finance/categories')).data.find((c) => c.code === 'GENERAL-EXP').nameAr);
  await fill(create, 'المبلغ', '150');
  await fill(create, 'البيان', `KPROOF-FRD صرف ${TAG}`);
  await page.waitForTimeout(500);
  const sentence = await tid(create, 'effect-sentence').innerText();
  const figs = await effectFigures(create);
  proof.check('create: «ماذا بعد؟» names the account', sentence.includes(cashName) && sentence.includes('يخرج'), sentence);
  const before = fin.balanceOf(cash);
  proof.check('create: the figure is the balance after', figs.length === 1 && balanceFrom(figs[0]) === before - 150, `${figs.join(' | ')} (balance ${before})`);
  await tid(page, 'quick-second').click();
  await settle(page);
  proof.check('create: posted, balance moved by exactly 150', fin.balanceOf(cash) === before - 150, `${fin.balanceOf(cash)}`);
  fin.assertBalanced?.('frd create');
  await clean(s, 'create window posts', mark);

  // 4. record window: a Draft income opened from its row's «ترحيل»; the window posts.
  const draft = (await must('Admin', 'POST', '/api/finance/incomes', {
    date: today, amount: 200, accountId: cash, categoryId: fin.categoryId('DONATIONS'), paymentMethod: null, sourceSupplierId: null,
    sourceText: null, reference: null, notes: `KPROOF-FRD قبض ${TAG}`, kitchenId: null, seasonId: null }, [201])).id;
  await visit(page, `/finance/transactions?tab=register&search=${encodeURIComponent(`قبض ${TAG}`)}`);
  await settle(page);
  mark = s.net.length;
  const row = tid(page, 'transactions-table').locator('tr, [role="row"], .ams-table__card', { hasText: `KPROOF-FRD قبض ${TAG}` }).first();
  await row.locator('[data-next="post"]').click();
  const drawer = page.locator('ams-drawer [data-testid="tx-actions"]').first();
  await drawer.waitFor();
  await page.waitForTimeout(600);
  const recFigs = await effectFigures(page.locator('ams-drawer'));
  const b2 = fin.balanceOf(cash);
  proof.check('record: «ترحيل» on the row opens the window, not a blind post', (await fin.txn(admin, draft)).status === 'Draft', '');
  proof.check('record: «ماذا بعد؟» shows balance + 200', recFigs.length === 1 && balanceFrom(recFigs[0]) === b2 + 200, `${recFigs.join(' | ')} (balance ${b2})`);
  await tid(page, 'tx-post').click();
  await settle(page);
  proof.check('record: posted, balance moved by exactly 200', fin.balanceOf(cash) === b2 + 200, `${fin.balanceOf(cash)}`);
  await clean(s, 'record window posts', mark);

  // 5. a transfer's two lines.
  const transfer = (await must('Admin', 'POST', '/api/finance/transfers', {
    date: today, amount: 300, fromAccountId: cash, toAccountId: bank, reference: null, notes: `KPROOF-FRD تحويل ${TAG}` }, [201])).id;
  await visit(page, `/finance/transactions?tab=register&open=${transfer}`);
  await settle(page);
  mark = s.net.length;
  const tFigs = await effectFigures(page.locator('ams-drawer'));
  const [c3, k3] = [fin.balanceOf(cash), fin.balanceOf(bank)];
  proof.check('transfer: two figures, from − and to +', tFigs.length === 2 && balanceFrom(tFigs[0]) === c3 - 300 && balanceFrom(tFigs[1]) === k3 + 300, `${tFigs.join(' | ')} (${c3}, ${k3})`);
  await tid(page, 'tx-post').click();
  await settle(page);
  proof.check('transfer: both balances moved as shown', fin.balanceOf(cash) === c3 - 300 && fin.balanceOf(bank) === k3 + 300, `${fin.balanceOf(cash)}, ${fin.balanceOf(bank)}`);
  fin.assertConsistent?.('frd transfer');
  await clean(s, 'transfer posts', mark);
  log(`transfer ${transfer} (${(await fin.txn(admin, transfer)).status})`);

  // 6. PendingApproval → «ترحيل»; a system draft with no account → «أكمل البيانات» (list answer patched in the browser).
  await page.route('**/api/finance/transactions?*', async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (Array.isArray(body.items) && body.items.length >= 2) {
      body.items[0] = { ...body.items[0], status: 'PendingApproval', needsReview: false };
      body.items[1] = { ...body.items[1], status: 'Draft', accountId: null, accountNameAr: null, amount: 0, needsReview: false };
    }
    await route.fulfill({ response: res, json: body });
  });
  await visit(page, `/finance/transactions?tab=register&search=${encodeURIComponent(TAG)}`);
  await settle(page);
  const rows = tid(page, 'transactions-table').locator('tbody tr');
  const first = await rows.nth(0).innerText();
  const second = await rows.nth(1).innerText();
  proof.check('a PendingApproval row offers «ترحيل»', (await rows.nth(0).locator('[data-next="post"]').count()) === 1, first.replace(/\s+/g, ' '));
  proof.check('a system draft with no account offers «أكمل البيانات»', (await rows.nth(1).locator('[data-next="open"]').count()) === 1 && second.includes('لم يُحدَّد'), second.replace(/\s+/g, ' '));
  await page.unroute('**/api/finance/transactions?*');

  // 7. «طباعة الإيصال» opens the record window and prints from there.
  await visit(page, `/finance/transactions?tab=register&search=${encodeURIComponent(`تبرع ${TAG}`)}`);
  await settle(page);
  mark = s.net.length;
  await tid(page, 'transactions-table').locator('[data-next="print"]').first().click();
  await tid(page, 'transaction-voucher').waitFor({ state: 'attached' });
  await page.waitForTimeout(800);
  proof.check('print: the window opened', (await page.locator('ams-drawer [data-testid="tx-actions"]').count()) >= 1, '');
  proof.check('print: window.print ran once from the window', (await page.evaluate(() => window.__printed ?? 0)) === 1, '');
  await clean(s, 'print voucher', mark);
  await page.screenshot({ path: join(OUT, 'frd-register.png') });
  await s.context.close();
}
