// FRD (Finance redesign, direction C) live web proof, through the real /login, on the API of association_api's branch
// (lotfi029/association_api#89: needsAction, counterpartyNameAr, notes, pendingIn/Out, lastReconciledOn, late rows' names).
//   Data: KPROOF-FRD {tag} through the API as Admin (UTF-8 from node; nothing deleted).
//   Parts (run all, or name them: `node e2e/cloud/frd.mjs register home …`):
//     register - saved views: every fixed view's count = the list's totalCount under the same fund; a saved view is keyed per
//                user and survives a reload; «ترحيل الآن» from the create window and «ترحيل» from the record window post a
//                KPROOF document and the balance moves by exactly what «ماذا بعد؟» showed (a transfer's two lines too);
//                a PendingApproval row offers «ترحيل», a system draft with no account «أكمل البيانات» (the list answer is
//                patched in the browser: NOAPP left no way to make either through the API); «طباعة المستند» opens the
//                record window and prints from there.
//     home     - Admin: the four tiles open their forms; a queued Draft's «ترحيل» confirm shows «ماذا بعد؟» and the balance
//                moves by it; «جرد خزينة» / «مطابقة بنك» opens the window for that account; «اذهب إلى»; no chart.
//                The one-fund kitchen accountant: home with no 403. kproof.frdclerk (no role, no Loans.View - the Accountant
//                role holds it, so the kitchen accountant can't prove this): no loan row, no loans call, no 403.
//                kproof.ptyreader: /finance and the register land on /not-authorized with no 403.
//     entries  - the five views' counts = the list's X-Total-Count under the same fund; a KPROOF bill (400) shows «سجّل الدفع»;
//                paying 150 from the side window (settles mode, «ترحيل الآن») leaves 250 open, «مدفوع جزئيًا», and moves
//                the balance by 150; the open-amounts tiles and totals equal the rows.
//     accounts - the two groups' totals = the accounts list; each view's count = its rows; «بعد ترحيل المسودات» = balance + pendingIn −
//                pendingOut after a KPROOF draft; «جرد خزينة» on a safe opens the count's window for it, at the side;
//                reconciliations: «مسودات» = the API's totalCount, «بفرق» / «بلا فرق» = the approved rows by difference.
//     settings - the moved settings tabs redirect to /finance/settings and /finance/funds; the fund page opens; the report catalog's four
//                groups in order; a report says «من الحركات المُرحّلة فقط».
//     phone    - every Finance page at 1440, 820 and 390: no failed call, Arabic only, nothing scrolls sideways; at 390 a list
//                is cards (no visible table header outside the analytics), the tiles two to a row, and the record window
//                and the create window open as the bottom sheet.
//   Every step: no failed call (≥ 400), no GUID, no Latin outside dir="ltr", no foreign date.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/frd.mjs
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { api, client, must, tokenFor } from './api.mjs';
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
/** The first number in a money text («−1,250.00 ج.م.» → -1250). */
const num = (text) => {
  const m = String(text).replace(/,/g, '').match(/([\u2212-]?)\s*(\d+(?:\.\d+)?)/);
  return m ? Number(m[2]) * (m[1] ? -1 : 1) : NaN;
};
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
/** The list's own latest read of `base` since `from` (a one-row count call is not the list), re-asked for one row: its
 * total and query. Null when the list made no read. */
async function listTotal(s, from, base, sizeKey) {
  const reads = s.net.slice(from).filter((r) => r.method === 'GET' && r.status < 400 && r.path.split('?')[0] === base
    && new URL(r.path, 'http://x').searchParams.get(sizeKey) !== '1');
  const last = reads.at(-1);
  if (!last) return null;
  const url = new URL(last.path, 'http://x');
  url.searchParams.set(sizeKey, '1');
  const res = await fetch(`${client.API_URL}${url.pathname}${url.search}`, { headers: { Authorization: `Bearer ${admin}` } });
  const header = res.headers.get('x-total-count');
  const total = header !== null ? Number(header) : (await res.json()).totalCount;
  return { total, query: new URL(last.path, 'http://x').search };
}
/** Click a view chip so the list reads again: a chip already active is left by another chip first. */
async function openView(s, id, other) {
  const mark = s.net.length;
  await s.page.locator(`[data-view="${id}"]`).click();
  await settle(s.page);
  if (s.net.slice(mark).some((r) => r.method === 'GET' && !/[?&](page)?[sS]ize=1(&|$)/.test(r.path))) return mark;
  await s.page.locator(`[data-view="${other}"]`).click();
  await settle(s.page);
  const again = s.net.length;
  await s.page.locator(`[data-view="${id}"]`).click();
  await settle(s.page);
  return again;
}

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
  if (want('home')) await home();
  if (want('entries')) await entries();
  if (want('accounts')) await accounts();
  if (want('parties')) await parties();
  if (want('loans')) await loans();
  if (want('settings')) await settingsAndReports();
  if (want('phone')) await phone();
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

  // 7. «طباعة المستند» opens the record window and prints from there.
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

