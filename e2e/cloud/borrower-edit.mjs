// «تعديل المستفيد» live web proof, through the real /login. KPROOF- data through the API in node; nothing is deleted.
// Admin (holds Finance.Loans.Manage), on a desktop and then on a phone, each with its own borrowers:
//   1. «المطلوب الآن» - a late borrower with no phone: «تعديل المستفيد» opens the window, the phone is saved, the row offers «اتصال».
//   2. window    - the loan window: Escape closes only the borrower's window and the focus goes back to its button; a new phone
//                  shows in the loan window after the save. The loan's own page opens the same window over it.
//   3. refusals  - a national ID already used is refused under its field (the one expected 409); «إيقاف» asks, stops, and keeps
//                  what is typed; «تفعيل»; closing asks «تجاهل التغييرات؟».
//   4. new loan  - the national ID of a stopped borrower: no loan is registered; the note's button opens the window over the new
//                  loan's, «تفعيل», Escape, and the window goes on to a registered loan.
// LoansReader (no role, only Finance.Loans.View): no edit button on the dashboard or in the loan window.
// Every step: no failed call but the expected 409s, no GUID, no Latin text; on the phone every button of the window is 44px.
//
//   AMS_TEST_PASSWORD=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/borrower-edit.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must } from './api.mjs';
import { latinWords, launch, log, login, Proof, readUntil, settled, visit } from './login.mjs';
import { ensureLoansReader, field, fillTerms, loanMenu, loanMenuIds, loanWorld, newTag, nid, pickBorrower, pressNewLoan, today } from './r2lib.mjs';

