// «الخزائن والبنوك», the count and the bank check, each in one window (ticket 151): live web proof, through the real
// /login, on desktop and phone.
//   Needs the API's ticket 135 (an account's statement and a check's candidates hold every movement on the account).
//   Data: KPROOF-AW {tag} through the API (UTF-8 from node; nothing deleted), in a fund of this run: an approved check locks
//   the entries of its fund, so none touches the general fund. Each width has its own accounts.
//   First, one width after the other (they read the whole list, so nothing else may change it):
//   1  the two groups and their totals = the API's accounts; each box and bank that is due is marked, and no other
//   2  the finance home counts the cash boxes not counted for 7 days, and its first account row is one of them
//   Then both widths at once, each on its own accounts:
//   3  «جرد خزينة» with no difference, pressed twice at once: one check, one submit, no reason asked
//   4  «جرد خزينة» with a difference: said in words while typing, no save without a reason, dated on the count's day
//   5  a count left half way: the same amount is there again, for another user too, who sees who started it and ends it
//   6  «مطابقة بنك»: the lock sentence, every box ticked, one unticked; closed half way and opened again as it was; the
//      difference is dated on the statement's date; the unticked movement, and only it, is in the next check
//   7  an account's window: every movement, two pages, the first row's running balance = the balance; a row opens its document
//   8  an account opened, edited and stopped; one with money in it is refused with the API's sentence
//   9  a check cancelled; the old addresses of a check and of an account still open them
//   10 an account checked today: no button on its row, «جُردت اليوم» / «طوبقت حتى اليوم» in its window, and neither the old
//      address of its count nor the general «جرد خزينة» leads to a form for it
//   11 a day the API refuses is said before any figure; a date, a note or a reason is not dropped without asking
//   12 the count by denomination: a card per denomination on the phone, each box a finger high
//   13 a user who may only read: no button that changes anything, no failed call
//   Every session: no failed call (≥ 400) but the refusals asked for, no GUID, no Latin outside dir="ltr", no foreign date,
//   nothing scrolls sideways, no serious axe finding; on the phone the main button is on screen at the bottom.
//   Not proved here: a movement of a fund the user may not see. An account whose movements belong to two funds can't be made
//   through the API: movement-view.spec.ts, accounts.spec.ts and reconciliation-drawer.spec.ts have that row.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/accwin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, plainText, Proof, readUntil, settled, visit } from './login.mjs';
import { newTag, today } from './r2lib.mjs';

const proof = new Proof('accwin');
const TAG = newTag('AW');
const FM = 'FinanceManager';
const READER = 'AccountsReader';
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const R = '/api/finance/reconciliations';
const ACC = '/api/finance/accounts';
const T = '/api/finance/transactions';
const LONG_MOVES = 23;
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const press = (scope, id) => tid(scope, id).locator('button').click();
const flat = (text) => plainText(text).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
const words = async (scope, id) => flat(await tid(scope, id).first().innerText());
const round = (n) => Math.round(n * 100) / 100;
const figure = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const shownDate = (iso) => iso.split('-').reverse().join('/');
const day = (n) => lib.dayOffset(n);
const win = (page) => tid(page, 'drawer-window').first();
const typed = (page) => tid(page, 'check-typed').locator('input');
const balanceOf = async (id) => (await must('Admin', 'GET', `${ACC}/${id}`)).balance;
const checksOf = async (accountId) => (await must('Admin', 'GET', `${R}?accountId=${accountId}&page=1&size=50`)).items;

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

/** The main button is on screen whatever the window's body holds. */
async function mainAtBottom(page, label) {
  await page.waitForTimeout(400); // the opening motion
  const m = await win(page).evaluate((w) => {
    const [body, button] = [w.querySelector('.ams-drawer__body'), w.querySelector('[data-testid="check-save"] button')].map((e) => e.getBoundingClientRect());
    return { bodyEnd: body.bottom, top: button.top, bottom: button.bottom, height: button.height, screen: window.innerHeight };
  });
  proof.check(`${label}: the main button is under the content, on screen`, m.top >= m.bodyEnd - 1 && m.bottom <= m.screen, JSON.stringify(m));
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The user with no role who may read the accounts and their checks, on every fund (KPROOF; created once, never deleted). */
async function ensureReader() {
  const admin = await tokenFor('Admin');
  const user = { email: 'kproof.accountsreader@local', nationalId: '29001010199988' };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    if (!department) throw new Error('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-AW', lastNameAr: 'قارئ الخزائن', nationalId: user.nationalId, departmentId: department.id, hireDate: '2026-01-01',
      notes: 'KPROOF accwin: reads the accounts and their checks, no role', email: user.email,
    });
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? 'kproof.accountsreader', { grant: !emp.hasSystemAccess });
  const map = await must('Admin', 'GET', `/api/employees/${emp.id}/permissions/map`);
  for (const permission of ['Finance.Accounts.View', 'Finance.Reconciliation.View', 'Finance.Reports.View', 'Finance.Funds.View', 'Finance.Funds.AllFunds']) {
    if (map.permissions.find((p) => p.permission === permission)?.overrideState === 'Granted') continue;
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF accwin: the accounts reader', expiresAt: null });
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check('the accounts reader has no role', roles.length === 0, roles.map((r) => r.name).join(', '));
}

