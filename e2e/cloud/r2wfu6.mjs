// R2W-FU6 live proof (W-3 «منها قروض قائمة عند البدء» + I-5 the coverage wording), through the real /login. KPROOF-R2W-FU6
// data (an own existing loan through the API, N3). Nothing is deleted.
//   1. Before / after this run's existing loan (12,000 / 10 % / 12, 3,600 collected → 7,200 left): the position report's
//      `openingLoans` rises by 7,200 on the loan fund's row and in the total, `loans` by the same, and the totals still tie
//      (Σ funds = the total, for every column); the page's «منها قروض قائمة عند البدء» column / footer = the API.
//   2. «صندوق القرض الحسن»: «منها قروض قائمة عند البدء» = the fund summary's `openingLoans` (≤ the outstanding).
//   3. I-5: a 1,500 collection on that loan (installment 5 empty, 900) — the collect dialog shows the server's sentence
//      verbatim, and no web text builds «كاملًا» (source grep: 0).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { covered, field, fundedAccount, fundOf, LOAN_MAIN, loanWorld, money, nid, today } from './r2lib.mjs';

const proof = new Proof('r2wfu6');
const browser = await launch();
const TAG = `R2W-FU6-${Date.now().toString(36)}`;
const FM = 'FinanceManager';
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const COLS = ['cash', 'loans', 'owedToUs', 'weOwe', 'net', 'openingLoans']; // RAP (2026-12): no assets
const ties = (r) =>
  COLS.every((k) => Math.abs(r.funds.reduce((a, f) => a + f[k], 0) - r[k]) < 0.01);

function grepWeb(dir, needle, hits = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) grepWeb(p, needle, hits);
    else if (
      /\.(ts|html)$/.test(name) &&
      !name.endsWith('.spec.ts') &&
      readFileSync(p, 'utf8').includes(needle)
    )
      hits.push(p);
  }
  return hits;
}

