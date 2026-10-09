// LOAN-DELIVERY-WEB live proof - the web half of the API's scripts/kproof/proofs/ld1.mjs (review
// docs/LOAN-DELIVERY-REVIEW.md rev. 2.1 §4, contract docs/LOAN-READINESS-CONTRACT.md), through the real /login:
//   1. Admin and FinanceManager: no access message; «ابدأ هنا» = readiness (fresh: ① ✅ ②–⑤ ⚠️).
//   2. Setup (12,000 / 10 % / 12, a center + village, a project) and 50,000 «تبرعات للقرض الحسن» into «خزينة القرض الحسن»,
//      approved by the FinanceManager in the UI → the panel and the list banner hide (fresh).
//   3. LoansOfficer without FundAccess → the access message only; FundAccess granted, signed in again → the workspace.
//   4. The officer registers 12,000 in the wizard and requests the payout; the FinanceManager approves → Active, 12 × 900,
//      last 900, net 10,800 on the loan page (= psql).
//   5. The officer collects 900; approved → collected 900, remaining 9,900; dashboard, loan page, «التحصيلات» and the fund
//      summary agree with psql; readiness available +900 (fresh: 38,900).
//   6. A custom role without Finance.Loans.View → no «القرض الحسن» in the menu.
//   7. Fresh only (scratch DB, never dev): the seeded account emptied by an approved transfer and deactivated → every account picker shows the ① sentence (never
//      the access message); RTL at 390 px; axe serious = 0 on the dashboard, the list and the wizard. Reactivated after.
//
// FRESH vs DEV, as the API's ld1: AMS_LD1_DB names the database; `*_fresh` with the seeded account as the loan fund's only
// account and no funding type → absolute values; otherwise deltas. Data is KPROOF-LD-tagged, nothing deleted (BR-007).
// Env: AMS_WEB_URL, AMS_API_URL, AMS_TEST_PASSWORD, AMS_SEED_ADMIN_PASSWORD, PGPASSWORD (psql on localhost:5544).
import { execFileSync } from 'node:child_process';
import { client, must } from './api.mjs';
import { axeCheck, collectNav, launch, log, login, Proof, responsiveSweep, ROLES, visit, WEB_URL } from './login.mjs';
import { approveInUi, categoryByCode, field, fundOf, money, newTag, nid, today } from './r2lib.mjs';

process.env.WEB_URL ??= WEB_URL; // approveInUi reads WEB_URL
const DB = process.env.AMS_LD1_DB ?? 'ams_modular';
const TAG = newTag('LD');
const SEEDED = 'خزينة القرض الحسن';
const proof = new Proof('ld1');
const browser = await launch();
const sql1 = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', DB, '-AtX', '-c', q], { encoding: 'utf8', env: process.env }).trim();
const count = (page, id) => page.locator(`[data-testid="${id}"]`).count();
const readiness = (role = 'Admin') => must(role, 'GET', '/api/finance/loans/readiness');
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
};
const startLines = (page) =>
  page.$$eval('[data-testid^="start-"]:not([data-testid^="start-link"])', (els) =>
    Object.fromEntries(els.map((e) => [e.getAttribute('data-testid').slice(6), { ok: e.getAttribute('data-ok') === 'true', link: !!e.querySelector('a'), text: e.innerText.replace(/\s+/g, ' ').trim() }])),
  );
/** The «ابدأ هنا» rule from readiness (C-3), computed independently of the app's loanSetupHints(). */
const expectedLines = (r, minAmount) => ({
  account: r.activeAccounts > 0,
  balance: r.availableBalance > 0 && (minAmount === null || r.largestAccountAvailable >= minAmount),
  product: r.activeProducts > 0,
  place: r.centersWithActiveVillage > 0,
  project: r.activeProjects > 0,
});
const minProduct = async () => {
  const list = await must('Admin', 'GET', '/api/finance/loans/lookups/products');
  return list.length ? Math.min(...list.map((p) => p.amount)) : null;
};