async function makeData() {
  const fin = await finlib();
  const admin = await tokenFor('Admin');
  const fund = (await must('Admin', 'POST', '/api/finance/funds', { code: `${TAG}`.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20), nameAr: `KPROOF-AW صندوق ${TAG}`, notes: null })).id;
  const account = (nameAr, type, opening) =>
    fin.createAccount(admin, { nameAr: `KPROOF-AW ${nameAr} ${TAG}`, type, fundId: fund, opening, date: day(-20), ...(type === 'Bank' ? { bankName: 'KPROOF بنك', accountNumber: `${TAG}` } : {}) });
  const post = async (kind, body) => {
    const id = await fin[kind](admin, { notes: `KPROOF-AW ${TAG}`, ...body });
    await fin.submit(admin, id);
    return id;
  };
  const long = await account('طويلة', 'Cash', 100);
  for (let i = 1; i <= LONG_MOVES; i++) await post('income', { accountId: long, amount: i, date: day(-((i % 9) + 1)), sourceText: `KPROOF متبرع ${i}` });
  const due = await account('مستحقة', 'Cash', 60);
  // Counted 7 days ago, so due today; and 6 days ago, so not yet.
  const fresh = await account('حديثة', 'Cash', 0);
  for (const [box, ago] of [[due, -7], [fresh, -6]]) {
    const { id } = await must('Admin', 'POST', R, { accountId: box, kind: 'CashCount', asOfDate: day(ago), notes: 'KPROOF' });
    await must('Admin', 'PUT', `${R}/${id}/cash-count`, { lines: box === due ? [{ denomination: 20, count: 3 }] : [] });
    await must('Admin', 'POST', `${R}/${id}/submit`, { reason: null });
  }
  const mine = {};
  for (const { name } of WIDTHS) {
    const label = name === 'phone' ? 'ه' : 'ك';
    const bank = await account(`بنك ${label}`, 'Bank', 500);
    mine[name] = {
      even: await account(`مطابقة ${label}`, 'Cash', 1000),
      short: await account(`عجز ${label}`, 'Cash', 1000),
      left: await account(`ناقصة ${label}`, 'Cash', 900),
      cancelled: await account(`ملغاة ${label}`, 'Cash', 10),
      bank,
      onStatement: await post('income', { accountId: bank, amount: 700, date: day(-6) }),
      notYet: await post('income', { accountId: bank, amount: 50, date: day(-5) }),
      paid: await post('expense', { accountId: bank, amount: 200, date: day(-4) }),
    };
  }
  return { fund, long, due, fresh, mine };
}

// ─── the whole list and the home ───────────────────────────────────────────────────────────────────────────────────
const isDue = (a) => a.isActive && (!a.lastReconciledOn || (a.type === 'Cash' ? a.lastReconciledOn <= day(-7) : a.lastReconciledOn < day(-30)));

/** 1 */
async function groups(s, name, d) {
  const { page } = s;
  await visit(page, '/finance/accounts?tab=accounts');
  await tid(page, 'accounts-table').waitFor({ timeout: 15000 });
  await settled(page);
  const list = await must('Admin', 'GET', ACC);
  for (const [type, title] of [['Bank', 'البنوك'], ['Cash', 'الخزائن']]) {
    const group = page.locator(`[data-group="${type}"]`);
    const rows = list.filter((a) => a.type === type);
    const said = await words(group, 'group-total');
    proof.check(`${name} «${title}»: its total = the API's accounts`, said.startsWith(figure(round(rows.reduce((sum, a) => sum + a.balance, 0)))), said);
    const due = rows.filter(isDue).length;
    proof.check(`${name} «${title}»: every account due is marked, and no other`, (await tid(group, 'account-due').count()) === due, `${await tid(group, 'account-due').count()} / ${due}`);
    proof.check(`${name} «${title}»: every account is in it`, (await group.locator('[data-row-id]').count()) === rows.length, `${await group.locator('[data-row-id]').count()} / ${rows.length}`);
  }
  const marked = async (id) => (await tid(page.locator(`[data-row-id="${id}"]`), 'account-due').count()) === 1;
  proof.check(`${name}: a box counted 7 days ago is marked, one counted 6 days ago is not`, (await marked(d.due)) && !(await marked(d.fresh)), '');
  proof.check(`${name}: a box says when it was counted`, flat(await page.locator(`[data-row-id="${d.due}"]`).innerText()).includes(shownDate(day(-7))) && flat(await page.locator(`[data-row-id="${d.long}"]`).innerText()).includes('لم تُجرد من قبل'), '');
  await page.screenshot({ path: join(OUT, `accwin-list-${name}.png`) });
  await proof.axe(s, `${name} the accounts`);
  await clean(s, `${name} the accounts`);
}