try {
  const loanFund = await fundOf('Loan');
  const before = await must(FM, 'GET', '/api/finance/reports/position');
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة التقارير', amount: 5000 });
  const id = (
    await must(FM, 'POST', '/api/finance/loans/opening', {
      borrowerId: null,
      newBorrower: {
        fullName: `KPROOF-مستفيد تقرير ${TAG}`,
        nationalId: nid(),
        phone: null,
        centerId: world.center,
        villageId: world.village,
        familyId: null,
        notes: 'KPROOF',
      },
      productId: world.product,
      projectId: world.project,
      registrationDate: daysAgo(120),
      executionDateOverride: null,
      guarantor: null,
      notes: 'KPROOF',
      collectedToDate: 3600,
      asOfDate: today(),
    })
  ).id;
  const after = await must(FM, 'GET', '/api/finance/reports/position');
  const rowB = before.funds.find((f) => f.fundId === loanFund.id);
  const rowA = after.funds.find((f) => f.fundId === loanFund.id);
  log(`data ${TAG}: existing loan ${id}`);
  proof.check(
    `position: the loan fund's openingLoans +7,200 (${rowB.openingLoans} → ${rowA.openingLoans}), the total too`,
    Math.abs(rowA.openingLoans - rowB.openingLoans - 7200) < 0.01 &&
      Math.abs(after.openingLoans - before.openingLoans - 7200) < 0.01,
    '',
  );
  proof.check(
    '… loans rose by the same 7,200 (openingLoans is inside loans)',
    Math.abs(after.loans - before.loans - 7200) < 0.01,
    `${before.loans} → ${after.loans}`,
  );
  proof.check(
    'the totals tie: Σ funds = the total for every column, before and after',
    ties(before) && ties(after),
    '',
  );

  const fm = await login(browser, FM);
  await visit(fm.page, '/reports?m=finance&r=position');
  await fm.page.locator('[data-report-view="position"] table').first().waitFor({ timeout: 15000 });
  const table = fm.page.locator('table').filter({ hasText: 'منها قروض قائمة عند البدء' }).first();
  await table.waitFor({ timeout: 15000 });
  const heads = await table.locator('thead th').allInnerTexts();
  const col = heads.findIndex((h) => h.includes('منها قروض قائمة عند البدء'));
  const loanRow = table.locator('tbody tr', { hasText: loanFund.nameAr }).first();
  const cell = (await loanRow.locator('th, td').nth(col).innerText()).trim();
  const foot = (
    await table.locator('tfoot tr').first().locator('th, td').nth(col).innerText()
  ).trim();
  proof.check(
    `the page: the loan fund's «منها قروض قائمة عند البدء» = ${money(rowA.openingLoans)}, the footer = ${money(after.openingLoans)}`,
    col > 0 &&
      cell.includes(money(rowA.openingLoans).replace(' ج.م.', '')) &&
      foot.includes(money(after.openingLoans).replace(' ج.م.', '')),
    `${cell} / ${foot}`,
  );
  await proof.step(fm, 'reports › position (opening loans)');

  await visit(fm.page, '/reports?m=finance&r=loan-fund');
  await fm.page.locator('[data-report-view="loan-fund"] table').first().waitFor({ timeout: 15000 });
  // The period is two date fields in the filter row, من then إلى.
  const dates = await fm.page
    .locator('[data-filter="from"] input[data-date], [data-filter="to"] input[data-date]')
    .evaluateAll((els) => els.map((e) => e.value.split('/').reverse().join('-')));
  const summary = await must(
    FM,
    'GET',
    `/api/finance/loans/fund-summary?from=${dates[0]}&to=${dates[1]}`,
  );
  const row = fm.page.locator('tr', { hasText: 'منها قروض قائمة عند البدء' }).first();
  await row.waitFor({ timeout: 15000 });
  proof.check(
    `«صندوق القرض الحسن»: «منها قروض قائمة عند البدء» = ${money(summary.openingLoans)} (≤ the outstanding ${money(summary.outstandingWithBorrowers)})`,
    (await row.innerText()).includes(money(summary.openingLoans).replace(' ج.م.', '')) &&
      summary.openingLoans <= summary.outstandingWithBorrowers + 0.01,
    '',
  );
  await proof.step(fm, 'reports › loan fund (opening loans)');

  // ─── I-5: the coverage sentence is the server's ───────────────────────────────────────────────────────────
  const preview = await must(
    FM,
    'GET',
    `/api/finance/loans/${id}/collections/preview?amount=1500&date=${today()}`,
  );
  await visit(fm.page, `/finance/loans/${id}`);
  await fm.page.click(LOAN_MAIN);
  await fm.page.waitForSelector('[data-testid="collect-dialog"] [data-testid="collect-preview"]', {
    timeout: 15000,
  });
  await field(fm.page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', account);
  await field(fm.page, '[data-testid="collect-dialog"]', 'قيمة القسط المدفوع', 1500);
  await fm.page.waitForTimeout(900);
  await fm.page.waitForLoadState('networkidle');
  const covers = await covered(fm.page);
  proof.check(
    `I-5: the window shows what the server says it covers, «${preview.sentence}» (paidBefore ${preview.coverage.map((c) => c.paidBefore).join('/')})`,
    JSON.stringify(covers.map((c) => [c.seqNo, c.applied, c.rest])) === JSON.stringify(preview.coverage.map((c) => [c.seqNo, c.applied, c.completes && c.paidBefore > 0])) &&
      preview.coverage.every((c) => typeof c.paidBefore === 'number'),
    JSON.stringify(covers),
  );
  await proof.step(fm, 'collect › what it covers (I-5)');
  const hits = grepWeb(new URL('../../src/app', import.meta.url).pathname, 'كاملًا').filter((p) =>
    p.includes('/loans/'),
  );
  proof.check(
    'no loans web code builds «كاملًا» (source grep: 0)',
    hits.length === 0,
    hits.join(', '),
  );
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