// ─── readers ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** A proof-made user with no role and exactly `grants` (KPROOF; created once, never deleted). */
async function ensureGrantedUser({ email, userName, nationalId, lastNameAr, grants }) {
  let emp = await client.findEmployee(admin, { email, nationalId });
  if (!emp) {
    const departments = await must('Admin', 'GET', '/api/departments');
    const department = departments.find((d) => d.isActive) ?? proof.fail('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-FRD', lastNameAr, nationalId, departmentId: department.id, hireDate: '2026-01-01',
      notes: `KPROOF frd: ${grants.join(', ')}; no role`, email }, [201]);
    emp = await client.findEmployee(admin, { email, nationalId });
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? userName, { grant: !emp.hasSystemAccess });
  for (const permission of grants) {
    const granted = lib.sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = '${permission}' and "IsGranted" and "IsActive"`);
    if (granted === '0') {
      await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF frd reader', expiresAt: null }, [200, 204]);
    }
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check(`${userName} has no role`, roles.length === 0, roles.map((r) => r.name).join(', '));
  return emp;
}
/** The permissions in `role`'s access token (the web reads the same claims). */
async function tokenPermissions(role) {
  const payload = JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8'));
  return new Set(Object.entries(payload).filter(([k]) => /permission/i.test(k)).flatMap(([, v]) => (Array.isArray(v) ? v : [v])));
}

async function home() {
  // Admin ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const s = await login(browser, 'Admin');
  const { page } = s;
  const draft = (await must('Admin', 'POST', '/api/finance/expenses', {
    date: today, amount: 75, accountId: cash, categoryId: fin.categoryId('GENERAL-EXP'), paymentMethod: null, payeeSupplierId: null,
    payeeFamilyId: null, payeeText: null, reference: null, notes: `KPROOF-FRD صرف منتظر ${TAG}` }, [201])).id;
  // An account opened 40 days ago and never reconciled: the dashboard's «بلا جرد أو مطابقة منذ 30 يومًا».
  const old = new Date(`${today}T00:00:00Z`);
  old.setUTCDate(old.getUTCDate() - 40);
  const staleName = `KPROOF-FRD بنك قديم ${TAG}`;
  await fin.createAccount(admin, { nameAr: staleName, type: 'Bank', fundId: GEN, opening: 0, date: old.toISOString().slice(0, 10), bankName: 'KPROOF', accountNumber: `${TAG}-OLD` });
  let mark = s.net.length;
  await visit(page, '/finance');
  await settle(page);
  await tid(page, 'home-queue').waitFor();
  await clean(s, 'home opens', mark);
  await page.screenshot({ path: join(OUT, 'frd-home.png') });
  proof.check('home: four tiles', (await page.locator('[data-tile]').count()) === 4, '');
  proof.check('home: no chart element', (await page.locator('canvas, ams-chart, .ams-chart, [data-chart]').count()) === 0, '');
  proof.check('home: no pending-approvals metric', !(await page.locator('main').innerText()).includes('تنتظر الاعتماد'), '');
  const go = await tid(page, 'home-go').locator('[data-go]').count();
  proof.check('home: «اذهب إلى» lists the seven Finance places', go === 7, `${go}`);

  for (const [tile, label] of [['Income', 'قبض'], ['Expense', 'صرف'], ['Transfer', 'تحويل']]) {
    await page.locator(`[data-tile="${tile}"]`).click();
    const sw = tid(page, 'tx-kind-switch');
    await sw.waitFor();
    const on = await sw.locator('[aria-pressed="true"]').innerText();
    proof.check(`tile «${label}» opens the side create window on «${label}»`, on.trim() === label, on);
    await tid(page, 'dialog-cancel').click();
    await page.waitForTimeout(300);
  }
  await page.locator('[data-tile="entry"]').click();
  await page.waitForURL(/tab=entries/);
  proof.check('tile «تسوية بسيطة» opens the entries form', new URL(page.url()).searchParams.get('tab') === 'entries', page.url());
  await visit(page, '/finance');
  await settle(page);

  // the queue: the Draft's «ترحيل» confirm, then the balance moves by «ماذا بعد؟».
  mark = s.net.length;
  const row = page.locator(`[data-attention-id="tx:${draft}"]`);
  proof.check('queue: the waiting Draft is listed', (await row.count()) === 1, '');
  await row.locator('button', { hasText: 'ترحيل' }).click();
  const dialog = tid(page, 'confirm-window');
  await dialog.waitFor();
  await page.waitForTimeout(500);
  const figs = await effectFigures(dialog);
  const before = fin.balanceOf(cash);
  proof.check('queue confirm: «ماذا بعد؟» = balance − 75', figs.length === 1 && balanceFrom(figs[0]) === before - 75, `${figs.join(' | ')} (balance ${before})`);
  await dialog.locator('ams-button', { hasText: 'ترحيل' }).click();
  await settle(page);
  proof.check('queue confirm: posted, the balance moved by 75', fin.balanceOf(cash) === before - 75 && (await fin.txn(admin, draft)).status === 'Approved', `${fin.balanceOf(cash)}`);
  proof.check('queue: the posted Draft left the queue', (await page.locator(`[data-attention-id="tx:${draft}"]`).count()) === 0, '');
  await clean(s, 'queue posts', mark);

  // The queue keeps a row for each kind that has work: an unreconciled account (ours is one) and, with late loans, the
  // late-loans row, however many documents wait.
  const dash = await must('Admin', 'GET', '/api/finance/loans/dashboard');
  if ((dash.topLate ?? []).length) {
    proof.check('queue: the late-loans row is listed', (await page.locator('[data-attention-id="loans"]').count()) === 1, '');
  } else log('queue: no late loan on this database - the late-loans row is not checked');
  // «مطابقة بنك» / «جرد خزينة» on the first account listed (the queue keeps one; ours may be behind older ones) → the
  // reconciliation create for that account.
  const acc = page.locator('[data-attention-id^="acc:"]').first();
  if (await acc.count()) {
    const name = (await acc.locator('b').first().innerText()).replace(/ (لم تُجرد|لم يُطابق) .*$/, '');
    mark = s.net.length;
    await acc.locator('button').first().click();
    await page.waitForURL(/tab=reconciliations/);
    await settle(page);
    // A new check, or the one already open on it: the window's title names the account either way.
    const picked = await page.locator('[data-testid="drawer-window"] h2').first().innerText().catch(() => '');
    proof.check('«مطابقة بنك» / «جرد خزينة» opens the window for that account', picked.includes(name), `${name} → ${picked}`);
    await clean(s, 'start reconciliation', mark);
  } else proof.fail('queue: no account to reconcile listed');
  await s.context.close();

  // the one-fund kitchen accountant ────────────────────────────────────────────────────────────────────────────────
  await fin.scopeKitchenAccountant(admin, await fin.ensureUser(admin, 'kproof.kitchenaccountant'));
  const ka = await login(browser, 'KitchenAccountant');
  mark = ka.net.length;
  await visit(ka.page, '/finance');
  await settle(ka.page);
  await clean(ka, 'home: one-fund accountant', mark);
  await ka.context.close();

  // no Loans.View: no loan row, no loans call, no 403 ─────────────────────────────────────────────────────────────
  const kaPermissions = await tokenPermissions('KitchenAccountant');
  proof.check('the kitchen accountant holds Finance.Loans.View (so a proof clerk is needed)', kaPermissions.has('Finance.Loans.View'), `${kaPermissions.size} permissions`);
  await ensureGrantedUser({
    email: 'kproof.frdclerk@local', userName: 'kproof.frdclerk', nationalId: '29001010199933', lastNameAr: 'كاتب الحسابات',
    grants: ['Finance.Dashboard.View', 'Finance.Transactions.View', 'Finance.Transactions.Create', 'Finance.Transactions.Submit', 'Finance.Funds.View', 'Finance.Funds.AllFunds'],
  });
  const fc = await login(browser, 'FrdClerk');
  mark = fc.net.length;
  await visit(fc.page, '/finance');
  await settle(fc.page);
  proof.check('clerk: no loan row', (await fc.page.locator('[data-attention-id="loans"]').count()) === 0, '');
  proof.check('clerk: no loans call', !fc.net.slice(mark).some((c) => c.path.includes('/loans')), fc.net.slice(mark).filter((c) => c.path.includes('/loans')).map((c) => c.path).join(', '));
  proof.check('clerk: no reconciliation row (no Reconciliation.Prepare)', (await fc.page.locator('[data-attention-id^="acc:"]').count()) === 0, '');
  proof.check('clerk: three tiles (no entry create)', (await fc.page.locator('[data-tile]').count()) === 3, '');
  await clean(fc, 'home: clerk without loans', mark);
  await fc.context.close();

  // the sponsorship-only reader: the hidden Finance pages land on /not-authorized, no 403 ─────────────────────────
  await ensureGrantedUser({ email: 'kproof.ptyreader@local', userName: 'kproof.ptyreader', nationalId: '29001010199911', lastNameAr: 'قارئ الكفالات', grants: ['Beneficiaries.Sponsorships.View'] });
  const pr = await login(browser, 'PtyReader');
  for (const path of ['/finance', '/finance/accounts?tab=accounts']) {
    mark = pr.net.length;
    await visit(pr.page, path);
    await settle(pr.page);
    proof.check(`ptyreader ${path} → /not-authorized`, new URL(pr.page.url()).pathname === '/not-authorized', pr.page.url());
    const forbidden = pr.net.slice(mark).filter((c) => c.status === 403);
    proof.check(`ptyreader ${path}: no 403`, forbidden.length === 0, forbidden.map((c) => c.path).join(', '));
  }
  await pr.context.close();
}

async function entries() {
  const s = await login(browser, 'Admin');
  const { page } = s;
  const bill = (await must('Admin', 'POST', '/api/finance/entries', {
    template: 'Bill', date: today, amount: 400, fundId: GEN, fromPlace: null, toPlace: null, fromCategoryId: null,
    toCategoryId: fin.categoryId('GENERAL-EXP'), partySupplierId: null, partyText: `KPROOF-FRD مورد ${TAG}`, relatedTransactionId: null,
    sourceEntryId: null, description: `KPROOF-FRD فاتورة ${TAG}`, reason: null, reference: null }, [201])).id;
  await must('Admin', 'POST', `/api/finance/entries/${bill}/submit`, undefined, [204]);
  let mark = s.net.length;
  await visit(page, '/finance/transactions?tab=entries');
  await settle(page);
  await tid(page, 'saved-views').waitFor();
  await clean(s, 'entries opens', mark);

  // Each chip = the total of the very read the list makes for it (not a query rebuilt here).
  const VIEWS = ['open', 'all', 'drafts', 'bills', 'owed'];
  for (const id of VIEWS) {
    const from = await openView(s, id, id === 'all' ? 'drafts' : 'all');
    const shown = num(await page.locator(`[data-view="${id}"] [data-testid="view-count"]`).innerText());
    const listed = await listTotal(s, from, '/api/finance/entries', 'pageSize');
    proof.check(`entries view «${id}» count = the list's own total`, listed !== null && shown === listed.total, `chip ${shown}, list ${listed?.total} (${listed?.query})`);
  }

  await page.locator('[data-view="bills"]').click();
  await settle(page);
  const row = tid(page, 'entries-table').locator('tbody tr', { hasText: `KPROOF-FRD فاتورة ${TAG}` }).first();
  proof.check('an open bill offers «سجّل الدفع»', (await row.locator('[data-next="pay"]').count()) === 1, (await row.innerText()).replace(/\s+/g, ' '));
  mark = s.net.length;
  await row.locator('[data-next="pay"]').click();
  await tid(page, 'settles-banner').waitFor();
  const create = tid(page, 'transaction-create');
  await pickAccount(create, cashName);
  await fill(create, 'المبلغ', '150');
  await page.waitForTimeout(400);
  const before = fin.balanceOf(cash);
  await tid(page, 'quick-second').click();
  await settle(page);
  const open = Number(lib.sql1(`select coalesce("OpenAmount", -1) from fin."SimpleEntries" where "Id" = '${bill}'`));
  proof.check('paying 150 leaves 250 open', open === 250, `${open}`);
  proof.check('…and the balance moved by 150', fin.balanceOf(cash) === before - 150, `${before} → ${fin.balanceOf(cash)}`);
  await page.locator('[data-view="all"]').click();
  await settle(page);
  const after = tid(page, 'entries-table').locator('tbody tr', { hasText: `KPROOF-FRD فاتورة ${TAG}` }).first();
  const text = (await after.innerText()).replace(/\s+/g, ' ');
  proof.check('the row reads «مدفوع جزئيًا» with 250 left', text.includes('مدفوع جزئيًا') && text.includes('250.00'), text);
  fin.assertBalanced('frd settle');
  await clean(s, 'entries settle', mark);
  await page.screenshot({ path: join(OUT, 'frd-entries.png') });

  // open amounts: tiles and totals = the rows.
  mark = s.net.length;
  await visit(page, '/finance/transactions?tab=open');
  await settle(page);
  const weOwe = await api('Admin', 'GET', '/api/finance/entries/open?side=weOwe');
  const owed = await api('Admin', 'GET', '/api/finance/entries/open?side=owedToUs');
  const sum = (rows) => Math.round(rows.reduce((t, r) => t + r.openAmount, 0) * 100) / 100;
  const tile = async (key) => num(await page.locator(`[data-kpi="${key}"] .ams-kpi__value`).innerText());
  proof.check('«علينا» tile = the open bills', (await tile('weOwe')) === sum(weOwe.data), `${await tile('weOwe')} / ${sum(weOwe.data)}`);
  proof.check('«لنا» tile = the open amounts owed to us', (await tile('owed')) === sum(owed.data), `${await tile('owed')} / ${sum(owed.data)}`);
  proof.check('the net tile', (await tile('net')) === Math.abs(Math.round((sum(owed.data) - sum(weOwe.data)) * 100) / 100), `${await tile('net')}`);
  if (weOwe.data.length) proof.check('the weOwe total row', num(await tid(page, 'open-weowe-total').innerText()) === sum(weOwe.data), '');
  await clean(s, 'open amounts', mark);
  await s.context.close();
}

