// R2W-FU4 live proof (I-1 «قرض قائم» + W-4: the opening mode of the new loan's window, the list badge, the opening line on
// the loan page and the printed sheet, «تعديل البيانات الافتتاحية» → 409 once locked, the collection date's lower
// bound), through the real /login. KPROOF-R2W-FU4 data (own borrowers; N3). Nothing is deleted.
// `Loans.Setup` is held by FinanceManager (and Admin) only — the LoansOfficer's three permissions do not include it — so
// FinanceManager creates the existing loan; Admin enters the second one and FinanceManager activates it.
//   1. LoansOfficer: no «قرض قائم» in «المزيد» of «القروض».
//   2. FinanceManager: «قرض قائم» in «المزيد» of «القروض» opens its window; so does its address (`?new=1&mode=opening`) → borrower → funding (§3.2 loan 1: 12,000 / 10 % / 12,
//      registered 120 days ago) → «ما تم تحصيله حتى الآن» 3,600 as of today (a collected ≥ net due is refused live) →
//      the window previews 4 paid installments → save → «تفعيل القرض» → Active, Q 4 on the page, the opening line, the list badge,
//      the printed sheet's line.
//   3. The collection dialog: a date before the as-of date is refused under the field; 900 dated today → posted at once → Q 5.
//   4. «تعديل البيانات الافتتاحية» after the collection → 409 → «سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل».
//   5. A concurrent existing loan for the same borrower (Admin) → «تفعيل القرض» on its page → Active.
import { must } from './api.mjs';
import { launch, log, login, Proof, readUntil, visit } from './login.mjs';
import { COLLECT_SAVE, field, fillTerms, fundedAccount, LOAN_MAIN, loanMenu, loansListMenu, loansListMenuItems, loanWorld, NEW_LOAN, nid, pickBorrower, pressNewLoan, today } from './r2lib.mjs';

const proof = new Proof('r2wfu4');
const browser = await launch();
const TAG = `R2W-FU4-${Date.now().toString(36)}`;
const FM = 'FinanceManager';
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

