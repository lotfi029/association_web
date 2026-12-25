// R2W-FU4 live proof (I-1 «قرض قائم» + W-4: the opening mode of the register wizard, the list badge, the opening line on
// the loan page and the printed sheet, «تعديل البيانات الافتتاحية» → 409 once locked, the collection date's lower
// bound), through the real /login. KPROOF-R2W-FU4 data (own borrowers; N3). Nothing is deleted.
// `Loans.Setup` is held by FinanceManager (and Admin) only — the LoansOfficer's three permissions do not include it — so
// FinanceManager creates the existing loan; Admin enters the concurrent one so that FinanceManager may approve it.
//   1. LoansOfficer: no «قرض قائم» page action.
//   2. FinanceManager: «قرض قائم» (`?new=1&mode=opening`) → borrower → funding (§3.2 loan 1: 12,000 / 10 % / 12,
//      registered 120 days ago) → «ما تم تحصيله حتى الآن» 3,600 as of today (a collected ≥ net due is refused live) →
//      the review previews 4 paid installments → save → Active, Q 4 on the page, the opening line, the list badge,
//      the printed sheet's line.
//   3. The collection dialog: a date before the as-of date is refused under the field; 900 dated today → approved → Q 5.
//   4. «تعديل البيانات الافتتاحية» after the collection → 409 → «سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل».
//   5. A concurrent existing loan for the same borrower (Admin) → «تنتظر اعتمادك» shows «قرض قائم» → FinanceManager approves.
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { field, fundedAccount, loanWorld, nid, today } from './r2lib.mjs';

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
  const loActions = await lo.page.$$eval('.hub [data-action-id]', (els) =>
    els.map((e) => e.getAttribute('data-action-id')),
  );
  proof.check(
    'LoansOfficer (no Loans.Setup): no «قرض قائم» action',
    !loActions.includes('existing'),
    loActions.join(','),
  );
  await proof.step(lo, 'loans › actions');

  // ─── 2. FinanceManager: the wizard's opening mode ──────────────────────────────────────────────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, '/finance/loans?tab=loans');
  const fmActions = await fm.page.$$eval('.hub [data-action-id]', (els) =>
    els.map((e) => e.getAttribute('data-action-id')),
  );
  proof.check(
    'FinanceManager: «قرض قائم» is a page action',
    fmActions.includes('existing'),
    fmActions.join(','),
  );
  await visit(fm.page, '/finance/loans?tab=loans&new=1&mode=opening');
  const page = fm.page;
  await page.waitForSelector('[data-testid="wizard-step-borrower"]', { timeout: 15000 });
  const wizard = page.locator('ams-drawer', { has: page.locator('[data-testid="wizard-step-borrower"]') });
  const wizardText = await wizard.innerText();
  proof.check('the wizard opens as «قرض قائم» with the step «ما تم تحصيله حتى الآن»', wizardText.includes('قرض قائم') && wizardText.includes('ما تم تحصيله حتى الآن'), '');
  await field(page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nid1);
  await page.click('[data-testid="wizard-lookup"]');
  await page.waitForSelector('[data-testid="wizard-new-borrower"]');
  await field(page, '[data-testid="wizard-new-borrower"]', 'الاسم', name1);
  await field(page, '[data-testid="wizard-new-borrower"]', 'المركز', world.center);
  await field(page, '[data-testid="wizard-new-borrower"]', 'القرية', world.village);
  await page.click('[data-testid="wizard-next"]');
  await field(page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', world.product);
  await field(page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', world.project);
  await field(page, '[data-testid="wizard-step-funding"]', 'تاريخ التسجيل', daysAgo(120));
  await page.click('[data-testid="wizard-next"]');
  await page.waitForSelector('[data-testid="wizard-step-opening"]');
  await field(page, '[data-testid="wizard-step-opening"]', 'ما تم تحصيله حتى الآن', 10800);
  await page.waitForTimeout(200);
  proof.check(
    'collected = net due (10,800) → refused live, «التالي» disabled',
    (await page.locator('[data-testid="opening-collected-message"]').count()) === 1 &&
      (await page.locator('[data-testid="wizard-next"] button').isDisabled()),
    '',
  );
  await field(page, '[data-testid="wizard-step-opening"]', 'ما تم تحصيله حتى الآن', 3600);
  await field(page, '[data-testid="wizard-step-opening"]', 'حتى تاريخ', today());
  await proof.step(fm, 'wizard › ما تم تحصيله حتى الآن');
  await page.click('[data-testid="wizard-next"]');
  await page.waitForSelector('[data-testid="wizard-opening-preview"]');
  const paidRows = await page.$$eval(
    '[data-testid="wizard-opening-preview"] tbody tr',
    (rows) => rows.filter((r) => r.textContent.includes('مدفوع')).length,
  );
  proof.check(
    'the review previews 12 installments with the first 4 paid',
    (await page.locator('[data-testid="wizard-opening-preview"] tbody tr').count()) === 12 &&
      paidRows === 4,
    String(paidRows),
  );
  proof.check(
    'no payout step in the opening mode',
    (await page.locator('[data-testid="wizard-payout"]').count()) === 0,
    '',
  );
  await proof.step(fm, 'wizard › review');
  await proof.axe(fm, 'wizard-opening');
  await page.click('[data-testid="wizard-save"]');
  await page.waitForSelector('[data-testid="wizard-awaiting"]', { timeout: 15000 });
  const waits = (await page.locator('[data-testid="wizard-awaiting"]').innerText()).trim();
  proof.check('an existing loan says «تفعيل القرض» comes next, and promises no approval', waits.includes('«تفعيل القرض»') && !waits.includes('موافقة المدير') && !waits.includes('متزامن'), waits);
  const created = (
    await must(FM, 'GET', `/api/finance/loans?search=${encodeURIComponent(nid1)}&page=0&pageSize=5`)
  )[0];
  await visit(page, `/finance/loans/${created.id}`);
  await page.click('[data-testid="loan-activate"]');
  await page.locator('[data-testid="loan-activate"]').waitFor({ state: 'detached', timeout: 15000 });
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
  await proof.step(fm, 'wizard › saved');

  await visit(page, `/finance/loans?tab=loans`);
  await field(page, '.filters', 'بحث', nid1);
  await page.waitForTimeout(900);
  await page.waitForLoadState('networkidle');
  proof.check(
    'the list row reads «قرض قائم»',
    (await page.locator('[data-testid="loans-table"] [data-testid="row-opening"]').count()) === 1,
    '',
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
  await page.click('[data-testid="loan-collect"]');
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
      (await page.locator('[data-testid="collect-save"] button').isDisabled()),
    dateMsg,
  );
  await proof.step(fm, 'collect › before the as-of date');
  await field(page, '[data-testid="collect-dialog"]', 'تاريخ التحصيل', today());
  await field(page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', account);
  await field(page, '[data-testid="collect-dialog"]', 'قيمة القسط المدفوع', 900);
  await page.waitForTimeout(900);
  await page.waitForLoadState('networkidle');
  await page.click('[data-testid="collect-save"]');
  await page.waitForSelector('[data-testid="collect-dialog"]', {
    state: 'detached',
    timeout: 15000,
  });
  const doc = (await must(FM, 'GET', `/api/finance/loans/${created.id}`)).payments.at(-1);
  await must('Admin', 'POST', `/api/finance/transactions/${doc.transactionId}/approve`, {});
  const d2 = await must(FM, 'GET', `/api/finance/loans/${created.id}`);
  await visit(page, `/finance/loans/${created.id}`);
  proof.check(
    `900 dated today → approved → Q ${d2.loan.figures.paidCount}`,
    d2.loan.figures.paidCount === 5,
    String(d2.loan.figures.paidCount),
  );
  await proof.step(fm, 'loan page › after 900');

  // ─── 4. edit the opening figures → 409 ────────────────────────────────────────────────────────────────────
  await page.click('[data-testid="loan-edit-opening"]');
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

  // ─── 5. a concurrent existing loan → «تنتظر اعتمادك» → approve ────────────────────────────────────────────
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
    `the second existing loan ${concLoan.number} waits for the manager (AwaitingApproval)`,
    concLoan.status === 'AwaitingApproval',
    concLoan.status,
  );
  await visit(page, '/finance/loans?tab=pending');
  const row = page.locator(`[data-testid="pending-concurrent"] li[data-loan="${concLoan.number}"]`);
  await row.waitFor({ timeout: 10000 });
  proof.check(
    '«تنتظر اعتمادك»: the concurrent row reads «قرض قائم» and lists the first loan',
    (await row.locator('[data-testid="opening-pill"]').count()) === 1 &&
      (await row.innerText()).includes(created.number),
    '',
  );
  await proof.step(fm, 'pending › concurrent existing loan');
  await row.locator('[data-testid="approve-concurrent"]').click();
  await page.waitForTimeout(1500);
  const approved = (await must(FM, 'GET', `/api/finance/loans/${conc}`)).loan;
  proof.check(
    'FinanceManager approves it → Active (an existing loan has no payout)',
    approved.status === 'Active',
    approved.status,
  );
  await proof.step(fm, 'pending › approved');
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