async function accounts() {
  const s = await login(browser, 'Admin');
  const { page } = s;
  await must('Admin', 'POST', '/api/finance/expenses', {
    date: today, amount: 50, accountId: cash, categoryId: fin.categoryId('GENERAL-EXP'), paymentMethod: null, payeeSupplierId: null,
    payeeFamilyId: null, payeeText: null, reference: null, notes: `KPROOF-FRD مسودة حساب ${TAG}` }, [201]);
  let mark = s.net.length;
  await visit(page, '/finance/accounts?tab=accounts');
  await settle(page);
  await tid(page, 'accounts-table').waitFor();
  await clean(s, 'accounts opens', mark);

  const list = (await must('Admin', 'GET', '/api/finance/accounts'));
  const active = list.filter((a) => a.isActive);
  const sum = (rows) => Math.round(rows.reduce((t, r) => t + r.balance, 0) * 100) / 100;
  const total = async (type) => num(await page.locator(`[data-group="${type}"] [data-testid="group-total"]`).innerText());
  proof.check('«الخزائن» total = the safes', (await total('Cash')) === sum(list.filter((a) => a.type === 'Cash')), `${await total('Cash')}`);
  proof.check('«البنوك» total = the banks', (await total('Bank')) === sum(list.filter((a) => a.type === 'Bank')), `${await total('Bank')}`);
  // A cash box is due from the 7th day after its last count, a bank past 30 days; the view's count and rows are below.
  const daysAgo = (n) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  const stale = active.filter((a) => !a.lastReconciledOn || (a.type === 'Cash' ? a.lastReconciledOn <= daysAgo(7) : a.lastReconciledOn < daysAgo(30)));
  proof.check('each due account is marked, and no other', (await tid(page, 'account-due').count()) === stale.length, `${await tid(page, 'account-due').count()} / ${stale.length}`);
  const expected = { all: list.length, cash: list.filter((a) => a.type === 'Cash').length, bank: list.filter((a) => a.type === 'Bank').length, stale: stale.length, inactive: list.filter((a) => !a.isActive).length };
  for (const [id, n] of Object.entries(expected)) {
    const chip = page.locator(`[data-view="${id}"]`);
    await chip.click();
    await page.waitForTimeout(200);
    const shown = num(await chip.locator('[data-testid="view-count"]').innerText());
    const rows = await tid(page, 'accounts-table').locator('tbody tr').count().catch(() => 0);
    proof.check(`accounts view «${id}» count = its rows`, shown === n && (n === 0 || rows === n), `chip ${shown}, rows ${rows}, list ${n}`);
  }

  // the window: «بعد ترحيل المسودات».
  await page.locator('[data-view="all"]').click();
  mark = s.net.length;
  await visit(page, `/finance/accounts?tab=accounts&open=${cash}`);
  await settle(page);
  const d = await must('Admin', 'GET', `/api/finance/accounts/${cash}`);
  const after = num(await tid(page, 'account-after-drafts').locator('b').innerText());
  proof.check('«بعد ترحيل المسودات» = balance + pendingIn − pendingOut', after === Math.round((d.balance + d.pendingIn - d.pendingOut) * 100) / 100 && d.pendingOut >= 50, `${after} (balance ${d.balance}, in ${d.pendingIn}, out ${d.pendingOut})`);
  await clean(s, 'account window', mark);
  await page.screenshot({ path: join(OUT, 'frd-account-window.png') });

  // «جرد خزينة» on the safe's row → the count's window for it, at the side, over the same list.
  await visit(page, `/finance/accounts?tab=accounts`);
  await settle(page);
  await page.locator('.frd-tools__search input').fill(cashName);
  await page.waitForTimeout(300);
  mark = s.net.length;
  await tid(page, 'accounts-table').locator('tbody tr', { hasText: cashName }).locator('[data-next="reconcile"]').click();
  await page.waitForURL(/check=/);
  await settle(page);
  const create = tid(page, 'reconciliation-create');
  await create.waitFor();
  const picked = await create.locator('select').first().evaluate((el) => el.selectedOptions[0]?.textContent ?? '');
  proof.check('«جرد خزينة» opens the cash count for that safe', picked.includes(cashName), picked);
  proof.check('…in the side window', (await page.locator('[data-testid="drawer-window"] [data-testid="reconciliation-create"]').count()) === 1, '');
  await tid(page, 'dialog-cancel').click();
  await clean(s, 'start cash count', mark);

  // reconciliations views. The KPROOF statements live in a fund of this run: an approved reconciliation locks its fund's
  // entries up to its date (EntryRules.DateRuleAsync), so none touches the general fund other proofs post to. The run
  // fund holds one matched statement and one draft, which the header-fund check below counts exactly.
  const runFund = (await must('Admin', 'POST', '/api/finance/funds', { code: `FRDW${TAG}`.slice(0, 20), nameAr: `KPROOF-FRD صندوق ${TAG}`, notes: null }, [201])).id;
  const statement = async (n, approve) => {
    const acc = await fin.createAccount(admin, { nameAr: `KPROOF-FRD بنك مطابقة ${n} ${TAG}`, type: 'Bank', fundId: runFund, opening: 0, bankName: 'KPROOF', accountNumber: `${TAG}-R${n}` });
    const r = await must('Admin', 'POST', '/api/finance/reconciliations', { accountId: acc, kind: 'BankStatement', asOfDate: today, notes: `KPROOF-FRD مطابقة ${n} ${TAG}` }, [201]);
    const id = r.id ?? r;
    await must('Admin', 'PUT', `/api/finance/reconciliations/${id}/statement-balance`, { statementBalance: 0 }, [204]);
    if (approve) await must('Admin', 'POST', `/api/finance/reconciliations/${id}/submit`, { reason: null }, [200, 204]);
  };
  await statement(1, true);
  await statement(2, false);
  await visit(page, '/finance/accounts?tab=reconciliations');
  await settle(page);
  mark = s.net.length;
  const drafts = (await must('Admin', 'GET', '/api/finance/reconciliations?status=Draft&page=1&size=1')).totalCount;
  const approved = (await must('Admin', 'GET', '/api/finance/reconciliations?status=Approved&page=1&size=200')).items;
  const expect = { drafts, diff: approved.filter((r) => r.difference !== null && r.difference !== 0).length, matched: approved.filter((r) => r.difference === 0).length };
  for (const [id, n] of Object.entries(expect)) {
    const chip = page.locator(`[data-view="${id}"]`);
    await chip.click();
    await settle(page);
    const shown = num(await chip.locator('[data-testid="view-count"]').innerText());
    proof.check(`reconciliations view «${id}» count`, shown === n, `chip ${shown}, api ${n}`);
  }
  proof.check('the KPROOF matched statement counts in «بلا فرق»', expect.matched >= 1, `${expect.matched}`);
  await clean(s, 'reconciliations views', mark);

  // The header fund narrows the chips and the list alike (the reconciliations API takes no fund: FRD-R3 counts the
  // picked fund's rows on the client). The run fund: 2 in all, 1 draft, 0 with a difference, 1 matched.
  mark = s.net.length;
  await page.locator('#app-shell-fund-scope').selectOption(runFund);
  await settle(page);
  const inFund = { all: 2, drafts: 1, diff: 0, matched: 1 };
  for (const [id, n] of Object.entries(inFund)) {
    const chip = page.locator(`[data-view="${id}"]`);
    await chip.click();
    await settle(page);
    const badge = chip.locator('[data-testid="view-count"]');
    const shown = (await badge.count()) ? num(await badge.innerText()) : NaN;
    const rows = await tid(page, 'reconciliations-table').locator('tbody tr', { hasText: 'KPROOF-FRD' }).count();
    proof.check(`header fund: view «${id}» counts ${n}, and the list shows ${n}`, shown === n && rows === n, `chip ${shown}, rows ${rows}`);
  }
  await page.locator('#app-shell-fund-scope').selectOption('all');
  await settle(page);
  await clean(s, 'reconciliations header fund', mark);
  await s.context.close();
}

