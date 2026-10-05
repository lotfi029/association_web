// R2W4 live proof (Finance rev. 2: the collect dialog G4-B), through the real /login as the LoansOfficer, on its own
// KPROOF-R2W4 loan (12,000 / 10 % / 12 → 900 installments, paid out through the API). A-3 is absent, so there is no
// collections tab (r2-baseline); the dashboard worklist opener lands with the dashboard (R2W5).
//   1. From a loans-list row: 900 → «✔ سليم» → saved, pending (toast «سُجّل INC_… — ينتظر الاعتماد»).
//   2. 1,200 → the warn chip + the server's coverage sentence (= the API preview) → saved with needsReview.
//   3. 99,999 → «حفظ» disabled, the remaining in the message. A future date → disabled.
//   4. The page action «تحصيل قسط» with the borrower picker, searched by phone; the loan page's «تحصيل».
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { field, fundedAccount, loanWorld, newTag, payOut, registerLoan, today } from './r2lib.mjs';

const proof = new Proof('r2w4');
const browser = await launch();
const TAG = newTag('R2W4');
const DLG = '[data-testid="collect-dialog"]';
const phone = `010${String(Date.now()).slice(-8)}`;

async function setAmount(page, amount) {
  await field(page, DLG, 'قيمة القسط المدفوع', amount);
  await page.waitForTimeout(700);
  await page.waitForLoadState('networkidle');
}

try {
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة التحصيل', amount: 30000 });
  const { loan, number } = await registerLoan('LoansOfficer', world, { name: `KPROOF-مستفيد ${TAG}`, phone });
  await payOut('LoansOfficer', loan, account);
  log(`data ${TAG}: loan ${number} Active`);

  const lo = await login(browser, 'LoansOfficer');
  // ─── 1. from a list row: 900 → ✔ سليم → saved ────────────────────────────────────────────────────────────
  await visit(lo.page, '/finance/loans?tab=loans');
  await field(lo.page, '.filters', 'بحث', number);
  await lo.page.waitForTimeout(900);
  await lo.page.waitForLoadState('networkidle');
  await lo.page.click('[data-testid="row-collect"]');
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  await field(lo.page, DLG, 'أين وُضع المبلغ؟', account);
  await setAmount(lo.page, 900);
  const ok900 = (await lo.page.locator('[data-testid="collect-check"]').innerText()).trim();
  proof.check('900 → «✔ سليم»', ok900.includes('سليم'), ok900);
  await proof.step(lo, 'collect 900 (preview)');
  await lo.page.click('[data-testid="collect-save"]');
  await lo.page.waitForSelector(DLG, { state: 'detached' });
  const toast = await lo.page.locator('.ams-toast, [role="status"]').allInnerTexts();
  const d1 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`);
  const p1 = d1.payments.at(-1);
  proof.check('saved: a pending collection of 900 (Ok), the toast names it', p1 && p1.amount === 900 && p1.documentStatus === 'PendingApproval' && p1.check === 'Ok' && toast.join(' ').includes(p1.number), `${p1?.number} ${p1?.documentStatus} · ${toast.join(' | ')}`);
  await proof.step(lo, 'collect 900 saved');

  // ─── 2. 1,200: the warn chip + the server's sentence → needsReview ────────────────────────────────────────
  await visit(lo.page, `/finance/loans/${loan}`);
  await lo.page.click('[data-testid="loan-collect"]');
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  await field(lo.page, DLG, 'أين وُضع المبلغ؟', account);
  await setAmount(lo.page, 1200);
  const warn = (await lo.page.locator('[data-testid="collect-check"]').innerText()).trim();
  const sentence = (await lo.page.locator('[data-testid="collect-sentence"]').innerText()).trim();
  const api1200 = await must('LoansOfficer', 'GET', `/api/finance/loans/${loan}/collections/preview?amount=1200&date=${today()}`);
  proof.check('1,200 → «⚠ المبلغ يختلف عن القسط»', warn.includes('المبلغ يختلف عن القسط') && api1200.check === 'AmountDiffers', warn);
  proof.check('the coverage sentence = the API preview\'s («… كاملًا و 300 من القسط …»)', sentence === api1200.sentence.trim() && /كاملًا و 300(\.00)? من القسط/.test(sentence), sentence);
  await proof.step(lo, 'collect 1,200 (warn)');
  await lo.page.click('[data-testid="collect-save"]');
  await lo.page.waitForSelector(DLG, { state: 'detached' });
  const p2 = (await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`)).payments.at(-1);
  proof.check('saved with needsReview, check AmountDiffers', p2 && p2.amount === 1200 && p2.needsReview && p2.check === 'AmountDiffers', JSON.stringify(p2 && { n: p2.number, r: p2.needsReview, c: p2.check }));
  await proof.step(lo, 'collect 1,200 saved (needs review)');

  // ─── 3. blocking: 99,999 and a future date ───────────────────────────────────────────────────────────
  await lo.page.click('[data-testid="loan-collect"]');
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  await field(lo.page, DLG, 'أين وُضع المبلغ؟', account);
  await setAmount(lo.page, 99999);
  const block = (await lo.page.locator('[data-testid="collect-blocking"]').innerText()).trim();
  const api9 = await must('LoansOfficer', 'GET', `/api/finance/loans/${loan}/collections/preview?amount=99999&date=${today()}`);
  const left = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(api9.remaining - api9.pendingCollections);
  proof.check('99,999 → «حفظ» disabled, the remaining in the message', (await lo.page.locator('[data-testid="collect-save"] button').isDisabled()) && api9.check === 'Loan.Overpaid' && block.includes(left), `${block} (API ${api9.check}, ${left})`);
  await proof.step(lo, 'collect 99,999 (blocked)');
  await setAmount(lo.page, 900);
  const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  await field(lo.page, DLG, 'تاريخ التحصيل', future);
  await lo.page.waitForTimeout(700);
  await lo.page.waitForLoadState('networkidle');
  proof.check('a future date → «حفظ» disabled', await lo.page.locator('[data-testid="collect-save"] button').isDisabled(), (await lo.page.locator(`${DLG} [data-testid="collect-blocking"]`).allInnerTexts()).join(''));
  await proof.step(lo, 'collect future date (blocked)');
  await proof.axe(lo, 'collect dialog');
  await lo.page.screenshot({ path: new URL('./out/r2w-collect-dialog-1440.png', import.meta.url).pathname });
  await proof.sweep(lo, 'r2w4-collect-dialog');
  await lo.page.getByRole('button', { name: 'إلغاء', exact: true }).last().click();

  // ─── 4. the page action with the borrower picker (by phone) ─────────────────────────────────────────
  await visit(lo.page, '/finance/loans?tab=loans&new=1&kind=collect');
  await lo.page.waitForSelector('[data-testid="collect-picker"]');
  await field(lo.page, '[data-testid="collect-picker"]', 'الرقم القومي أو الاسم أو التليفون', phone);
  await lo.page.waitForTimeout(900);
  const hit = lo.page.locator('[data-testid="collect-picker"] .picker__item').first();
  await hit.waitFor({ timeout: 10000 });
  const hitText = await hit.innerText();
  proof.check('the borrower picker finds the borrower by phone, with the village beside the name', hitText.includes(`KPROOF-مستفيد ${TAG}`) && hitText.includes(world.villageName), hitText);
  await hit.click();
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  proof.check('picking the borrower loads its active loan into the form', (await lo.page.locator(`${DLG} h2`).innerText()).includes(`KPROOF-مستفيد ${TAG}`), '');
  await proof.step(lo, 'page action «تحصيل قسط» › picker by phone');
  await lo.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
