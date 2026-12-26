// FMO-1 live web proof (association_docs#139): the family page's «المالية» card lists the money the family received, from the
// documents that name it. Through the real /login, on a desktop and on a phone. It needs the API with
// GET /api/finance/families/{id}/payments. KPROOF-FMO data through the API in node; nothing is deleted.
//   Data: family A has a direct payment of 120 (reversed), one of 75, one of 33 dated 40 days ago, a Draft of 10, a loan of 1,000 and
//   its share (100 + 30) of one sponsorship order of 280 whose other family is B (150).
//   0  the API: A's own share is 130 and B's 150, the totals, and «ما صُرف للأسر» gives the total of the page
//   1  Admin: the period (this year first, then this month and all time), the totals, every row against the API, the reversed one
//      struck through with its reason, the second page (never in the address), a document opens; B's page shows 150
//   2  FmoReader (families and sponsorships, no money): the same documents, «—» for every amount, no link
//   3  FmoFamilies (families only): no card and no call
//   4  PtyReader (sponsorships only): the API sends null amounts; the family page is not theirs, so its address asks for nothing
//   Every step: no call to a party-accounts route, no failed call, no GUID, no Latin text, no foreign date, nothing past the screen; axe.
// PtyReader is created by pty.mjs: run that once before. The other two are made here.
//
//   AMS_TEST_PASSWORD=… [AMS_API_DIR=…] [AMS_CHROMIUM_PATH=…] node e2e/cloud/fmo1.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, api, must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { latinWords, launch, log, login, plainText, Proof, ROLES, settled, visit } from './login.mjs';
import { loanWorld, money, newTag, nid, payOut, today } from './r2lib.mjs';

