// R2W4 live proof (Finance rev. 2: the collect dialog G4-B), through the real /login as the LoansOfficer, on its own
// KPROOF-R2W4 loan (12,000 / 10 % / 12 → 900 installments, paid out through the API).
//   1. From a loans-list row, found by the loan's number in the list's own search: 900 → «✔ سليم» → «تحصيل» posts it
//      at once (NOAPP): Approved, the remaining falls by 900 (toast «حُصّل المبلغ ورُحّل المستند INC_…»).
//   2. 1,200 → the warn chip + what it covers, one line for each installment (= the API preview) → posted at once, with needsReview.
//   3. 99,999 → «حفظ» disabled, the remaining in the message. A future date → disabled.
//   4. The list's button «تحصيل قسط» opens the borrower picker, and so does its address (`?new=1&kind=collect`), where the
//      borrower is searched by phone. (The loan page's «تحصيل قسط» is in 2 and 3.)
import { must } from './api.mjs';
import { launch, log, login, plainText, Proof, readUntil, visit } from './login.mjs';
import { approvalWords, COLLECT_SAVE, covered, field, fundedAccount, LOAN_MAIN, loanWorld, money, newTag, payOut, registerLoan, toasts, today } from './r2lib.mjs';

const proof = new Proof('r2w4');
const browser = await launch();
const TAG = newTag('R2W4');
const DLG = '[data-testid="collect-dialog"]';
/** What the form is in, with all its text: the side window (with its title), or the page's own part on the loan page. */
const WINDOW = `${DLG} .ams-drawer`;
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
  const d0 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`);
  proof.check('the payout makes the loan Active at once', d0.loan.status === 'Active', d0.loan.status);
  log(`data ${TAG}: loan ${number} ${d0.loan.status}`);

  const lo = await login(browser, 'LoansOfficer');
  // ─── 1. from a list row: 900 → ✔ سليم → saved ────────────────────────────────────────────────────────────
  await visit(lo.page, '/finance/loans?tab=loans');
  await lo.page.getByRole('searchbox', { name: 'بحث', exact: true }).fill(number);
  const rowIds = () => lo.page.locator('[data-testid="loans-table"] [data-row-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));
  const found = await readUntil(rowIds, (ids) => ids.length === 1 && ids[0] === loan, 15000);
  proof.check('the search by its number leaves one row, this loan', found.length === 1 && found[0] === loan, `${found.length} rows`);
  await lo.page.click(`[data-testid="loans-table"] [data-row-id="${loan}"] [data-testid="row-collect"] button`);
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  await field(lo.page, DLG, 'أين وُضع المبلغ؟', account);
  await setAmount(lo.page, 900);
  const ok900 = (await lo.page.locator('[data-testid="collect-check"]').innerText()).trim();
  proof.check('900 → «✔ سليم»', ok900.includes('سليم'), ok900);
  const saveText = (await lo.page.locator(`${COLLECT_SAVE} button`).innerText()).trim();
  proof.check('the button says the amount', saveText === `تحصيل ${money(900)}`, saveText);
  const left900 = await approvalWords(lo.page, WINDOW);
  proof.check('the window (900): no «ينتظر الاعتماد» and no «كمسودة»', left900.length === 0, left900.join(' | '));
  await proof.step(lo, 'collect 900 (preview)');
  await lo.page.click(COLLECT_SAVE);
  await lo.page.waitForSelector(DLG, { state: 'detached' });
  const toast1 = await toasts(lo.page);
  const d1 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`);
  const p1 = d1.payments.at(-1);
  proof.check('posted at once: a collection of 900 (Ok, Approved)', p1 && p1.amount === 900 && p1.documentStatus === 'Approved' && p1.check === 'Ok', `${p1?.number} ${p1?.documentStatus} ${p1?.check}`);
  proof.check('the remaining falls by 900 at once', d1.loan.figures.remaining === d0.loan.figures.remaining - 900, `${d0.loan.figures.remaining} → ${d1.loan.figures.remaining}`);
  proof.check('the toast says the money is in and names the posted document', plainText(toast1).includes(`حُصّل المبلغ ورُحّل المستند ${p1?.number}`) && !toast1.includes('تحتاج مراجعة'), toast1);
  await proof.step(lo, 'collect 900 saved');

  // ─── 2. 1,200: the warn chip + the server's sentence → needsReview ────────────────────────────────────────
  await visit(lo.page, `/finance/loans/${loan}`);
  await lo.page.click(LOAN_MAIN);
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  await field(lo.page, DLG, 'أين وُضع المبلغ؟', account);
  await setAmount(lo.page, 1200);
  const warn = (await lo.page.locator('[data-testid="collect-check"]').innerText()).trim();
  const covers = await covered(lo.page);
  const api1200 = await must('LoansOfficer', 'GET', `/api/finance/loans/${loan}/collections/preview?amount=1200&date=${today()}`);
  proof.check('1,200 → «⚠ المبلغ يختلف عن القسط»', warn.includes('المبلغ يختلف عن القسط') && api1200.check === 'AmountDiffers', warn);
  proof.check(
    'one line for each installment = the API preview\'s: the next one whole, and 300 of the 900 after it',
    JSON.stringify(covers.map((c) => [c.seqNo, c.applied])) === JSON.stringify(api1200.coverage.map((c) => [c.seqNo, c.applied])) && covers.length === 2 && covers[1].text === `${money(300)} من ${money(900)}`,
    JSON.stringify(covers),
  );
  const left1200 = await approvalWords(lo.page, WINDOW);
  proof.check('the window (1,200): no «ينتظر الاعتماد» and no «كمسودة»', left1200.length === 0, left1200.join(' | '));
  await proof.step(lo, 'collect 1,200 (warn)');
  await lo.page.click(COLLECT_SAVE);
  await lo.page.waitForSelector(DLG, { state: 'detached' });
  const toast2 = await toasts(lo.page);
  const d2 = await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`);
  const p2 = d2.payments.at(-1);
  proof.check('saved with needsReview, check AmountDiffers', p2 && p2.amount === 1200 && p2.needsReview && p2.check === 'AmountDiffers', JSON.stringify(p2 && { n: p2.number, r: p2.needsReview, c: p2.check }));
  proof.check('posted at once too: Approved, and the remaining falls by 1,200', p2?.documentStatus === 'Approved' && d2.loan.figures.remaining === d1.loan.figures.remaining - 1200, `${p2?.documentStatus}, ${d1.loan.figures.remaining} → ${d2.loan.figures.remaining}`);
  proof.check('its toast adds «سيظهر في «تحتاج مراجعة»»', plainText(toast2).includes(`حُصّل المبلغ ورُحّل المستند ${p2?.number} · سيظهر في «تحتاج مراجعة»`), toast2);
  await proof.step(lo, 'collect 1,200 saved (needs review)');

  // ─── 3. blocking: 99,999 and a future date ───────────────────────────────────────────────────────────
  await lo.page.click(LOAN_MAIN);
  await lo.page.waitForSelector(`${DLG} [data-testid="collect-preview"]`);
  await field(lo.page, DLG, 'أين وُضع المبلغ؟', account);
  await setAmount(lo.page, 99999);
  const block = (await lo.page.locator('[data-testid="collect-blocking"]').innerText()).trim();
  const api9 = await must('LoansOfficer', 'GET', `/api/finance/loans/${loan}/collections/preview?amount=99999&date=${today()}`);
  const left = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(api9.remaining - api9.pendingCollections);
  proof.check('99,999 → «حفظ» disabled, the remaining in the message', (await lo.page.locator(`${COLLECT_SAVE} button`).isDisabled()) && api9.check === 'Loan.Overpaid' && block.includes(left), `${block} (API ${api9.check}, ${left})`);
  await proof.step(lo, 'collect 99,999 (blocked)');
  await setAmount(lo.page, 900);
  const future = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  await field(lo.page, DLG, 'تاريخ التحصيل', future);
  await lo.page.waitForTimeout(700);
  await lo.page.waitForLoadState('networkidle');
  proof.check('a future date → «حفظ» disabled', await lo.page.locator(`${COLLECT_SAVE} button`).isDisabled(), (await lo.page.locator(`${DLG} [data-testid="collect-blocking"]`).allInnerTexts()).join(''));
  await proof.step(lo, 'collect future date (blocked)');
  await proof.axe(lo, 'collect dialog');
  await lo.page.screenshot({ path: new URL('./out/r2w-collect-dialog-1440.png', import.meta.url).pathname });
  await proof.sweep(lo, 'r2w4-collect-dialog');
  await lo.page.getByRole('button', { name: 'إلغاء', exact: true }).last().click();

  // ─── 4. the list's «تحصيل قسط» with the borrower picker (by phone) ──────────────────────────────────
  await visit(lo.page, '/finance/loans?tab=loans');
  await lo.page.click('[data-testid="loans-collect"] button');
  await lo.page.waitForSelector('[data-testid="collect-picker"]');
  await proof.step(lo, 'loans › «تحصيل قسط» › picker');
  await lo.page.keyboard.press('Escape');
  await lo.page.waitForSelector(DLG, { state: 'detached' });
  // Its address still opens it.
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
  proof.check('picking the borrower loads its active loan into the form', (await lo.page.locator(`${WINDOW} h2`).innerText()).includes(`KPROOF-مستفيد ${TAG}`), '');
  await proof.step(lo, '«تحصيل قسط» › picker by phone');
  await lo.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