/** 2 */
async function home(s, name) {
  const { page } = s;
  await visit(page, '/finance');
  await tid(page, 'home-queue').waitFor({ timeout: 15000 });
  await settled(page);
  const [list, dashboard, waiting, loans] = await Promise.all([
    must('Admin', 'GET', ACC),
    must('Admin', 'GET', '/api/finance/dashboard'),
    must('Admin', 'GET', `${T}?needsAction=true&page=1&size=1`),
    must('Admin', 'GET', '/api/finance/loans/dashboard'),
  ]);
  const boxes = list.filter((a) => a.type === 'Cash' && isDue(a)).map((a) => a.id);
  const banks = dashboard.accountsNotReconciled.filter((a) => a.type !== 'Cash').length;
  const want = waiting.totalCount + boxes.length + banks + ((loans.topLate ?? []).length ? 1 : 0);
  const count = Number(flat(await page.locator('#home-queue-h .num').innerText()).replace(/\D/g, ''));
  proof.check(`${name} home: the count holds the ${boxes.length} boxes not counted for 7 days`, count === want, `${count} / ${want}`);
  const first = page.locator('[data-attention-id^="acc:"]').first();
  const id = (await first.getAttribute('data-attention-id'))?.slice(4);
  proof.check(`${name} home: a box to count is listed, with its button`, boxes.includes(id) && flat(await first.innerText()).includes('لم تُجرد') && (await first.getByRole('button', { name: 'جرد خزينة', exact: true }).count()) === 1, flat(await first.innerText()));
  await proof.axe(s, `${name} home`);
  await clean(s, `${name} home`);
}

// ─── the windows ───────────────────────────────────────────────────────────────────────────────────────────────────
/** «جرد خزينة» / «مطابقة بنك» on the account's row. */
async function openCheck(page, accountId) {
  await visit(page, '/finance/accounts?tab=accounts');
  const row = page.locator(`[data-row-id="${accountId}"]`);
  await row.waitFor({ timeout: 15000 });
  await row.locator('[data-next="reconcile"] button').click();
  await tid(page, 'check-actions').waitFor({ timeout: 10000 });
  await settled(page);
}
const posts = (s, mark) => s.net.slice(mark).filter((c) => c.method === 'POST' && c.path.startsWith(R)).map((c) => c.path.replace(/[0-9a-f-]{36}/, '{id}'));

/** 3 */
async function evenCount(s, name, id) {
  const { page } = s;
  const label = `${name} a count with no difference`;
  await openCheck(page, id);
  proof.check(`${label}: it opens on that account, with what the books say`, (await words(page, 'check-book')).includes(figure(1000)) && (await win(page).locator('h2').innerText()).includes(TAG), await words(page, 'check-book'));
  await typed(page).fill('1000');
  await proof.until(`${label}: «مطابق», and no reason is asked`, async () => (await words(page, 'check-difference')) === 'مطابق: لا فرق.' && (await tid(page, 'check-reason').count()) === 0);
  await mainAtBottom(page, label);
  await proof.axe(s, label);
  const mark = s.net.length;
  await tid(page, 'check-save').locator('button').evaluate((b) => {
    b.click();
    b.click();
  });
  await tid(page, 'approved-detail').waitFor({ timeout: 15000 });
  await settled(page);
  const made = posts(s, mark);
  proof.check(`${label}: two presses made one check and one submit`, made.join('|') === `${R}|${R}/{id}/submit`, made.join(', '));
  const checks = await checksOf(id);
  proof.check(`${label}: approved, no difference, no adjustment`, checks.length === 1 && checks[0].status === 'Approved' && checks[0].countedBalance === 1000 && checks[0].difference === 0 && !checks[0].adjustmentTransactionId, JSON.stringify(checks[0]));
  await clean(s, label);
  await tid(page, 'drawer-close').click();
  await proof.until(`${label}: the list behind shows today's count`, async () => flat(await page.locator(`[data-row-id="${id}"]`).innerText()).includes(shownDate(today())), async () => flat(await page.locator(`[data-row-id="${id}"]`).innerText()));
  await checkedToday(s, label, id, 'جُردت اليوم');
}