const loanFund = await fundOf('Loan');
const seededId = sql1(`select "Id" from fin."FinancialAccounts" where "FundId"='${loanFund.id}' and "NameAr"='${SEEDED}' order by "CreatedAtUtc" limit 1`);
const FRESH = /_fresh$/.test(DB) && sql1(`select count(*) from fin."FinancialAccounts" where "FundId"='${loanFund.id}'`) === '1' && sql1('select count(*) from fin."LoanProducts"') === '0';
const officerId = sql1(`select "Id" from hr."AspNetUsers" where "Email"='${ROLES.LoansOfficer}'`);
const officerHadAccess = (await must('Admin', 'GET', `/api/finance/funds/${loanFund.id}/access`)).some((a) => a.employeeId === officerId);
log(`ld1: database ${DB} → ${FRESH ? 'FRESH (absolute values)' : 'not pristine (deltas)'}; seeded account ${seededId ? 'present' : 'MISSING'}; tag ${TAG}`);

async function setFundAccess(grant) {
  const access = await must('Admin', 'GET', `/api/finance/funds/${loanFund.id}/access`);
  const ids = access.map((a) => a.employeeId).filter((id) => id !== officerId);
  await must('Admin', 'PUT', `/api/finance/funds/${loanFund.id}/access`, { employeeIds: grant ? [...ids, officerId] : ids }, [204]);
}

/** A structurally valid national ID (rvlib's pattern) no employee holds. */
function freeNationalId() {
  for (let i = 0; i < 50; i++) {
    const v = `290010101${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}1`;
    if (!sql1(`select 1 from hr."AspNetUsers" where "NationalId" = '${v}'`)) return v;
  }
  throw new Error('no free national id');
}

/** Step 6: a fresh employee holding only a custom role (Settings.View), signed in with AMS_TEST_PASSWORD. */
async function customRoleUser() {
  const name = `KPROOF-LDW-${TAG}`;
  const roleId = (await must('Admin', 'POST', '/api/roles', { name, nameAr: `KPROOF-دور ${TAG}`, description: 'دور اختبار بلا صلاحية عرض القرض الحسن' })).id;
  await must('Admin', 'PUT', `/api/roles/${roleId}/permissions`, { permissions: ['Settings.View'] }, [204]);
  const jobTitle = (await must('Admin', 'GET', '/api/job-titles')).find((j) => j.isActive);
  const contractType = (await must('Admin', 'GET', '/api/contract-types')).find((c) => c.isActive);
  const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
  const email = `kproof.ldw.${TAG}@local`.toLowerCase();
  const id = (await must('Admin', 'POST', '/api/employees', {
    firstNameAr: 'KPROOF-LD', lastNameAr: `دور مخصص ${TAG}`, firstNameEn: 'KPROOF-LD', lastNameEn: `custom ${TAG}`,
    nationalId: freeNationalId(), jobTitleId: jobTitle.id, departmentId: department.id, contractTypeId: contractType.id,
    hireDate: '2026-01-01', notes: 'KPROOF-LD اختبار', email, phoneNumber: null, dateOfBirth: null, address: null,
  })).id;
  const temp = `Tmp-${Math.random().toString(36).slice(2)}#7Qa`;
  await must('Admin', 'POST', `/api/employees/${id}/access/grant`, { initialPassword: temp });
  await must('Admin', 'POST', `/api/employees/${id}/roles/${roleId}`, undefined, [200, 201, 204]);
  const first = await client.login(email, temp);
  if (first.status !== 200) throw new Error(`custom user: temporary login -> ${first.status}`);
  if (first.data.mustChangePassword)
    await client.request('POST', '/api/auth/change-password', { token: first.data.accessToken, body: { currentPassword: temp, newPassword: process.env.AMS_TEST_PASSWORD } });
  ROLES[`LD-custom-${TAG}`] = email;
  return `LD-custom-${TAG}`;
}