// W5 parties restyle: each view's count = the list's X-Total-Count for that view; «كشف حساب» opens the statement; the
// window band; the page makes one list call; the sponsorship-only reader sees «—» for every amount.
async function parties() {
  const s = await login(browser, 'Admin');
  const { page } = s;
  let mark = s.net.length;
  await visit(page, '/finance/transactions?tab=parties');
  await settle(page);
  await tid(page, 'saved-views').waitFor();
  await clean(s, 'parties opens', mark);
  const listCalls = s.net.slice(mark).filter((r) => r.method === 'GET' && r.path.split('?')[0] === '/api/finance/party-accounts');
  proof.check('parties: one list call (the counts read /facets)', listCalls.length === 1, listCalls.map((c) => c.path).join(' | '));
  proof.check('parties: three tiles', (await page.locator('.ams-kpi__value').count()) === 3, '');

  const VIEWS = { all: '', sponsors: 'type=Sponsor', families: 'type=Family', association: 'type=Association', waiting: 'hasWaiting=true' };
  for (const [id, q] of Object.entries(VIEWS)) {
    const chip = page.locator(`[data-view="${id}"]`);
    await chip.click();
    await settle(page);
    const shown = num(await chip.locator('[data-testid="view-count"]').innerText());
    const res = await fetch(`${client.API_URL}/api/finance/party-accounts?${q}${q ? '&' : ''}page=0&pageSize=1`, { headers: { Authorization: `Bearer ${admin}` } });
    const listed = Number(res.headers.get('x-total-count'));
    proof.check(`parties view «${id}» count = the list's X-Total-Count`, shown === listed, `chip ${shown}, list ${listed} (${q || 'all'})`);
    const pills = await tid(page, 'party-table').locator('tbody tr ams-pill').allInnerTexts().catch(() => []);
    if (id === 'sponsors') proof.check('…the sponsors view lists sponsors only', pills.length > 0 && pills.filter((t) => t.trim() === 'كفيل').length >= Math.min(listed, 20), `${pills.length}`);
  }

  // «كشف حساب» on a sponsor row with an account → the statement window.
  await page.locator('[data-view="sponsors"]').click();
  await settle(page);
  const btn = tid(page, 'party-table').locator('[data-testid="party-row-statement"]').first();
  if (await btn.count()) {
    mark = s.net.length;
    await btn.click();
    await tid(page, 'party-statement-window').waitFor();
    await settle(page);
    proof.check('«كشف حساب» opens the statement', page.url().includes('view=statement'), page.url());
    await clean(s, 'row statement', mark);
    await page.keyboard.press('Escape');
    await settle(page);
    // the window band.
    const id = new URL(page.url()).searchParams.get('open') ?? (await must('Admin', 'GET', '/api/finance/party-accounts?type=Sponsor&hasWaiting=false&page=0&pageSize=50')).find((r) => r.id)?.id;
    const any = (await must('Admin', 'GET', '/api/finance/party-accounts?type=Sponsor&page=0&pageSize=50')).find((r) => r.id);
    mark = s.net.length;
    await visit(page, `/finance/transactions?tab=parties&open=${any.id}`);
    const w = tid(page, 'party-account-window');
    await w.waitFor();
    await settle(page);
    const band = await w.locator('.party-band').innerText();
    const d = await must('Admin', 'GET', `/api/finance/party-accounts/${any.id}`);
    proof.check('the window band: «حساب كفيل» and the balance', band.includes('حساب كفيل') && num(await w.locator('.party-band__value').first().innerText()) === d.balance, `${band.replace(/\s+/g, ' ')} / ${d.balance}`);
    await clean(s, 'party window', mark);
    await page.screenshot({ path: join(OUT, 'frd-party-window.png') });
    void id;
  } else proof.fail('parties: no sponsor with an account to open');
  await s.context.close();

  // the sponsorship-only reader: every amount «—».
  const r = await login(browser, 'PtyReader');
  mark = r.net.length;
  await visit(r.page, '/finance/transactions?tab=parties');
  await settle(r.page);
  await tid(r.page, 'party-table').waitFor();
  await clean(r, 'reader: parties', mark);
  const kpis = await r.page.locator('.ams-kpi__value').allInnerTexts();
  const amounts = await tid(r.page, 'party-table').locator('tbody .frd-amount').allInnerTexts();
  proof.check('reader: the tiles and every amount are «—»', kpis.every((k) => k.trim() === '—') && amounts.length > 0 && amounts.every((t) => t.trim() === '—'), `${kpis.join('|')} / ${amounts.slice(0, 5).join('|')}`);
  const counts = await r.page.locator('[data-testid="view-count"]').allInnerTexts();
  proof.check('reader: the views still count (no money in a count)', counts.length >= 5, counts.join('|'));
  await r.context.close();
}

