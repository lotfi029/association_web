// «الحسابات», the finance home in layout «ب» (ticket 155): live web proof, through the real /login, on desktop and phone.
//   Data: KPROOF-FH {tag} through the API (UTF-8 from node; nothing deleted). For each width: a fund of this run with a box and a
//   bank and two drafts, seen by one person who may use only that fund; a late loan; a supplier's receipt, whose draft has no
//   account. A count locks its own fund only.
//   First as Admin, one width after the other (the figures and lists are the whole database's, so nothing else may write):
//   1  «في البنك» and «نقدًا في الخزائن» = the totals of «الخزائن والبنوك» = the sums of «الصناديق»; no total, chart or period
//   2  each heading's figure = the list its link opens
//   3  the four quick buttons, each opening its window here; the phone: two by two, the lists one under the other, every control
//      44px tall, nothing behind the bottom bar
//   4  «إكمال» opens the draft at its missing account; a late borrower is collected here and leaves the list
//   Then both widths at once, each person in their own fund:
//   5  the figures are that fund's, on the home and on the accounts page; no «تحصيل قسط», no late borrowers, and the documents
//      take the whole width
//   6  «ترحيل», pressed twice: one call, one posting, the balance moves once, the count falls by one, the focus goes to the heading
//   7  a refused «ترحيل» opens the document with why; nothing is posted
//   8  the box not counted: its reminder, «جرد خزينة» here, and the reminder is gone after the count
//   9  with nothing waiting the page says so
//   10 a person with the loans and no documents: the late borrowers alone, whole width, «فتح» only, no quick button
//   Every session: no failed call but the refusals asked for, no GUID, no Latin outside dir="ltr", no foreign date, nothing
//   scrolls sideways, no serious axe finding.
//   NOT PROVEN here: a fund below zero (the API can't make one): finance-dashboard-page.spec.ts and home-view.spec.ts.
//   Pictures: out/finhome-desktop.png and out/finhome-phone.png.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/finhome.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { chain, finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, readUntil, settled, visit } from './login.mjs';
import { COLLECT_SAVE, field, fundedAccount, fundOf, loanWorld, newTag, nid, today } from './r2lib.mjs';

