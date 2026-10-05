// R2W3 live proof (Finance rev. 2: the register wizard G3-B, payout request, cancel, concurrent approval), through the
// real /login. KPROOF-R2W3 data through the API in node; the fin11 loans are not touched (N3).
//   1. LoansOfficer registers a new borrower + loan in the wizard and requests the payout → FinanceManager approves the
//      payout document in «الاعتمادات» → the loan page shows 12 installments.
//   2. A second loan for the same borrower → «قرض متزامن» → the LoansOfficer has no approve button → FinanceManager
//      approves it on the loan page → «طلب صرف» → approved → Active.
//   3. A national ID that belongs to an existing (inactive) borrower → 409 → the wizard switches to that borrower.
//   4. «قرض قائم» is a page action for Loans.Setup (R2W-FU4); cancel: a Draft loan cancelled with a reason → «ملغي».
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { approveInUi, field, fundedAccount, loanWorld, money, newTag, nid } from './r2lib.mjs';

const proof = new Proof('r2w3');
const browser = await launch();
const TAG = newTag('R2W3');

async function wizardNewLoan(page, { nationalId, name, world }) {
  await visit(page, '/finance/loans?tab=loans&new=1');
  await page.waitForSelector('[data-testid="wizard-step-borrower"]');
  await field(page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nationalId);
  await page.click('[data-testid="wizard-lookup"]');
  await page.waitForTimeout(600);
  await page.waitForSelector('[data-testid="wizard-new-borrower"]');
  {
    await field(page, '[data-testid="wizard-new-borrower"]', 'الاسم', name);
    await field(page, '[data-testid="wizard-new-borrower"]', 'تليفون', '01012345678');
    await field(page, '[data-testid="wizard-new-borrower"]', 'المركز', world.center);
    await field(page, '[data-testid="wizard-new-borrower"]', 'القرية', world.village);
  }
  await page.click('[data-testid="wizard-next"]');
  await field(page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', world.product);
  await field(page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', world.project);
  await page.click('[data-testid="wizard-next"]');
  await page.waitForSelector('[data-testid="wizard-sentence"]');
  return (await page.locator('[data-testid="wizard-sentence"]').innerText()).trim();
}

try {
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة القرض', amount: 50000 });
  const accountName = `KPROOF-خزينة القرض ${TAG}`;
  log(`data ${TAG}`);

  // ─── 1. LoansOfficer: wizard + payout; FinanceManager approves; 12 installments ──────────────────────────────
  const lo = await login(browser, 'LoansOfficer');
  const nid1 = nid();
  const name1 = `KPROOF-مستفيد ${TAG}`;
  const sentence = await wizardNewLoan(lo.page, { nationalId: nid1, name: name1, world });
  proof.check('the review sentence: 12,000 for the borrower from the loan fund, 12 × 900, discount 1,200', sentence.includes(money(12000)) && sentence.includes(name1) && sentence.includes('صندوق القرض الحسن') && sentence.includes(money(900)) && sentence.includes(money(1200)), sentence);
  await proof.step(lo, 'wizard › review');
  await lo.page.click('[data-testid="wizard-save"]');
  await lo.page.waitForSelector('[data-testid="wizard-payout"]');
  await field(lo.page, '[data-testid="wizard-payout"]', 'الحساب', account);
  await lo.page.click('[data-testid="wizard-payout-request"]');
  await lo.page.waitForSelector('[data-testid="wizard-payout-done"]');
  const payoutText = await lo.page.locator('[data-testid="wizard-payout-done"]').innerText();
  await proof.step(lo, 'wizard › saved + payout requested');
  const loans1 = await must('FinanceManager', 'GET', `/api/finance/loans?search=${encodeURIComponent(nid1)}&page=0&pageSize=5`);
  const loan1 = loans1[0];
  proof.check('the loan is PayoutPending with a payout document', loan1?.status === 'PayoutPending' && !!loan1.payoutTransactionId && payoutText.includes('EXP'), `${loan1?.status} ${payoutText}`);

  const fm = await login(browser, 'FinanceManager');
  await approveInUi(fm.page, loan1.payoutTransactionId);
  await proof.step(fm, 'approvals › approve the payout');
  await visit(fm.page, `/finance/loans/${loan1.id}`);
  await fm.page.getByRole('tab', { name: 'الأقساط', exact: true }).click();
  await fm.page.waitForTimeout(300);
  const rows1 = await fm.page.locator('[data-testid="loan-schedule"] tbody tr').count();
  const after1 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan1.id}`);
  proof.check('after the payout approval: Active, 12 installments on the loan page', after1.loan.status === 'Active' && rows1 === 12, `${after1.loan.status}, ${rows1} rows`);
  await proof.step(fm, 'loan page › الأقساط (12)');

  // ─── 2. the concurrent loan ───────────────────────────────────────────────────────────────────────────────
  await visit(lo.page, '/finance/loans?tab=loans&new=1');
  await field(lo.page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nid1);
  await lo.page.click('[data-testid="wizard-lookup"]');
  await lo.page.waitForSelector('[data-testid="wizard-found"]');
  proof.check('same national ID → the borrower card + «قرض متزامن — يحتاج موافقة المدير»', (await lo.page.locator('[data-testid="wizard-concurrent"]').count()) === 1, (await lo.page.locator('[data-testid="wizard-found"]').innerText()).slice(0, 120));
  await proof.step(lo, 'wizard › found + concurrent warning');
  await lo.page.click('[data-testid="wizard-next"]');
  await field(lo.page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', world.product);
  await field(lo.page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', world.project);
  await lo.page.click('[data-testid="wizard-next"]');
  await lo.page.click('[data-testid="wizard-save"]');
  await lo.page.waitForSelector('[data-testid="wizard-awaiting"]');
  proof.check('the second loan is saved «بانتظار موافقة المدير» (no payout step)', (await lo.page.locator('[data-testid="wizard-payout"]').count()) === 0, '');
  await proof.step(lo, 'wizard › concurrent saved');
  const loan2 = (await must('FinanceManager', 'GET', `/api/finance/loans?borrowerId=${loan1.borrowerId}&lifecycle=AwaitingApproval&page=0&pageSize=5`))[0];
  proof.check('the API: AwaitingApproval, isConcurrent', loan2?.status === 'AwaitingApproval' && loan2.isConcurrent, `${loan2?.status} ${loan2?.isConcurrent}`);
  await visit(lo.page, `/finance/loans/${loan2.id}`);
  proof.check('LoansOfficer: no «اعتماد القرض المتزامن» on its own concurrent loan', (await lo.page.locator('[data-testid="loan-approve"]').count()) === 0 && (await lo.page.locator('[data-testid="loan-awaiting-note"]').count()) === 1, '');
  proof.check('LoansOfficer: no «طلب صرف» while it awaits the manager', (await lo.page.locator('[data-testid="loan-payout"]').count()) === 0, '');
  await proof.step(lo, 'loan page (concurrent) as LoansOfficer');

  await visit(fm.page, `/finance/loans/${loan2.id}`);
  proof.check('FinanceManager: the borrower\'s other loan as a chip', (await fm.page.locator('[data-testid="other-loans"] a').count()) >= 1, '');
  await fm.page.click('[data-testid="loan-approve"]');
  await fm.page.waitForSelector('[data-testid="loan-payout"]');
  proof.check('approved → Draft, «طلب صرف» offered', (await must('FinanceManager', 'GET', `/api/finance/loans/${loan2.id}`)).loan.status === 'Draft', '');
  await fm.page.click('[data-testid="loan-payout"]');
  await field(fm.page, '[data-testid="loan-payout-form"]', 'الحساب', account);
  await fm.page.click('[data-testid="loan-payout-save"]');
  await fm.page.waitForTimeout(800);
  const pend2 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan2.id}`);
  proof.check('the concurrent loan\'s payout requested from its page', pend2.loan.status === 'PayoutPending' && !!pend2.loan.payoutTransactionId, pend2.loan.status);
  await proof.step(fm, 'loan page › approve concurrent + payout');
  await approveInUi(fm.page, pend2.loan.payoutTransactionId);
  proof.check('its payout approved → Active', (await must('FinanceManager', 'GET', `/api/finance/loans/${loan2.id}`)).loan.status === 'Active', '');
  await proof.step(fm, 'approvals › approve the second payout');

  // ─── 3. a duplicate national ID → the existing borrower ─────────────────────────────────────────────────
  const nid3 = nid();
  const existing = (await must('FinanceManager', 'POST', '/api/finance/borrowers', { fullName: `KPROOF-مستفيد موقوف ${TAG}`, nationalId: nid3, phone: null, centerId: world.center, villageId: world.village, beneficiaryId: null, notes: 'KPROOF' })).id;
  await must('FinanceManager', 'POST', `/api/finance/borrowers/${existing}/status`, { isActive: false });
  await visit(lo.page, '/finance/loans?tab=loans&new=1');
  await field(lo.page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nid3);
  await lo.page.click('[data-testid="wizard-lookup"]');
  await lo.page.waitForTimeout(600);
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'الاسم', `KPROOF-آخر ${TAG}`);
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'المركز', world.center);
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'القرية', world.village);
  await lo.page.click('[data-testid="wizard-next"]');
  await field(lo.page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', world.product);
  await field(lo.page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', world.project);
  await lo.page.click('[data-testid="wizard-next"]');
  await lo.page.click('[data-testid="wizard-save"]');
  await lo.page.waitForSelector('[data-testid="wizard-found"]', { timeout: 10000 });
  const foundText = await lo.page.locator('[data-testid="wizard-found"]').innerText();
  proof.check('409 Loan.NationalIdTaken → the wizard shows the existing borrower', foundText.includes(`KPROOF-مستفيد موقوف ${TAG}`), foundText.slice(0, 120));
  await proof.step(lo, 'wizard › duplicate national ID → existing borrower');

  // ─── 4. the page actions (R2W-FU4: «قرض قائم» with Loans.Setup); cancel a Draft loan ──────────────────────
  await visit(fm.page, '/finance/loans?tab=loans');
  const items = await fm.page.$$eval('.hub [data-action-id]', (els) =>
    els.map((e) => `${e.getAttribute('data-action-id')}:${e.textContent.trim()}`),
  );
  proof.check(
    'FinanceManager (Loans.Setup): the page actions are «تحصيل قسط» + «قرض جديد» + «قرض قائم» (I-1, R2W-FU4)',
    items.length === 3 && items.some((t) => t.includes('قرض قائم')),
    items.join(' | '),
  );
  const draft = (
    await must('FinanceManager', 'POST', '/api/finance/loans', {
      borrowerId: null,
      newBorrower: {
        fullName: `KPROOF-للإلغاء ${TAG}`,
        nationalId: nid(),
        phone: null,
        centerId: world.center,
        villageId: world.village,
        beneficiaryId: null,
        notes: null,
      },
      productId: world.product,
      projectId: world.project,
      registrationDate: new Date().toISOString().slice(0, 10),
      executionDateOverride: null,
      guarantor: null,
      notes: null,
    })
  ).id;
  await visit(fm.page, `/finance/loans/${draft}`);
  await fm.page.click('[data-testid="loan-cancel"]');
  await fm.page.locator('ams-reason-dialog textarea, ams-reason-dialog input').first().fill('KPROOF إلغاء تجربة');
  await fm.page.locator('ams-reason-dialog button', { hasText: 'إلغاء القرض' }).click();
  await fm.page.waitForTimeout(800);
  proof.check('cancel with a reason → «ملغي»', (await must('FinanceManager', 'GET', `/api/finance/loans/${draft}`)).loan.status === 'Cancelled', '');
  await proof.step(fm, 'loan page › cancel');
  await visit(fm.page, '/finance/loans?tab=loans&new=1');
  await fm.page.waitForSelector('[data-testid="wizard-step-borrower"]');
  await proof.axe(fm, 'wizard');
  await proof.sweep(fm, 'r2w3-wizard', { drawer: '.ams-drawer' });
  await fm.page.screenshot({ path: new URL('./out/r2w-loan-wizard-1440.png', import.meta.url).pathname, fullPage: false });
  await lo.context.close();
  await fm.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) await p.screenshot({ path: new URL(`./out/r2w3-crash-${Math.random().toString(36).slice(2, 6)}.png`, import.meta.url).pathname }).catch(() => null);
} finally {
  await browser.close();
  proof.finish();
}