/** 10 */
async function checkedToday(s, label, id, said) {
  const { page } = s;
  await visit(page, '/finance/accounts?tab=accounts');
  const row = page.locator(`[data-row-id="${id}"]`);
  await row.waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: checked today, its row offers no other`, (await row.locator('[data-next="reconcile"]').count()) === 0, '');
  await visit(page, `/finance/accounts?tab=accounts&check=${id}`);
  await row.waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the address of its check, loaded again, opens nothing`, (await tid(page, 'drawer-window').count()) === 0, '');
  await visit(page, `/finance/accounts?tab=accounts&open=${id}`);
  await tid(page, 'account-checked-today').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: its window says «${said}», with no button`, (await words(page, 'account-checked-today')) === said && (await tid(page, 'account-reconcile').count()) === 0, await words(page, 'account-checked-today'));
  await proof.axe(s, `${label}, checked today`);
  await clean(s, `${label}, checked today`);
  await visit(page, '/finance/accounts?tab=reconciliations');
  await page.locator('main').getByRole('button', { name: said.startsWith('جُردت') ? 'جرد خزينة' : 'مطابقة بنك', exact: true }).click();
  await tid(page, 'reconciliation-create').locator('select').selectOption(id);
  await tid(page, 'checked-today').waitFor({ timeout: 10000 });
  await settled(page);
  proof.check(`${label}: picked for a new check, it says so and asks for no figure`, (await words(page, 'checked-today')) === said && (await tid(page, 'check-typed').count()) === 0 && (await tid(page, 'check-save').count()) === 0, await words(page, 'checked-today'));
  await clean(s, `${label}, picked again`);
}

/** 11, on the box counted 6 days ago; nothing is made. */
async function refusedDays(s, name, id) {
  const { page } = s;
  const label = `${name} a day that can't be counted`;
  const mark = s.net.length;
  await openCheck(page, id);
  const form = tid(page, 'reconciliation-create');
  for (const [n, text] of [[-6, 'بعد آخر جرد'], [1, 'بعد اليوم']]) {
    await fillDate(form, day(n));
    await proof.until(`${label}: ${n} is refused with no figure typed`, async () => (await tid(page, 'date-problem').count()) === 1 && (await words(page, 'date-problem')).includes(text) && (await typed(page).inputValue()) === '');
  }
  await fillDate(form, day(-5));
  await proof.until(`${label}: the day after the last count is taken`, async () => (await tid(page, 'date-problem').count()) === 0);
  await proof.axe(s, label);
  await tid(page, 'drawer-close').click();
  await tid(page, 'dialog-discard').waitFor({ timeout: 5000 });
  proof.check(`${label}: ✕ asks before it drops the date`, (await tid(page, 'drawer-window').count()) === 1, '');
  await clean(s, label);
  await press(page, 'dialog-cancel');
  await proof.until(`${label}: the second press leaves`, async () => (await tid(page, 'drawer-window').count()) === 0);

  await openCheck(page, id);
  await tid(page, 'check-notes-toggle').click();
  await tid(page, 'check-notes').locator('input').fill('KPROOF');
  await tid(page, 'drawer-close').click();
  await tid(page, 'dialog-discard').waitFor({ timeout: 5000 });
  proof.check(`${label}: ✕ asks before it drops the notes`, (await tid(page, 'drawer-window').count()) === 1, '');
  await press(page, 'dialog-cancel');
  await proof.until(`${label}: the notes are left on the second press`, async () => (await tid(page, 'drawer-window').count()) === 0);
  proof.check(`${label}: nothing was made`, posts(s, mark).length === 0, posts(s, mark).join(', '));
}

/** 12 */
async function byDenomination(s, name, id) {
  const { page } = s;
  const label = `${name} a count by denomination`;
  await openCheck(page, id);
  await tid(page, 'count-switch').click();
  const row = tid(page, 'cash-count').locator('[data-denomination="200"]');
  await row.locator('input').fill('5');
  await proof.until(`${label}: the total follows`, async () => (await words(page, 'count-total')).includes(figure(1000)));
  const m = await row.evaluate((tr) => {
    const [cells, input] = [[...tr.cells], tr.querySelector('input')];
    const box = input.getBoundingClientRect();
    return {
      stacked: cells.every((c, i) => i === 0 || c.getBoundingClientRect().top >= cells[i - 1].getBoundingClientRect().bottom),
      labels: cells.map((c) => c.dataset.label).join('|'),
      height: box.height, font: parseFloat(getComputedStyle(input).fontSize), inside: box.left >= 0 && box.right <= window.innerWidth,
    };
  });
  proof.check(`${label}: every cell has its label`, m.labels === 'الفئة|العدد|القيمة', m.labels);
  proof.check(`${label}: ${name === 'phone' ? 'a card, its box 44px high in 16px type' : 'a table'}`, name === 'phone' ? m.stacked && m.height >= 44 && m.font >= 16 && m.inside : !m.stacked, JSON.stringify(m));
  await proof.axe(s, label);
  await page.screenshot({ path: join(OUT, `accwin-denominations-${name}.png`) });
  await clean(s, label);
}

