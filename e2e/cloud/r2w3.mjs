// R2W3 live proof (Finance rev. 2: registering a loan, its payout, cancel, the concurrent loan), through the real
// /login. KPROOF-R2W3 data through the API in node; its own borrowers and loans; the loans of others are never touched (N3).
//   1. LoansOfficer registers a new borrower + loan and pays it out with one press, «تسجيل وصرف»: the document is posted in the
//      one request (NOAPP), the loan is Active at once, its window opens, and its page shows 12 installments.
//   2. A second loan for the same borrower → «قرض متزامن», which only marks it: no text promises a manager's approval;
//      «حفظ بلا صرف» with no account → the loan waits (PayoutPending) with one Draft «صرف» (association_docs#154) → that
//      same document is posted from the loan page → Active at once.
//   3. A national ID that belongs to an existing (inactive) borrower → 409 → the window switches to that borrower.
//   4. Two create buttons and no menu «جديد»; «قرض قائم» is in «المزيد» of «القروض» for Loans.Setup (R2W-FU4); cancel: a Draft loan cancelled with a reason → «ملغي».
//      The new loan's window leaves its loan waiting, not a Draft, so the API registers this one; loanwin cancels both kinds.
import { must } from './api.mjs';
import { launch, log, login, plainText, Proof, visit } from './login.mjs';
import { approvalWords, field, fillTerms, fundedAccount, loanMenu, loansListMenuItems, loanWorld, money, NEW_LOAN, newMenus, newTag, nid, pickBorrower, pressNewLoan, toasts } from './r2lib.mjs';

const proof = new Proof('r2w3');
const browser = await launch();
const TAG = newTag('R2W3');
const WINDOW = '[data-testid="drawer-window"]';
const LOAN_PAGE = '.ams-drawer--page';

/** No text of the new loan's window or the loan page still tells of the removed approval step. */
async function noApprovalWords(page, scope, where) {
  const left = await approvalWords(page, scope);
  proof.check(`${where}: no «ينتظر الاعتماد» and no «كمسودة»`, left.length === 0, left.join(' | '));
}
const buttonText = async (page, id) => (await page.locator(`[data-testid="${id}"] button`).innerText()).trim();

async function newLoan(page, { nationalId, name, world, account }) {
  await visit(page, '/finance/loans?tab=loans&new=1');
  await page.waitForSelector('[data-testid="new-loan-borrower"]');
  await pickBorrower(page, world, nationalId, { name, phone: '01012345678' });
  await fillTerms(page, world, { account });
  await page.waitForSelector('[data-testid="new-loan-sentence"]');
  return (await page.locator('[data-testid="new-loan-sentence"]').innerText()).trim();
}

