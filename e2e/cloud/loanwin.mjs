// A loan's window, a new loan, and collecting an installment (ticket 154): live web proof, through the real /login, on
// desktop and phone at once. Needs the API's half of the ticket (`payout` with `asDraft`, `payout/post`) and the write-off's own
// record (#140). Data: KPROOF-LW {tag} through the API (UTF-8 from node; nothing deleted), each width with its own loans.
//   1  each state of a loan has its one main button, the two files under «تصدير», and the rest under «المزيد»; the three
//      figures add up; no tabs; on a phone the main button is inside the screen, at the foot of the window
//   2  «تسجيل وصرف»: one press registers one loan and posts one payout; its own window opens; a loan of the picked borrower
//      opens in a new tab and the form stays
//   3  «حفظ بلا صرف»: the loan waits with one Draft «صرف», which is in the documents list; «صرف القرض» in the loan's window posts
//      that same document
//   4  a refused payout (an account with too little): one loan and one Draft, the reason in the loan's window; a second press is
//      refused again and makes nothing; once the account has the money, the next press posts the same document
//   5  collecting: the late amount is suggested, the same from the list; it covers the oldest first; another amount shows what it
//      covers before it is saved; more than is left is refused with what is left; a double press collects once; the loan's
//      window shows the new state; nothing late: what is left of the next installment is suggested; a third decimal is refused
//   6  the write-off: its reason is asked in the window and required; closing with something typed asks first; it is written at
//      once with its file, who and when; the file downloads; its reversal leaves the loan as it was
//   7  «قرض قائم» through the window, «تعديل البيانات الافتتاحية», «تعديل», «تعديل المستفيد», a contact, print, and cancel: a
//      Draft loan, and one whose payout waits (its document is cancelled with it); a guarantor with no name, and a collected
//      amount that is not money, are refused
//   8  a user with only Finance.Loans.View: no main button, «تصدير» has the PDF and not the sheet, and «المزيد» only prints (desktop)
//   Every session: no failed call but the refusals asked for, no GUID, no Latin outside dir="ltr", no foreign date, nothing scrolls
//   sideways, no serious axe finding.
//   Not proved here: a lost answer and a refused `asDraft` (loan-press.spec.ts); an old write-off entry that still waits
//   (loan-drawer.spec.ts): the API makes none any more.
//
//   AMS_TEST_PASSWORD=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/loanwin.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must, tokenFor } from './api.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, plainText, Proof, settled, visit } from './login.mjs';
import {
  categoryByCode, COLLECT_SAVE, covered, ensureLoansReader, field, fillTerms, fundedAccount, fundOf, LOAN_MAIN, loanMenu, loanMenuIds, loanWorld, money, NEW_LOAN, newTag, nid, payOut, pickBorrower,
  pressNewLoan, registerLoan, today,
} from './r2lib.mjs';

