// «تمت المراجعة»: the way out of «تحتاج مراجعة» for a posted document that is flagged for review. Live web proof, through
// the real /login. A loan collection whose amount differs from the installment posts at once and flagged; nothing else
// about it is waiting.
//   Data: KPROOF-REVIEW {tag} through the API (UTF-8 from node; nothing deleted): one paid-out loan (installment 900) and
//   four collections of 500, two for each width.
//   1  kproof.frdclerk (no role; Transactions.View, neither Loans.Manage nor Transactions.Reverse), desktop and phone: the
//      register's row offers «مراجعة», the window shows the note and no «تمت المراجعة»
//   2  Admin, desktop: the finance home offers «مراجعة» on a flagged posted document, never «ترحيل», and it opens the window
//   3  Admin, desktop and phone, the register: the collection is under «تحتاج مراجعة» with «مراجعة»; its window's «تمت
//      المراجعة» calls the loans' route, the note goes, the open history is read again, the row leaves the view and the
//      view's count follows
//   4  Admin, desktop and phone, the collections tab: the row shows «تحتاج مراجعة»; «تمت المراجعة» on it clears it in place,
//      it leaves the view and the view's count follows
//   Every session: no failed call (≥ 400), no GUID, no Latin outside dir="ltr", no foreign date, nothing scrolls sideways.
//   Not proved here: POST /transactions/{id}/review (any other document) - the web has no short way to flag one; the choice
//   between the two routes is in next-step.spec.ts, the route itself in the API's frd proof.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/review-flag.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { finlib, lib } from './chain.mjs';
import { failedCalls, latinWords, launch, log, login, Proof, readUntil, settled, tokenClaims, visit } from './login.mjs';
import { loanWorld, registerLoan, today } from './r2lib.mjs';

const proof = new Proof('review-flag');
const TAG = `REVIEW ${Date.now().toString(36).toUpperCase()}`;
const FM = 'FinanceManager';
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const REVIEWED = 'تمت مراجعة المستند';
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
/** A document's row, in the table or as a card. */
const rowIn = (page, table, id) => tid(page, table).locator(`[data-row-id="${id}"]`);
const doc = (id) => must('Admin', 'GET', `/api/finance/transactions/${id}`);
const viewCount = async (page, view) => Number((await page.locator(`[data-view="${view}"] [data-testid="view-count"]`).innerText()).trim());

async function clean(s, label) {
  const failed = failedCalls(s.net);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  proof.check(`${label}: nothing scrolls sideways`, wide.sw <= wide.iw, `${wide.sw}/${wide.iw}`);
  await proof.step(s, label);
}

