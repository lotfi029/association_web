// R2W-FU2 live proof (A-3, «التحصيلات» on the loans page: `GET /api/finance/loans/collections`, 1-based paging),
// through the real /login. KPROOF-R2W-FU2 data through the API in node (own borrower and collections; N3). No delete.
//   1. LoansOfficer sees the tab; the count shown = the response's `X-Total-Count`; page 1 ≠ page 2 (page size 20).
//   2. «تحتاج مراجعة فقط» → only flagged rows (= the API's `needsReview=true` total); the check pill reads «⚠ المبلغ يختلف عن القسط».
//   3. Search by this run's borrower → its rows; a reversed collection reads «معكوس»; the loan link opens the loan page;
//      the document link opens `/finance/transactions?open=`.
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { fundedAccount, loanWorld, nid, payOut, today } from './r2lib.mjs';

const proof = new Proof('r2wfu2');
const browser = await launch();
const TAG = `R2W-FU2-${Date.now().toString(36)}`;

const submitIfDraft = async (role, id) => {
  const t = await must('FinanceManager', 'GET', `/api/finance/transactions/${id}`);
  if (t.status === 'Draft') await must(role, 'POST', `/api/finance/transactions/${id}/submit`, {});
};
async function collect(loanId, account, amount) {
  const r = await must('LoansOfficer', 'POST', `/api/finance/loans/${loanId}/collections`, {
    date: today(),
    amount,
    accountId: account,
    method: null,
    notes: 'KPROOF',
  });
  await submitIfDraft('LoansOfficer', r.transactionId);
  await must('FinanceManager', 'POST', `/api/finance/transactions/${r.transactionId}/approve`, {});
  return r;
}