/** 4 */
async function shortCount(s, name, id) {
  const { page } = s;
  const label = `${name} a count with a difference`;
  await openCheck(page, id);
  await typed(page).fill('1020');
  await proof.until(`${label}: over is said while typing`, async () => (await words(page, 'check-difference')).includes(`زيادة ${figure(20)}`), () => words(page, 'check-difference'));
  await typed(page).fill('964.75');
  await proof.until(`${label}: short is said while typing`, async () => (await words(page, 'check-difference')).includes(`عجز ${figure(35.25)}`), () => words(page, 'check-difference'));
  const mark = s.net.length;
  await press(page, 'check-save');
  await proof.until(`${label}: no reason, nothing made`, async () => (await words(page, 'check-reason')).includes('اكتب سبب الفرق') && posts(s, mark).length === 0, () => words(page, 'check-reason'));
  await proof.axe(s, label);
  await page.screenshot({ path: join(OUT, `accwin-count-${name}.png`) });
  await tid(page, 'check-reason').locator('input').fill(`KPROOF سبب ${TAG}`);
  await press(page, 'check-save');
  await tid(page, 'approved-detail').waitFor({ timeout: 15000 });
  await settled(page);
  const [check] = await checksOf(id);
  const adjustment = await must('Admin', 'GET', `${T}/${check.adjustmentTransactionId}`);
  proof.check(`${label}: approved, the box now has what was counted`, check.status === 'Approved' && check.difference === -35.25 && (await balanceOf(id)) === 964.75, `${check.difference}, ${await balanceOf(id)}`);
  proof.check(`${label}: the difference is dated on the count's day`, adjustment.date === today() && adjustment.amount === 35.25, `${adjustment.date} ${adjustment.amount}`);
  await clean(s, label);
}

/** 5: left by Admin, ended by the finance manager. */
async function leftCount(s, name, id, other) {
  const { page } = s;
  const label = `${name} a count left half way`;
  await openCheck(page, id);
  await typed(page).fill('880');
  await tid(page, 'check-reason').locator('input').fill(`KPROOF يُنسى ${TAG}`);
  const mark = s.net.length;
  await press(page, 'check-later');
  await tid(page, 'dialog-discard').waitFor({ timeout: 5000 });
  proof.check(`${label}: it says the reason must be written again, before it saves`, (await words(page, 'dialog-discard')).includes('ستكتبه من جديد') && posts(s, mark).length === 0, await words(page, 'dialog-discard'));
  await press(page, 'check-later');
  await proof.until(`${label}: the window closes`, async () => (await tid(page, 'drawer-window').count()) === 0);
  await settled(page);
  const [open] = await checksOf(id);
  proof.check(`${label}: it is open, with the count`, open?.status === 'Draft' && open.countedBalance === 880, JSON.stringify(open));
  await openCheck(page, id);
  proof.check(`${label}: opened again, it goes on`, (await typed(page).inputValue()) === '880' && (await words(page, 'check-started')).includes('بواسطتك'), await words(page, 'check-started'));
  proof.check(`${label}: with no reason, as it said`, (await tid(page, 'check-reason').locator('input').inputValue()) === '', '');
  await tid(page, 'check-reason').locator('input').fill('KPROOF');
  await tid(page, 'drawer-close').click();
  await tid(page, 'dialog-discard').waitFor({ timeout: 5000 });
  proof.check(`${label}: ✕ asks before it drops a reason`, (await tid(page, 'drawer-window').count()) === 1, '');
  await clean(s, label);

  await openCheck(other.page, id);
  const said = await readUntil(() => words(other.page, 'check-started'), (t) => t.includes('بواسطة') && t.includes('منذ'));
  proof.check(`${label}: another user sees whose it is, since when, and the same count`, said.includes('بواسطة') && said.includes('منذ') && (await typed(other.page).inputValue()) === '880', said);
  await proof.axe(other, label);
  const otherMark = other.net.length;
  await tid(other.page, 'check-reason').locator('input').fill(`KPROOF ${TAG}`);
  await press(other.page, 'check-save');
  await tid(other.page, 'approved-detail').waitFor({ timeout: 15000 });
  await settled(other.page);
  const checks = await checksOf(id);
  proof.check(`${label}: the same check is ended, none is made`, checks.length === 1 && checks[0].id === open.id && checks[0].status === 'Approved' && posts(other, otherMark).join('|') === `${R}/{id}/submit`, posts(other, otherMark).join(', '));
  await clean(other, `${label}, the other user`);
}

/** The rows of a bank check, by the number of their document: ticked or not. */
const boxes = (page) =>
  tid(page, 'candidates').locator('[data-entry]').evaluateAll((els) => els.map((e) => ({ number: e.querySelector('bdi')?.textContent.trim() ?? null, on: e.querySelector('input')?.checked ?? null })));