// W6 loans: the dashboard (four tiles, the late and centre tables, no chart), the list's views = X-Total-Count and its next
// step, the window band and the paid run collapsed, collections' views and tiles, the collection form in the side window.
async function loans() {
  const LOAN_FUND = fin.FUND.loan();
  const center = (await must('Admin', 'POST', '/api/finance/loans/centers', { nameAr: `KPROOF-FRD مركز ${TAG}` }, [201])).id;
  const village = (await must('Admin', 'POST', '/api/finance/loans/villages', { centerId: center, nameAr: `KPROOF-FRD قرية ${TAG}` }, [201])).id;
  const project = (await must('Admin', 'POST', '/api/finance/loans/projects', { nameAr: `KPROOF-FRD مشروع ${TAG}` }, [201])).id;
  const product = (await must('Admin', 'POST', '/api/finance/loans/products', { nameAr: `KPROOF-FRD تمويل ${TAG}`, amount: 12000, discountRate: 0.1, months: 12, notes: null }, [201])).id;
  const acct = await fin.createAccount(admin, { nameAr: `KPROOF-FRD خزينة القرض ${TAG}`, fundId: LOAN_FUND, opening: 0 });
  const gift = (await must('Admin', 'POST', '/api/finance/incomes', { date: today, amount: 30000, accountId: acct, categoryId: fin.categoryId('LOAN-DONATIONS'),
    paymentMethod: null, sourceSupplierId: null, sourceText: 'KPROOF', reference: null, notes: `KPROOF-FRD قرض ${TAG}`, kitchenId: null, seasonId: null }, [201])).id;
  await must('Admin', 'POST', `/api/finance/transactions/${gift}/submit`, undefined, [204]);
  const nid = (k) => `2${String(parseInt(TAG, 36) % 1e9).padStart(9, '0')}${String(k).padStart(4, '0')}`;
  const borrower = async (k) => (await must('Admin', 'POST', '/api/finance/borrowers', { fullName: `KPROOF-FRD مستفيد ${k} ${TAG}`, nationalId: nid(k),
    phone: null, centerId: center, villageId: village, familyId: null, notes: null }, [201])).id;
  const register = async (b) => (await must('Admin', 'POST', '/api/finance/loans', { borrowerId: b, newBorrower: null, productId: product, projectId: project,
    registrationDate: today, executionDateOverride: null, guarantor: null, notes: null }, [201])).id;
  const active = await register(await borrower(1));
  const pay = await must('Admin', 'POST', `/api/finance/loans/${active}/payout`, { accountId: acct, date: null, method: null, reference: null }, [200, 201]);
  await must('Admin', 'POST', `/api/finance/transactions/${pay.transactionId}/submit`, undefined, [204]).catch(() => {});
  for (let k = 0; k < 2; k++) {
    const c = await must('Admin', 'POST', `/api/finance/loans/${active}/collections`, { date: today, amount: 900, accountId: acct, method: null, notes: null }, [200, 201]);
    await must('Admin', 'POST', `/api/finance/transactions/${c.transactionId}/submit`, undefined, [204]).catch(() => {});
  }
  const draft = await register(await borrower(2));
  const paidN = (await must('Admin', 'GET', `/api/finance/loans/${active}`)).schedule.filter((i) => i.state === 'Paid').length;
  log(`loans ${TAG}: active ${active} (${paidN} installments paid; a collection posts at once), draft ${draft}`);

  const s = await login(browser, 'Admin');
  const { page } = s;
  let mark = s.net.length;
  await visit(page, '/finance/loans?tab=dashboard');
  await settle(page);
  await tid(page, 'dash-overall').waitFor();
  await clean(s, 'loans dashboard', mark);
  const dash = await must('Admin', 'GET', '/api/finance/loans/dashboard');
  proof.check('dashboard: four tiles', (await tid(page, 'dash-overall').locator('ams-stat-card').count()) === 4, '');
  proof.check('dashboard: «إجمالي المحصل» = the API', num(await tid(page, 'k-collected').innerText().then((t) => t.split('\n').find((l) => /\d/.test(l)) ?? t)) === dash.overall.collected, `${dash.overall.collected}`);
  proof.check('dashboard: the late table = topLate', (await tid(page, 'dash-top-late').locator('tbody tr:not(:has(.empty))').count()) === dash.topLate.length, `${dash.topLate.length}`);
  proof.check('dashboard: the centre table = byCenter, «الإنجاز» a percentage', (await tid(page, 'dash-centers').locator('tbody tr').count()) === dash.byCenter.length
    && (await tid(page, 'dash-centers-total').innerText()).includes('٪'), `${dash.byCenter.length}`);
  proof.check('dashboard: no chart', (await page.locator('main svg:not(.ams-icon):not([aria-hidden="true"]), main canvas, .bars, .hbars, [data-testid="dash-months"]').count()) === 0, '');
  await page.screenshot({ path: join(OUT, 'frd-loans-dashboard.png') });

  // the list: views = X-Total-Count; the Active row offers «تحصيل قسط», the Draft «أكمل القرض».
  mark = s.net.length;
  await visit(page, '/finance/loans?tab=loans');
  await settle(page);
  await tid(page, 'saved-views').waitFor();
  await clean(s, 'loans list', mark);
  const VIEWS = { all: '', regular: 'status=Regular', late: 'status=Late', drafts: 'lifecycle=Draft', paid: 'status=Paid' };
  for (const [id, q] of Object.entries(VIEWS)) {
    const chip = page.locator(`[data-view="${id}"]`);
    await chip.click();
    await settle(page);
    const shown = num(await chip.locator('[data-testid="view-count"]').innerText());
    const res = await fetch(`${client.API_URL}/api/finance/loans?${q}${q ? '&' : ''}page=0&pageSize=1`, { headers: { Authorization: `Bearer ${admin}` } });
    proof.check(`loans view «${id}» count = the list's X-Total-Count`, shown === Number(res.headers.get('x-total-count')), `chip ${shown}, list ${res.headers.get('x-total-count')}`);
  }
  await page.locator('[data-view="all"]').click();
  await settle(page);
  await page.locator('.filters input[placeholder^="الاسم أو الرقم القومي"]').fill(`KPROOF-FRD مستفيد 1 ${TAG}`);
  await page.waitForTimeout(700);
  await settle(page);
  proof.check('the Active loan offers «تحصيل قسط»', (await tid(page, 'loans-table').locator('tbody tr').first().locator('[data-next="collect"]').count()) === 1, '');
  await page.locator('.filters input[placeholder^="الاسم أو الرقم القومي"]').fill(`KPROOF-FRD مستفيد 2 ${TAG}`);
  await page.waitForTimeout(700);
  await settle(page);
  proof.check('the Draft loan offers «أكمل القرض»', (await tid(page, 'loans-table').locator('tbody tr').first().locator('[data-next="open"]').innerText().catch(() => '')).includes('أكمل القرض'), '');

  // the window: the band and the paid run as one row.
  mark = s.net.length;
  await visit(page, `/finance/loans?tab=loans&open=${active}`);
  await settle(page);
  await tid(page, 'loan-head').waitFor();
  await page.getByRole('tab', { name: 'الأقساط', exact: true }).click();
  await page.waitForTimeout(300);
  const run = tid(page, 'schedule-paid-run');
  proof.check(`the window: the ${paidN} paid installments are one row «1–${paidN}»`, paidN >= 2 && (await run.count()) === 1 && (await run.innerText()).includes(`1–${paidN}`), (await run.innerText().catch(() => '')).replace(/\s+/g, ' '));
  proof.check(`…and ${13 - paidN} rows in all (1 run + ${12 - paidN})`, (await tid(page, 'loan-schedule').locator('tbody tr').count()) === 13 - paidN, '');
  await tid(page, 'schedule-expand').click();
  await page.waitForTimeout(300);
  proof.check('«عرض كل الأقساط» lists all 12', (await tid(page, 'loan-schedule').locator('tbody tr').count()) === 12, '');
  await clean(s, 'loan window', mark);
  await page.screenshot({ path: join(OUT, 'frd-loan-window.png') });

  // collections: views = totalCount; the drafts tile; the draft offers «ترحيل»; the head opens the side window.
  mark = s.net.length;
  await visit(page, '/finance/loans?tab=collections');
  await settle(page);
  await tid(page, 'saved-views').waitFor();
  await clean(s, 'collections', mark);
  for (const id of ['all', 'month', 'drafts', 'review']) {
    const from = await openView(s, id, id === 'all' ? 'month' : 'all');
    const shown = num(await page.locator(`[data-view="${id}"] [data-testid="view-count"]`).innerText());
    const listed = await listTotal(s, from, '/api/finance/loans/collections', 'pageSize');
    const total = listed?.total ?? NaN;
    proof.check(`collections view «${id}» count = the list's own total`, shown === total, `chip ${shown}, list ${total} (${listed?.query})`);
    if (id === 'drafts') {
      proof.check('«مسودات تحصيل» tile = the drafts count', num(await page.locator('[data-kpi="drafts"] .ams-kpi__value').innerText()) === total, '');
      // NOAPP: a collection posts at once, so a Draft is only a pre-NOAPP leftover; a posted row has no next step.
      if (total > 0) proof.check('a draft collection offers «ترحيل»', (await tid(page, 'collections-table').locator('tbody tr').first().locator('[data-next="post"]').count()) === 1, '');
    }
    if (id === 'all') {
      proof.check('posted collections have no next step', (await tid(page, 'collections-table').locator('tbody tr', { hasText: `KPROOF-FRD مستفيد 1 ${TAG}` }).locator('[data-next]').count()) === 0, '');
    }
  }
  await tid(page, 'collections-collect').click();
  await tid(page, 'collect-dialog').waitFor();
  proof.check('«تحصيل قسط» opens the collection form in the side window', (await page.locator('ams-drawer [data-testid="collect-dialog"]').count()) === 1, '');
  await page.screenshot({ path: join(OUT, 'frd-collect-side.png') });
  await page.keyboard.press('Escape');
  await clean(s, 'collect side window', mark);
  await s.context.close();
}