const proof = new Proof('finhome');
const TAG = newTag('FH');
const WIDTHS = [
  { name: 'desktop', role: 'FinHomeDesk', options: { deviceScaleFactor: 2 } },
  { name: 'phone', role: 'FinHomePhone', options: { viewport: { width: 390, height: 844 }, touch: true, deviceScaleFactor: 2 } },
];
const LOANS_ONLY = 'FinHomeLoans';
const T = '/api/finance/transactions';
const LOANS = '/api/finance/loans';
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const fin = await finlib();

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\u200e/g, '').replace(/\s+/g, ' ').trim();
const words = async (scope, id) => flat(await tid(scope, id).first().innerText());
const figure = (n) => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ج.م.`;
const sum = (rows, of) => Math.round(rows.reduce((n, r) => n + of(r), 0) * 100) / 100;
const HOME = 'app-finance-dashboard-page';
const row = (page, id) => page.locator(`[data-attention-id="${id}"]`);
const quick = (page, id) => page.locator(`[data-quick="${id}"] button`);
const count = async (page, id) => Number((await words(page, id)).replace(/\D/g, ''));
const openWindows = (page) => tid(page, 'drawer-window').count();
const waitingOf = async (role) => (await must(role, 'GET', `${T}?status=Draft&page=1&size=1`)).totalCount;

async function home(page) {
  await visit(page, '/finance');
  await tid(page, 'home-bank-figure').waitFor({ timeout: 15000 });
  await settled(page);
}
async function shut(page) {
  await tid(page, 'drawer-close').last().click();
  await settled(page);
}

/** `refused`: the failed calls this session was made to get. */
async function clean(s, label, refused = []) {
  const failed = failedCalls(s.net).filter((c) => !refused.includes(c));
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
  await proof.step(s, label);
}

// ─── people ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A person with no role and these grants only (KPROOF; created once, never deleted). */
async function ensurePerson({ userName, nationalId, lastNameAr, grants }) {
  const admin = await tokenFor('Admin');
  const user = { email: `${userName}@local`, nationalId };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    if (!department) throw new Error('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-FH', lastNameAr, nationalId, departmentId: department.id, hireDate: '2026-01-01', notes: `KPROOF finhome: ${grants.join(', ')}; no role`, email: user.email,
    });
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? userName, { grant: !emp.hasSystemAccess });
  const map = await must('Admin', 'GET', `/api/employees/${emp.id}/permissions/map`);
  for (const permission of grants) {
    if (map.permissions.find((p) => p.permission === permission)?.overrideState === 'Granted') continue;
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF finhome', expiresAt: null });
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check(`${userName} has no role`, roles.length === 0, roles.map((r) => r.name).join(', '));
  return emp.id;
}

/** The person may use this fund and no other (an earlier run left them its own). */
async function onlyFund(employeeId, fundId) {
  for (const f of await must('Admin', 'GET', '/api/finance/funds?includeInactive=true')) {
    const ids = (await must('Admin', 'GET', `/api/finance/funds/${f.id}/access`)).map((a) => a.employeeId);
    if (ids.includes(employeeId) === (f.id === fundId)) continue;
    const next = f.id === fundId ? [...ids, employeeId] : ids.filter((id) => id !== employeeId);
    await must('Admin', 'PUT', `/api/finance/funds/${f.id}/access`, { employeeIds: next });
  }
}

const FUND_GRANTS = [
  'Finance.Dashboard.View', 'Finance.Transactions.View', 'Finance.Transactions.Create', 'Finance.Transactions.Submit', 'Finance.Funds.View', 'Finance.Accounts.View',
  'Finance.Reconciliation.View', 'Finance.Reconciliation.Prepare',
];
async function people() {
  const ids = {
    desktop: await ensurePerson({ userName: 'kproof.finhomedesk', nationalId: '29001010199971', lastNameAr: 'محاسب صندوق أول', grants: FUND_GRANTS }),
    phone: await ensurePerson({ userName: 'kproof.finhomephone', nationalId: '29001010199972', lastNameAr: 'محاسب صندوق ثان', grants: FUND_GRANTS }),
    loans: await ensurePerson({ userName: 'kproof.finhomeloans', nationalId: '29001010199973', lastNameAr: 'متابع القروض', grants: ['Finance.Dashboard.View', 'Finance.Loans.View'] }),
  };
  await onlyFund(ids.loans, (await fundOf('Loan')).id);
  return ids;
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A loan of 24 installments, every one late: first in the list, whatever else is late. */
async function lateLoan(size) {
  const tag = `${TAG}-${{ desktop: 1, phone: 2, reader: 3 }[size]}`;
  const world = await loanWorld(tag, { amount: 24000, rate: 0, months: 24 });
  const began = lib.dayOffset(-900);
  const name = `KPROOF-متأخر ${tag}`;
  const { id } = await must('Admin', 'POST', `${LOANS}/opening`, {
    borrowerId: null,
    newBorrower: { fullName: name, nationalId: nid(), phone: '01012345678', centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: began, executionDateOverride: began, guarantor: null, notes: 'KPROOF', collectedToDate: 0, asOfDate: lib.dayOffset(-1),
  });
  await must('Admin', 'POST', `${LOANS}/${id}/activate`, {});
  return { id, name, account: await fundedAccount(tag, { label: 'خزينة التحصيل', amount: 100 }) };
}

/** The fund of one width's person: a box and a bank opened 20 days ago (the box is due, the bank is not), and their drafts. */
async function personFund({ name, role }, employeeId) {
  const admin = await tokenFor('Admin');
  const mark = name === 'phone' ? 'P' : 'D';
  const nameAr = `KPROOF-FH صندوق ${mark} ${TAG}`;
  const fund = (await must('Admin', 'POST', '/api/finance/funds', { code: `${TAG}${mark}`.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20), nameAr, notes: null })).id;
  await onlyFund(employeeId, fund);
  const account = (word, type, opening) => fin.createAccount(admin, { nameAr: `KPROOF-FH ${word} ${mark} ${TAG}`, type, fundId: fund, opening, date: lib.dayOffset(-20) });
  const box = await account('خزينة', 'Cash', 1000);
  const bank = await account('بنك', 'Bank', 500);
  const mine = await tokenFor(role);
  return {
    nameAr, box, bank,
    ready: await fin.expense(mine, { accountId: box, amount: 75, payeeText: `KPROOF مورد ${TAG}`, notes: `KPROOF جاهز ${TAG}` }),
    // More than the bank has: its «ترحيل» is refused.
    tooMuch: await fin.expense(mine, { accountId: bank, amount: 900, payeeText: `KPROOF مورد كبير ${TAG}`, notes: `KPROOF فوق الرصيد ${TAG}` }),
  };
}

async function makeData(ids) {
  const d = {};
  for (const w of WIDTHS) d[w.name] = { ...(await personFund(w, ids[w.name])), late: await lateLoan(w.name) };
  // Last, so they are the newest documents of the day: the first rows of the list.
  const f = await chain();
  const product = await f.product('FH');
  for (const { name } of WIDTHS) {
    const receipt = await f.receipt(f.ids.main, [[product, 3]], { token: f.tokens.sk });
    d[name].noAccount = await lib.waitFor(() => lib.sql1(`select "Id" from fin."FinancialTransactions" where "SourceReceiptId" = '${receipt}'`), 'the draft of the receipt');
  }
  return d;
}

// ─── as Admin ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** The accounts page's own two totals, as it writes them. */
async function accountsTotals(page) {
  await visit(page, '/finance/accounts?tab=accounts');
  await tid(page, 'accounts-table').waitFor({ timeout: 15000 });
  await settled(page);
  const of = (type) => words(page.locator(`[data-group="${type}"]`), 'group-total');
  return [await of('Bank'), await of('Cash')];
}
const homeTotals = async (page) => [await words(page, 'home-bank-figure'), await words(page, 'home-cash-figure')];

/** 1 */
async function figures(s, label, role) {
  const { page } = s;
  await home(page);
  const said = await homeTotals(page);
  const funds = await must(role, 'GET', '/api/finance/funds?includeInactive=true');
  const [bank, cash] = [sum(funds, (f) => f.bankBalance), sum(funds, (f) => f.cashBalance)];
  proof.check(`${label}: bank and cash = the sums of «الصناديق»`, said.join('|') === [figure(bank), figure(cash)].join('|'), said.join(' | '));
  const text = flat(await page.locator(HOME).innerText());
  const total = figure(Math.round((bank + cash) * 100) / 100);
  proof.check(`${label}: no total of the two`, !text.includes('الإجمالي') && (!bank || !cash || !text.split(' ').includes(total.split(' ')[0])), total);
  proof.check(`${label}: no chart, no period, no search`, (await page.locator(`${HOME} :is(canvas, input, select, ams-date-range)`).count()) === 0, '');
  const accounts = await accountsTotals(page);
  proof.check(`${label}: bank and cash = the totals of «الخزائن والبنوك»`, accounts.join('|') === said.join('|'), `${said.join(' | ')} / ${accounts.join(' | ')}`);
  await home(page);
}

/** 2 */
async function headings(s, label) {
  const { page } = s;
  const docs = await count(page, 'home-docs-count');
  const late = await count(page, 'home-late-count');
  const loans = await must('Admin', 'GET', `${LOANS}/dashboard`);
  const lateLoans = sum(loans.byCenter, (c) => c.late);
  proof.check(`${label}: the headings are the API's counts`, docs === (await waitingOf('Admin')) && late === loans.month.lateBorrowers, `${docs} documents, ${late} borrowers`);
  if (lateLoans > late) proof.check(`${label}: more late loans than borrowers is said`, /لهم .*قر/.test(await words(page, 'home-late')), `${lateLoans} loans`);
  await tid(page, 'home-docs-all').click();
  await tid(page, 'transactions-table').waitFor({ timeout: 15000 });
  await settled(page);
  const view = (id) => page.locator(`[data-view="${id}"]`);
  proof.check(`${label}: the link opens «تنتظر الترحيل», with the same number`, (await view('waiting').getAttribute('aria-pressed')) === 'true' && Number(await tid(view('waiting'), 'view-count').innerText()) === docs, page.url());
  await home(page);
  await tid(page, 'home-late-all').click();
  await tid(page, 'worklist').waitFor({ timeout: 20000 });
  await settled(page);
  proof.check(`${label}: the link opens «متأخر», with the late loans`, (await view('late').getAttribute('aria-pressed')) === 'true' && Number(await tid(view('late'), 'view-count').innerText()) === lateLoans, `${page.url()} ${lateLoans}`);
  await home(page);
}