/** 6 */
async function bankCheck(s, name, mine) {
  const { page } = s;
  const label = `${name} a bank check`;
  const number = async (id) => (await must('Admin', 'GET', `${T}/${id}`)).number;
  const [onStatement, notYet, paid] = [await number(mine.onStatement), await number(mine.notYet), await number(mine.paid)];
  const statementDay = day(-2);
  await openCheck(page, mine.bank);
  await fillDate(tid(page, 'reconciliation-create'), statementDay);
  const lock = await readUntil(() => words(page, 'lock-sentence'), (t) => t.includes(shownDate(statementDay)));
  proof.check(`${label}: before anything is saved it says what it locks, for every module`, [shownDate(statementDay), 'لكل الوحدات', 'المخزون', 'المطبخ', 'الاحتياجات', 'الكفالات'].every((w) => lock.includes(w)), lock);
  await typed(page).fill('1010');
  await press(page, 'check-save');
  await tid(page, 'candidates').waitFor({ timeout: 15000 });
  await settled(page);
  const first = await boxes(page);
  proof.check(`${label}: every movement up to the date, all ticked`, first.map((b) => b.number).join('|') === [onStatement, notYet, paid].join('|') && first.every((b) => b.on), JSON.stringify(first));
  // The books: 500 + 700 + 50 − 200 = 1050. The statement: 1010.
  proof.check(`${label}: short of the books by 40`, (await words(page, 'check-difference')).includes(`عجز ${figure(40)}`), await words(page, 'check-difference'));
  await tid(page, 'candidates').locator('[data-entry]', { hasText: notYet }).locator('input').uncheck();
  await proof.until(`${label}: unticked, the expected balance and the difference follow`, async () => (await words(page, 'check-book')).includes(figure(1000)) && (await words(page, 'check-difference')).includes(`زيادة ${figure(10)}`), () => words(page, 'check-difference'));
  await mainAtBottom(page, label);
  await proof.axe(s, label);
  await page.screenshot({ path: join(OUT, `accwin-bank-${name}.png`) });

  await tid(page, 'drawer-close').click();
  await proof.until(`${label}: ✕ half way closes it`, async () => (await tid(page, 'drawer-window').count()) === 0);
  await settled(page);
  await openCheck(page, mine.bank);
  await tid(page, 'candidates').waitFor({ timeout: 15000 });
  await settled(page);
  const again = await boxes(page);
  proof.check(`${label}: opened again as it was left`, (await typed(page).inputValue()) === '1010' && again.every((b) => b.on === (b.number !== notYet)) && again.length === 3, JSON.stringify(again));
  proof.check(`${label}: the lock is said before the last press`, (await words(page, 'lock-sentence')).includes(shownDate(statementDay)), '');
  await tid(page, 'check-reason').locator('input').fill(`KPROOF عائد ${TAG}`);
  await press(page, 'check-save');
  await tid(page, 'approved-detail').waitFor({ timeout: 15000 });
  await settled(page);
  const [check] = await checksOf(mine.bank);
  const adjustment = await must('Admin', 'GET', `${T}/${check.adjustmentTransactionId}`);
  proof.check(`${label}: approved; its difference is dated on the statement's date`, check.status === 'Approved' && check.difference === 10 && adjustment.date === statementDay && adjustment.amount === 10, `${check.status} ${check.difference} ${adjustment.date}`);
  await clean(s, label);

  await openCheck(page, mine.bank);
  await typed(page).fill('1060');
  await press(page, 'check-save');
  await tid(page, 'candidates').waitFor({ timeout: 15000 });
  await settled(page);
  const next = await boxes(page);
  proof.check(`${label}: the next one holds the movement left out, and only it`, next.length === 1 && next[0].number === notYet && next[0].on, JSON.stringify(next));
  await proof.until(`${label}: ticked now, nothing is missing`, async () => (await words(page, 'check-difference')) === 'مطابق: لا فرق.', () => words(page, 'check-difference'));
  await press(page, 'check-save');
  await tid(page, 'approved-detail').waitFor({ timeout: 15000 });
  await settled(page);
  const all = await checksOf(mine.bank);
  proof.check(`${label}: two checks, both approved`, all.length === 2 && all.every((c) => c.status === 'Approved'), all.map((c) => c.status).join(', '));
  await clean(s, `${label}, the next one`);
  await checkedToday(s, label, mine.bank, 'طوبقت حتى اليوم');
}