try {
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة القائم', amount: 20000 });
  const nid1 = nid();
  const name1 = `KPROOF-مستفيد قائم ${TAG}`;
  log(`data ${TAG}`);

  // ─── 1. LoansOfficer: no «قرض قائم» ───────────────────────────────────────────────────────────────────────
  const lo = await login(browser, 'LoansOfficer');
  await visit(lo.page, '/finance/loans?tab=loans');
  await lo.page.locator('[data-testid="loans-more"]').waitFor({ timeout: 15000 });
  const loActions = await loansListMenuItems(lo.page);
  proof.check(
    'LoansOfficer (no Loans.Setup): no «قرض قائم» in «المزيد», nor anywhere else on the page',
    loActions.some((t) => t.startsWith('columns:')) && (await lo.page.locator('.hub [data-action-id="existing"]').count()) === 0,
    loActions.join(' | '),
  );
  await proof.step(lo, 'loans › actions');

  // ─── 2. FinanceManager: «قرض قائم» ──────────────────────────────────────────────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, '/finance/loans?tab=loans');
  await fm.page.locator('[data-testid="loans-more"]').waitFor({ timeout: 15000 });
  const fmActions = await loansListMenuItems(fm.page);
  proof.check(
    'FinanceManager: «قرض قائم» is in «المزيد» of «القروض»',
    fmActions.includes('existing:قرض قائم'),
    fmActions.join(' | '),
  );
  await loansListMenu(fm.page, 'existing');
  await fm.page.locator('[data-testid="new-loan-opening"]').waitFor({ timeout: 15000 });
  const pressed = (await fm.page.locator(`${NEW_LOAN} [data-testid="drawer-window"] h2`).first().innerText()).trim();
  proof.check('… and opens the window of an existing loan', pressed === 'قرض قائم', pressed);
  await proof.step(fm, 'loans › المزيد › قرض قائم');
  await fm.page.keyboard.press('Escape');
  await fm.page.locator('[data-testid="drawer-window"]').waitFor({ state: 'detached', timeout: 10000 });
  // Its address still opens it.
  await visit(fm.page, '/finance/loans?tab=loans&new=1&mode=opening');
  const page = fm.page;
  await page.waitForSelector('[data-testid="new-loan-borrower"]', { timeout: 15000 });
  const windowText = await page.locator(`${NEW_LOAN} [data-testid="drawer-window"]`).innerText();
  proof.check('the window opens as «قرض قائم» and asks «ما تم تحصيله حتى الآن»', windowText.includes('قرض قائم') && windowText.includes('ما تم تحصيله حتى الآن'), '');
  proof.check(
    'no payout in the opening mode',
    (await page.locator('[data-testid="new-loan-payout"], [data-testid="quick-second"]').count()) === 0,
    '',
  );
  await pickBorrower(page, world, nid1, { name: name1 });
  await fillTerms(page, world);
  await field(page, '[data-testid="new-loan-terms-form"]', 'تاريخ التسجيل', daysAgo(120));
  await field(page, '[data-testid="new-loan-opening"]', 'ما تم تحصيله حتى الآن', 10800);
  await page.waitForTimeout(200);
  const posts = () => fm.net.filter((c) => c.method === 'POST' && c.path.startsWith('/api/finance/loans')).length;
  await pressNewLoan(page, { opens: false });
  await page.waitForTimeout(500);
  proof.check(
    'collected = net due (10,800) → refused live, and the press sends nothing',
    (await page.locator('[data-testid="opening-collected-message"]').count()) === 1 &&
      (await page.locator('[data-testid="new-loan-error"]').innerText()).includes('أقل من صافي المستحق') &&
      posts() === 0,
    `${posts()} calls`,
  );
  await field(page, '[data-testid="new-loan-opening"]', 'ما تم تحصيله حتى الآن', 3600);
  await field(page, '[data-testid="new-loan-opening"]', 'حتى تاريخ', today());
  await page.waitForSelector('[data-testid="new-loan-preview"]');
  const paidRows = await page.$$eval(
    '[data-testid="new-loan-preview"] tbody tr',
    (rows) => rows.filter((r) => r.textContent.includes('مدفوع')).length,
  );
  proof.check(
    'the window previews 12 installments with the first 4 paid',
    (await page.locator('[data-testid="new-loan-preview"] tbody tr').count()) === 12 &&
      paidRows === 4,
    String(paidRows),
  );
  await proof.step(fm, 'existing loan › filled');
  await proof.axe(fm, 'existing loan');
  await pressNewLoan(page);
  await page.locator('[data-testid="loan-main"][data-main="activate"]').waitFor({ timeout: 15000 });
  const waits = (await page.locator('[data-testid="loan-box"]').innerText()).trim();
  proof.check('an existing loan opens its window, says «التفعيل» comes next, and promises no approval', waits.includes('ينتظر التفعيل') && !waits.includes('موافقة المدير') && !waits.includes('متزامن'), waits);
  const created = (
    await must(FM, 'GET', `/api/finance/loans?search=${encodeURIComponent(nid1)}&page=0&pageSize=5`)
  )[0];
  await visit(page, `/finance/loans/${created.id}`);
  await page.click('[data-testid="loan-main"][data-main="activate"]');
  await page.locator('[data-testid="loan-main"][data-main="collect"]').waitFor({ timeout: 15000 });
  Object.assign(created, (await must(FM, 'GET', `/api/finance/loans/${created.id}`)).loan);
  const d1 = await must(FM, 'GET', `/api/finance/loans/${created.id}`);
  proof.check(
    `saved: ${created.number} Active, isOpeningBalance, Q ${d1.loan.figures.paidCount}`,
    created.status === 'Active' &&
      created.isOpeningBalance === true &&
      d1.loan.figures.paidCount === 4 &&
      d1.openingCollected === 3600,
    `${created.status} ${d1.loan.figures.paidCount}`,
  );
  await proof.step(fm, 'existing loan › activated');

  await visit(page, `/finance/loans?tab=loans`);
  await page.getByRole('searchbox', { name: 'بحث', exact: true }).fill(nid1);
  // Wait for the filtered row, not a fixed pause: exactly one row, this loan's, with the badge.
  const rows = () =>
    page.locator('[data-testid="loans-table"] [data-row-id]').evaluateAll((els) =>
      els.map((e) => ({ id: e.getAttribute('data-row-id'), badges: [...e.querySelectorAll('[data-testid="row-opening"]')].map((b) => b.textContent.trim()).join() })),
    );
  const found = await readUntil(rows, (r) => r.length === 1 && r[0].id === created.id, 15000);
  proof.check(
    'the search leaves one row, this loan, and it reads «قرض قائم»',
    found.length === 1 && found[0].id === created.id && found[0].badges === 'قرض قائم',
    `${found.length} rows, badges ${found.map((r) => r.badges).join(' | ')}`,
  );
  await proof.step(fm, 'loans list › قرض قائم');

  await visit(page, `/finance/loans/${created.id}`);
  const line = (await page.locator('[data-testid="loan-opening-line"]').innerText()).trim();
  proof.check(
    `the loan page shows the server's opening line «${d1.openingLine}»`,
    line === d1.openingLine && (await page.locator('[data-testid="loan-opening"]').count()) === 1,
    line,
  );
  const sheet = await page.locator('[data-testid="loan-sheet-opening"]').textContent();
  proof.check(
    'the printed sheet carries the opening line',
    (sheet ?? '').includes(d1.openingLine),
    sheet ?? '',
  );
  await proof.step(fm, 'loan page › opening line');

  // ─── 3. collect: the lower bound, then 900 → Q 5 ──────────────────────────────────────────────────────────
  await page.click(LOAN_MAIN);
  await page.waitForSelector('[data-testid="collect-dialog"] [data-testid="collect-preview"]', {
    timeout: 15000,
  });
  await field(page, '[data-testid="collect-dialog"]', 'تاريخ التحصيل', daysAgo(4));
  await page.waitForTimeout(800);
  const dateMsg = await page
    .locator('[data-testid="collect-date-message"]')
    .innerText()
    .catch(() => '');
  proof.check(
    'a date before the as-of date → refused under the date field, «حفظ» disabled',
    dateMsg.includes('قرض قائم') &&
      (await page.locator(`${COLLECT_SAVE} button`).isDisabled()),
    dateMsg,
  );
  await proof.step(fm, 'collect › before the as-of date');
  await field(page, '[data-testid="collect-dialog"]', 'تاريخ التحصيل', today());
  await field(page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', account);
  await field(page, '[data-testid="collect-dialog"]', 'قيمة القسط المدفوع', 900);
  await page.waitForTimeout(900);
  await page.waitForLoadState('networkidle');
  await page.click(COLLECT_SAVE);
  await page.waitForSelector('[data-testid="collect-dialog"]', {
    state: 'detached',
    timeout: 15000,
  });
  const d2 = await must(FM, 'GET', `/api/finance/loans/${created.id}`);
  await visit(page, `/finance/loans/${created.id}`);
  proof.check(
    `900 dated today → posted at once → Q ${d2.loan.figures.paidCount}`,
    d2.loan.figures.paidCount === 5,
    String(d2.loan.figures.paidCount),
  );
  await proof.step(fm, 'loan page › after 900');

  // ─── 4. edit the opening figures → 409 ────────────────────────────────────────────────────────────────────
  await loanMenu(page, 'opening');
  await page.waitForSelector('[data-testid="loan-opening-form"]');
  await page.click('[data-testid="loan-opening-save"]');
  await page.waitForSelector('[data-testid="loan-action-error"]', { timeout: 10000 });
  const err = await page.locator('[data-testid="loan-action-error"]').innerText();
  proof.check(
    '«تعديل البيانات الافتتاحية» after a collection → «سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل»',
    err.includes('سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل'),
    err,
  );
  await proof.step(fm, 'loan page › edit opening (409)');

  // ─── 5. a concurrent existing loan → «تفعيل القرض» on its page ────────────────────────────────────────────
  const conc = (
    await must('Admin', 'POST', '/api/finance/loans/opening', {
      borrowerId: created.borrowerId,
      newBorrower: null,
      productId: world.product,
      projectId: world.project,
      registrationDate: daysAgo(60),
      executionDateOverride: null,
      guarantor: null,
      notes: 'KPROOF',
      collectedToDate: 0,
      asOfDate: today(),
    })
  ).id;
  const concLoan = (await must(FM, 'GET', `/api/finance/loans/${conc}`)).loan;
  proof.check(
    `the second existing loan ${concLoan.number} waits for «تفعيل القرض» (AwaitingApproval)`,
    concLoan.status === 'AwaitingApproval',
    concLoan.status,
  );
  await visit(page, `/finance/loans/${conc}`);
  await page.click('[data-testid="loan-main"][data-main="activate"]');
  await page.locator('[data-testid="loan-main"][data-main="collect"]').waitFor({ timeout: 15000 });
  const active = (await must(FM, 'GET', `/api/finance/loans/${conc}`)).loan;
  proof.check('«تفعيل القرض» → Active (an existing loan has no payout)', active.status === 'Active', active.status);
  await proof.step(fm, 'loan page › second existing loan activated');
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
