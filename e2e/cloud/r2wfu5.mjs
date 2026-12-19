// RETIRED (RAP 2026-12): fixed assets and payroll posting were removed: A-4 (purchase candidates), A-5 (payroll available) and A-6 (custody on an asset) all drove those screens
// Kept as history; it exits without running. The removal is proved by rap.mjs.
console.log('r2wfu5.mjs is retired (RAP) - fixed assets and payroll posting were removed.');
process.exit(0);
// R2W-FU5 live proof (A-4 the purchase-candidate picker, A-5 payroll «المتاح», A-6 «نقل عهدة» for the Accountant), through
// the real /login. KPROOF-R2W-FU5 data (own expenses, asset, account, far-future sheet; N3). Nothing is deleted: the
// pending expense created for A-5 is cancelled with a reason at the end.
//   1. Accountant «إضافة أصل» → «من مصروف مسجّل»: this run's two approved expenses are listed; the one below
//      `Finance.Assets.MinValue` is greyed with «أقل من حد الأصل»; picking the other and saving registers the asset and the
//      expense leaves the candidates (API and the picker reopened).
//   2. Accountant «نقل عهدة» on that asset (A-6, the employee lookup with Assets.Manage) → the custodian is set.
//   3. Payroll step 2: «المتاح» per account = the `/accounts` balance − a pending expense created here.
import { api, must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { categoryByCode, fundOf, fundedAccount, money, today } from './r2lib.mjs';

const proof = new Proof('r2wfu5');
const browser = await launch();
const TAG = `R2W-FU5-${Date.now().toString(36)}`;
const FM = 'FinanceManager';
const group = (scope, label) => scope.locator(`.ams-fgroup:has(label:text-is("${label}"))`).first();
const fill = async (scope, label, value) => {
  const g = group(scope, label);
  await g.waitFor({ timeout: 10000 });
  if (await g.locator('select').count())
    await g.locator('select').selectOption({ label: String(value) });
  else await g.locator('input, textarea').first().fill(String(value));
};
const pick = async (scope, label, search, text) => {
  const g = group(scope, label);
  await g.locator('.ams-entity-picker__input').fill(search);
  const option = g.locator('[role="option"]', { hasText: text }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
async function expense(account, amount, label, status = 'approve') {
  const cat = await categoryByCode('ASSET-PURCH');
  const id = (
    await must('Accountant', 'POST', '/api/finance/expenses', {
      date: today(),
      amount,
      accountId: account,
      categoryId: cat.id,
      paymentMethod: 'Cash',
      payeeSupplierId: null,
      payeeFamilyId: null,
      payeeText: `KPROOF-مورد ${TAG}`,
      reference: null,
      notes: `KPROOF ${label} ${TAG}`,
      kitchenId: null,
      seasonId: null,
      productionOrderId: null,
    })
  ).id;
  await must('Accountant', 'POST', `/api/finance/transactions/${id}/submit`, {});
  if (status === 'approve') await must(FM, 'POST', `/api/finance/transactions/${id}/approve`, {});
  return { id, number: (await must(FM, 'GET', `/api/finance/transactions/${id}`)).number };
}

let pendingId = null;
try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────
  const general = await fundOf('General');
  const account = await fundedAccount(TAG, {
    fundKind: 'General',
    label: 'خزينة الأصول',
    amount: 30000,
    categoryCode: 'DONATIONS',
  });
  const minValue = Number(
    (await must('Admin', 'GET', '/api/finance/settings')).find(
      (s) => s.key === 'Finance.Assets.MinValue',
    )?.value ?? 0,
  );
  const big = await expense(account, Math.max(7500, minValue + 500), 'شاشة عرض');
  const small = minValue > 1 ? await expense(account, Math.floor(minValue / 2) || 1, 'ماوس') : null;
  log(
    `data ${TAG}: MinValue ${minValue}, candidates ${big.number}${small ? ` / ${small.number}` : ''}`,
  );

  // ─── 1. the candidate picker ────────────────────────────────────────────────────────────────────────────
  const ac = await login(browser, 'Accountant');
  await visit(ac.page, '/finance/assets?tab=assets&new=1');
  const wiz = ac.page.locator('[data-testid="asset-wizard"]');
  await wiz.waitFor({ timeout: 15000 });
  await wiz.locator('[data-source="Purchase"]').click();
  const bigRow = wiz.locator(
    `[data-testid="asset-candidates"] .candidate[data-number="${big.number}"]`,
  );
  await bigRow.waitFor({ timeout: 10000 });
  const api1 = await must('Accountant', 'GET', '/api/finance/assets/purchase-candidates');
  proof.check(
    `«من مصروف مسجّل» lists ${big.number} (= the API's candidates)`,
    api1.some((c) => c.transactionId === big.id && c.meetsMinValue),
    String(api1.length),
  );
  if (small) {
    const smallRow = wiz.locator(
      `[data-testid="asset-candidates"] .candidate[data-number="${small.number}"]`,
    );
    proof.check(
      `${small.number} (below ${money(minValue)}) is greyed with «أقل من حد الأصل»`,
      (await smallRow.isDisabled()) &&
        (await smallRow.innerText()).includes('أقل من حد الأصل') &&
        api1.find((c) => c.transactionId === small.id)?.meetsMinValue === false,
      '',
    );
  } else log('Finance.Assets.MinValue ≤ 1 — the greyed row is not exercised');
  await proof.step(ac, 'asset wizard › candidates');
  await proof.axe(ac, 'asset candidates');
  await bigRow.click();
  await wiz.locator('[data-testid="asset-next"]').click();
  const assetName = `KPROOF-شاشة ${TAG}`;
  await fill(wiz, 'اسم الأصل', assetName);
  const catOption = (await group(wiz, 'الفئة').locator('option').allInnerTexts()).find((o) =>
    o.includes('سنوات'),
  );
  await fill(wiz, 'الفئة', catOption.trim());
  await wiz.locator('[data-testid="asset-save"]').click();
  await ac.page.waitForTimeout(1500);
  const asset = (
    await must(
      FM,
      'GET',
      `/api/finance/assets?search=${encodeURIComponent(assetName)}&page=0&pageSize=5`,
    )
  ).items[0];
  proof.check(
    `saved: a Purchase asset linked to ${big.number}`,
    asset?.source === 'Purchase' && asset.purchaseNumber === big.number,
    asset?.number ?? 'none',
  );
  const api2 = await must('Accountant', 'GET', '/api/finance/assets/purchase-candidates');
  await visit(ac.page, '/finance/assets?tab=assets&new=1');
  await wiz.waitFor({ timeout: 15000 });
  await wiz.locator('[data-source="Purchase"]').click();
  await ac.page.waitForTimeout(800);
  proof.check(
    `${big.number} left the candidates (API and the picker)`,
    !api2.some((c) => c.transactionId === big.id) &&
      (await wiz.locator(`.candidate[data-number="${big.number}"]`).count()) === 0,
    '',
  );
  await proof.step(ac, 'asset wizard › candidate gone');

  // ─── 2. «نقل عهدة» as the Accountant (A-6) ─────────────────────────────────────────────────────────────
  const emp = (
    await must('Accountant', 'GET', '/api/finance/lookups/employees?search=KPROOF&take=5')
  )[0];
  await visit(ac.page, `/finance/assets?tab=assets&open=${asset.id}`);
  const dr = ac.page.locator('[data-testid="asset-drawer"]');
  await dr.waitFor({ timeout: 15000 });
  proof.check(
    'Accountant: «نقل عهدة» is offered (A-6)',
    (await dr.locator('[data-testid="asset-custody"]').count()) === 1,
    '',
  );
  await dr.locator('[data-testid="asset-custody"]').click();
  const cp = dr.locator('[data-testid="custody-panel"]');
  await pick(cp, 'المسؤول الجديد عن العهدة', emp.employeeNumber, emp.fullNameAr);
  await cp.locator('[data-testid="custody-save"]').click();
  await ac.page.waitForTimeout(1200);
  const after = await must(FM, 'GET', `/api/finance/assets/${asset.id}`);
  proof.check(
    `the custodian is ${emp.fullNameAr} (API and the drawer)`,
    after.asset.custodianEmployeeId === emp.id &&
      (await dr.locator('[data-testid="asset-custodian"]').innerText()).includes(emp.fullNameAr),
    '',
  );
  await proof.step(ac, 'asset drawer › custody (Accountant)');

  // ─── 3. payroll «المتاح» ──────────────────────────────────────────────────────────────────────────────
  let year = 2097;
  while (
    (await must(FM, 'GET', `/api/finance/payroll?year=${year}`)).some(
      (p) => p.month === 6 && p.status !== 'Reversed',
    )
  )
    year++;
  const sheetId = (await must(FM, 'POST', '/api/finance/payroll', { year, month: 6 })).id;
  const sheet = await must(FM, 'GET', `/api/finance/payroll/${sheetId}`);
  await must(FM, 'PUT', `/api/finance/payroll/${sheetId}/lines`, {
    lines: sheet.lines.map((l, i) => ({
      departmentId: l.departmentId,
      gross: i === 0 ? 1000 : 0,
      insurance: 0,
      tax: 0,
      other: 0,
      employerShare: 0,
      fundId: general.id,
    })),
  });
  const pending = await expense(account, 300, 'مصروف معلق', 'pending');
  pendingId = pending.id;
  const groups = await must(FM, 'GET', `/api/finance/payroll/${sheetId}/accounts`);
  const opt = groups.find((g) => g.fundId === general.id)?.accounts.find((a) => a.id === account);
  proof.check(
    `A-5: ${year}-06 — available = balance − 300 pending (${opt?.balance} − 300 = ${opt?.available})`,
    !!opt && Math.abs(opt.balance - 300 - opt.available) < 0.005,
    JSON.stringify(opt),
  );
  const fm = await login(browser, FM);
  await visit(fm.page, `/finance/payroll/${sheetId}`);
  await fm.page.locator('[data-testid="payroll-next"]').click();
  const box = fm.page.locator(`[data-testid="payroll-accounts"] [data-fund="${general.nameAr}"]`);
  await box.waitFor({ timeout: 15000 });
  const text = (await box.locator(`option[value="${account}"]`).innerText()).replace(/\s+/g, ' ');
  proof.check(
    `the option shows «المتاح ${money(opt.available)}»`,
    text.includes(`المتاح ${money(opt.available)}`),
    text,
  );
  proof.check(
    'the N6 hint is gone',
    !(await box.innerText()).includes('لا يشمل المصروفات المعلقة'),
    '',
  );
  await proof.step(fm, 'payroll › step 2 (available)');
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  if (pendingId)
    await api(FM, 'POST', `/api/finance/transactions/${pendingId}/cancel`, {
      reason: `KPROOF-${TAG} إلغاء مصروف الإثبات`,
    });
  await browser.close();
  proof.finish();
}