/** Presses `button` and says whether the toast showed (it stays 2.4 s, so it is looked for at once). */
async function pressReviewed(page, button, label) {
  await button.click();
  const shown = await page.locator('.ams-toast', { hasText: REVIEWED }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check(`${label}: «${REVIEWED}»`, shown, '');
  await settled(page);
}

/** The review calls a session made since `from`. */
const reviewCalls = (s, from) => s.net.slice(from).filter((c) => c.method === 'POST' && c.path.endsWith('/review')).map((c) => `${c.status} ${c.path}`);

/** The register on «تحتاج مراجعة», searched for one document. */
async function openFlagged(page, number) {
  await visit(page, '/finance/transactions?tab=register');
  await page.locator('[data-view="review"]').click();
  await settled(page);
  await tid(page, 'register-search').fill(number);
  await settled(page);
}

/** The collections tab on «تحتاج مراجعة», searched for one document. */
async function openFlaggedCollections(page, number) {
  await visit(page, '/finance/loans?tab=collections');
  await page.locator('[data-view="review"]').click();
  await settled(page);
  await page.locator('.filters input[placeholder^="الاسم أو الرقم القومي"]').fill(number);
  await settled(page);
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The finance clerk of frd.mjs (no role, the same grants), made here when that proof has not run on this database. */
async function ensureClerk() {
  const admin = await tokenFor('Admin');
  const user = { email: 'kproof.frdclerk@local', nationalId: '29001010199933' };
  const grants = ['Finance.Dashboard.View', 'Finance.Transactions.View', 'Finance.Transactions.Create', 'Finance.Transactions.Submit', 'Finance.Funds.View', 'Finance.Funds.AllFunds'];
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-FRD', lastNameAr: 'كاتب الحسابات', nationalId: user.nationalId, departmentId: department.id, hireDate: '2026-01-01',
      notes: `KPROOF frd: ${grants.join(', ')}; no role`, email: user.email }, [201]);
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? 'kproof.frdclerk', { grant: !emp.hasSystemAccess });
  for (const permission of grants) {
    const granted = lib.sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = '${permission}' and "IsGranted" and "IsActive"`);
    if (granted === '0') await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF review-flag', expiresAt: null }, [200, 204]);
  }
}

/** Posts a document the API left as a Draft (a payout and a collection post at once since NOAPP). */
async function posted(id) {
  if ((await doc(id)).status === 'Draft') await must('Admin', 'POST', `/api/finance/transactions/${id}/submit`, undefined, [204]);
  return doc(id);
}

/** A paid-out loan of this run and `n` collections of 500 on it (the installment is 900), each posted and flagged. */
async function flaggedCollections(n) {
  const fin = await finlib();
  const account = await fin.createAccount(await tokenFor('Admin'), { nameAr: `KPROOF-خزينة ${TAG}`, fundId: fin.FUND.loan(), opening: 0 });
  const gift = await must('Admin', 'POST', '/api/finance/incomes', {
    date: today(), amount: 30000, accountId: account, categoryId: fin.categoryId('LOAN-DONATIONS'), paymentMethod: null, sourceSupplierId: null,
    sourceText: 'KPROOF', reference: null, notes: `KPROOF-تبرع ${TAG}`, kitchenId: null, seasonId: null }, [201]);
  await posted(gift.id);
  const world = await loanWorld(TAG);
  const { loan } = await registerLoan(FM, world, { name: `KPROOF-مستفيد ${TAG}` });
  const pay = await must(FM, 'POST', `/api/finance/loans/${loan}/payout`, { accountId: account, date: null, method: null, reference: null });
  await posted(pay.transactionId);
  const made = [];
  for (let i = 0; i < n; i++) {
    const c = await must(FM, 'POST', `/api/finance/loans/${loan}/collections`, { date: today(), amount: 500, accountId: account, method: null, notes: `KPROOF ${TAG}` });
    const d = await posted(c.transactionId);
    proof.check(`collection ${d.number} is posted and flagged`, d.status === 'Approved' && d.needsReview && d.loanId === loan, `${d.status}, needsReview ${d.needsReview}`);
    made.push(d);
  }
  return made;
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1: the clerk reads the note and has no button. */
async function clerk(browser, width, d) {
  const s = await login(browser, 'FrdClerk', width.options);
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  const extra = ['Finance.Loans.Manage', 'Finance.Transactions.Reverse'].filter((p) => permissions.includes(p));
  proof.check(`clerk ${width.name}: may read documents, may not review`, permissions.includes('Finance.Transactions.View') && extra.length === 0, extra.join(', '));
  await openFlagged(page, d.number);
  const next = rowIn(page, 'transactions-table', d.id).locator('[data-next="open"]');
  proof.check(`clerk ${width.name}: the row offers «مراجعة»`, (await next.count()) === 1 && (await next.innerText()).trim() === 'مراجعة', '');
  await next.locator('button').click();
  const banner = tid(page, 'needs-review-banner');
  await banner.waitFor({ timeout: 10000 });
  await settled(page);
  proof.check(`clerk ${width.name}: the note is shown`, (await banner.innerText()).includes('يحتاج مراجعة'), await banner.innerText());
  proof.check(`clerk ${width.name}: no «تمت المراجعة»`, (await tid(page, 'tx-review').count()) === 0, '');
  await clean(s, `clerk ${width.name}`);
  await s.context.close();
}

/** 2: the finance home. Its queue reads the 5 newest documents and may show 4 of them. */
async function home(s) {
  const { page } = s;
  const newest = (await must('Admin', 'GET', '/api/finance/transactions?needsAction=true&page=1&size=5')).items.slice(0, 4);
  const d = newest.find((t) => t.status === 'Approved' && t.needsReview);
  if (!d) {
    log('home: no flagged posted document among the 4 newest - the home row is not checked');
    return;
  }
  await visit(page, '/finance');
  await settled(page);
  const row = page.locator(`[data-attention-id="tx:${d.id}"]`);
  const text = (await row.innerText()).replace(/\s+/g, ' ');
  const buttons = (await row.locator('button').allInnerTexts()).map((t) => t.trim());
  proof.check('home: a flagged posted document offers «مراجعة» only', buttons.join('|') === 'مراجعة' && text.includes('تحتاج مراجعة'), text);
  await row.locator('button').click();
  await tid(page, 'needs-review-banner').waitFor({ timeout: 10000 });
  await settled(page);
  await clean(s, 'home opens the flagged document');
}

/** 3: cleared from the document's window. */
async function fromWindow(s, width, d) {
  const { page } = s;
  const label = `window ${width.name}`;
  await openFlagged(page, d.number);
  const row = rowIn(page, 'transactions-table', d.id);
  const next = row.locator('[data-next]');
  proof.check(`${label}: under «تحتاج مراجعة» with «مراجعة»`, (await next.count()) === 1 && (await next.innerText()).trim() === 'مراجعة', (await row.allInnerTexts()).join(' ').replace(/\s+/g, ' '));
  await next.locator('button').click();
  const banner = tid(page, 'needs-review-banner');
  await banner.waitFor({ timeout: 10000 });
  await tid(page, 'history-toggle').click();
  await settled(page);
  await clean(s, `${label} before`);
  await page.screenshot({ path: join(OUT, `review-flag-window-${width.name}.png`) });

  const mark = s.net.length;
  await pressReviewed(page, tid(page, 'tx-review'), label);
  const calls = reviewCalls(s, mark);
  proof.check(`${label}: one call, the loans' route`, calls.length === 1 && calls[0] === `204 /api/finance/loans/collections/${d.id}/review`, calls.join(', '));
  proof.check(`${label}: the open history was read again`, s.net.slice(mark).some((c) => c.path === `/api/finance/transactions/${d.id}/history`), '');
  await proof.until(`${label}: the note is gone, the window stays`, async () => (await banner.count()) === 0 && (await tid(page, 'tx-actions').count()) === 1);
  proof.check(`${label}: the API says reviewed, still posted`, await doc(d.id).then((t) => !t.needsReview && t.status === 'Approved'), '');

  await tid(page, 'drawer-close').click();
  await proof.until(`${label}: the row left the view`, async () => (await row.count()) === 0);
  const { totalCount } = await must('Admin', 'GET', '/api/finance/transactions?needsAction=true&needsReview=true&page=1&size=1');
  const shown = await readUntil(() => viewCount(page, 'review'), (n) => n === totalCount);
  proof.check(`${label}: «تحتاج مراجعة» counts what is left`, shown === totalCount, `chip ${shown}, API ${totalCount}`);
  await clean(s, `${label} after`);
}

