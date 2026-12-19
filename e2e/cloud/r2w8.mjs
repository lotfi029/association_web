// RETIRED (NOAPP, review 2026-12-16; RAP 2026-12): this proof drove the payroll sheet and its net-pay approve step. NOAPP
// removed the approve step; RAP (2026-12) removed payroll posting itself — the page, its routes and Finance.Payroll.*.
// Kept as history; it exits without running. The removal is proved by rap.mjs.
console.log('r2w8.mjs is retired (RAP) - payroll posting was removed.');
process.exit(0);
// R2W8 live proof (Finance rev. 2: payroll G8-B, the payroll page, «ما نملكه وما علينا», «صندوق القرض الحسن»), through
// the real /login, as FinanceManager. KPROOF-R2W8 accounts through the API in node (UTF-8). The sheet is in a far-future
// year (2097, or the next one whose January is free) so it never meets a real month. Nothing is deleted (BR-007).
//   1. «الرواتب» ?year= → January «+ إنشاء المسير» → the sheet's page: HR's departments and headcounts (= the API);
//      the prototype's five departments' amounts (the rest 0) → the live net 8,740; funds per the prototype.
//   2. «التالي: الحسابات» saves and lists two paying funds, one account each (A-5: `/payroll/{id}/accounts`, «المتاح»).
//   3. The review sentences → «ترحيل» → two pending net-pay expenses (links) + the owed amounts: insurance 1,050, tax 210.
//   4. A second sheet for the month: no «إنشاء المسير» on the card, and `POST /payroll` → 409 MonthAlreadyPosted.
//   5. One net-pay expense approved (node) → «عكس الترحيل» → «اعكس مصروف الصافي المعتمد أولًا»; that expense reversed
//      (node) → «عكس الترحيل» succeeds → «معكوس».
//   6. Reports: «ما نملكه وما علينا» = `GET /reports/position`; «صندوق القرض الحسن» = `/loans/fund-summary` (its own
//      identity opening + … = closing checked on the API's fields).
import { api, must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { fundOf, fundedAccount, money, newTag } from './r2lib.mjs';

const proof = new Proof('r2w8');
const browser = await launch();
const TAG = newTag('R2W8');
const FM = 'FinanceManager';
/** The prototype's sheet (v3 `S.prl`, five departments): gross, insurance, tax, other, fund kind. */
const PROTO5 = [
  [3600, 400, 150, 0, 'General'],
  [1900, 210, 60, 0, 'General'],
  [2100, 230, 0, 100, 'Kitchen'],
  [1000, 110, 0, 0, 'Kitchen'],
  [1500, 100, 0, 0, 'General'],
];
/** The same amounts summed per fund — for a dev HR with fewer than five active departments (same 8,740 / 1,050 / 210). */
const PROTO2 = [
  [7000, 710, 210, 0, 'General'],
  [3100, 340, 0, 100, 'Kitchen'],
];
const num = (t) => Number(String(t).replace('ج.م.', '').replace(/[^\d.-]/g, ''));

try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────
  const general = await fundOf('General');
  const kitchen = await fundOf('Kitchen');
  await fundedAccount(TAG, { fundKind: 'General', label: 'رواتب عام', amount: 10000, categoryCode: 'DONATIONS' });
  await fundedAccount(TAG, { fundKind: 'Kitchen', label: 'رواتب مطبخ', amount: 5000, categoryCode: 'DONATIONS' });
  let year = 2097;
  while ((await must(FM, 'GET', `/api/finance/payroll?year=${year}`)).some((p) => p.month === 1 && p.status !== 'Reversed')) year++;
  log(`data ${TAG}: payroll ${year}-01`);

  // ─── 1. the months → create → the sheet ────────────────────────────────────────────────────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, `/finance/payroll?year=${year}`);
  const jan = fm.page.locator('[data-testid="payroll-months"] [data-month="1"]');
  await jan.waitFor({ timeout: 10000 });
  proof.check(`«الرواتب» ${year}: 12 month cards`, (await fm.page.locator('[data-testid="payroll-months"] [data-month]').count()) === 12, '');
  await proof.axe(fm, 'payroll months');
  await proof.sweep(fm, 'r2w8-payroll-months');
  await proof.step(fm, `payroll › ${year}`);
  await jan.locator('[data-testid="payroll-create"]').click();
  await fm.page.waitForURL(/\/finance\/payroll\/[0-9a-f-]{36}/, { timeout: 10000 });
  const sheetId = fm.page.url().split('/finance/payroll/')[1].split(/[?#]/)[0];
  const created = await must(FM, 'GET', `/api/finance/payroll/${sheetId}`);
  const table = fm.page.locator('[data-testid="payroll-lines"]');
  await table.waitFor({ timeout: 10000 });
  const shown = await table.locator('tbody tr').evaluateAll((rows) => rows.map((r) => `${r.querySelector('th')?.textContent?.trim()}|${r.querySelector('td')?.textContent?.trim()}`));
  const want = created.lines.map((l) => `${l.departmentName}|${l.headcount}`);
  proof.check(`the departments and headcounts = the API (${want.length})`, JSON.stringify(shown) === JSON.stringify(want), shown.join(', '));
  proof.check('no employee name anywhere on the sheet (department totals only)', !(await fm.page.locator('[data-testid="payroll-drawer"]').innerText()).includes('KPROOF مدير'), '');
  const rows = table.locator('tbody tr');
  const n = await rows.count();
  const PROTO = n >= 5 ? PROTO5 : PROTO2;
  log(`${n} departments → the prototype amounts ${n >= 5 ? 'per department' : 'summed per fund'}`);
  for (let i = 0; i < n; i++) {
    const [g, ins, tax, oth, kind] = PROTO[i] ?? [0, 0, 0, 0, 'General'];
    const row = rows.nth(i);
    await row.locator('input[data-key="gross"]').fill(String(g));
    await row.locator('input[data-key="insurance"]').fill(String(ins));
    await row.locator('input[data-key="tax"]').fill(String(tax));
    await row.locator('input[data-key="other"]').fill(String(oth));
    await row.locator('input[data-key="employerShare"]').fill('0');
    await row.locator('select').selectOption(kind === 'Kitchen' ? kitchen.id : general.id);
  }
  const totalNet = num(await fm.page.locator('[data-testid="total-net"]').innerText());
  proof.check('the prototype amounts → the live net 8,740', totalNet === 8740, String(totalNet));
  await proof.axe(fm, 'payroll sheet');
  await proof.sweep(fm, 'r2w8-payroll-sheet', { table: '[data-testid="payroll-lines"]' });
  await proof.step(fm, 'payroll › sheet (step 1)');

  // ─── 2. one account per fund ───────────────────────────────────────────────────────────────────────────
  await fm.page.locator('[data-testid="payroll-next"]').click();
  const accounts = fm.page.locator('[data-testid="payroll-accounts"]');
  await accounts.waitFor({ timeout: 10000 });
  const saved = await must(FM, 'GET', `/api/finance/payroll/${sheetId}`);
  proof.check('«التالي» saved the lines (the API net 8,740)', saved.net === 8740, String(saved.net));
  const funds = await accounts.locator('[data-fund]').evaluateAll((els) => els.map((e) => e.getAttribute('data-fund')));
  proof.check('two paying funds, one account picker each', funds.length === 2 && funds.includes(general.nameAr) && funds.includes(kitchen.nameAr), funds.join(', '));
  for (const [fund, label] of [[general, 'رواتب عام'], [kitchen, 'رواتب مطبخ']]) {
    const box = accounts.locator(`[data-fund="${fund.nameAr}"]`);
    // R2W-FU5 (A-5): the options are the fund's accounts of `GET /payroll/{id}/accounts`, each with «المتاح».
    const lookup =
      (await must(FM, 'GET', `/api/finance/payroll/${sheetId}/accounts`)).find(
        (g) => g.fundId === fund.id,
      )?.accounts ?? [];
    const options = (await box.locator('option').allInnerTexts()).filter(
      (o) => !o.trim().startsWith('—'),
    );
    proof.check(
      `A-5: ${fund.nameAr} — the options = the fund's accounts of /payroll/{id}/accounts (${lookup.length})`,
      options.length === lookup.length,
      `${options.length}`,
    );
    proof.check(
      `A-5: ${fund.nameAr} — each option shows «المتاح»`,
      options.every((o) => o.includes('المتاح')),
      '',
    );
    // by value: the option's text carries the template's whitespace
    const value = await box.locator('option', { hasText: `KPROOF-${label} ${TAG}` }).first().getAttribute('value');
    await box.locator('select').selectOption(value);
  }
  await proof.sweep(fm, 'r2w8-payroll-accounts');
  await proof.step(fm, 'payroll › accounts (step 2)');

  // ─── 3. review → post ──────────────────────────────────────────────────────────────────────────────────
  await fm.page.locator('[data-testid="payroll-review"]').click();
  const review = fm.page.locator('[data-testid="payroll-review-list"]');
  await review.waitFor({ timeout: 10000 });
  const rText = await review.innerText();
  proof.check('the review: a net-pay sentence per fund (6,080 / 2,660) and the owed lines', rText.includes('6,080') && rText.includes('2,660') && rText.includes('التأمينات الاجتماعية') && rText.includes('مصلحة الضرائب'), '');
  await proof.step(fm, 'payroll › review (step 3)');
  await fm.page.locator('[data-testid="payroll-post"]').click();
  const result = fm.page.locator('[data-testid="payroll-result"]');
  await result.waitFor({ timeout: 15000 });
  const posted = await must(FM, 'GET', `/api/finance/payroll/${sheetId}`);
  const pays = posted.documents.filter((d) => d.kind === 'Payment');
  const owed = posted.documents.filter((d) => d.kind === 'Owed');
  const ins = owed.filter((d) => d.partyText === 'التأمينات الاجتماعية').reduce((a, d) => a + d.amount, 0);
  const tax = owed.filter((d) => d.partyText === 'مصلحة الضرائب').reduce((a, d) => a + d.amount, 0);
  proof.check('«ترحيل» → two pending net-pay expenses, linked', pays.length === 2 && pays.every((d) => d.status === 'PendingApproval') && (await result.locator('[data-testid="result-payment"]').count()) === 2, pays.map((d) => `${d.number} ${d.amount}`).join(', '));
  proof.check('… and the owed amounts: insurance 1,050, tax 210', ins === 1050 && tax === 210, `${ins} / ${tax}`);
  const href = await result.locator('[data-testid="result-payment"]').first().getAttribute('href');
  proof.check('a payment link opens it on «الحركات» (`?open=`)', href?.includes('/finance/transactions') && href.includes('open='), href);
  await proof.step(fm, 'payroll › posted');

  // ─── 4. a second post for the month ────────────────────────────────────────────────────────────────────
  await visit(fm.page, `/finance/payroll?year=${year}`);
  await jan.waitFor({ timeout: 10000 });
  proof.check('January: «مرحّل», no «إنشاء المسير»', (await jan.innerText()).includes('مرحّل') && (await jan.locator('[data-testid="payroll-create"]').count()) === 0, '');
  const again = await api(FM, 'POST', '/api/finance/payroll', { year, month: 1 });
  proof.check('a second sheet for the month → 409 Payroll.MonthAlreadyPosted', again.status === 409 && again.data?.title === 'Payroll.MonthAlreadyPosted', `${again.status} ${again.data?.title}`);
  await proof.step(fm, 'payroll › months (posted)');

  // ─── 5. reverse ────────────────────────────────────────────────────────────────────────────────────────
  const paid = pays.find((d) => d.fundId === general.id) ?? pays[0];
  await must(FM, 'POST', `/api/finance/transactions/${paid.id}/approve`, {});
  await visit(fm.page, `/finance/payroll/${sheetId}`);
  await fm.page.locator('[data-testid="payroll-reverse"]').click();
  await fm.page.locator('.panel textarea').fill(`KPROOF عكس ${TAG}`);
  await fm.page.locator('[data-testid="payroll-reverse-save"]').click();
  const refused = fm.page.locator('[data-testid="payroll-error"]');
  await refused.waitFor({ timeout: 10000 });
  proof.check('an approved net-pay expense → «اعكس مصروف الصافي المعتمد أولًا»', (await refused.innerText()).includes('اعكس مصروف الصافي المعتمد أولًا'), await refused.innerText());
  await proof.step(fm, 'payroll › reverse refused (HasApprovedPayments)');
  const rev = (await must(FM, 'POST', `/api/finance/transactions/${paid.id}/reverse`, { reason: `KPROOF عكس صافي ${TAG}` })).id;
  const revDoc = await must(FM, 'GET', `/api/finance/transactions/${rev}`);
  if (revDoc.status === 'Draft') await must(FM, 'POST', `/api/finance/transactions/${rev}/submit`, {});
  await must('Admin', 'POST', `/api/finance/transactions/${rev}/approve`, {});
  await visit(fm.page, `/finance/payroll/${sheetId}`);
  await fm.page.locator('[data-testid="payroll-reverse"]').click();
  await fm.page.locator('.panel textarea').fill(`KPROOF عكس ${TAG}`);
  await fm.page.locator('[data-testid="payroll-reverse-save"]').click();
  await fm.page.waitForTimeout(1500);
  const reversed = await must(FM, 'GET', `/api/finance/payroll/${sheetId}`);
  proof.check('after reversing that expense, «عكس الترحيل» succeeds → «معكوس»', reversed.status === 'Reversed' && (await fm.page.locator('[data-testid="payroll-drawer"]').innerText()).includes('معكوس'), reversed.status);
  await proof.axe(fm, 'payroll page (reversed)');
  await proof.step(fm, 'payroll › reversed');

  // ─── 6. reports ────────────────────────────────────────────────────────────────────────────────────────
  await visit(fm.page, '/reports?m=finance&r=position');
  await fm.page.locator('[data-report-view="position"] table').first().waitFor({ timeout: 15000 });
  const pos = await must(FM, 'GET', '/api/finance/reports/position');
  const repText = await fm.page.locator('[data-report-view="position"]').innerText();
  proof.check('«ما نملكه وما علينا»: every fund row and the totals = GET /reports/position', pos.funds.every((f) => repText.includes(f.fundNameAr)) && [pos.cash, pos.loans, pos.assets, pos.owedToUs, pos.weOwe, pos.net].every((v) => repText.includes(money(v).replace(' ج.م.', ''))), '');
  await proof.axe(fm, 'report position');
  await proof.sweep(fm, 'r2w8-position', { table: true });
  await proof.step(fm, 'reports › position');
  await visit(fm.page, '/reports?m=finance&r=loan-fund');
  await fm.page.locator('[data-report-view="loan-fund"] table').first().waitFor({ timeout: 15000 });
  // UIA-R: the period is one chip — open it to read its two date fields.
  await fm.page.click('[data-chip="from"] .rchip__main');
  const repInputs = await fm.page.locator('[data-editor="from"] input[data-date]').evaluateAll((els) => els.map((e) => e.value.split('/').reverse().join('-')));
  const fs = await must(FM, 'GET', `/api/finance/loans/fund-summary?from=${repInputs[0]}&to=${repInputs[1]}`);
  const identity = Math.round((fs.openingCash + fs.donations + fs.collections - fs.payouts + fs.otherIncome - fs.otherExpenses + fs.transfersAndAdjustments + fs.reversals) * 100) / 100;
  const lfText = await fm.page.locator('[data-report-view="loan-fund"]').innerText();
  proof.check('«صندوق القرض الحسن» = /loans/fund-summary (opening, closing, outstanding)', [fs.openingCash, fs.closingCash, fs.outstandingWithBorrowers].every((v) => lfText.includes(money(v).replace(' ج.م.', ''))), repInputs.join(' → '));
  proof.check('… and the API\'s own identity holds: opening + in − out = closing', identity === fs.closingCash, `${identity} vs ${fs.closingCash}`);
  proof.check('… no CSV button (the endpoint has none)', (await fm.page.locator('[data-testid="report-csv"]').count()) === 0, '');
  await proof.step(fm, 'reports › loan fund');
  // No fixture role holds Reports.View without Loans.View: the entry's gate is a unit spec (finance-report-registry.spec.ts).
  await fm.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