// W7: the Finance settings page and its redirects; the report catalog's four groups and the «approved only» line.
async function settingsAndReports() {
  const s = await login(browser, 'Admin');
  const { page } = s;
  let mark = s.net.length;
  for (const [old, tab] of [['/settings?s=categories', 'categories'], ['/settings?s=finance', 'settings'], ['/finance/settings', 'categories']]) {
    await visit(page, old);
    await settle(page);
    const url = new URL(page.url());
    proof.check(`${old} → /finance/settings?tab=${tab}`, url.pathname === '/finance/settings' && url.searchParams.get('tab') === tab, page.url());
  }
  for (const old of ['/settings?s=funds', '/finance/settings?tab=funds', '/finance/funds']) {
    await visit(page, old);
    await settle(page);
    const url = new URL(page.url());
    proof.check(`${old} → /finance/funds`, url.pathname === '/finance/funds' && !url.search && (await page.locator('app-funds-list-page').count()) === 1, page.url());
  }
  await clean(s, 'settings redirects', mark);
  await visit(page, '/settings');
  await settle(page);
  const sections = await page.locator('[data-side-tab], [data-tab-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab-id')).filter(Boolean));
  proof.check('/settings no longer lists the Finance sections', !sections.some((id) => ['funds', 'categories', 'finance'].includes(id)), sections.join(', '));
  // the fund window's «فتح كصفحة» still opens the fund's page.
  mark = s.net.length;
  await visit(page, `/finance/funds/${GEN}`);
  await settle(page);
  proof.check('the fund page opens (its list tab is ffund/funds)', page.url().includes(`/finance/funds/${GEN}`) && !page.url().includes('not-authorized'), page.url());
  await clean(s, 'fund page', mark);

  mark = s.net.length;
  await visit(page, '/reports?m=finance');
  await settle(page);
  const groups = await page.locator('[data-section="finance"] .rcat__group').allInnerTexts();
  proof.check('the finance catalog lists the four groups in order', groups.join('|') === 'الصناديق والحسابات|الإيرادات والمصروفات|الكفلاء والمستفيدون|القرض الحسن', groups.join('|'));
  await visit(page, '/reports?m=finance&r=balances');
  await settle(page);
  proof.check('a report says «من الحركات المُرحّلة فقط»', (await tid(page, 'report-basis').innerText().catch(() => '')).trim() === 'من الحركات المُرحّلة فقط', '');
  await clean(s, 'reports', mark);
  await page.screenshot({ path: join(OUT, 'frd-report.png') });
  await s.context.close();
}