/** 7 */
async function movements(s, name, id) {
  const { page } = s;
  const label = `${name} an account's movements`;
  await visit(page, '/finance/accounts?tab=accounts');
  await page.locator(`[data-row-id="${id}"] b`).first().click();
  const table = tid(page, 'account-movements');
  await table.waitFor({ timeout: 15000 });
  await settled(page);
  const balance = await balanceOf(id);
  proof.check(`${label}: the window opens on the balance`, (await words(page, 'account-balance')).includes(figure(balance)), await words(page, 'account-balance'));
  const statement = await must('Admin', 'GET', `/api/finance/reports/account-statement?accountId=${id}&from=2000-01-01&to=${today()}&page=1&size=200&sort=-date`);
  const entries = async () => table.locator('tr[data-entry]').evaluateAll((els) => els.map((e) => e.getAttribute('data-entry')));
  const firstPage = await entries();
  proof.check(`${label}: newest first, and the first row's running balance is the balance`, (await words(table.locator('tbody tr').first(), 'movement-running')).includes(figure(balance)) && statement.rows[0].running === balance, '');
  await proof.axe(s, label);
  await clean(s, label);
  await win(page).locator('nav[data-testid="list-pager"] button[aria-label="الصفحة التالية"]').click();
  const secondPage = await readUntil(entries, (rows) => rows.length > 0 && rows[0] !== firstPage[0]);
  await settled(page);
  const shown = [...firstPage, ...secondPage];
  // The starting balance is a movement too.
  proof.check(`${label}: its pages hold every movement, once`, shown.length === LONG_MOVES + 1 && shown.join('|') === statement.rows.map((r) => r.ledgerEntryId).join('|'), `${shown.length} / ${statement.totalCount}`);
  const row = table.locator('tbody tr', { has: tid(page, 'movement-open') }).first();
  const number = flat(await row.locator('bdi').innerText());
  await tid(row, 'movement-open').click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: a row opens its document, over the account`, flat(await tid(page, 'drawer-window').last().innerText()).includes(number) && (await tid(page, 'drawer-window').count()) === 2, number);
  await tid(page, 'drawer-window').last().locator('[data-testid="drawer-close"]').click();
  await proof.until(`${label}: closed, the account is still there`, async () => (await tid(page, 'drawer-window').count()) === 1 && (await table.count()) === 1);
  await clean(s, `${label}, a document`);
}

const field = (scope, label) => scope.locator(`.ams-fgroup:has(label:text-is("${label}"))`).first();
const infoTab = (page) => win(page).getByRole('tab', { name: 'بيانات الحساب', exact: true }).click();

/** 8 */
async function openEditStop(s, name, d) {
  const { page } = s;
  const label = `${name} an account`;
  const nameAr = `KPROOF-AW جديدة ${name === 'phone' ? 'ه' : 'ك'} ${TAG}`;
  await visit(page, '/finance/accounts?tab=accounts');
  await page.getByRole('button', { name: 'حساب جديد', exact: true }).click();
  const form = tid(page, 'account-create').last();
  await field(form, 'الاسم').locator('input').fill(nameAr);
  await field(form, 'النوع').locator('select').selectOption('Cash');
  await field(form, 'الصندوق').locator('select').selectOption(d.fund);
  await page.getByRole('button', { name: 'إنشاء الحساب', exact: true }).click();
  await tid(page, 'account-balance').waitFor({ timeout: 15000 });
  await settled(page);
  const made = (await must('Admin', 'GET', `${ACC}?fundId=${d.fund}`)).find((a) => a.nameAr === nameAr);
  proof.check(`${label}: opened, and its window is shown`, !!made && new URL(page.url()).searchParams.get('open') === made.id, page.url());
  proof.check(`${label}: no movement yet is said`, (await words(page, 'account-movements')).includes('لا حركات'), await words(page, 'account-movements'));

  await infoTab(page);
  await win(page).getByRole('button', { name: 'تعديل', exact: true }).click();
  await field(win(page), 'الاسم').locator('input').fill(`${nameAr} معدلة`);
  await win(page).getByRole('button', { name: 'حفظ', exact: true }).click();
  await tid(page, 'account-detail').waitFor({ timeout: 10000 });
  await settled(page);
  proof.check(`${label}: edited`, (await must('Admin', 'GET', `${ACC}/${made.id}`)).nameAr === `${nameAr} معدلة`, '');
  await win(page).getByRole('button', { name: 'تعطيل الحساب', exact: true }).click();
  await proof.until(`${label}: stopped, and no count is offered on it`, async () => (await win(page).getByRole('button', { name: 'تفعيل الحساب', exact: true }).count()) === 1 && (await tid(page, 'account-reconcile').count()) === 0);
  await settled(page);
  proof.check(`${label}: the API has it stopped`, (await must('Admin', 'GET', `${ACC}/${made.id}`)).isActive === false, '');
  await clean(s, label);

  await visit(page, `/finance/accounts?tab=accounts&open=${d.long}`);
  await tid(page, 'account-balance').waitFor({ timeout: 15000 });
  await infoTab(page);
  await win(page).getByRole('button', { name: 'تعطيل الحساب', exact: true }).click();
  const said = win(page).locator('.inline-error');
  await said.waitFor({ timeout: 10000 });
  const refused = `409 ${ACC}/${d.long}/status`;
  proof.check(`${label}: one with money in it is not stopped, and the API's sentence is shown`, /[\u0600-\u06ff]/.test(await said.innerText()) && (await must('Admin', 'GET', `${ACC}/${d.long}`)).isActive, flat(await said.innerText()));
  await clean(s, `${label} with money`, [refused]);
  return refused;
}