try {
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة القرض', amount: 50000 });
  const accountName = `KPROOF-خزينة القرض ${TAG}`;
  log(`data ${TAG}`);

  // ─── 1. LoansOfficer: one press → Active at once; 12 installments ────────────────────────────────────────────
  const lo = await login(browser, 'LoansOfficer');
  const nid1 = nid();
  const name1 = `KPROOF-مستفيد ${TAG}`;
  const sentence = await newLoan(lo.page, { nationalId: nid1, name: name1, world, account });
  proof.check('the sentence: 12,000 for the borrower from the loan fund, 12 × 900, discount 1,200', sentence.includes(money(12000)) && sentence.includes(name1) && sentence.includes('صندوق القرض الحسن') && sentence.includes(money(900)) && sentence.includes(money(1200)), sentence);
  const payText = await buttonText(lo.page, 'quick-second');
  proof.check('the main button reads «تسجيل وصرف»', payText === 'تسجيل وصرف', payText);
  await noApprovalWords(lo.page, `${NEW_LOAN} ${WINDOW}`, 'new loan');
  await proof.step(lo, 'new loan › filled');
  await pressNewLoan(lo.page, { pay: true });
  const payoutToast = await toasts(lo.page);
  const loans1 = await must('FinanceManager', 'GET', `/api/finance/loans?search=${encodeURIComponent(nid1)}&page=0&pageSize=5`);
  const loan1 = loans1[0];
  const paid1 = (await must('FinanceManager', 'GET', `/api/finance/loans/${loan1.id}`)).payoutNumber;
  proof.check('the loan is Active at once with a payout document', loans1.length === 1 && loan1.status === 'Active' && !!loan1.payoutTransactionId && paid1?.includes('EXP'), `${loan1?.status} ${paid1}`);
  proof.check('the toast says the loan was paid out and names the posted document', plainText(payoutToast).includes(`صُرف القرض ورُحّل المستند ${paid1}`), payoutToast);
  proof.check('its own window opens, and no second payout is offered', new URL(lo.page.url()).searchParams.get('open') === loan1.id && (await buttonText(lo.page, 'loan-main')) === 'تحصيل قسط', lo.page.url());
  await noApprovalWords(lo.page, WINDOW, 'the loan, paid out');
  await proof.step(lo, 'new loan › registered + paid out');

  const fm = await login(browser, 'FinanceManager');
  await visit(fm.page, `/finance/loans/${loan1.id}`);
  await fm.page.locator('[data-testid="loan-schedule"] tbody tr[data-seq="12"]').waitFor({ timeout: 10000 });
  const rows1 = await fm.page.locator('[data-testid="loan-schedule"] tbody tr').count();
  const after1 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan1.id}`);
  proof.check('after the payout: Active, 12 installments on the loan page', after1.loan.status === 'Active' && rows1 === 12, `${after1.loan.status}, ${rows1} rows`);
  await proof.step(fm, 'loan page › الأقساط (12)');

  // ─── 2. the concurrent loan ───────────────────────────────────────────────────────────────────────────────
  await visit(lo.page, '/finance/loans?tab=loans&new=1');
  await pickBorrower(lo.page, world, nid1);
  const card = await lo.page.locator('[data-testid="new-loan-found"]').innerText();
  proof.check('same national ID → the borrower card + «قرض متزامن», no approval promised', (await lo.page.locator('[data-testid="new-loan-concurrent"]').count()) === 1 && !card.includes('موافقة المدير'), card.slice(0, 120));
  await proof.step(lo, 'new loan › found + concurrent warning');
  await fillTerms(lo.page, world);
  await pressNewLoan(lo.page);
  const second = await lo.page.locator(WINDOW).first().innerText();
  proof.check('the second loan is saved like any other: «صرف القرض» is next, and no «موافقة المدير»', (await buttonText(lo.page, 'loan-main')) === 'صرف القرض' && !second.includes('موافقة المدير') && !second.includes('تنتظر اعتمادك'), '');
  await noApprovalWords(lo.page, WINDOW, 'the concurrent loan');
  await proof.step(lo, 'new loan › concurrent saved');
  const both = await must('FinanceManager', 'GET', `/api/finance/loans?search=${encodeURIComponent(nid1)}&page=0&pageSize=5`);
  const loan2 = both.find((l) => l.id !== loan1.id);
  proof.check('the API: registered once, isConcurrent, and it waits for its payout', both.length === 2 && loan2?.status === 'PayoutPending' && loan2.isConcurrent === true, `${both.length} loans, ${loan2?.status} ${loan2?.isConcurrent}`);
  // A payout document carries the loan's number as its reference.
  const payouts = (await must('FinanceManager', 'GET', `/api/finance/transactions?search=${loan2.number}&type=Expense&page=1&pageSize=20`)).items;
  proof.check('… with one «صرف» document, a Draft', payouts.length === 1 && payouts[0].status === 'Draft' && payouts[0].id === loan2.payoutTransactionId, payouts.map((d) => `${d.number} ${d.status}`).join(' | '));

  await visit(fm.page, `/finance/loans/${loan2.id}`);
  proof.check('FinanceManager: the borrower\'s other loan as a chip', (await fm.page.locator('[data-testid="other-loans"] a').count()) >= 1, '');
  const waits = plainText(await fm.page.locator('[data-testid="loan-box"]').innerText());
  proof.check('the loan page says its document waits for the account, and promises no approval', waits.includes('ينتظر اختيار الحساب') && waits.includes(payouts[0].number) && !(await fm.page.locator(LOAN_PAGE).innerText()).includes('موافقة المدير'), waits);
  const openText = await buttonText(fm.page, 'loan-main');
  proof.check('the loan page offers «صرف القرض» and nothing to activate', openText === 'صرف القرض' && (await fm.page.locator('[data-testid="loan-main"]').getAttribute('data-main')) === 'payout', openText);
  await fm.page.click('[data-testid="loan-main"]');
  await field(fm.page, '[data-testid="loan-payout-form"]', 'الحساب', account);
  const saveText = await buttonText(fm.page, 'loan-payout-save');
  proof.check('the payout form\'s button says the amount', saveText === `صرف ${money(12000)}`, saveText);
  await noApprovalWords(fm.page, LOAN_PAGE, 'loan page › payout form');
  await fm.page.click('[data-testid="loan-payout-save"]');
  await fm.page.waitForSelector('[data-testid="loan-payout-form"]', { state: 'detached' });
  const toast2 = await toasts(fm.page);
  const paid2 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan2.id}`);
  proof.check('the concurrent loan paid out from its page → Active at once, with the document that waited', paid2.loan.status === 'Active' && paid2.loan.payoutTransactionId === payouts[0].id, `${paid2.loan.status} ${paid2.payoutNumber}`);
  proof.check('its toast names the posted document', plainText(toast2).includes(`صُرف القرض ورُحّل المستند ${paid2.payoutNumber}`), toast2);
  await proof.until('the page follows: «نشط», and no «صرف القرض» any more', async () => (await fm.page.locator('[data-testid="loan-lifecycle"]').innerText()).trim() === 'نشط' && (await buttonText(fm.page, 'loan-main')) === 'تحصيل قسط');
  await noApprovalWords(fm.page, LOAN_PAGE, 'loan page › paid out');
  await proof.step(fm, 'loan page › concurrent + payout');

  // ─── 3. a duplicate national ID → the existing borrower ─────────────────────────────────────────────────
  const nid3 = nid();
  const existing = (await must('FinanceManager', 'POST', '/api/finance/borrowers', { fullName: `KPROOF-مستفيد موقوف ${TAG}`, nationalId: nid3, phone: null, centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' })).id;
  await must('FinanceManager', 'POST', `/api/finance/borrowers/${existing}/status`, { isActive: false });
  await visit(lo.page, '/finance/loans?tab=loans&new=1');
  await pickBorrower(lo.page, world, nid3, { name: `KPROOF-آخر ${TAG}` });
  await fillTerms(lo.page, world);
  await pressNewLoan(lo.page, { opens: false });
  await lo.page.waitForSelector('[data-testid="new-loan-found"]', { timeout: 10000 });
  const foundText = await lo.page.locator('[data-testid="new-loan-found"]').innerText();
  proof.check('409 Loan.NationalIdTaken → the window shows the existing borrower', foundText.includes(`KPROOF-مستفيد موقوف ${TAG}`), foundText.slice(0, 120));
  await proof.step(lo, 'new loan › duplicate national ID → existing borrower');

  // ─── 4. the create buttons, and «قرض قائم» in «المزيد» with Loans.Setup; cancel a Draft loan ───────────────
  for (const [name, tab, buttons] of [['المطلوب الآن', 'dashboard', ['now-new-loan', 'dash-collect']], ['القروض', 'loans', ['loans-new', 'loans-collect']]]) {
    await visit(fm.page, `/finance/loans?tab=${tab}`);
    await fm.page.locator(`[data-testid="${buttons[0]}"]`).waitFor({ timeout: 15000 });
    const shown = [await buttonText(fm.page, buttons[0]), await buttonText(fm.page, buttons[1])];
    const menus = await newMenus(fm.page);
    proof.check(`FinanceManager: «${name}» has «قرض جديد» + «تحصيل قسط», and no menu «جديد»`, shown.join() === 'قرض جديد,تحصيل قسط' && menus === 0, `${shown.join(' | ')}; menus ${menus}`);
  }
  const items = await loansListMenuItems(fm.page);
  proof.check('FinanceManager (Loans.Setup): «قرض قائم» is in «المزيد» of «القروض» (I-1, R2W-FU4)', items.includes('existing:قرض قائم'), items.join(' | '));
  const draft = (
    await must('FinanceManager', 'POST', '/api/finance/loans', {
      borrowerId: null,
      newBorrower: {
        fullName: `KPROOF-للإلغاء ${TAG}`,
        nationalId: nid(),
        phone: null,
        centerId: world.center,
        villageId: world.village,
        familyId: null,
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
  await loanMenu(fm.page, 'cancel');
  await fm.page.locator('ams-reason-dialog textarea, ams-reason-dialog input').first().fill('KPROOF إلغاء تجربة');
  // Wait for the answer, not a fixed pause: on a busy machine the cancel took longer than the read after it.
  await Promise.all([
    fm.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/finance/loans/${draft}/cancel`),
    fm.page.locator('ams-reason-dialog button', { hasText: 'إلغاء القرض' }).click(),
  ]);
  proof.check('cancel with a reason → «ملغي»', (await must('FinanceManager', 'GET', `/api/finance/loans/${draft}`)).loan.status === 'Cancelled', '');
  await proof.step(fm, 'loan page › cancel');
  await visit(fm.page, '/finance/loans?tab=loans&new=1');
  await fm.page.waitForSelector('[data-testid="new-loan-borrower"]');
  await proof.axe(fm, 'new loan');
  await proof.sweep(fm, 'r2w3-new-loan', { drawer: '.ams-drawer' });
  await fm.page.screenshot({ path: new URL('./out/r2w-new-loan-1440.png', import.meta.url).pathname, fullPage: false });
  await lo.context.close();
  await fm.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) await p.screenshot({ path: new URL(`./out/r2w3-crash-${Math.random().toString(36).slice(2, 6)}.png`, import.meta.url).pathname }).catch(() => null);
} finally {
  await browser.close();
  proof.finish();
}