async function phone() {
  const PAGES = [
    '/finance', '/finance/transactions?tab=register', '/finance/transactions?tab=entries', '/finance/transactions?tab=open',
    '/finance/transactions?tab=parties', '/finance/accounts?tab=accounts', '/finance/accounts?tab=reconciliations',
    '/finance/loans?tab=dashboard', '/finance/loans?tab=loans', '/finance/loans?tab=collections', '/finance/loans?tab=setup',
    '/finance/funds', '/finance/settings?tab=categories', '/finance/settings?tab=settings', '/reports?m=finance',
  ];
  for (const width of [1440, 820, 390]) {
    const s = await login(browser, 'Admin', { viewport: { width, height: width === 390 ? 844 : 900 } });
    const { page } = s;
    for (const path of PAGES) {
      const mark = s.net.length;
      await visit(page, path);
      await settle(page);
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => {
        const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        // a header row of a table that is not the analytics' small table (fits at 390) and not the card mode.
        const heads = [...document.querySelectorAll('main table thead')].filter(visible)
          .filter((h) => !h.closest('table').matches('.ams-cards-phone') && !h.closest('[data-testid="loan-analytics"], .analytics'));
        const tiles = [...document.querySelectorAll('main .ams-kpi, main ams-stat-card, main .tile, main [data-kpi], main .ams-tiles__tile')].filter(visible)
          .map((e) => Math.round(e.getBoundingClientRect().width));
        return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, heads: heads.length, tiles };
      });
      proof.check(`${path} @${width}: nothing scrolls sideways`, m.sw <= m.iw, `${m.sw}/${m.iw}`);
      if (width === 390) {
        proof.check(`${path} @390: lists are cards`, m.heads === 0, `${m.heads} table header(s)`);
        proof.check(`${path} @390: tiles two to a row at most`, m.tiles.every((w) => w <= m.iw / 2 + 4 || m.tiles.length === 1) || m.tiles.length === 0, m.tiles.join(','));
      }
      await clean(s, `${path} @${width}`, mark);
    }
    if (width === 390) {
      const vp = page.viewportSize();
      const sheet = async (label) => {
        const w = page.locator('[data-testid="drawer-window"]');
        await w.waitFor({ timeout: 15000 });
        await page.waitForTimeout(400);
        const b = await w.boundingBox();
        proof.check(`${label} @390: a bottom sheet`, !!b && Math.abs(b.x) <= 1 && Math.abs(b.width - vp.width) <= 1 && Math.abs(b.y + b.height - vp.height) <= 1, JSON.stringify(b));
      };
      let mark = s.net.length;
      await visit(page, `/finance/transactions?tab=register&open=${seed}`);
      await settle(page);
      await sheet('the record window');
      await clean(s, 'record sheet', mark);
      await page.screenshot({ path: join(OUT, 'frd-phone-record.png') });
      mark = s.net.length;
      await visit(page, '/finance/transactions?tab=register');
      await settle(page);
      await page.getByRole('button', { name: 'قبض', exact: true }).first().click();
      await sheet('the create window');
      await clean(s, 'create sheet', mark);
      await page.screenshot({ path: join(OUT, 'frd-phone-create.png') });
      await visit(page, '/finance');
      await settle(page);
      await page.screenshot({ path: join(OUT, 'frd-phone-home.png') });
    }
    await s.context.close();
  }
}
