// R2W-FU3 live proof (A-1: the document's own links instead of the category-kind badge), through the real /login.
// KPROOF-R2W-FU3 data through the API in node (own loan and collection); the payroll sheet and the settlement are read
// from earlier KPROOF runs (R2W8 far-future sheets, R2W6 settlements) and never acted on. Nothing is deleted.
//   1. FinanceManager «الاعتمادات» (`fAppr`): this run's pending collection shows «قرض LN_… · borrower» → the loan page.
//   2. «الحركات المالية»: a payroll payment document's drawer shows «رواتب» → the sheet's page.
//   3. A settlement document (`settlesEntryId`) shows «سداد مستحق» → the entry's drawer on «التسويات البسيطة».
//   4. No category-kind badge is left (`data-testid="kind-badge"` count 0).
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { fundedAccount, loanWorld, nid, payOut, today } from './r2lib.mjs';

const proof = new Proof('r2wfu3');
const browser = await launch();
const TAG = `R2W-FU3-${Date.now().toString(36)}`;
const FM = 'FinanceManager';

async function findDoc(predicate) {
  for (let page = 1; page <= 10; page++) {
    const p = await must(FM, 'GET', `/api/finance/transactions?page=${page}&size=200`);
    const hit = p.items.find(predicate);
    if (hit || p.items.length < 200) return hit ?? null;
  }
  return null;
}

try {
  // ─── data: a pending collection of this run ─────────────────────────────────────────────────────────────────
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة الروابط', amount: 20000 });
  const name = `KPROOF-مستفيد روابط ${TAG}`;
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
  const loan = (await must(FM, 'GET', `/api/finance/loans/${loanId}`)).loan;
  const c = await must('LoansOfficer', 'POST', `/api/finance/loans/${loanId}/collections`, {
    date: today(),
    amount: loan.installmentAmount,
    accountId: account,
    method: null,
    notes: 'KPROOF',
  });
  const t = await must(FM, 'GET', `/api/finance/transactions/${c.transactionId}`);
  if (t.status === 'Draft')
    await must('LoansOfficer', 'POST', `/api/finance/transactions/${c.transactionId}/submit`, {});
  proof.check(
    `the API's A-1 fields on ${c.number}: loanId / loanNumber / borrowerName`,
    t.loanId === loanId && t.loanNumber === loan.number && t.borrowerName === name,
    `${t.loanNumber} ${t.borrowerName}`,
  );
  log(`data ${TAG}: loan ${loan.number}, pending collection ${c.number}`);

  // ─── 1. «الاعتمادات»: the loan link ──────────────────────────────────────────────────────────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, '/finance/transactions?tab=approvals');
  const row = fm.page.locator('tbody tr', { hasText: c.number }).first();
  await row.waitFor({ timeout: 15000 });
  const link = row.locator('[data-testid="tx-loan-link"]');
  proof.check(
    `«الاعتمادات»: ${c.number} reads «قرض ${loan.number} · ${name}»`,
    (await link.count()) === 1 &&
      (await link.innerText()).includes(loan.number) &&
      (await link.innerText()).includes(name),
    '',
  );
  proof.check(
    'no category-kind badge is left',
    (await fm.page.locator('[data-testid="kind-badge"]').count()) === 0,
    '',
  );
  await proof.step(fm, 'approvals › loan link');
  await link.click();
  await fm.page.waitForURL(`**/finance/loans/${loanId}`, { timeout: 10000 });
  proof.check(
    '… → the loan page',
    fm.page.url().endsWith(`/finance/loans/${loanId}`),
    fm.page.url(),
  );
  await proof.step(fm, 'loan page (from approvals)', { expectUrl: `/finance/loans/${loanId}` });

  // ─── 2. a payroll payment → its sheet ─────────────────────────────────────────────────────────────────────
  let sheet = null;
  for (let year = 2097; year <= 2105 && !sheet; year++) {
    const list = await must(FM, 'GET', `/api/finance/payroll?year=${year}`);
    for (const s of list) {
      const d = await must(FM, 'GET', `/api/finance/payroll/${s.id}`);
      const pay = d.documents.find((x) => x.kind === 'Payment');
      if (pay) {
        sheet = { id: s.id, number: s.number, doc: pay };
        break;
      }
    }
  }
  if (!sheet) proof.fail('no KPROOF payroll sheet with a payment document (run r2w8 first)');
  else {
    await visit(fm.page, `/finance/transactions?open=${sheet.doc.id}`);
    const pl = fm.page.locator('[data-testid="tx-links"] [data-testid="tx-payroll-link"]');
    await pl.waitFor({ timeout: 15000 });
    proof.check(
      `payroll payment ${sheet.doc.number}: the drawer shows «رواتب»`,
      (await pl.innerText()).includes('رواتب'),
      '',
    );
    await proof.step(fm, 'transaction drawer › payroll link');
    await pl.click();
    await fm.page.waitForURL(`**/finance/payroll/${sheet.id}`, { timeout: 10000 });
    proof.check(
      `… → the sheet ${sheet.number}`,
      fm.page.url().endsWith(`/finance/payroll/${sheet.id}`),
      fm.page.url(),
    );
    await proof.step(fm, 'payroll sheet (from the document)', {
      expectUrl: `/finance/payroll/${sheet.id}`,
    });
  }

  // ─── 3. a settlement → its entry ──────────────────────────────────────────────────────────────────────────
  const settle = await findDoc((d) => !!d.settlesEntryId);
  if (!settle) log('no settlement document on this database — «سداد مستحق» not exercised');
  else {
    await visit(fm.page, `/finance/transactions?open=${settle.id}`);
    const el = fm.page.locator('[data-testid="tx-links"] [data-testid="tx-entry-link"]');
    await el.waitFor({ timeout: 15000 });
    await el.click();
    await fm.page.waitForURL(`**open=${settle.settlesEntryId}**`, { timeout: 10000 });
    proof.check(
      `settlement ${settle.number}: «سداد مستحق» → the entry's drawer (?tab=entries&open=)`,
      fm.page.url().includes('tab=entries') &&
        fm.page.url().includes(`open=${settle.settlesEntryId}`),
      fm.page.url(),
    );
    await proof.step(fm, 'entry drawer (from the settlement)');
  }
  await visit(fm.page, '/finance/transactions');
  await proof.axe(fm, 'transactions');
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