const proof = new Proof('borrower-edit');
const browser = await launch();
const TAG = newTag('BED');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const EDIT = '[data-testid="borrower-edit"]';
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const press = (scope, id) => tid(scope, id).locator('button').click();
const windows = (page) => tid(page, 'drawer-window').count();
/** The test id of the control that has the focus. */
const focused = (page) => page.evaluate(() => document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid') ?? null);
const daysAgo = (n) => {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/** Nothing failed since `from` but the `expected` calls («409 PUT /api/finance/borrowers/»), Arabic only; GUIDs and dates are `step`'s. */
async function clean(s, label, from, expected = []) {
  // A session refresh over the rate limit is not counted: `visit` waits and opens the page again.
  const failed = s.net.slice(from).filter((r) => r.status >= 400 && !(r.status === 429 && r.path === '/api/auth/refresh')).map((r) => `${r.status} ${r.method} ${r.path}`);
  const left = [...failed];
  const missing = [];
  for (const e of expected) {
    const i = left.findIndex((f) => f.startsWith(e));
    if (i >= 0) left.splice(i, 1);
    else missing.push(e);
  }
  proof.check(`${label}: no failed call${expected.length ? ' but the expected 409' : ''}`, left.length === 0 && missing.length === 0, [...left, ...missing.map((m) => `missing: ${m}`)].join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}

/** The buttons of the borrower's window, on a phone: 44px at least. */
async function tall(page, label) {
  const low = await page
    .locator(`[data-testid="drawer-window"]:has(${EDIT}) ams-button button`)
    .evaluateAll((els) => els.map((e) => ({ text: e.textContent.trim(), h: e.getBoundingClientRect().height })).filter((b) => b.h > 0 && b.h < 44));
  proof.check(`${label}: the window's buttons are 44px tall`, low.length === 0, low.map((b) => `${b.text} ${b.h}`).join(', '));
}

async function ready(page) {
  await tid(page, 'borrower-fields').waitFor({ timeout: 10000 });
  await settled(page);
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** An existing, activated loan with late installments (no payout, no account), for a new borrower with no phone. */
async function lateLoan(world, name) {
  const { id } = await must('Admin', 'POST', '/api/finance/loans/opening', {
    borrowerId: null,
    newBorrower: { fullName: name, nationalId: nid(), phone: null, centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: daysAgo(100), executionDateOverride: null, guarantor: null, notes: 'KPROOF',
    collectedToDate: 0, asOfDate: today(),
  });
  // «المطلوب الآن» counts it late once it is activated; before that it only waits.
  await must('Admin', 'POST', `/api/finance/loans/${id}/activate`, {});
  const { loan } = await must('Admin', 'GET', `/api/finance/loans/${id}`);
  return { id, number: loan.number, borrower: loan.borrowerId, name };
}
async function stoppedBorrower(world, name) {
  const nationalId = nid();
  const { id } = await must('Admin', 'POST', '/api/finance/borrowers', { fullName: name, nationalId, phone: null, centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' });
  await must('Admin', 'POST', `/api/finance/borrowers/${id}/status`, { isActive: false });
  return { id, nationalId, name };
}
const borrowerNow = async (id) => (await must('Admin', 'GET', `/api/finance/borrowers/${id}`)).borrower;

async function ensureReader() {
  const roles = await ensureLoansReader();
  proof.check('the loans reader has no role', roles.length === 0, roles.join(', '));
}

// ─── the four paths, on one screen size ─────────────────────────────────────────────────────────────────────────────
async function paths(size, options, world) {
  const phone = size === 'phone';
  const late = await lateLoan(world, `KPROOF-مستفيد ${size} ${TAG}`);
  const stopped = await stoppedBorrower(world, `KPROOF-موقوف ${size} ${TAG}`);
  const s = await login(browser, 'Admin', options);
  const { page } = s;

  // 1. the dashboard
  let mark = s.net.length;
  await visit(page, `/finance/loans?tab=dashboard&center=${world.center}`);
  await settled(page);
  const row = page.locator(`[data-testid="worklist"] [data-row-id]:has([data-loan="${late.number}"])`);
  await row.waitFor({ timeout: 10000 });
  const edit = row.locator('[data-action-id="edit"]');
  await tid(row, 'worklist-more').click();
  if (phone) {
    const h = (await edit.boundingBox())?.height ?? 0;
    proof.check('phone: the dashboard button is 44px tall', h >= 44, `${h}`);
  }
  await edit.click();
  await ready(page);
  proof.check(`${size}: the dashboard button opens one window, on the same page`, (await windows(page)) === 1 && new URL(page.url()).searchParams.get('tab') === 'dashboard', page.url());
  proof.check(`${size}: nothing to save yet`, await tid(page, 'borrower-save').locator('button').isDisabled(), '');
  if (phone) await tall(page, 'phone');
  await clean(s, `${size}: the window over the dashboard`, mark);
  await page.screenshot({ path: join(OUT, `borrower-edit-${size}.png`) });
  mark = s.net.length;
  await field(page, EDIT, 'تليفون', '01011111111');
  await press(page, 'borrower-save');
  await settled(page);
  proof.check(`${size}: the phone is saved from the dashboard`, (await borrowerNow(late.borrower)).phone === '01011111111', '');
  await proof.until(`${size}: the row now offers «اتصال»`, async () => (await tid(row, 'tel-link').count()) === 1 && (await edit.count()) === 0);
  proof.check(`${size}: the window is closed`, (await windows(page)) === 0, '');
  await clean(s, `${size}: saved from the dashboard`, mark);

  // 2. the loan window, and the loan's page
  mark = s.net.length;
  await visit(page, `/finance/loans?tab=loans&open=${late.id}`);
  await tid(page, 'loan-more').waitFor({ timeout: 10000 });
  await settled(page);
  await loanMenu(page, 'borrower');
  await ready(page);
  proof.check(`${size}: the borrower's window is over the loan's`, (await windows(page)) === 2, `${await windows(page)}`);
  await page.keyboard.press('Escape');
  await proof.until(`${size}: Escape closes the top window only`, async () => (await windows(page)) === 1 && (await tid(page, 'loan-head').count()) === 1);
  await proof.until(`${size}: the focus is back on «المزيد»`, async () => (await focused(page)) === 'loan-more', () => focused(page));
  await loanMenu(page, 'borrower');
  await ready(page);
  await field(page, EDIT, 'تليفون', '01022222222');
  await press(page, 'borrower-save');
  await settled(page);
  await proof.until(`${size}: the loan window shows the new phone`, async () => (await tid(page, 'loan-summary').innerText()).includes('01022222222'));
  await clean(s, `${size}: saved from the loan window`, mark);

  mark = s.net.length;
  await visit(page, `/finance/loans/${late.id}`);
  await tid(page, 'loan-more').waitFor({ timeout: 10000 });
  await settled(page);
  await loanMenu(page, 'borrower');
  await ready(page);
  proof.check(`${size}: on the loan's page it is a window over the page`, (await windows(page)) === 1, `${await windows(page)}`);
  await clean(s, `${size}: over the loan's page`, mark);

  // 3. a used national ID, then the status, then leaving
  mark = s.net.length;
  await field(page, EDIT, 'الرقم القومي', stopped.nationalId);
  await press(page, 'borrower-save');
  const nidGroup = page.locator(`${EDIT} .ams-fgroup:has(label:text-is("الرقم القومي"))`);
  await nidGroup.locator('[data-field-error]').waitFor({ timeout: 10000 });
  proof.check(`${size}: a used national ID is refused under its field`, (await nidGroup.locator('[data-field-error]').innerText()).trim().length > 0 && (await tid(page, 'borrower-error').count()) === 0, await nidGroup.locator('[data-field-error]').innerText());

  await press(page, 'borrower-toggle');
  const dialog = tid(page, 'confirm-window');
  await dialog.waitFor({ timeout: 10000 });
  proof.check(`${size}: «إيقاف» asks and says what it does`, /قرضًا جديدًا/.test(await dialog.innerText()) && /تحصيلها/.test(await dialog.innerText()), '');
  proof.check(`${size}: nothing is stopped before the answer`, (await borrowerNow(late.borrower)).isActive, '');
  await dialog.getByRole('button', { name: 'إيقاف المستفيد', exact: true }).click();
  await settled(page);
  await proof.until(`${size}: the pill reads «غير نشط»`, async () => (await tid(page, 'borrower-status').locator('ams-pill').innerText()).trim() === 'غير نشط');
  proof.check(`${size}: the borrower is stopped`, (await borrowerNow(late.borrower)).isActive === false, '');
  proof.check(`${size}: what was typed is still there`, (await nidGroup.locator('input').inputValue()) === stopped.nationalId, '');
  await press(page, 'borrower-toggle');
  await settled(page);
  await proof.until(`${size}: «تفعيل» starts the borrower again`, async () => (await borrowerNow(late.borrower)).isActive);

  await press(page, 'borrower-cancel');
  await tid(page, 'borrower-discard').waitFor({ timeout: 10000 });
  if (phone) await tall(page, 'phone, leaving');
  await tid(page, 'borrower-discard').getByRole('button', { name: 'تجاهل', exact: true }).click();
  await proof.until(`${size}: closed after «تجاهل»`, async () => (await windows(page)) === 0);
  await clean(s, `${size}: refused, stopped, started`, mark, [`409 PUT /api/finance/borrowers/${late.borrower}`]);

  // 4. the new loan's window. Its search leaves a stopped borrower out, so the note comes with the refused registration.
  mark = s.net.length;
  await visit(page, '/finance/loans?tab=loans&new=1');
  await tid(page, 'new-loan-borrower').waitFor({ timeout: 10000 });
  const refused = (await pickBorrower(page, world, stopped.nationalId, { name: `KPROOF-آخر ${TAG}` })) === 'new';
  await fillTerms(page, world);
  if (refused) await pressNewLoan(page, { opens: false });
  await tid(page, 'new-loan-edit-borrower').waitFor({ timeout: 10000 });
  proof.check(`${size}: the note no longer names a list that does not exist`, !(await tid(page, 'new-loan-found').innerText()).includes('قائمة المستفيدين'), '');
  await settled(page);
  const posts = () => s.net.filter((r) => r.method === 'POST').length;
  const before = posts();
  await pressNewLoan(page, { opens: false });
  await proof.until(`${size}: a stopped borrower is registered no loan`, async () => (await tid(page, 'new-loan-error').innerText()).includes('غير نشط') && posts() === before, () => tid(page, 'new-loan-error').innerText());
  await press(page, 'new-loan-edit-borrower');
  await ready(page);
  proof.check(`${size}: the borrower's window is over the new loan's`, (await windows(page)) === 2, `${await windows(page)}`);
  await press(page, 'borrower-toggle');
  await settled(page);
  await proof.until(`${size}: started from the new loan's window`, async () => (await borrowerNow(stopped.id)).isActive);
  await page.keyboard.press('Escape');
  await proof.until(`${size}: Escape leaves the new loan's window open`, async () => (await windows(page)) === 1 && (await tid(page, 'new-loan-borrower').count()) === 1);
  await proof.until(`${size}: the note is gone and the focus is on «تسجيل وصرف»`, async () => (await tid(page, 'new-loan-inactive').count()) === 0 && (await focused(page)) === 'quick-second', () => focused(page));
  await clean(s, `${size}: started over the new loan`, mark, refused ? ['409 POST /api/finance/loans'] : []);
  mark = s.net.length;
  await pressNewLoan(page);
  proof.check(`${size}: the window went on and registered the loan`, (await must('Admin', 'GET', `/api/finance/borrowers/${stopped.id}`)).loans.length === 1, '');
  await settled(page);
  await clean(s, `${size}: the new loan went on`, mark);
  await s.context.close();
}

async function reader(world) {
  await ensureReader();
  const late = await lateLoan(world, `KPROOF-مستفيد للقراءة ${TAG}`);
  const s = await login(browser, 'LoansReader');
  const { page } = s;
  let mark = s.net.length;
  await visit(page, `/finance/loans?tab=dashboard&center=${world.center}`);
  const row = page.locator(`[data-testid="worklist"] [data-row-id]:has([data-loan="${late.number}"])`);
  await row.waitFor({ timeout: 10000 });
  await settled(page);
  proof.check('reader: the row says «لا يوجد رقم» and offers no edit', (await row.innerText()).includes('لا يوجد رقم') && (await page.locator('[data-testid="worklist"] [data-action-id="edit"]').count()) === 0, '');
  await clean(s, 'reader: dashboard', mark);
  mark = s.net.length;
  await visit(page, `/finance/loans?tab=loans&open=${late.id}`);
  await tid(page, 'loan-head').waitFor({ timeout: 10000 });
  await settled(page);
  const items = await readUntil(() => loanMenuIds(page), (ids) => ids.length > 1, 500);
  proof.check('reader: the loan window has no «تعديل المستفيد»', items.join() === 'pdf,print', items.join(', '));
  await clean(s, 'reader: loan window', mark);
  await s.context.close();
}

try {
  const world = await loanWorld(TAG);
  log(`data ${TAG}`);
  await paths('desktop', {}, world);
  await paths('phone', { viewport: { width: 390, height: 844 }, touch: true }, world);
  await reader(world);
} catch (e) {
  proof.fail(`threw: ${e?.stack ?? e}`);
  let n = 0;
  for (const context of browser.contexts()) for (const p of context.pages()) await p.screenshot({ path: join(OUT, `borrower-edit-crash-${n++}.png`) }).catch(() => null);
} finally {
  await browser.close();
  proof.finish();
}