const proof = new Proof('fmo1');
const TAG = newTag('FMO');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const PAGE_SIZE = 5;
const SOURCE = { Direct: 'صرف مباشر', Need: 'احتياج', Sponsorship: 'كفالة', Loan: 'قرض حسن' };
const STATUS = { Draft: 'مسودة', PendingApproval: 'بانتظار الترحيل', Approved: '\u0645\u064F\u0631\u062D\u0651\u0644', Rejected: 'مرفوض', Cancelled: 'ملغي' };
const PERIOD = { month: `?from=${today().slice(0, 7)}-01&to=${today()}`, year: `?from=${today().slice(0, 4)}-01-01&to=${today()}`, all: '' };
const shown = (amount) => (amount === null ? '—' : money(amount));
const payments = (role, family, query = '') => must(role, 'GET', `/api/finance/families/${family}/payments${query}`);
const admin = (method, path, body) => must('Admin', method, path, body);

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function seed() {
  const fin = await finlib();
  const token = await tokenFor('Admin');
  const social = lib.sql1('select "Id" from ben."SocialStatuses" where "IsActive" order by "CreatedAtUtc" limit 1');
  const caseType = lib.sql1('select "Id" from ben."CaseTypes" where "IsActive" order by "CreatedAtUtc" limit 1');
  const family = async (label) => {
    const name = `KPROOF-FMO ${label} ${TAG}`;
    return (await createFamily(admin, { fullNameAr: name, socialStatusId: social, caseTypeIds: [caseType], head: familyHead(name) })).id;
  };
  const A = await family('أ');
  const B = await family('ب');

  const cash = await fin.createAccount(token, { nameAr: `KPROOF-FMO خزينة ${TAG}`, fundId: fin.FUND.general(), opening: 5000, date: lib.dayOffset(-60) });
  const pay = (amount, date = today()) => fin.expense(token, { accountId: cash, amount, date, payeeFamilyId: A, payeeText: null });
  const reversed = await pay(120);
  await fin.submit(token, reversed);
  await fin.submit(token, await fin.reverse(token, reversed));
  await fin.submit(token, await pay(75));
  await fin.submit(token, await pay(33, lib.dayOffset(-40)));
  const draft = await pay(10);

  const world = await loanWorld(TAG, { amount: 1000, rate: 0, months: 10 });
  const loanCash = await fin.createAccount(token, { nameAr: `KPROOF-FMO خزينة القرض ${TAG}`, fundId: fin.FUND.loan() });
  await fin.submit(token, await fin.income(token, { accountId: loanCash, amount: 6000, category: 'LOAN-DONATIONS' }));
  const borrowerId = (await admin('POST', '/api/finance/borrowers', {
    fullName: `KPROOF-FMO مقترض ${TAG}`, nationalId: nid(), phone: null, centerId: world.center, villageId: world.village, familyId: A, notes: 'KPROOF' })).id;
  const loan = (await admin('POST', '/api/finance/loans', {
    borrowerId, newBorrower: null, productId: world.product, projectId: world.project, registrationDate: today(), executionDateOverride: null, guarantor: null, notes: 'KPROOF' })).id;
  await payOut('FinanceManager', loan, loanCash);

  // One order for both families, in a fund of its own, whose sponsor paid enough. A has two lines in it.
  const monthly = lib.sql1('select "Id" from spn."DurationTypes" where "Unit" = 3 and "Every" = 1 and "IsActive" limit 1');
  const supplierId = (await admin('POST', '/api/suppliers', { nameAr: `KPROOF-FMO كافل ${TAG}`, supplierType: 'DonorIndividual',
    phone: `0104${Math.floor(Math.random() * 9e6) + 1e6}`, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF' })).id;
  const sp = (await admin('POST', '/api/spn/sponsorships', { type: 'Direct',
    sponsorship: { nameAr: `KPROOF-FMO كفالة ${TAG}`, fundId: null, createFund: true, targetFamilies: null, startDate: today(), endDate: null, notes: null },
    sponsor: { supplierId, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: today(), endDate: null, notes: null } })).id;
  const fundId = lib.sql1(`select "FundId" from spn."Sponsorships" where "Id" = '${sp}'`);
  await lib.waitFor(() => lib.sql1(`select 1 from fin."Funds" where "Id" = '${fundId}' and "IsActive"`), 'the fund of the sponsorship');
  const spnCash = await fin.createAccount(token, { nameAr: `KPROOF-FMO خزينة الكفالة ${TAG}`, fundId });
  const needs = [];
  for (const [fam, amount] of [[A, 100], [A, 30], [B, 150]]) {
    const id = (await admin('POST', `/api/spn/families/${fam}/needs`, {
      need: { beneficiaryId: null, titleAr: `KPROOF-FMO مصروف ${amount} ${TAG}`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly,
        dueDate: today(), endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
      cost: { quantity: null, unitPrice: null, amount }, cashAlternative: null })).id;
    await admin('POST', `/api/spn/needs/${id}/submit`);
    needs.push(id);
  }
  await admin('POST', `/api/spn/sponsorships/${sp}/activate`);
  for (const needId of needs) await admin('POST', `/api/spn/sponsorships/${sp}/assignments`, { needId, memberId: null, fromDate: today() });
  const memberId = (await admin('GET', `/api/spn/sponsorships/${sp}`)).members[0].id;
  const paid = (await admin('POST', `/api/spn/sponsorships/${sp}/payments`, { memberId, amount: 280, paidOn: today(), reference: `KPROOF ${TAG}`, notes: null })).id;
  await admin('POST', `/api/spn/payments/${paid}/confirm`, { accountId: spnCash });
  const due = (await admin('GET', `/api/spn/due?sponsorshipId=${sp}`)).rows.filter((r) => needs.includes(r.needId));
  const orderId = (await admin('POST', '/api/spn/orders', { sponsorshipId: sp, kind: 'Cash',
    rows: due.map((r) => ({ assignmentId: r.assignmentId, day: r.day })), notes: `KPROOF ${TAG}` })).id;
  await admin('POST', `/api/spn/orders/${orderId}/execute`, { choice: 'Own', reason: null, accountId: spnCash });
  const order = await lib.waitFor(() => lib.sql1(`select "Id" from fin."FinancialTransactions" where "SourceSponsorshipDocumentId" = '${orderId}' and "Status" = 3`), 'the posted document of the order');

  // The two readers of the family page: no role, only these grants.
  const { newUser } = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'rvlib.mjs')).href);
  // The labels are the API library's own (`EMPLOYEE_NAME_AR` in rvlib.mjs).
  for (const [role, label, grants] of [
    ['FmoReader', 'fmo1sps', ['Inventory.Beneficiaries.View', 'Beneficiaries.Sponsorships.View']],
    ['FmoFamilies', 'nwfaidread', ['Inventory.Beneficiaries.View']],
  ]) {
    const user = await newUser(token, label, []);
    for (const permission of grants) await fin.grantPermission(token, user, permission);
    ROLES[role] = user.userName;
  }
  return { A, B, reversed, draft, order };
}

// ─── the card ──────────────────────────────────────────────────────────────────────────────────────────────────────
const card = (page) => page.getByTestId('family-finance-card');
const read = async (page, id) => plainText(await card(page).getByTestId(id).innerText()).trim();

/** The rows on screen, each as the card shows it. */
const rowsOf = (page) =>
  card(page).getByTestId('family-payment').evaluateAll((els) => els.map((e) => {
    const at = (id) => e.querySelector(`[data-testid="${id}"]`);
    const text = (id) => at(id)?.textContent.trim() ?? null;
    return {
      number: text('family-payment-number'), href: at('family-payment-number')?.getAttribute('href') ?? null, date: e.querySelector('ams-date').textContent.trim(),
      source: text('family-payment-source'), amount: text('family-payment-amount'), status: text('family-payment-status'), out: text('family-payment-out'),
      struck: getComputedStyle(at('family-payment-amount')).textDecorationLine.includes('line-through'),
    };
  }));

/** The rows the card must show for the API's `items`, to a reader who may open the documents or not. */
const expected = (items, mayOpen) => items.map((i) => {
  const out = !i.counted && i.amount !== null;
  return {
    number: i.number, href: mayOpen ? `/finance/transactions?open=${i.transactionId}` : null, date: i.date.split('-').reverse().join('/'),
    source: SOURCE[i.source], amount: shown(i.amount), status: i.isReversed ? 'معكوس' : STATUS[i.status],
    out: out ? (i.isReversed ? 'معكوس، لا يُحسب في المجموع' : 'لا يُحسب في المجموع') : null, struck: out && i.isReversed,
  };
});

/** The card against the API's answer for the same reader and period: the totals, the last movement and the first page of rows. */
async function same(page, label, answer, mayOpen) {
  const figures = [await read(page, 'family-finance-received'), await read(page, 'family-finance-loans'), await read(page, 'family-finance-last')];
  const want = [shown(answer.received), shown(answer.loans), answer.lastMovementOn?.split('-').reverse().join('/') ?? '—'];
  proof.check(`${label}: «استلمت», «قروض» and «آخر حركة» are the API's`, figures.join(' | ') === want.join(' | '), `${figures.join(' | ')} / ${want.join(' | ')}`);
  const [got, rows] = [await rowsOf(page), expected(answer.items.slice(0, PAGE_SIZE), mayOpen)];
  const wrong = rows.findIndex((r, i) => JSON.stringify(r) !== JSON.stringify(got[i]));
  proof.check(`${label}: the rows are the API's, in its order`, got.length === rows.length && wrong < 0,
    wrong < 0 ? `${got.length} of ${rows.length}` : `row ${wrong + 1}: ${JSON.stringify(got[wrong])} / ${JSON.stringify(rows[wrong])}`);
}

/** Since `from`: nothing failed, and nothing asked for a party account. The page: Arabic only, no GUID, nothing past the screen. */
async function clean(s, label, from) {
  const net = s.net.slice(from);
  // A session refresh over the rate limit is not counted: `visit` waits and opens the page again.
  const failed = net.filter((r) => r.status >= 400 && !(r.status === 429 && r.path === '/api/auth/refresh')).map((r) => `${r.status} ${r.method} ${r.path}`);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const party = net.filter((r) => r.path.includes('/party-accounts')).map((r) => r.path);
  proof.check(`${label}: no call to a party-accounts route`, party.length === 0, party.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const over = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${label}: nothing past the screen`, over <= 0, `${over}px`);
  await proof.step(s, label);
}

async function open(page, family) {
  await visit(page, `/beneficiaries/${family}/money`);
  await card(page).getByTestId('family-finance-received').waitFor({ timeout: 15000 });
  await settled(page);
}
async function pick(page, period) {
  await card(page).locator(`[data-segment="${period}"]`).click();
  await settled(page);
}

// ─── the walks ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function adminWalk(s, device, d, answers) {
  const { page } = s;
  const at = (text) => `Admin ${device}: ${text}`;
  let from = s.net.length;
  await open(page, d.A);
  const chosen = await card(page).locator('[data-segment][aria-checked="true"]').getAttribute('data-segment');
  proof.check(at('the card starts on this year'), chosen === 'year', chosen ?? 'none');
  await same(page, at('this year'), answers.A.year, true);
  const words = await card(page).innerText();
  proof.check(at('no party account number and no «كشف الحساب»'), !/رقم الحساب|كشف الحساب/.test(words) && (await card(page).locator('a[href*="tab=parties"]').count()) === 0, '');
  await page.screenshot({ path: join(OUT, `fmo1-admin-${device}.png`), fullPage: true });
  await proof.axe(s, `family money, ${device}`);
  await pick(page, 'month');
  await same(page, at('this month'), answers.A.month, true);

  await pick(page, 'all');
  await same(page, at('all time'), answers.A.all, true);
  const all = await rowsOf(page);
  const next = card(page).getByRole('button', { name: 'الصفحة التالية' });
  await next.click();
  await settled(page);
  const second = await rowsOf(page);
  const rest = expected(answers.A.all.items.slice(PAGE_SIZE), true);
  proof.check(at('the second page holds the other rows'), JSON.stringify(second) === JSON.stringify(rest), `${second.length} of ${rest.length}`);
  proof.check(at('the page and the period stay out of the address'), new URL(page.url()).search === '', page.url());
  const byId = (id) => [...all, ...second].find((r) => r.href?.endsWith(id));
  const [rev, draft, order] = [byId(d.reversed), byId(d.draft), byId(d.order)];
  proof.check(at('the reversed payment says «معكوس», is struck through and says it is not counted'),
    rev?.status === 'معكوس' && rev.struck && rev.amount === money(120) && !!rev.out, JSON.stringify(rev));
  proof.check(at('the Draft is listed and not counted'), draft?.status === STATUS.Draft && !!draft.out, JSON.stringify(draft));
  proof.check(at('the order shows the family\'s own 130, not the 280 of the order'), order?.source === 'كفالة' && order.amount === money(130), JSON.stringify(order));
  await clean(s, at('family A'), from);

  from = s.net.length;
  await open(page, d.B);
  await same(page, at('the other family'), answers.B.year, true);
  proof.check(at('the other family sees its own 150'), (await read(page, 'family-finance-received')) === money(150), await read(page, 'family-finance-received'));
  await clean(s, at('family B'), from);

  from = s.net.length;
  await card(page).getByTestId('family-payment-number').first().click();
  await page.waitForURL((u) => u.pathname === '/finance/transactions' && u.searchParams.get('open') === d.order, { timeout: 15000 });
  await page.getByTestId('transaction-amount').waitFor({ timeout: 15000 });
  await settled(page);
  const failed = s.net.slice(from).filter((r) => r.status >= 400);
  proof.check(at('a row opens its document'), failed.length === 0, failed.map((r) => `${r.status} ${r.path}`).join(', '));
  await proof.step(s, at('the document'));
  if (device === 'desktop') {
    await open(page, d.A);
    await proof.sweep(s, 'fmo1-family', {});
  }
}

async function readerWalk(s, device, d, answer) {
  const { page } = s;
  const at = (text) => `reader ${device}: ${text}`;
  const from = s.net.length;
  await open(page, d.A);
  await pick(page, 'all');
  await same(page, at('all time'), answer, false);
  const amounts = (await card(page).locator('[data-money]').allTextContents()).map((t) => t.trim());
  proof.check(at('every amount is «—», never 0'), amounts.length === 2 + PAGE_SIZE && amounts.every((t) => t === '—'), amounts.join(' | '));
  proof.check(at('no link in the card'), (await card(page).locator('a').count()) === 0, '');
  await page.screenshot({ path: join(OUT, `fmo1-reader-${device}.png`), fullPage: true });
  await proof.axe(s, `family money, reader, ${device}`);
  await clean(s, at('family A'), from);
}

const browser = await launch();
try {
  const d = await seed();
  log(`seeded families ${d.A} and ${d.B}`);
  // One sign-in at a time: two of one user at the same moment make one answer 409. The walks then run side by side.
  for (const role of ['Admin', 'FmoReader', 'FmoFamilies']) await tokenFor(role);

  // ─── 0. the API ──────────────────────────────────────────────────────────────────────────────────────────────────
  const answers = { A: {}, B: {} };
  for (const family of ['A', 'B']) for (const period of Object.keys(PERIOD)) answers[family][period] = await payments('Admin', d[family], PERIOD[period]);
  const all = answers.A.all;
  const own = (family) => answers[family].all.items.find((i) => i.transactionId === d.order)?.amount;
  proof.check('API: one order, each family its own amount', own('A') === 130 && own('B') === 150, `${own('A')} / ${own('B')}`);
  proof.check('API: 75 + 33 + 130 received, the loan apart, the reversed 120 and the Draft left out', all.received === 238 && all.loans === 1000 && all.items.length === 6,
    `${all.received} / ${all.loans} / ${all.items.length} documents`);
  for (const family of ['A', 'B']) {
    const report = await admin('GET', `/api/finance/reports/family-received?${PERIOD.year.slice(1)}&familyId=${d[family]}`);
    proof.check(`«ما صُرف للأسر» gives family ${family} the total of its page`, report.total === answers[family].year.received, `${report.total} / ${answers[family].year.received}`);
  }
  const masked = await payments('FmoReader', d.A);
  proof.check('API: the reader gets the same documents with every amount null', masked.received === null && masked.loans === null
    && masked.items.length === all.items.length && masked.items.every((i) => i.amount === null), `${masked.received} / ${masked.items.length}`);

  // ─── 1 and 2. Admin and the reader, desktop and phone ────────────────────────────────────────────────────────────
  const sessions = [];
  for (const role of ['Admin', 'FmoReader']) {
    for (const [device, viewport] of [['desktop', DESKTOP], ['phone', PHONE]]) sessions.push({ role, device, s: await login(browser, role, { viewport }) });
  }
  await Promise.all(sessions.map(async ({ role, device, s }) => {
    try {
      await (role === 'Admin' ? adminWalk(s, device, d, answers) : readerWalk(s, device, d, masked));
    } catch (e) {
      proof.fail(`${role} ${device}: ${e?.stack ?? e}`);
    }
    await s.context.close();
  }));

  // ─── 3. families only ────────────────────────────────────────────────────────────────────────────────────────────
  const asked = (s, from) => s.net.slice(from).filter((r) => r.path.startsWith('/api/finance/families/')).length;
  const fam = await login(browser, 'FmoFamilies');
  let from = fam.net.length;
  await visit(fam.page, `/beneficiaries/${d.A}/money`);
  await fam.page.getByTestId('money-summary').waitFor({ timeout: 15000 });
  await settled(fam.page);
  proof.check('families only: no card and no call', (await card(fam.page).count()) === 0 && asked(fam, from) === 0, `${asked(fam, from)} calls`);
  await clean(fam, 'families only', from);
  await fam.context.close();

  // ─── 4. sponsorships only ────────────────────────────────────────────────────────────────────────────────────────
  const pty = await api('PtyReader', 'GET', `/api/finance/families/${d.A}/payments`);
  proof.check('PtyReader: the API sends the documents with every amount null', pty.status === 200 && pty.data.received === null && pty.data.loans === null
    && pty.data.items.length === all.items.length && pty.data.items.every((i) => i.amount === null), `${pty.status}`);
  const rd = await login(browser, 'PtyReader', { viewport: PHONE });
  from = rd.net.length;
  await visit(rd.page, `/beneficiaries/${d.A}/money`);
  proof.check('PtyReader: the family page is not theirs, and it asks for nothing', new URL(rd.page.url()).pathname === '/not-authorized' && asked(rd, from) === 0, rd.page.url());
  await clean(rd, 'PtyReader', from);
  await rd.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