/** 9 */
async function cancelAndOldLinks(s, name, mine, refused) {
  const { page } = s;
  const label = `${name} a cancelled check`;
  await openCheck(page, mine.cancelled);
  await typed(page).fill('10');
  await press(page, 'check-later');
  await proof.until(`${label}: left open`, async () => (await checksOf(mine.cancelled))[0]?.status === 'Draft');
  const [{ id, number }] = await checksOf(mine.cancelled);

  // The address the old menu had, then the record's own page.
  await visit(page, `/finance/reconciliations?open=${id}`);
  await tid(page, 'reconciliation-detail').waitFor({ timeout: 15000 });
  proof.check(`${label}: its old address opens it`, flat(await win(page).innerText()).includes(number) && new URL(page.url()).pathname === '/finance/accounts', page.url());
  await press(page, 'check-cancel');
  await tid(page, 'reason-window').locator('textarea').fill(`KPROOF ${TAG}`);
  await tid(page, 'reason-window').getByRole('button', { name: 'إلغاء الجرد', exact: true }).click();
  await proof.until(`${label}: cancelled`, async () => (await checksOf(mine.cancelled))[0].status === 'Cancelled');
  await settled(page);
  await visit(page, `/finance/reconciliations/${id}`);
  await tid(page, 'reconciliation-detail').waitFor({ timeout: 15000 });
  proof.check(`${label}: its page says so, with no button to go on`, (await words(page, 'reconciliation-detail')).includes('ملغي') && (await tid(page, 'check-save').count()) === 0, '');
  await proof.axe(s, `${label}, its page`);
  await clean(s, label, refused);

  await visit(page, `/finance/accounts/${mine.even}`);
  await tid(page, 'account-balance').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${name}: an account's page has its balance and its movements`, (await words(page, 'account-balance')).includes(figure(1000)) && (await tid(page, 'account-movements').count()) === 1, '');
  await proof.axe(s, `${name} an account's page`);
  await clean(s, `${name} an account's page`, refused);
}

/** 13 */
async function reader(browser, d, { name, options }) {
  const s = await login(browser, READER, options);
  const { page } = s;
  const label = `${name} the reader`;
  await visit(page, '/finance/accounts?tab=accounts');
  await tid(page, 'accounts-table').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the accounts, with no button to open or check one`, (await page.locator('[data-next="reconcile"]').count()) === 0 && (await page.getByRole('button', { name: 'حساب جديد', exact: true }).count()) === 0 && (await page.locator('[data-row-id]').count()) > 0, '');
  // An address that asks for a check does not open one.
  await visit(page, `/finance/accounts?tab=accounts&check=${d.long}`);
  await settled(page);
  proof.check(`${label}: a check's address opens nothing`, (await tid(page, 'drawer-window').count()) === 0, '');
  await visit(page, `/finance/accounts?tab=accounts&open=${d.long}`);
  await tid(page, 'account-movements').waitFor({ timeout: 15000 });
  await settled(page);
  // No Finance.Transactions.View: the movements are read, their documents don't open.
  proof.check(`${label}: an account's movements, whose documents don't open`, (await tid(page, 'account-movements').locator('tbody tr').count()) > 0 && (await tid(page, 'movement-open').count()) === 0, '');
  await infoTab(page);
  proof.check(`${label}: no edit, no stop, no count in its window`, (await win(page).getByRole('button', { name: /^(تعديل|تعطيل الحساب|جرد خزينة)$/ }).count()) === 0, '');
  await visit(page, '/finance/accounts?tab=reconciliations');
  await settled(page);
  proof.check(`${label}: the past checks, with no button to start one`, (await page.locator('main').getByRole('button', { name: /^(جرد خزينة|مطابقة بنك)$/ }).count()) === 0 && (await tid(page, 'reconciliations-table').count()) === 1, '');
  await proof.axe(s, label);
  await clean(s, label);
  await s.context.close();
}

/** `other`: the finance manager's session of the same width. */
async function walk(s, name, d, other) {
  const mine = d.mine[name];
  const refused = [];
  // Each part on its own: one that throws does not hide the others.
  const part = async (label, run) => {
    try {
      await run();
    } catch (e) {
      proof.fail(`${name} ${label} threw: ${e.stack ?? e}`);
      await s.page.screenshot({ path: join(OUT, `accwin-${name}-${label}.png`) }).catch(() => {});
    }
  };
  await part('even', () => evenCount(s, name, mine.even));
  await part('days', () => refusedDays(s, name, d.fresh));
  await part('denominations', () => byDenomination(s, name, mine.short));
  await part('short', () => shortCount(s, name, mine.short));
  await part('left', () => leftCount(s, name, mine.left, other));
  await part('bank', () => bankCheck(s, name, mine));
  await part('movements', () => movements(s, name, d.long));
  await part('account', async () => refused.push(await openEditStop(s, name, d)));
  await part('cancel', () => cancelAndOldLinks(s, name, mine, refused));
  await s.context.close();
  await other.context.close();
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin', FM]) await tokenFor(role);
  await ensureReader();
  await tokenFor(READER);
  const d = await makeData();
  log(`data ${TAG}`);
  log('NOT PROVEN: a movement of a fund the user may not see (unit tests only)');
  const sessions = [];
  for (const width of WIDTHS) {
    const s = await login(browser, 'Admin', width.options);
    await groups(s, width.name, d);
    await home(s, width.name);
    sessions.push([s, width, await login(browser, FM, width.options)]);
  }
  await Promise.all(sessions.map(([s, width, other]) => walk(s, width.name, d, other)));
  for (const width of WIDTHS) await reader(browser, d, width);
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