try {
  // ─── data: one loan of this run, four approved collections (one 1,300 ≠ the installment), one reversed ───────────
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة التحصيل', amount: 30000 });
  const name = `KPROOF-مستفيد تحصيلات ${TAG}`;
  const loanId = (
    await must('LoansOfficer', 'POST', '/api/finance/loans', {
      borrowerId: null,
      newBorrower: {
        fullName: name,
        nationalId: nid(),
        phone: '01000000000',
        centerId: world.center,
        villageId: world.village,
        beneficiaryId: null,
        notes: 'KPROOF',
      },
      productId: world.product,
      projectId: world.project,
      registrationDate: today(),
      executionDateOverride: null,
      guarantor: null,
      notes: 'KPROOF',
    })
  ).id;
  await payOut('LoansOfficer', loanId, account);
  const loan = (await must('FinanceManager', 'GET', `/api/finance/loans/${loanId}`)).loan;
  const inst = loan.installmentAmount;
  const cs = [
    await collect(loanId, account, inst),
    await collect(loanId, account, 1300),
    await collect(loanId, account, inst),
  ];
  const rev = (
    await must(
      'FinanceManager',
      'POST',
      `/api/finance/transactions/${cs[2].transactionId}/reverse`,
      { reason: `KPROOF-${TAG} عكس تحصيل` },
    )
  ).id;
  await submitIfDraft('FinanceManager', rev);
  await must('Admin', 'POST', `/api/finance/transactions/${rev}/approve`, {});
  log(
    `data ${TAG}: loan ${loan.number}, collections ${cs.map((c) => c.number).join(', ')} (last reversed)`,
  );

  // ─── 1. LoansOfficer: the tab, the count, two pages ────────────────────────────────────────────────────────
  const lo = await login(browser, 'LoansOfficer');
  let lastTotal = null;
  lo.page.on('response', (r) => {
    if (r.url().includes('/api/finance/loans/collections'))
      lastTotal = r.headers()['x-total-count'] ?? null;
  });
  await visit(lo.page, '/finance/loans');
  proof.check(
    'LoansOfficer sees «التحصيلات»',
    (await lo.page.locator('.hub [role="tab"][data-tab-id="collections"]').count()) === 1,
    '',
  );
  await visit(lo.page, '/finance/loans?tab=collections');
  await lo.page.waitForSelector('[data-testid="collections-table"]', { timeout: 15000 });
  const all = await must(
    'LoansOfficer',
    'GET',
    '/api/finance/loans/collections?page=1&pageSize=20',
  );
  const shown = (await lo.page.locator('[data-testid="collections-count"]').innerText()).replace(
    /\D/g,
    '',
  );
  proof.check(
    `the count shown = X-Total-Count (${lastTotal}) = totalCount (${all.totalCount})`,
    shown === String(all.totalCount) && lastTotal === String(all.totalCount),
    shown,
  );
  await proof.step(lo, 'collections › page 1');
  proof.check(
    'LoansOfficer (no Transactions.View): the document number is text, not a link to «الحركات المالية»',
    (await lo.page.locator('a[data-testid="collection-doc"]').count()) === 0 && (await lo.page.locator('[data-testid="collection-doc"]').count()) > 0,
    '',
  );
  await lo.page
    .locator('[data-testid="collections-table"] .ams-paged-table__size select')
    .selectOption('20');
  await lo.page.waitForLoadState('networkidle');
  await lo.page.waitForTimeout(500);
  const firstRows = await lo.page.locator('[data-testid="collection-doc"]').allInnerTexts();
  if (all.totalCount > 20) {
    await lo.page.getByRole('button', { name: 'الصفحة التالية' }).click();
    await lo.page.waitForLoadState('networkidle');
    await lo.page.waitForTimeout(500);
    const secondRows = await lo.page.locator('[data-testid="collection-doc"]').allInnerTexts();
    const api2 = await must(
      'LoansOfficer',
      'GET',
      '/api/finance/loans/collections?page=2&pageSize=20',
    );
    proof.check(
      "page 1 ≠ page 2, and page 2 = the API's page=2 (1-based)",
      firstRows.join() !== secondRows.join() &&
        secondRows.map((t) => t.trim()).join() === api2.items.map((i) => i.number).join(),
      `${firstRows[0]} vs ${secondRows[0]}`,
    );
    await proof.step(lo, 'collections › page 2');
  } else {
    proof.check(
      `page 1 = the API's page=1 (only ${all.totalCount} rows, one page)`,
      firstRows.map((t) => t.trim()).join() === all.items.map((i) => i.number).join(),
      '',
    );
  }

  // ─── 2. needsReview only ───────────────────────────────────────────────────────────────────────────────────
  await lo.page.locator('[data-testid="needs-review-filter"]').check();
  await lo.page.waitForLoadState('networkidle');
  await lo.page.waitForTimeout(500);
  const flagged = await must(
    'LoansOfficer',
    'GET',
    '/api/finance/loans/collections?needsReview=true&page=1&pageSize=200',
  );
  const flaggedShown = (
    await lo.page.locator('[data-testid="collections-count"]').innerText()
  ).replace(/\D/g, '');
  const pills = await lo.page.locator('[data-testid="collections-table"] tbody tr').allInnerTexts();
  proof.check(
    `«تحتاج مراجعة فقط»: ${flagged.totalCount} rows, all flagged, every pill «⚠ المبلغ يختلف عن القسط»`,
    flaggedShown === String(flagged.totalCount) &&
      flagged.items.every((i) => i.needsReview && i.check === 'AmountDiffers') &&
      pills.every((t) => t.includes('المبلغ يختلف عن القسط')),
    flaggedShown,
  );
  await proof.step(lo, 'collections › needs review');
  await lo.page.locator('[data-testid="needs-review-filter"]').uncheck();

  // ─── 3. this run's borrower: «معكوس», the links ────────────────────────────────────────────────────────────
  await lo.page
    .locator('[data-testid="collections-filters"] .ams-fgroup:has(label:text-is("بحث")) input')
    .fill(TAG);
  await lo.page.waitForTimeout(900);
  await lo.page.waitForLoadState('networkidle');
  const mine = await must(
    'LoansOfficer',
    'GET',
    `/api/finance/loans/collections?search=${encodeURIComponent(TAG)}&page=1&pageSize=50`,
  );
  const rows = lo.page.locator('[data-testid="collections-table"] tbody tr');
  proof.check(
    `search «${TAG}» → this run's ${mine.totalCount} collections`,
    (await rows.count()) === mine.totalCount && mine.totalCount === 3,
    String(await rows.count()),
  );
  const revRow = rows.filter({ hasText: cs[2].number });
  proof.check(
    `the reversed ${cs[2].number} reads «معكوس»`,
    (await revRow.locator('[data-testid="reversed-pill"]').count()) === 1 &&
      mine.items.find((i) => i.number === cs[2].number)?.reversed === true,
    '',
  );
  const diffRow = rows.filter({ hasText: cs[1].number });
  proof.check(
    `the 1,300 collection ${cs[1].number} reads «⚠ المبلغ يختلف عن القسط»`,
    (await diffRow.innerText()).includes('المبلغ يختلف عن القسط'),
    '',
  );
  await proof.step(lo, 'collections › this run');
  await proof.axe(lo, 'collections');
  await proof.sweep(lo, 'r2wfu2-collections');
  await rows.filter({ hasText: cs[0].number }).locator('[data-testid="collection-loan"]').click();
  await lo.page.waitForURL(`**/finance/loans/${loanId}`, { timeout: 10000 });
  proof.check(
    'the loan link opens the loan page',
    lo.page.url().includes(`/finance/loans/${loanId}`),
    lo.page.url(),
  );
  await proof.step(lo, 'collections › loan page', { expectUrl: `/finance/loans/${loanId}` });
  const fm = await login(browser, 'FinanceManager');
  await visit(fm.page, `/finance/loans?tab=collections`);
  await fm.page
    .locator('[data-testid="collections-filters"] .ams-fgroup:has(label:text-is("بحث")) input')
    .fill(TAG);
  await fm.page.waitForTimeout(900);
  await fm.page.waitForLoadState('networkidle');
  await fm.page
    .locator('[data-testid="collections-table"] tbody tr', { hasText: cs[0].number })
    .locator('[data-testid="collection-doc"]')
    .click();
  await fm.page.waitForURL(`**/finance/transactions?open=${cs[0].transactionId}`, {
    timeout: 10000,
  });
  proof.check(
    'the document link opens it on «الحركات المالية» (`?open=`)',
    fm.page.url().includes(`open=${cs[0].transactionId}`),
    fm.page.url(),
  );
  await proof.step(fm, 'collections › document');
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