const proof = new Proof('loanwin');
const TAG = newTag('LW');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const LOANS = '/api/finance/loans';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (id) => must('Admin', 'GET', `${LOANS}/${id}`);
const daysAgo = (n) => {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
/** The loan's payout documents: each carries the loan's number as its reference. */
const payouts = async (number) => (await must('Admin', 'GET', `/api/finance/transactions?search=${number}&type=Expense&page=1&pageSize=20`)).items;
const loansOf = (nationalId) => must('Admin', 'GET', `${LOANS}?search=${nationalId}&page=0&pageSize=20`);
/** The calls that wrote something since `mark`. */
const writes = (s, mark) => s.net.slice(mark).filter((c) => c.method !== 'GET' && c.path.startsWith('/api/finance/')).map((c) => `${c.status} ${c.method} ${c.path}`);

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

async function openLoan(page, id) {
  await visit(page, `/finance/loans?tab=loans&open=${id}`);
  await tid(page, 'loan-head').waitFor({ timeout: 15000 });
  await settled(page);
}
const openId = (page) => new URL(page.url()).searchParams.get('open');
// Read at once: the button may go between a count and a read.
const mainText = async (page) => (await tid(page, 'loan-main').allInnerTexts()).map(flat)[0] ?? null;
const mainIs = (page, action) => page.locator(`${LOAN_MAIN}[data-main="${action}"] button:not([disabled])`).waitFor({ timeout: 15000 });

/** The main button of the window on top is on the screen, at the foot of its window. */
async function reachable(page, selector, label) {
  await page.waitForTimeout(400); // the opening motion
  const at = await page.locator(`${selector} button`).evaluate((b) => {
    const r = b.getBoundingClientRect();
    const w = b.closest('[data-testid="drawer-window"]').getBoundingClientRect();
    const foot = b.closest('.ams-drawer__foot')?.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, height: r.height, screen: window.innerHeight, foot: !!foot && Math.abs(foot.bottom - w.bottom) < 2, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b };
  });
  proof.check(`${label}: the main button is on the screen, in the window's foot, 44px tall`, at.hit && at.top >= 0 && at.bottom <= at.screen && at.foot && at.height >= 44, JSON.stringify(at));
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** An existing loan that began `days` ago, with `collected` before the system; activated or left waiting. */
async function existing(world, name, days, { collected = 0, activate = true } = {}) {
  const began = daysAgo(days);
  const { id } = await must('Admin', 'POST', `${LOANS}/opening`, {
    borrowerId: null,
    newBorrower: { fullName: `KPROOF-${name} ${world.tag}`, nationalId: nid(), phone: '01012345678', centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: began, executionDateOverride: began, guarantor: null, notes: 'KPROOF', collectedToDate: collected, asOfDate: daysAgo(1),
  });
  if (activate) await must('Admin', 'POST', `${LOANS}/${id}/activate`, {});
  return id;
}

async function income(account, amount) {
  const category = await categoryByCode('LOAN-DONATIONS');
  const { id } = await must('FinanceManager', 'POST', '/api/finance/incomes', {
    date: today(), amount, accountId: account, fundId: (await fundOf('Loan')).id, categoryId: category.id, paymentMethod: null, sourceSupplierId: null, sourceText: 'KPROOF donor', reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null,
  });
  await must('FinanceManager', 'POST', `/api/finance/transactions/${id}/submit`, {});
}

async function makeData(size) {
  const tag = `${TAG}-${size === 'phone' ? '2' : '1'}`;
  const world = { ...(await loanWorld(tag)), tag };
  const account = await fundedAccount(tag, { label: 'خزينة القروض', amount: 60000 });
  const poor = await fundedAccount(tag, { label: 'خزينة قليلة', amount: 100 });
  const late = await existing(world, 'متأخر', 100, { collected: 300 });
  // Not late, nothing due yet, and part of the first installment is paid.
  const partly = await existing(world, 'دُفع بعضه', 20, { collected: 300 });
  const waiting = await existing(world, 'قائم ينتظر', 40, { activate: false });
  const draft = (await registerLoan('Admin', world, { name: `KPROOF-لم يُصرف ${tag}` })).loan;
  // A loan of one small installment, paid whole.
  const small = { ...world, ...(await loanWorld(`${tag}-ص`, { amount: 100, rate: 0, months: 1 })) };
  const paid = (await registerLoan('Admin', small, { name: `KPROOF-مسدد ${tag}` })).loan;
  await payOut('Admin', paid, account);
  await must('Admin', 'POST', `${LOANS}/${paid}/collections`, { date: today(), amount: 100, accountId: account, method: null, notes: 'KPROOF' });
  return { world, account, poor, late, partly, waiting, draft, paid };
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1: the one main button of each state (PayoutPending in 3, WrittenOff in 6, Cancelled in 7). */
async function states(s, size, d) {
  const { page } = s;
  for (const [what, id, text, menu] of [
    ['a late loan', d.late, 'تحصيل قسط', ['pdf', 'xlsx', 'opening', 'borrower', 'contact', 'print', 'writeoff']],
    ['an unpaid loan', d.draft, 'صرف القرض', ['pdf', 'xlsx', 'edit', 'borrower', 'contact', 'print', 'cancel']],
    ['a loan to activate', d.waiting, 'تفعيل القرض', ['pdf', 'xlsx', 'opening', 'borrower', 'contact', 'print', 'cancel']],
    ['a loan paid whole', d.paid, null, ['pdf', 'xlsx', 'borrower', 'contact', 'print']],
  ]) {
    const label = `${size} ${what}`;
    const t = await read(id);
    await openLoan(page, id);
    const primary = await tid(page, 'loan-actions').locator('.ams-btn--primary').count();
    proof.check(`${label}: one main button`, (await mainText(page)) === text && primary === (text ? 1 : 0), `${await mainText(page)} (${primary})`);
    proof.check(`${label}: the files under «تصدير», the rest under «المزيد»`, same(await loanMenuIds(page), menu), (await loanMenuIds(page)).join(', '));
    const figures = await Promise.all(['kpi-amount', 'kpi-collected', 'kpi-remaining'].map(async (id2) => flat(await tid(page, id2).innerText())));
    proof.check(`${label}: the three figures are the API's, and add up`, same(figures, [t.loan.netDue, t.loan.figures.collected, t.loan.figures.remaining].map((n) => flat(money(n)))) && t.loan.netDue === t.loan.figures.collected + t.loan.figures.remaining + t.loan.writtenOffAmount, figures.join(' = '));
    proof.check(`${label}: no tabs`, (await page.locator('[data-testid="drawer-window"] [role="tab"]').count()) === 0, '');
    if (await tid(page, 'schedule-expand').count()) await tid(page, 'schedule-expand').click();
    const rows = await page.locator('[data-testid="loan-schedule"] tr[data-seq]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-seq')} ${e.getAttribute('data-state')}`));
    proof.check(`${label}: every installment with its status`, same(rows, [...t.schedule].sort((a, b) => a.seqNo - b.seqNo).map((i) => `${i.seqNo} ${i.state}`)), `${rows.length}/${t.schedule.length}`);
    if (size === 'phone' && text) await reachable(page, LOAN_MAIN, label);
    await proof.axe(s, label);
    await clean(s, label);
    if (what === 'a late loan') await page.screenshot({ path: join(OUT, `loanwin-${size}.png`) });
  }
}

async function newLoan(page, world, { name, account }) {
  const nationalId = nid();
  await visit(page, '/finance/loans?tab=loans&new=1');
  await tid(page, 'new-loan-borrower').waitFor({ timeout: 15000 });
  await pickBorrower(page, world, nationalId, { name: `KPROOF-${name} ${world.tag}`, phone: '01012345678' });
  await fillTerms(page, world, { account });
  await settled(page);
  return nationalId;
}

/** 2: registered and paid out in one press. */
async function paidAtOnce(s, size, d) {
  const { page } = s;
  const label = `${size} «تسجيل وصرف»`;
  const nationalId = await newLoan(page, d.world, { name: 'صُرف فورًا', account: d.account });
  if (size === 'phone') await reachable(page, `${NEW_LOAN} [data-testid="quick-second"]`, label);
  await proof.axe(s, label);
  await clean(s, `${label} filled`);
  await page.screenshot({ path: join(OUT, `loanwin-new-${size}.png`) });
  const mark = s.net.length;
  await page.locator(`${NEW_LOAN} [data-testid="quick-second"] button`).dblclick();
  await mainIs(page, 'collect');
  await settled(page);
  const mine = await loansOf(nationalId);
  const docs = await payouts(mine[0].number);
  proof.check(`${label}: one loan, paid out, with one posted document`, mine.length === 1 && mine[0].status === 'Active' && docs.length === 1 && docs[0].status === 'Approved', `${mine.length} loans, ${docs.map((x) => x.status)}`);
  proof.check(`${label}: two calls, though the button was pressed twice`, writes(s, mark).length === 2, writes(s, mark).join(', '));
  proof.check(`${label}: the loan's own window is open, and only it`, openId(page) === mine[0].id && (await tid(page, 'drawer-window').count()) === 1, page.url());
  await clean(s, label);
}

/** 2b: a loan of the picked borrower opens in its own tab; the form keeps what was typed. */
async function borrowersLoan(s, size, d) {
  const { page } = s;
  const label = `${size} the borrower's loans`;
  const { loan } = await read(d.draft);
  await visit(page, '/finance/loans?tab=loans&new=1');
  await tid(page, 'new-loan-borrower').waitFor({ timeout: 15000 });
  await pickBorrower(page, d.world, loan.nationalId);
  await fillTerms(page, d.world);
  await settled(page);
  const [tab] = await Promise.all([s.context.waitForEvent('page', { timeout: 10000 }), tid(page, 'new-loan-found').locator('a').first().click()]);
  await tab.waitForURL(`**/finance/loans/${loan.id}**`, { timeout: 15000 });
  const project = page.locator('[data-testid="new-loan-terms-form"] .ams-fgroup:has(label:text-is("اسم المشروع")) select');
  proof.check(`${label}: opened in a new tab, and the form is as it was`, (await tid(page, 'new-loan-found').count()) === 1 && (await project.inputValue()) === d.world.project, page.url());
  await tab.close();
  await clean(s, label);
}

/** 3: saved with no payout, found in the documents list, then paid out from the loan's window. */
async function savedThenPaid(s, size, d) {
  const { page } = s;
  const label = `${size} «حفظ بلا صرف»`;
  const nationalId = await newLoan(page, d.world, { name: 'يُصرف لاحقًا', account: d.account });
  await pressNewLoan(page);
  await mainIs(page, 'post');
  await settled(page);
  const [loan, ...more] = await loansOf(nationalId);
  const docs = await payouts(loan.number);
  proof.check(`${label}: one loan that waits, with one Draft «صرف»`, more.length === 0 && loan.status === 'PayoutPending' && docs.length === 1 && docs[0].status === 'Draft', `${loan.status} ${docs.map((x) => x.status)}`);
  proof.check(`${label}: the window says so, and its button is «صرف القرض»`, (await mainText(page)) === 'صرف القرض' && flat(await tid(page, 'loan-box').innerText()).includes(docs[0].number), flat(await tid(page, 'loan-box').innerText()));
  await clean(s, label);

  await visit(page, '/finance/transactions?tab=register');
  const row = page.locator(`[data-row-id="${docs[0].id}"]`).first();
  await row.waitFor({ timeout: 15000 });
  proof.check(`${label}: the Draft is in the documents list`, (await row.innerText()).includes('مسودة'), flat(await row.innerText()));
  await clean(s, `${label}: the documents list`);

  await openLoan(page, loan.id);
  proof.check(`${label}: the waiting document is linked`, (await tid(page, 'loan-payout-doc').first().getAttribute('href'))?.includes(docs[0].id) === true, '');
  const mark = s.net.length;
  await page.locator(`${LOAN_MAIN} button`).dblclick();
  await mainIs(page, 'collect');
  await settled(page);
  const after = await payouts(loan.number);
  proof.check(`${label}: «صرف القرض» posts that same document, in one call`, same(after.map((x) => [x.id, x.status]), [[docs[0].id, 'Approved']]) && writes(s, mark).length === 1, writes(s, mark).join(', '));
  await clean(s, `${label}: paid out from the loan`);
}

/** 4: a payout the balance refuses. */
async function refusedPayout(s, size, d, refused) {
  const { page } = s;
  const label = `${size} refused payout`;
  const nationalId = await newLoan(page, d.world, { name: 'رصيد لا يكفي', account: d.poor });
  await pressNewLoan(page, { pay: true });
  await mainIs(page, 'post');
  await settled(page);
  const [loan, ...more] = await loansOf(nationalId);
  refused.push(`409 ${LOANS}/${loan.id}/payout`);
  const docs = await payouts(loan.number);
  proof.check(`${label}: one loan and one Draft`, more.length === 0 && loan.status === 'PayoutPending' && docs.length === 1 && docs[0].status === 'Draft', `${more.length + 1} loans, ${docs.map((x) => x.status)}`);
  const said = flat(await tid(page, 'loan-action-error').innerText());
  proof.check(`${label}: the loan's window says it is registered, why it was not paid out, and what to press`, openId(page) === loan.id && said.includes('سُجّل القرض ولم يُصرف') && said.includes('رصيد') && said.includes('«صرف القرض»'), said);
  await clean(s, label, refused);

  refused.push(`409 ${LOANS}/${loan.id}/payout/post`);
  await page.locator(`${LOAN_MAIN} button`).click();
  await settled(page);
  await mainIs(page, 'post');
  proof.check(`${label}: pressed again, refused again: still one loan and one Draft`, (await loansOf(nationalId)).length === 1 && same((await payouts(loan.number)).map((x) => [x.id, x.status]), [[docs[0].id, 'Draft']]), '');

  await income(d.poor, 12000);
  await page.locator(`${LOAN_MAIN} button`).click();
  await mainIs(page, 'collect');
  await settled(page);
  proof.check(`${label}: with the money there, the next press posts the same document`, (await loansOf(nationalId)).length === 1 && same((await payouts(loan.number)).map((x) => [x.id, x.status]), [[docs[0].id, 'Approved']]), '');
  proof.check(`${label}: the reason is gone`, (await tid(page, 'loan-action-error').count()) === 0, '');
  await clean(s, `${label}: paid out at last`, refused);
}

const amountField = (page) => page.locator('[data-testid="collect-dialog"] input[type="number"]');
async function setAmount(page, amount) {
  await amountField(page).fill(String(amount));
  await page.waitForTimeout(350);
  await settled(page);
}

/** 5: collecting. */
async function collect(s, size, d, refused) {
  const { page } = s;
  const label = `${size} «تحصيل قسط»`;
  const before = await read(d.late);
  const open = [...before.schedule].sort((a, b) => a.seqNo - b.seqNo).filter((i) => i.paidAmount < i.amount);
  const late = open.slice(0, before.loan.figures.late).reduce((sum, i) => sum + i.amount - i.paidAmount, 0);
  const left = before.loan.figures.remaining;
  proof.check(`${label}: data: late, with the first installment partly paid`, before.loan.figures.late >= 2 && open[0].paidAmount === 300 && late < before.loan.figures.amountThisMonth, `${before.loan.figures.late} late, ${late}`);

  // From the list first: the same suggestion.
  await visit(page, `/finance/loans?center=${d.world.center}`);
  await page.locator(`[data-testid="worklist"] [data-row-id]:has([data-loan="${before.loan.number}"]) [data-next="collect"] button`).click();
  await tid(page, 'collect-preview').waitFor({ timeout: 15000 });
  proof.check(`${label}: the list suggests the late amount`, Number(await amountField(page).inputValue()) === late, await amountField(page).inputValue());
  await settled(page);
  await page.keyboard.press('Escape');
  await tid(page, 'collect-dialog').waitFor({ state: 'detached', timeout: 10000 });

  await openLoan(page, d.late);
  proof.check(`${label}: the loan's window says what is late`, flat(await tid(page, 'loan-box').innerText()).includes(flat(money(late))) && (await tid(page, 'loan-box').getAttribute('data-tone')) === 'danger', flat(await tid(page, 'loan-box').innerText()));
  await page.locator(`${LOAN_MAIN} button`).click();
  await tid(page, 'collect-preview').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the loan's window suggests the same`, Number(await amountField(page).inputValue()) === late, await amountField(page).inputValue());
  const matches = async (amount) => {
    const api = await must('Admin', 'GET', `${LOANS}/${d.late}/collections/preview?amount=${amount}&date=${today()}`);
    const lines = await covered(page);
    return { ok: same(lines.map((c) => [c.seqNo, c.applied]), api.coverage.map((c) => [c.seqNo, c.applied])) && lines[0].seqNo === open[0].seqNo, lines: lines.map((c) => c.text).join('، ') };
  };
  const whole = await matches(late);
  proof.check(`${label}: it covers the oldest first, as the API shares it out`, whole.ok, whole.lines);
  if (size === 'phone') await reachable(page, COLLECT_SAVE, label);
  await proof.axe(s, label);

  await setAmount(page, 1000);
  const other = await matches(1000);
  proof.check(`${label}: another amount shows what it covers, before anything is saved`, other.ok && (await read(d.late)).payments.length === before.payments.length, other.lines);
  proof.check(`${label}: the button says the amount`, flat(await page.locator(COLLECT_SAVE).innerText()) === flat(`تحصيل ${money(1000)}`), flat(await page.locator(COLLECT_SAVE).innerText()));

  await setAmount(page, left + 1);
  const said = flat(await tid(page, 'collect-blocking').innerText());
  proof.check(`${label}: more than is left is refused, with what is left`, said.includes(flat(money(left))) && (await page.locator(`${COLLECT_SAVE} button`).isDisabled()), said);
  await clean(s, `${label}: refused in the window`, refused);
  await page.keyboard.press('Escape');
  await tid(page, 'dialog-discard').waitFor({ timeout: 5000 });
  await tid(page, 'dialog-discard').getByRole('button', { name: 'متابعة التعديل' }).click();

  await setAmount(page, late);
  await field(page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', d.account);
  await page.screenshot({ path: join(OUT, `loanwin-collect-${size}.png`) });
  const mark = s.net.length;
  await page.locator(`${COLLECT_SAVE} button`).dblclick();
  await tid(page, 'collect-dialog').waitFor({ state: 'detached', timeout: 15000 });
  await mainIs(page, 'collect');
  await settled(page);
  const after = await read(d.late);
  proof.check(`${label}: collected once, though pressed twice`, after.payments.length === before.payments.length + 1 && after.loan.figures.remaining === left - late && writes(s, mark).length === 1, writes(s, mark).join(', '));
  proof.check(`${label}: the loan's window shows the new state`, flat(await tid(page, 'kpi-remaining').innerText()) === flat(money(left - late)) && (await tid(page, 'loan-box').getAttribute('data-tone')) === 'info' && flat(await tid(page, 'loan-payments').innerText()).includes(after.payments.at(-1).number), flat(await tid(page, 'loan-box').innerText()));
  await clean(s, label, refused);
}

/** 5b: nothing is late: what is left of the next installment is suggested, and an amount that is not money is refused. */
async function collectPartly(s, size, d, refused) {
  const { page } = s;
  const label = `${size} a partly paid installment`;
  const { loan, schedule } = await read(d.partly);
  const next = [...schedule].sort((a, b) => a.seqNo - b.seqNo).find((i) => i.paidAmount < i.amount);
  const rest = next.amount - next.paidAmount;
  proof.check(`${label}: data: not late, not due yet, partly paid`, loan.figures.late === 0 && next.dueDate > today() && next.paidAmount === 300, `${loan.figures.late} late, ${next.dueDate}, ${next.paidAmount}`);
  await openLoan(page, d.partly);
  proof.check(`${label}: the loan's window says what is left of it`, flat(await tid(page, 'loan-box').innerText()).includes(flat(money(rest))), flat(await tid(page, 'loan-box').innerText()));
  await page.locator(`${LOAN_MAIN} button`).click();
  await tid(page, 'collect-preview').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: the collection window suggests the same`, Number(await amountField(page).inputValue()) === rest, await amountField(page).inputValue());

  const mark = s.net.length;
  await setAmount(page, '10.005');
  const asked = s.net.slice(mark).filter((c) => c.path.includes('/collections')).length;
  const said = (await tid(page, 'collect-amount-message').allInnerTexts()).map(flat).join(' ');
  proof.check(`${label}: a third decimal is refused in the window, with no call`, said.includes('بمنزلتين عشريتين') && (await page.locator(`${COLLECT_SAVE} button`).isDisabled()) && asked === 0, `${said} (${asked} calls)`);
  await proof.axe(s, label);
  await clean(s, label, refused);
}

/** 6: the write-off and its reversal. */
async function writeOff(s, size, d, refused) {
  const { page } = s;
  const label = `${size} write-off`;
  const before = await read(d.late);
  const left = before.loan.figures.remaining;
  await openLoan(page, d.late);
  await loanMenu(page, 'writeoff');
  const warning = flat(await tid(page, 'loan-writeoff-warning').innerText());
  proof.check(`${label}: asked in the loan's own window, with the amount and what it means`, (await tid(page, 'drawer-window').count()) === 1 && warning.includes(flat(money(left))) && warning.includes('لا يُطالَب المقترض به بعد ذلك، ولا يتحرك مال'), warning);
  if (size === 'phone') await reachable(page, '[data-testid="loan-writeoff-save"]', label);
  await proof.axe(s, label);
  let mark = s.net.length;
  await tid(page, 'loan-writeoff-save').locator('button').click();
  await proof.until(`${label}: no reason, no call`, async () => flat(await tid(page, 'loan-action-error').innerText()).includes('اكتب سبب الإعفاء') && writes(s, mark).length === 0);

  const reason = `KPROOF سبب الإعفاء ${TAG}`;
  await field(page, '[data-testid="loan-writeoff-form"]', 'السبب', reason);
  await page.keyboard.press('Escape');
  const ask = tid(page, 'confirm-window');
  await ask.waitFor({ timeout: 10000 });
  await ask.getByRole('button', { name: 'متابعة التعديل', exact: true }).click();
  await ask.waitFor({ state: 'detached', timeout: 10000 });
  proof.check(`${label}: closing asks first, and what was typed stays`, (await page.locator('[data-testid="loan-writeoff-form"] textarea').inputValue()) === reason, '');

  const file = `KPROOF-${TAG}.png`;
  await page.locator('[data-testid="loan-writeoff-form"] input[type="file"]').setInputFiles({ name: file, mimeType: 'image/png', buffer: PNG });
  mark = s.net.length;
  await tid(page, 'loan-writeoff-save').locator('button').dblclick();
  await tid(page, 'loan-writeoff-reverse').waitFor({ timeout: 15000 });
  await settled(page);
  const off = await read(d.late);
  proof.check(`${label}: written off at once, in one call`, off.loan.status === 'WrittenOff' && off.loan.writtenOffAmount === left && writes(s, mark).length === 1, `${off.loan.status}, ${writes(s, mark).join(', ')}`);
  const listed = flat(await tid(page, 'loan-writeoffs').innerText());
  proof.check(`${label}: listed with who, why and the file`, [off.writeOffs[0].writtenOffByName, reason, off.writeOffs[0].attachmentFileName].every((t) => t && listed.includes(flat(t))), listed);
  proof.check(`${label}: no main button, and «الباقي» is nothing`, (await mainText(page)) === null && flat(await tid(page, 'kpi-remaining').innerText()) === flat(money(0)) && flat(await tid(page, 'loan-box').innerText()).includes(flat(money(left))), flat(await tid(page, 'loan-box').innerText()));
  const [download] = await Promise.all([page.waitForEvent('download'), tid(page, 'loan-writeoff-file').click()]);
  proof.check(`${label}: the file downloads`, (await download.path()) !== null && download.suggestedFilename().length > 0, download.suggestedFilename());
  await clean(s, label, refused);

  await tid(page, 'loan-writeoff-reverse').locator('button').click();
  await field(page, '[data-testid="loan-reverse-form"]', 'سبب العكس', `KPROOF عكس ${TAG}`);
  mark = s.net.length;
  await tid(page, 'loan-reverse-save').locator('button').click();
  await mainIs(page, 'collect');
  await settled(page);
  const back = await read(d.late);
  const state = (t) => [t.loan.status, t.loan.writtenOffAmount, t.loan.figures, t.schedule, t.payments];
  proof.check(`${label}: reversed, the loan is as it was before`, same(state(back), state(before)) && writes(s, mark).length === 1, back.loan.status);
  proof.check(`${label}: the reversal is under it, with its reason`, flat(await tid(page, 'loan-writeoff-reversal').innerText()).includes(`KPROOF عكس ${TAG}`) && (await tid(page, 'loan-writeoff-reverse').count()) === 0, '');
  await clean(s, `${label} reversed`, refused);
}

/** 7: what else the window did before. */
async function theRest(s, size, d, refused) {
  const { page } = s;

  // «قرض قائم» through the window.
  let label = `${size} «قرض قائم»`;
  const nationalId = nid();
  await visit(page, '/finance/loans?tab=loans&new=1&mode=opening');
  await tid(page, 'new-loan-opening').waitFor({ timeout: 15000 });
  await pickBorrower(page, d.world, nationalId, { name: `KPROOF-قائم ${d.world.tag}` });
  await fillTerms(page, d.world);
  await fillDate(page.locator('[data-testid="new-loan-terms-form"] ams-date-input'), daysAgo(90));
  for (const bad of ['-5', '10.005']) {
    await field(page, '[data-testid="new-loan-opening"]', 'ما تم تحصيله حتى الآن', bad);
    await proof.until(`${label}: collected so far ${bad} is refused`, async () => flat(await tid(page, 'opening-collected-message').innerText()).includes('غير سالب بمنزلتين عشريتين'));
  }
  await field(page, '[data-testid="new-loan-opening"]', 'ما تم تحصيله حتى الآن', 1800);
  await tid(page, 'new-loan-preview').waitFor({ timeout: 10000 });
  await proof.axe(s, label);
  await pressNewLoan(page);
  await mainIs(page, 'activate');
  const [opened] = await loansOf(nationalId);
  proof.check(`${label}: registered with what was collected, and waits for «تفعيل القرض»`, opened.status === 'AwaitingApproval' && opened.isOpeningBalance && opened.figures.collected === 1800, `${opened.status} ${opened.figures.collected}`);
  await page.locator(`${LOAN_MAIN} button`).click();
  await mainIs(page, 'collect');
  proof.check(`${label}: activated`, (await read(opened.id)).loan.status === 'Active', '');
  await settled(page);
  await clean(s, label, refused);

  // The opening figures.
  label = `${size} «تعديل البيانات الافتتاحية»`;
  await openLoan(page, d.waiting);
  await loanMenu(page, 'opening');
  for (const bad of ['-5', '10.005']) {
    const mark = s.net.length;
    await field(page, '[data-testid="loan-opening-form"]', 'ما تم تحصيله حتى الآن', bad);
    await tid(page, 'loan-opening-save').locator('button').click();
    await proof.until(`${label}: ${bad} is refused, with no call`, async () => flat(await tid(page, 'loan-action-error').innerText()).includes('غير سالب بمنزلتين عشريتين') && writes(s, mark).length === 0);
  }
  await field(page, '[data-testid="loan-opening-form"]', 'ما تم تحصيله حتى الآن', 450);
  await tid(page, 'loan-opening-save').locator('button').click();
  await tid(page, 'loan-opening-form').waitFor({ state: 'detached', timeout: 15000 });
  await settled(page);
  proof.check(`${label}: saved, and shown`, (await read(d.waiting)).openingCollected === 450 && flat(await tid(page, 'kpi-collected').innerText()) === flat(money(450)), '');
  await clean(s, label, refused);

  // A Draft loan: edit, a contact, the borrower, print, cancel.
  label = `${size} an unpaid loan`;
  await openLoan(page, d.draft);
  await loanMenu(page, 'edit');
  await field(page, '[data-testid="loan-edit-form"]', 'تليفون الضامن', '01044444444');
  const mark = s.net.length;
  await tid(page, 'loan-edit-save').locator('button').click();
  await proof.until(`${label}: a guarantor's phone with no name is refused, with no call`, async () => flat(await tid(page, 'loan-action-error').innerText()).includes('اسم الضامن') && writes(s, mark).length === 0);
  await field(page, '[data-testid="loan-edit-form"]', 'اسم الضامن', `KPROOF ضامن ${TAG}`);
  await tid(page, 'loan-edit-save').locator('button').click();
  await tid(page, 'loan-edit-form').waitFor({ state: 'detached', timeout: 15000 });
  const edited = (await read(d.draft)).loan;
  proof.check(`${label}: «تعديل» saves`, edited.guarantorName === `KPROOF ضامن ${TAG}` && edited.guarantorPhone === '01044444444', `${edited.guarantorName} ${edited.guarantorPhone}`);
  await settled(page);
  await loanMenu(page, 'contact');
  await field(page, '[data-testid="loan-contact-form"]', 'سبب التواصل', 'Other');
  await field(page, '[data-testid="loan-contact-form"]', 'النتيجة', 'NoAnswer');
  await tid(page, 'loan-contact-save').locator('button').click();
  await proof.until(`${label}: a contact is recorded, and listed`, async () => (await read(d.draft)).contacts.length === 1 && (await tid(page, 'loan-contacts').locator('b').count()) === 1);
  await settled(page);
  await loanMenu(page, 'borrower');
  await tid(page, 'borrower-fields').waitFor({ timeout: 10000 });
  await settled(page);
  await field(page, '[data-testid="borrower-edit"]', 'تليفون', '01033333333');
  await tid(page, 'borrower-save').locator('button').click();
  await proof.until(`${label}: «تعديل المستفيد» saves, and the loan shows it`, async () => flat(await tid(page, 'loan-summary').innerText()).includes('01033333333'));
  await settled(page);
  await page.evaluate(() => {
    window.__printed = 0;
    window.print = () => { window.__printed += 1; };
  });
  await loanMenu(page, 'print');
  await proof.until(`${label}: «طباعة الكشف» prints the sheet once`, async () => (await page.evaluate(() => window.__printed)) === 1 && (await tid(page, 'loan-sheet').count()) === 1);
  await clean(s, label, refused);
  await cancel(s, `${size} cancel an unpaid loan`, d.draft, refused);

  // A loan whose payout waits: its document goes with it.
  const waits = await registerLoan('Admin', d.world, { name: `KPROOF-يُلغى ${d.world.tag}` });
  const doc = await must('Admin', 'POST', `${LOANS}/${waits.loan}/payout`, { accountId: d.account, date: today(), method: null, reference: null, asDraft: true });
  await openLoan(page, waits.loan);
  await cancel(s, `${size} cancel a loan whose payout waits`, waits.loan, refused);
  proof.check(`${size}: … its document is cancelled with it`, (await must('Admin', 'GET', `/api/finance/transactions/${doc.transactionId}`)).status === 'Cancelled', '');
}

async function cancel(s, label, id, refused) {
  const { page } = s;
  await loanMenu(page, 'cancel');
  const ask = tid(page, 'reason-window');
  await ask.locator('textarea').waitFor({ timeout: 10000 });
  await ask.locator('textarea').fill(`KPROOF إلغاء ${TAG}`);
  await ask.getByRole('button', { name: 'إلغاء القرض', exact: true }).click();
  await proof.until(`${label}: cancelled, with its reason and no main button`, async () => (await read(id)).loan.status === 'Cancelled' && (await mainText(page)) === null && flat(await tid(page, 'loan-box').innerText()).includes(`KPROOF إلغاء ${TAG}`), async () => (await read(id)).loan.status);
  await settled(page);
  await clean(s, label, refused);
}

/** 8: a user with only Finance.Loans.View. */
async function reader(browser, id) {
  const s = await login(browser, 'LoansReader');
  await openLoan(s.page, id);
  proof.check('reader: no main button, only the PDF under «تصدير», and «المزيد» only prints', (await mainText(s.page)) === null && same(await loanMenuIds(s.page), ['pdf', 'print']), (await loanMenuIds(s.page)).join(', '));
  proof.check('reader: no write-off to reverse, no action on the page', (await tid(s.page, 'loan-writeoff-reverse').count()) === 0 && (await tid(s.page, 'loans-new').count()) === 0, '');
  await clean(s, 'reader');
  await s.context.close();
}

async function walk(s, size, d) {
  const refused = [];
  try {
    await states(s, size, d);
    await paidAtOnce(s, size, d);
    await borrowersLoan(s, size, d);
    await savedThenPaid(s, size, d);
    await refusedPayout(s, size, d, refused);
    await collect(s, size, d, refused);
    await collectPartly(s, size, d, refused);
    await writeOff(s, size, d, refused);
    await theRest(s, size, d, refused);
  } catch (e) {
    proof.fail(`${size} threw: ${e.stack ?? e}`);
    await s.page.screenshot({ path: join(OUT, `loanwin-crash-${size}.png`) }).catch(() => null);
  } finally {
    await s.context.close();
  }
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin', 'FinanceManager']) await tokenFor(role);
  const roles = await ensureLoansReader();
  proof.check('data: the reader has no role', roles.length === 0, roles.join(', '));
  const sessions = [];
  for (const { name, options } of WIDTHS) sessions.push([await makeData(name), await login(browser, 'Admin', options), name]);
  log(`data ${TAG}`);
  await Promise.all(sessions.map(([d, s, name]) => walk(s, name, d)));
  await reader(browser, sessions[0][0].late);
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