const box = (page, id) => tid(page, id).boundingBox();

/** 3 */
async function layout(s, name) {
  const { page } = s;
  const [band, docs, late] = [await box(page, 'home-band'), await box(page, 'home-docs'), await box(page, 'home-late')];
  const [bank, cash] = [await box(page, 'home-bank'), await box(page, 'home-cash')];
  if (name === 'desktop') {
    proof.check(`${name}: the two figures, then the two lists side by side`, Math.abs(bank.y - cash.y) < 2 && band.y + band.height <= docs.y && Math.abs(docs.y - late.y) < 2 && late.x + late.width <= docs.x + 1, JSON.stringify({ docs, late }));
    return;
  }
  const four = [];
  for (const id of ['Income', 'Expense', 'Transfer', 'collect']) four.push(await quick(page, id).boundingBox());
  const same = (a, b) => Math.abs(a - b) < 2;
  proof.check(`${name}: the buttons two by two`, same(four[0].y, four[1].y) && same(four[2].y, four[3].y) && four[2].y > four[0].y && same(four[0].width, four[3].width), JSON.stringify(four));
  proof.check(`${name}: the figures, the buttons, then the lists one under the other`, four[0].y > cash.y && band.y + band.height <= docs.y && docs.y + docs.height <= late.y && same(docs.width, late.width), JSON.stringify({ docs, late }));
  const small = await page.locator(`${HOME} :is(button, a)`).evaluateAll((els) =>
    els.filter((e) => e.checkVisibility()).map((e) => ({ text: e.innerText.trim(), h: e.getBoundingClientRect().height })).filter((e) => e.h < 44).map((e) => `${e.text} ${e.h}`));
  proof.check(`${name}: every control is 44px tall`, small.length === 0, small.join(', '));
  const end = await page.evaluate(async (home) => {
    const last = [...document.querySelectorAll(`${home} :is(button, a)`)].filter((e) => e.checkVisibility()).at(-1);
    last.scrollIntoView({ block: 'end' });
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => setTimeout(r, 300));
    const r = last.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { free: last === hit || last.contains(hit), bottom: r.bottom, bar: document.querySelector('[data-testid="module-bar"]')?.getBoundingClientRect().top };
  }, HOME);
  proof.check(`${name}: at the end of the page the last button is above the bottom bar`, end.free && end.bottom <= end.bar, JSON.stringify(end));
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** 3 */
async function quickButtons(s, label) {
  const { page } = s;
  for (const [id, title] of [['Income', 'قبض جديد'], ['Expense', 'صرف جديد'], ['Transfer', 'تحويل جديد']]) {
    await quick(page, id).click();
    await tid(page, 'transaction-form').waitFor({ timeout: 15000 });
    await settled(page);
    proof.check(`${label}: «${title}» opens here`, flat(await tid(page, 'drawer-window').locator('h2').first().innerText()) === title && new URL(page.url()).pathname === '/finance', page.url());
    await shut(page);
  }
  await quick(page, 'collect').click();
  await tid(page, 'collect-picker').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: «تحصيل قسط» opens here`, new URL(page.url()).pathname === '/finance', page.url());
  await shut(page);
  proof.check(`${label}: every window is closed`, (await openWindows(page)) === 0, '');
}

/** 4 */
async function atTheQuestion(s, label, id) {
  const { page } = s;
  const said = flat(await row(page, id).innerText());
  proof.check(`${label}: an incomplete draft says what it lacks and has one button`, said.includes('ينقصه: الحساب') && (await row(page, id).locator('button').allInnerTexts()).map(flat).join('|') === 'إكمال', said);
  await row(page, id).locator('button').click();
  await tid(page, 'transaction-form').waitFor({ timeout: 15000 });
  await settled(page);
  await proof.until(`${label}: «إكمال» opens its window at the account`, () => page.evaluate(() => !!document.activeElement?.closest('app-account-picker')));
  await clean(s, `${label} at the question`);
  await page.keyboard.press('Escape'); // the picker's list, if it opened with the focus
  await page.waitForTimeout(400);
  if (await openWindows(page)) await shut(page);
  proof.check(`${label}: nothing was posted`, (await must('Admin', 'GET', `${T}/${id}`)).status === 'Draft', '');
}

/** 4 */
async function collect(s, label, late) {
  const { page } = s;
  await home(page);
  const before = await count(page, 'home-late-count');
  const loan = await must('Admin', 'GET', `${LOANS}/${late.id}`);
  const said = flat(await row(page, late.id).innerText());
  proof.check(`${label}: a late borrower, how much is late and since when`, said.includes(late.name) && said.includes('قسطًا متأخرًا') && said.includes('متأخر منذ'), said);
  await row(page, late.id).locator('button').click();
  await tid(page, 'collect-preview').waitFor({ timeout: 15000 });
  await field(page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', late.account);
  await page.locator(`${COLLECT_SAVE} button:not([disabled])`).click();
  await tid(page, 'collect-dialog').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  const after = await must('Admin', 'GET', `${LOANS}/${late.id}`);
  proof.check(`${label}: collected once`, after.payments.length === loan.payments.length + 1 && after.loan.figures.late === 0, `${after.loan.figures.late} late`);
  await proof.until(`${label}: they leave the list and the count falls by one`, async () => (await row(page, late.id).count()) === 0 && (await count(page, 'home-late-count')) === before - 1);
  await clean(s, `${label} collected`);
}

async function asAdmin(browser, { name, options }, d) {
  const s = await login(browser, 'Admin', options);
  const { page } = s;
  await figures(s, `${name} Admin`, 'Admin');
  await page.screenshot({ path: join(OUT, `finhome-${name}.png`), fullPage: true });
  await proof.axe(s, `${name} home`);
  await clean(s, `${name} Admin home`);
  await headings(s, `${name} Admin`);
  await layout(s, name);
  await quickButtons(s, `${name} Admin`);
  await atTheQuestion(s, `${name} Admin`, d.noAccount);
  await collect(s, `${name} Admin`, d.late);
  await s.context.close();
}

// ─── as a person of one fund ───────────────────────────────────────────────────────────────────────────────────────
/** A list alone is as wide as the work. */
async function wholeWidth(page, id) {
  const [list, work] = [await box(page, id), await page.locator(`${HOME} .work`).boundingBox()];
  return { ok: Math.abs(list.width - work.width) < 2, said: `${list.width} / ${work.width}` };
}

async function oneFund(browser, { name, role, options }, d) {
  const s = await login(browser, role, options);
  const { page } = s;
  const label = `${name} one fund`;
  // 5
  await figures(s, label, role);
  proof.check(`${label}: they are this fund's`, (await homeTotals(page)).join('|') === [figure(500), figure(1000)].join('|'), (await homeTotals(page)).join(' | '));
  const buttons = (await tid(page, 'home-quick').locator('button').allInnerTexts()).map(flat);
  proof.check(`${label}: no «تحصيل قسط»`, buttons.join('|') === 'قبض|صرف|تحويل', buttons.join('|'));
  const width = await wholeWidth(page, 'home-docs');
  proof.check(`${label}: no late borrowers, never asked for, and the documents take the width`, (await tid(page, 'home-late').count()) === 0 && !s.net.some((c) => c.path.startsWith(LOANS)) && width.ok, width.said);
  proof.check(`${label}: the count is their own waiting documents`, (await count(page, 'home-docs-count')) === 2 && (await waitingOf(role)) === 2, '');
  await proof.axe(s, label);
  await clean(s, label);

  // 6
  const mark = s.net.length;
  await row(page, d.ready).locator('button').dblclick();
  await row(page, d.ready).waitFor({ state: 'detached', timeout: 15000 });
  const toast = flat((await page.locator('.ams-toast').allInnerTexts()).join(' '));
  await settled(page);
  const doc = await must(role, 'GET', `${T}/${d.ready}`);
  const submits = s.net.slice(mark).filter((c) => c.method === 'POST' && c.path === `${T}/${d.ready}/submit`).length;
  proof.check(`${label} «ترحيل»: one press posts, with no question`, submits === 1 && doc.status === 'Approved' && fin.ledgerRows(d.ready) === 1 && (await openWindows(page)) === 0, `${submits} call(s), ${doc.status}`);
  proof.check(`${label} «ترحيل»: it says what was posted`, toast.includes(doc.number) && toast.includes(figure(75)), toast);
  proof.check(`${label} «ترحيل»: the balance moved once`, fin.balanceOf(d.box) === 925 && (await homeTotals(page))[1] === figure(925), `${fin.balanceOf(d.box)}`);
  proof.check(`${label} «ترحيل»: the count fell by one`, (await count(page, 'home-docs-count')) === 1, `${await count(page, 'home-docs-count')}`);
  await proof.until(`${label} «ترحيل»: the focus is on the list's heading`, () => page.evaluate(() => document.activeElement?.id === 'home-docs-h'));
  await clean(s, `${label} posted`);

  // 7
  const refused = [`409 ${T}/${d.tooMuch}/submit`];
  await row(page, d.tooMuch).locator('button').click();
  await tid(page, 'transaction-error').waitFor({ timeout: 15000 });
  await settled(page);
  const why = await words(page, 'transaction-error');
  proof.check(`${label}: a refused «ترحيل» opens the document with why`, why.includes('رصيد') && (await must(role, 'GET', `${T}/${d.tooMuch}`)).status === 'Draft' && fin.ledgerRows(d.tooMuch) === 0, why);
  await clean(s, `${label} refused`, refused);
  await shut(page);
  await must('Admin', 'POST', `${T}/${d.tooMuch}/cancel`, { reason: 'KPROOF finhome' });

  // 8
  await home(page);
  proof.check(`${label}: the box not counted is named, with its button`, (await words(page, 'home-cash-due')).includes('لم تُجرد من قبل') && (await words(page, 'home-cash-due')).includes('جرد خزينة'), await words(page, 'home-cash-due'));
  proof.check(`${label}: work remains, so the page does not say that nothing waits`, (await tid(page, 'home-clear').count()) === 0 && (await tid(page, 'home-docs-none').count()) === 1, '');
  await tid(page, 'home-cash-due').locator('button').click();
  await tid(page, 'check-typed').waitFor({ timeout: 15000 });
  await settled(page);
  await tid(page, 'check-typed').locator('input').fill('925');
  await proof.until(`${label}: the count window opens on that box`, async () => (await words(page, 'check-difference')) === 'مطابق: لا فرق.');
  await tid(page, 'check-save').locator('button').click();
  await tid(page, 'approved-detail').waitFor({ timeout: 15000 });
  await settled(page);
  await shut(page);
  await proof.until(`${label}: counted, the reminder is gone`, async () => (await tid(page, 'home-cash-due').count()) === 0);

  // 9
  await proof.until(`${label}: with nothing waiting the page says so`, async () => (await tid(page, 'home-clear').count()) === 1 && (await words(page, 'home-clear')) === 'لا شيء ينتظرك الآن.');
  await proof.axe(s, `${label}, nothing waits`);
  await clean(s, `${label}, nothing waits`, refused);
  await page.screenshot({ path: join(OUT, `finhome-clear-${name}.png`), fullPage: true });
  await s.context.close();
}