let ctx = {};
let lo;
try {
  // ─── 1. Admin and FinanceManager: no access message; the panel = readiness ─────────────────────────────────────
  const r0 = await readiness();
  const min0 = await minProduct();
  log(`readiness (Admin) ${JSON.stringify(r0)}; smallest product ${min0}`);
  proof.check('readiness: the loan fund, Admin in scope', r0.loanFundId === loanFund.id && r0.inScope, JSON.stringify(r0));
  if (FRESH) proof.check('fresh readiness: 1 account, 0 / 0, every setup count 0', JSON.stringify([r0.activeAccounts, r0.availableBalance, r0.largestAccountAvailable, r0.activeProducts, r0.centersWithActiveVillage, r0.activeProjects]) === '[1,0,0,0,0,0]', JSON.stringify(r0));
  const exp0 = expectedLines(r0, min0);
  const complete0 = Object.values(exp0).every(Boolean);
  for (const role of ['Admin', 'FinanceManager']) {
    const s = await login(browser, role);
    for (const tab of ['dashboard', 'loans']) {
      await visit(s.page, `/finance/loans?tab=${tab}`);
      await settle(s.page);
      proof.check(`${role} ${tab}: no access message, no «غير مفعّل», no error`, (await count(s.page, 'no-loan-access')) + (await count(s.page, 'loan-fund-inactive')) + (await count(s.page, 'loan-readiness-error')) === 0, '');
      if (tab === 'dashboard') {
        const lines = await startLines(s.page);
        const shown = (await count(s.page, 'loan-start-panel')) === 1;
        proof.check(`${role}: «ابدأ هنا» ${complete0 ? 'hidden (complete)' : 'shown'}`, shown === !complete0, `shown=${shown}`);
        if (shown) proof.check(`${role}: each line ✅/⚠️ = readiness`, Object.entries(exp0).every(([k, v]) => lines[k]?.ok === v), JSON.stringify(Object.fromEntries(Object.entries(lines).map(([k, l]) => [k, l.ok]))));
        if (FRESH) proof.check(`${role} fresh: ① ✅ ②–⑤ ⚠️`, lines.account?.ok && ['balance', 'product', 'place', 'project'].every((k) => lines[k] && !lines[k].ok), '');
        await s.page.screenshot({ path: new URL(`./out/ld1-1-${role}-dashboard.png`, import.meta.url).pathname, fullPage: true });
      } else {
        proof.check(`${role}: list banner ${complete0 ? 'hidden' : 'shown'}`, ((await count(s.page, 'loan-setup-banner')) === 1) === !complete0, '');
      }
      await proof.step(s, `«القرض الحسن» › ${tab}`);
    }
    await s.context.close();
  }

  // ─── 2. Setup + 50,000 into «خزينة القرض الحسن», approved in the UI by the FinanceManager ─────────────────────────
  {
    const center = (await must('Admin', 'POST', '/api/finance/loans/centers', { nameAr: `KPROOF-مركز ${TAG}` })).id;
    const village = (await must('Admin', 'POST', '/api/finance/loans/villages', { centerId: center, nameAr: `KPROOF-قرية ${TAG}` })).id;
    const project = (await must('Admin', 'POST', '/api/finance/loans/projects', { nameAr: `KPROOF-مشروع ${TAG}` })).id;
    const product = (await must('Admin', 'POST', '/api/finance/loans/products', { nameAr: `KPROOF-تمويل 12000 ${TAG}`, amount: 12000, discountRate: 0.1, months: 12, notes: null })).id;
    ctx = { center, village, project, product, centerName: `KPROOF-مركز ${TAG}`, villageName: `KPROOF-قرية ${TAG}`, projectName: `KPROOF-مشروع ${TAG}` };
    const balance0 = Number(sql1(`select "Balance" from fin."FinancialAccounts" where "Id"='${seededId}'`));
    const category = await categoryByCode('LOAN-DONATIONS');
    const income = (await must('Admin', 'POST', '/api/finance/incomes', {
      date: today(), amount: 50000, accountId: seededId, categoryId: category.id, paymentMethod: null, sourceSupplierId: null,
      sourceText: 'KPROOF-LD متبرع', reference: null, notes: `KPROOF-LD ${TAG}`, kitchenId: null, seasonId: null,
    })).id;
    await must('Admin', 'POST', `/api/finance/transactions/${income}/submit`, {});
    const fm = await login(browser, 'FinanceManager');
    await approveInUi(fm.page, income);
    await proof.step(fm, 'approve the 50,000 donation');
    await fm.context.close();
    const approver = sql1(`select u."Email" from fin."FinancialTransactions" t join hr."AspNetUsers" u on u."Id"=t."ApprovedBy" where t."Id"='${income}'`);
    const balance1 = Number(sql1(`select "Balance" from fin."FinancialAccounts" where "Id"='${seededId}'`));
    proof.check('the donation approved by the FinanceManager in the UI; account +50,000 (psql)', approver === ROLES.FinanceManager && balance1 === balance0 + 50000, `${approver}; ${balance0} → ${balance1}`);
    ctx.balance0 = balance0;
    const r1 = await readiness();
    proof.check('readiness: available +50,000, +1 product / center / project', r1.availableBalance === r0.availableBalance + 50000 && r1.activeProducts === r0.activeProducts + 1 && r1.centersWithActiveVillage === r0.centersWithActiveVillage + 1 && r1.activeProjects === r0.activeProjects + 1, JSON.stringify(r1));
    if (FRESH) proof.check('fresh: 50,000 / 50,000, 1 / 1 / 1', JSON.stringify([r1.availableBalance, r1.largestAccountAvailable, r1.activeProducts, r1.centersWithActiveVillage, r1.activeProjects]) === '[50000,50000,1,1,1]', JSON.stringify(r1));
    const exp1 = expectedLines(r1, await minProduct());
    const complete1 = Object.values(exp1).every(Boolean);
    if (FRESH) proof.check('fresh: every line now ✅', complete1, JSON.stringify(exp1));
    const a = await login(browser, 'Admin');
    await visit(a.page, '/finance/loans?tab=dashboard');
    await settle(a.page);
    proof.check(`Admin: the panel ${complete1 ? 'hides' : 'stays (dev: incomplete)'}`, ((await count(a.page, 'loan-start-panel')) === 0) === complete1, '');
    await visit(a.page, '/finance/loans?tab=loans');
    await settle(a.page);
    proof.check(`Admin: the list banner ${complete1 ? 'hides' : 'stays'}`, ((await count(a.page, 'loan-setup-banner')) === 0) === complete1, '');
    await proof.step(a, 'after setup + donation');
    await a.context.close();
  }

  // ─── 3. LoansOfficer: no FundAccess → the access message; granted + signed in again → the workspace ─────────────
  await setFundAccess(false);
  {
    const lo = await login(browser, 'LoansOfficer');
    for (const tab of ['dashboard', 'loans']) {
      await visit(lo.page, `/finance/loans?tab=${tab}`);
      await settle(lo.page);
      proof.check(`officer, no FundAccess, ${tab}: the access message only`, (await count(lo.page, 'no-loan-access')) === 1 && (await count(lo.page, 'loan-start-panel')) + (await count(lo.page, 'loan-setup-banner')) === 0, '');
    }
    await proof.step(lo, 'no FundAccess → access message');
    await lo.context.close();
  }
  await setFundAccess(true);
  lo = await login(browser, 'LoansOfficer');
  await visit(lo.page, '/finance/loans?tab=dashboard');
  await settle(lo.page);
  proof.check('officer, FundAccess granted, signed in again: the dashboard opens (KPIs, no message)', (await count(lo.page, 'no-loan-access')) === 0 && (await count(lo.page, 'dash-overall')) === 1, '');
  await proof.step(lo, 'FundAccess → workspace');

  // ─── 4. Wizard: register 12,000 and request the payout; the FinanceManager approves ───────────────────────────────
  const nationalId = nid();
  const borrowerName = `KPROOF-مستفيد ${TAG}`;
  await visit(lo.page, '/finance/loans?tab=loans&new=1');
  await lo.page.waitForSelector('[data-testid="wizard-step-borrower"]');
  await field(lo.page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nationalId);
  await lo.page.click('[data-testid="wizard-lookup"]');
  await lo.page.waitForSelector('[data-testid="wizard-new-borrower"]');
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'الاسم', borrowerName);
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'تليفون', '01012345678');
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'المركز', ctx.center);
  await field(lo.page, '[data-testid="wizard-new-borrower"]', 'القرية', ctx.village);
  await lo.page.click('[data-testid="wizard-next"]');
  await field(lo.page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', ctx.product);
  await field(lo.page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', ctx.project);
  await lo.page.click('[data-testid="wizard-next"]');
  await lo.page.waitForSelector('[data-testid="wizard-sentence"]');
  await lo.page.click('[data-testid="wizard-save"]');
  await lo.page.waitForSelector('[data-testid="wizard-payout"]');
  await lo.page.locator('[data-testid="wizard-payout"] option', { hasText: SEEDED }).first().waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
  proof.check('wizard payout: «خزينة القرض الحسن» offered, no empty state', (await count(lo.page, 'empty-account')) === 0 && (await lo.page.locator('[data-testid="wizard-payout"] option', { hasText: SEEDED }).count()) >= 1, '');
  await field(lo.page, '[data-testid="wizard-payout"]', 'الحساب', seededId);
  await lo.page.click('[data-testid="wizard-payout-request"]');
  await lo.page.waitForSelector('[data-testid="wizard-payout-done"]');
  await proof.step(lo, 'wizard › saved + payout requested');
  const loan = (await must('FinanceManager', 'GET', `/api/finance/loans?search=${encodeURIComponent(nationalId)}&page=0&pageSize=5`))[0];
  proof.check('PayoutPending with a payout document', loan?.status === 'PayoutPending' && !!loan.payoutTransactionId, loan?.status);
  {
    const fm = await login(browser, 'FinanceManager');
    await approveInUi(fm.page, loan.payoutTransactionId);
    await proof.step(fm, 'approve the payout');
    await visit(fm.page, `/finance/loans/${loan.id}`);
    await fm.page.waitForSelector('[data-testid="loan-figures"]');
    const ui = {
      net: await fm.page.locator('[data-testid="fig-net"]').innerText(),
      installment: await fm.page.locator('[data-testid="fig-installment"]').innerText(),
      lifecycle: await fm.page.locator('[data-testid="loan-lifecycle"]').innerText(),
    };
    await fm.page.click('[role="tab"]:has-text("الأقساط")');
    await fm.page.waitForSelector('[data-testid="loan-schedule"] tbody tr');
    const rows = await fm.page.locator('[data-testid="loan-schedule"] tbody tr').count();
    const lastAmount = (await fm.page.locator('[data-testid="loan-schedule"] tbody tr').last().locator('td').nth(2).innerText()).trim();
    const row = sql1(`select "NetDue" || ' ' || "InstallmentCount" || ' ' || "InstallmentAmount" || ' ' || "LastInstallmentAmount" from fin."Loans" where "Id"='${loan.id}'`);
    log(`loan page: ${JSON.stringify(ui)}, schedule rows ${rows}, last ${lastAmount}; psql (net count N last) ${row}`);
    proof.check('Active; net 10,800, N 900, 12 rows, last 900 (UI = psql)', ui.lifecycle.includes('نشط') && ui.net === money(10800) && ui.installment === money(900) && rows === 12 && lastAmount === money(900) && row === '10800.00 12 900.00 900.00', `${ui.lifecycle} ${ui.net} ${ui.installment} ${rows} ${lastAmount}`);
    await fm.page.screenshot({ path: new URL('./out/ld1-4-loan-page.png', import.meta.url).pathname, fullPage: true });
    await proof.step(fm, 'loan page after payout');
    await fm.context.close();
  }
  const rPaid = await readiness();
  if (FRESH) proof.check('fresh readiness after the payout: 38,000', rPaid.availableBalance === 38000, String(rPaid.availableBalance));

  // ─── 5. Collect 900; approved; dashboard, loan page, «التحصيلات», fund summary = psql ────────────────────────────
  const dashBefore = await must('Admin', 'GET', '/api/finance/loans/dashboard');
  await visit(lo.page, `/finance/loans/${loan.id}`);
  await lo.page.click('[data-testid="loan-collect"]');
  await lo.page.waitForSelector('[data-testid="collect-dialog"] [data-testid="collect-preview"]');
  await field(lo.page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', seededId);
  await field(lo.page, '[data-testid="collect-dialog"]', 'قيمة القسط المدفوع', 900);
  await settle(lo.page);
  await lo.page.click('[data-testid="collect-save"]');
  await lo.page.waitForSelector('[data-testid="collect-dialog"]', { state: 'detached' });
  await proof.step(lo, 'collect 900 saved');
  const payment = (await must('FinanceManager', 'GET', `/api/finance/loans/${loan.id}`)).payments.at(-1);
  {
    const fm = await login(browser, 'FinanceManager');
    await approveInUi(fm.page, payment.transactionId);
    await proof.step(fm, 'approve the collection');
    await fm.context.close();
  }
  const psqlLoan = sql1(`select "CollectedAmount" || ' ' || ("NetDue" - "CollectedAmount" - "WrittenOffAmount") from fin."Loans" where "Id"='${loan.id}'`);
  const balance = Number(sql1(`select "Balance" from fin."FinancialAccounts" where "Id"='${seededId}'`));
  proof.check('psql: collected 900, remaining 9,900; account +50,000 − 12,000 + 900', psqlLoan === '900.00 9900.00' && balance === ctx.balance0 + 50000 - 12000 + 900, `${psqlLoan}; ${balance}`);
  const rCol = await readiness();
  proof.check('readiness: available +900 after the collection', rCol.availableBalance === rPaid.availableBalance + 900, `${rPaid.availableBalance} → ${rCol.availableBalance}`);
  if (FRESH) proof.check('fresh readiness: 38,900 / 38,900', rCol.availableBalance === 38900 && rCol.largestAccountAvailable === 38900, JSON.stringify(rCol));
  {
    const a = await login(browser, 'Admin');
    // the loan page
    await visit(a.page, `/finance/loans/${loan.id}`);
    await a.page.waitForSelector('[data-testid="loan-figures"]');
    const collected = await a.page.locator('[data-testid="fig-collected"]').innerText();
    const remaining = await a.page.locator('[data-testid="fig-remaining"]').innerText();
    proof.check('loan page: collected 900, remaining 9,900', collected === money(900) && remaining === money(9900), `${collected} / ${remaining}`);
    // «التحصيلات»
    await visit(a.page, '/finance/loans?tab=collections');
    await settle(a.page);
    const colRow = a.page.locator('[data-testid="collections-table"] tr', { hasText: payment.number });
    proof.check('«التحصيلات»: the 900 collection is listed', (await colRow.count()) >= 1 && (await colRow.first().innerText()).includes('900'), payment.number);
    // the dashboard + fund summary
    await visit(a.page, '/finance/loans?tab=dashboard');
    await a.page.waitForSelector('[data-testid="k-collected"]');
    await settle(a.page);
    const dash = await must('Admin', 'GET', '/api/finance/loans/dashboard');
    const kCollected = (await a.page.locator('[data-testid="k-collected"]').innerText()).replace(/\s+/g, ' ');
    const sumCollected = Number(sql1(`select coalesce(sum("CollectedAmount"),0) from fin."Loans" where "Status" in (4, 5, 6)`));
    log(`dashboard collected: UI «${kCollected}», API ${dashBefore.overall.collected} → ${dash.overall.collected}; psql Σ CollectedAmount (Active/Paid/WrittenOff) ${sumCollected}`);
    proof.check('dashboard: «إجمالي المحصل» = API; +900', kCollected.includes(money(dash.overall.collected)) && dash.overall.collected === dashBefore.overall.collected + 900, `${dashBefore.overall.collected} → ${dash.overall.collected}`);
    if (FRESH) proof.check('fresh dashboard: collected 900, funding 12,000 (= psql)', dash.overall.collected === 900 && dash.overall.funding === 12000 && sumCollected === 900, JSON.stringify(dash.overall));
    await a.page.click('[data-inner-tab-id="fund"], [role="tab"]:has-text("صندوق القرض")');
    await a.page.waitForSelector('[data-testid="fund-summary"]').catch(() => {});
    await settle(a.page);
    const fsVisible = (await count(a.page, 'fund-summary')) === 1;
    if (fsVisible) {
      const fs = {
        donations: await a.page.locator('[data-testid="fs-donations"]').innerText(),
        collections: await a.page.locator('[data-testid="fs-collections"]').innerText(),
        payouts: await a.page.locator('[data-testid="fs-payouts"]').innerText(),
        closing: await a.page.locator('[data-testid="fs-closing"]').innerText(),
      };
      const fundCash = Number(sql1(`select coalesce(sum("Balance"),0) from fin."FinancialAccounts" where "FundId"='${loanFund.id}'`));
      log(`fund summary ${JSON.stringify(fs)}; psql Σ loan-fund balances ${fundCash}`);
      proof.check('fund summary: closing = psql Σ loan-fund balances', fs.closing === money(fundCash), `${fs.closing} vs ${money(fundCash)}`);
      if (FRESH) proof.check('fresh fund summary: donations 50,000, collections 900, payouts 12,000, closing 38,900', fs.donations === money(50000) && fs.collections === money(900) && fs.payouts === money(12000) && fs.closing === money(38900), JSON.stringify(fs));
    } else proof.check('fund summary on the dashboard', false, 'not rendered');
    await a.page.screenshot({ path: new URL('./out/ld1-5-dashboard.png', import.meta.url).pathname, fullPage: true });
    await proof.step(a, 'dashboard after the collection');
    await a.context.close();
  }

  // ─── 6. A custom role without Finance.Loans.View: no «القرض الحسن» in the menu ────────────────────────────────────
  {
    const role = await customRoleUser();
    const c = await login(browser, role);
    await visit(c.page, '/');
    await settle(c.page);
    const nav = await collectNav(c.page);
    const ids = Object.values(nav.items).flat();
    const navText = await c.page.locator('nav, aside').allInnerTexts();
    proof.check('custom role: no «القرض الحسن» in the menu', !ids.includes('floan') && !navText.join(' ').includes('القرض الحسن'), ids.join(','));
    await proof.step(c, 'custom role › home');
    await c.context.close();
  }

  // ─── 7. Fresh only: no active account → each account picker shows ①, never the access message ─────────────────
  if (!FRESH) log('step 7 (deactivated account) skipped: fresh/scratch database only');
  else {
    // An account holding money can't be deactivated (Finance.AccountNotEmpty): on this scratch database the whole balance
    // first moves to a KPROOF cash account in the general fund (Admin creates, the FinanceManager approves).
    const general = await fundOf('General');
    const sink = (await must('FinanceManager', 'POST', '/api/finance/accounts', {
      nameAr: `KPROOF-خزينة عامة ${TAG}`, type: 'Cash', fundId: general.id, bankName: null, bankBranch: null, accountNumber: null, iban: null,
      custodianEmployeeId: null, openingBalance: 0, openingDate: today(), notes: 'KPROOF-LD الخطوة 7',
    })).id;
    const left = Number(sql1(`select "Balance" from fin."FinancialAccounts" where "Id"='${seededId}'`));
    const trf = (await must('Admin', 'POST', '/api/finance/transfers', { date: today(), amount: left, fromAccountId: seededId, toAccountId: sink, paymentMethod: null, reference: null, notes: `KPROOF-LD ${TAG}` })).id;
    await must('Admin', 'POST', `/api/finance/transactions/${trf}/submit`, {});
    await must('FinanceManager', 'POST', `/api/finance/transactions/${trf}/approve`, {});
    log(`step 7: moved ${left} out of «${SEEDED}» (scratch database), then deactivated it`);
    await must('Admin', 'POST', `/api/finance/accounts/${seededId}/status`, { isActive: false }, [204]);
    try {
      const r7 = await readiness();
      proof.check('readiness: 0 active accounts, still in scope', r7.activeAccounts === 0 && r7.inScope && r7.loanFundId === loanFund.id, JSON.stringify(r7));
      const o = await login(browser, 'LoansOfficer', { viewport: { width: 390, height: 844 } });
      const noMsg = async (where) => proof.check(`${where}: never the access message`, (await count(o.page, 'no-loan-access')) === 0, '');
      // dashboard: ① ⚠️ with the ask-the-manager sentence (the officer holds no Accounts.Manage)
      await visit(o.page, '/finance/loans?tab=dashboard');
      await settle(o.page);
      const lines = await startLines(o.page);
      proof.check('dashboard ①: ⚠️ «اطلب من المدير المالي إضافة خزينة», no link', lines.account && !lines.account.ok && lines.account.text.includes('اطلب من المدير المالي إضافة خزينة') && !lines.account.link, lines.account?.text);
      await noMsg('dashboard');
      let ax = await axeCheck(o.page);
      proof.check('axe dashboard (390 px): serious 0', ax.length === 0, JSON.stringify(ax));
      const sweep = await responsiveSweep(o.page, 'ld1-7-dashboard');
      proof.check('dashboard RTL 390/768/1440: no horizontal scroll', sweep.every((x) => x.ok) && (await o.page.evaluate(() => document.documentElement.dir)) === 'rtl', JSON.stringify(sweep.map((x) => [x.width, x.scrollWidth])));
      await o.page.setViewportSize({ width: 390, height: 844 });
      // the list
      await visit(o.page, '/finance/loans?tab=loans');
      await settle(o.page);
      proof.check('list: the banner', (await count(o.page, 'loan-setup-banner')) === 1, '');
      await noMsg('list');
      ax = await axeCheck(o.page);
      proof.check('axe list (390 px): serious 0', ax.length === 0, JSON.stringify(ax));
      // the wizard payout step
      await visit(o.page, '/finance/loans?tab=loans&new=1');
      await o.page.waitForSelector('[data-testid="wizard-step-borrower"]');
      await field(o.page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nid());
      await o.page.click('[data-testid="wizard-lookup"]');
      await o.page.waitForSelector('[data-testid="wizard-new-borrower"]');
      await field(o.page, '[data-testid="wizard-new-borrower"]', 'الاسم', `KPROOF-مستفيد 2 ${TAG}`);
      await field(o.page, '[data-testid="wizard-new-borrower"]', 'تليفون', '01012345679');
      await field(o.page, '[data-testid="wizard-new-borrower"]', 'المركز', ctx.center);
      await field(o.page, '[data-testid="wizard-new-borrower"]', 'القرية', ctx.village);
      await o.page.click('[data-testid="wizard-next"]');
      await field(o.page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', ctx.product);
      await field(o.page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', ctx.project);
      await o.page.click('[data-testid="wizard-next"]');
      await o.page.waitForSelector('[data-testid="wizard-sentence"]');
      await o.page.click('[data-testid="wizard-save"]');
      await o.page.waitForSelector('[data-testid="wizard-payout"]');
      await settle(o.page);
      const wizardHint = (await o.page.locator('[data-testid="wizard-payout"] [data-testid="empty-account"]').innerText().catch(() => '')).trim();
      proof.check('wizard payout: the ① sentence', wizardHint.includes('اطلب من المدير المالي إضافة خزينة'), wizardHint);
      await noMsg('wizard');
      ax = await axeCheck(o.page);
      proof.check('axe wizard with an empty picker (390 px): serious 0', ax.length === 0, JSON.stringify(ax));
      await o.page.screenshot({ path: new URL('./out/ld1-7-wizard-390.png', import.meta.url).pathname, fullPage: true });
      // the loan page payout panel (the Draft loan just saved) and the collect dialog (the Active loan)
      const draft = (await must('FinanceManager', 'GET', `/api/finance/loans?search=${encodeURIComponent(`KPROOF-مستفيد 2 ${TAG}`)}&page=0&pageSize=5`))[0];
      await visit(o.page, `/finance/loans/${draft.id}`);
      await o.page.click('[data-testid="loan-payout"]');
      await o.page.waitForSelector('[data-testid="loan-payout-form"]');
      await settle(o.page);
      const payoutHint = (await o.page.locator('[data-testid="loan-payout-form"] [data-testid="empty-account"]').innerText().catch(() => '')).trim();
      proof.check('loan page payout: the ① sentence', payoutHint.includes('اطلب من المدير المالي إضافة خزينة'), payoutHint);
      await noMsg('loan page payout');
      await visit(o.page, `/finance/loans/${loan.id}`);
      await o.page.click('[data-testid="loan-collect"]');
      await o.page.waitForSelector('[data-testid="collect-dialog"]');
      await settle(o.page);
      const collectHint = (await o.page.locator('[data-testid="collect-dialog"] [data-testid="empty-account"]').innerText().catch(() => '')).trim();
      proof.check('collect dialog: the ① sentence', collectHint.includes('اطلب من المدير المالي إضافة خزينة'), collectHint);
      await noMsg('collect dialog');
      ax = await axeCheck(o.page);
      proof.check('axe collect dialog with an empty picker (390 px): serious 0', ax.length === 0, JSON.stringify(ax));
      await o.page.screenshot({ path: new URL('./out/ld1-7-collect-390.png', import.meta.url).pathname, fullPage: true });
      await proof.step(o, 'empty account pickers');
      await o.context.close();
    } finally {
      await must('Admin', 'POST', `/api/finance/accounts/${seededId}/status`, { isActive: true }, [204]);
    }
  }
} catch (e) {
  proof.fail(`aborted: ${e.message}`);
} finally {
  if (!officerHadAccess) await setFundAccess(false).catch(() => {});
  await lo?.context.close().catch(() => {});
  await browser.close();
}
proof.finish();