/** 4: cleared from its row in the collections tab. */
async function fromCollections(s, width, d) {
  const { page } = s;
  const label = `collections ${width.name}`;
  await openFlaggedCollections(page, d.number);
  const row = rowIn(page, 'collections-table', d.id);
  proof.check(`${label}: the row shows «تحتاج مراجعة»`, (await row.count()) === 1 && (await tid(row, 'collection-needs-review').innerText()).trim() === 'تحتاج مراجعة', '');
  await clean(s, `${label} before`);
  await page.screenshot({ path: join(OUT, `review-flag-collections-${width.name}.png`) });

  const mark = s.net.length;
  await pressReviewed(page, tid(row, 'collection-review'), label);
  const calls = reviewCalls(s, mark);
  proof.check(`${label}: one call, the loans' route`, calls.length === 1 && calls[0] === `204 /api/finance/loans/collections/${d.id}/review`, calls.join(', '));
  await proof.until(`${label}: the row left the view`, async () => (await row.count()) === 0);
  proof.check(`${label}: the API says reviewed`, !(await doc(d.id)).needsReview, '');
  const { totalCount } = await must('Admin', 'GET', '/api/finance/loans/collections?needsReview=true&page=1&pageSize=1');
  const shown = await readUntil(() => viewCount(page, 'review'), (n) => n === totalCount);
  proof.check(`${label}: «تحتاج مراجعة» counts what is left`, shown === totalCount, `chip ${shown}, API ${totalCount}`);
  await clean(s, `${label} after`);
}

const browser = await launch();
try {
  await ensureClerk();
  const docs = await flaggedCollections(WIDTHS.length * 2);
  log(`data ${TAG}: ${docs.map((d) => d.number).join(', ')}`);
  for (const [i, width] of WIDTHS.entries()) {
    const [first, second] = docs.slice(i * 2, i * 2 + 2);
    await clerk(browser, width, first);
    const s = await login(browser, 'Admin', width.options);
    if (width.name === 'desktop') await home(s);
    await fromWindow(s, width, first);
    await fromCollections(s, width, second);
    await s.context.close();
  }
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