/** 10 */
async function loansOnly(browser, { name, options }) {
  const s = await login(browser, LOANS_ONLY, options);
  const { page } = s;
  const label = `${name} loans only`;
  await home(page);
  const d = await must(LOANS_ONLY, 'GET', '/api/finance/dashboard');
  proof.check(`${label}: the loan fund's figures`, (await homeTotals(page)).join('|') === [figure(d.bankTotal), figure(d.cashTotal)].join('|'), (await homeTotals(page)).join(' | '));
  const width = await wholeWidth(page, 'home-late');
  proof.check(`${label}: no documents, never asked for, and the borrowers take the width`, (await tid(page, 'home-docs').count()) === 0 && !s.net.some((c) => c.path.startsWith(T)) && width.ok, width.said);
  proof.check(`${label}: no quick button and no reminder`, (await tid(page, 'home-quick').count()) === 0 && (await tid(page, 'home-cash-due').count()) === 0, '');
  const rows = page.locator(`${HOME} [data-attention-id]`);
  if (await rows.count()) {
    const buttons = [...new Set((await rows.locator('button').allInnerTexts()).map(flat))];
    proof.check(`${label}: «فتح» only`, buttons.join('|') === 'فتح', buttons.join('|'));
    await rows.first().locator('button').click();
    await tid(page, 'loan-head').waitFor({ timeout: 15000 });
    await settled(page);
    proof.check(`${label}: it opens the loan's window here`, new URL(page.url()).pathname === '/finance', page.url());
    await clean(s, `${label} the loan`);
    await shut(page);
  } else log('NOT PROVEN: «فتح» on a late borrower - no loan is late');
  await proof.axe(s, label);
  await clean(s, label);
  await s.context.close();
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin', 'FinanceManager']) await tokenFor(role);
  const ids = await people();
  for (const role of [...WIDTHS.map((w) => w.role), LOANS_ONLY]) await tokenFor(role);
  const d = await makeData(ids);
  log(`data ${TAG}`);
  log('NOT PROVEN: a fund below zero can\'t be made through the API; its line is in finance-dashboard-page.spec.ts');
  for (const w of WIDTHS) await asAdmin(browser, w, d[w.name]);
  // One late borrower for the reader, who only looks.
  await lateLoan('reader');
  for (const w of WIDTHS) await loansOnly(browser, w);
  const done = await Promise.allSettled(WIDTHS.map((w) => oneFund(browser, w, d[w.name])));
  done.forEach((r, i) => r.status === 'rejected' && proof.fail(`${WIDTHS[i].name} one fund: aborted: ${r.reason.stack}`));
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
