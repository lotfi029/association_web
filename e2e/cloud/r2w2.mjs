// R2W2 live proof (Finance rev. 2: loan setup, loans list, the loan page G5-B, print), through the real /login.
// Data: KPROOF-R2W2 rows created through the API in node (UTF-8), none of another proof's: a centre with two villages, and a
// second centre with one overdue paid-out loan (two of its three due installments collected, one contact). Nothing is deleted.
// The LoansOfficer's loan-fund access is taken away, then given (PUT of the access list — never a DELETE), and is left given.
//   1. FinanceManager: a type 12,000 / 10 % / 12 shows 10,800 / 900 / 900 before save, equal to the API after save.
//   2. A used type: edit → «النوع مستخدم في قروض — انسخه نوعًا جديدًا» → «نسخ كنوع جديد» → a new type.
//   3. Center → village, in the window «تصفية» of the loans list: the village filter lists only the chosen center's villages.
//   4. Loans list: search by the overdue loan's national ID → that loan; CSV downloads with Arabic headers.
//   5. The page of that loan: every figure = `GET /loans/{id}` and what was made here; its lists have the API's rows; print media → the A4 sheet with the logo.
//   6. LoansOfficer without loan-fund access → the access message; with it → the list.
import { readFileSync } from 'node:fs';
import { api, must } from './api.mjs';
import { launch, log, login, Proof, readUntil, settled, visit } from './login.mjs';
import { backdatedLoan, fundedAccount, loansListMenu, loanWorld } from './r2lib.mjs';

const proof = new Proof('r2w2');
const browser = await launch();
const TAG = `R2W2-${Date.now().toString(36)}`;
const money = (n) => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ج.م.`;
const FM = 'FinanceManager';
const text = async (page, sel) => (await page.locator(sel).first().innerText()).trim();
/** A funding type's row in «أنواع التمويل»; the name is on the cell inside it. */
const typeRow = (page, name) => page.locator(`[data-testid="products-table"] [data-row-id]:has([data-product="${name}"])`);

async function fillField(page, scope, label, value) {
  const input = page.locator(`${scope} .ams-fgroup:has(label:text-is("${label}")) input, ${scope} .ams-fgroup:has(label:text-is("${label}")) textarea`).first();
  await input.fill(String(value));
}

/** A loan of 12,000 / 10 % / 12 with three installments of 900 due (`backdatedLoan`), two of them collected, and one contact. */
async function overdueLoan(world) {
  const account = await fundedAccount(TAG, { label: 'خزينة القرض', amount: 20000 });
  return backdatedLoan(FM, world, { name: `KPROOF-متأخر ${TAG}`, days: 118, account, paid: [900, 900], contact: true });
}

let officerId = null;
let loanFundId = null;
try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────
  const center = (await must(FM, 'POST', '/api/finance/loans/centers', { nameAr: `KPROOF-مركز ${TAG}` })).id;
  const village = (await must(FM, 'POST', '/api/finance/loans/villages', { centerId: center, nameAr: `KPROOF-قرية ${TAG}` })).id;
  await must(FM, 'POST', '/api/finance/loans/villages', { centerId: center, nameAr: `KPROOF-قرية ثانية ${TAG}` });
  const project = (await must(FM, 'POST', '/api/finance/loans/projects', { nameAr: `KPROOF-مشروع ${TAG}` })).id;
  const other = await loanWorld(`${TAG}-2`);
  const own = await overdueLoan(other);
  log(`data ${TAG}; loan ${own.number} (center ${other.centerName})`);

  // ─── 1. a new type: the live figures before save = the API after save ─────────────────────────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, '/finance/settings?tab=loan-types');
  await proof.step(fm, 'setup › types');
  await fm.page.click('[data-testid="product-new"]');
  const name = `KPROOF-${TAG} تمويل`;
  await fillField(fm.page, '[data-testid="product-form"]', 'اسم التمويل', name);
  await fillField(fm.page, '[data-testid="product-form"]', 'قيمة التمويل (جنيه)', 12000);
  await fillField(fm.page, '[data-testid="product-form"]', 'نسبة الخصم %', 10);
  await fillField(fm.page, '[data-testid="product-form"]', 'فترة السداد (شهور)', 12);
  const before = {
    net: await text(fm.page, '[data-testid="calc-net"]'),
    inst: await text(fm.page, '[data-testid="calc-installment"]'),
    last: await text(fm.page, '[data-testid="calc-last"]'),
  };
  proof.check('type 12,000 / 10 % / 12 → 10,800 / 900 / 900 before save', before.net === money(10800) && before.inst === money(900) && before.last === money(900), JSON.stringify(before));
  await proof.step(fm, 'product form (live figures)');
  await fm.page.getByRole('button', { name: 'حفظ النوع' }).click();
  await typeRow(fm.page, name).waitFor();
  const saved = (await must(FM, 'GET', '/api/finance/loans/products?includeInactive=true')).find((p) => p.nameAr === name);
  proof.check('the API stored the same figures', saved && saved.netDue === 10800 && saved.installment === 900 && saved.lastInstallment === 900, JSON.stringify(saved && { n: saved.netDue, i: saved.installment, l: saved.lastInstallment }));
  await proof.step(fm, 'product saved');

  // ─── 2. a used type is locked; copy it ────────────────────────────────────────────────────────────────
  await must(FM, 'POST', '/api/finance/loans', {
    borrowerId: null,
    newBorrower: { fullName: `KPROOF-مستفيد ${TAG}`, nationalId: `29${String(Date.now()).slice(-12)}`, phone: '01011112222', centerId: center, villageId: village, familyId: null, notes: null },
    productId: saved.id, projectId: project, registrationDate: new Date().toISOString().slice(0, 10), executionDateOverride: null, guarantor: null, notes: 'KPROOF',
  });
  await visit(fm.page, '/finance/settings?tab=loan-types');
  await typeRow(fm.page, name).getByRole('button', { name: 'تعديل' }).click();
  const lockedMsg = await text(fm.page, '[data-testid="product-error"]');
  proof.check('a used type → «النوع مستخدم في قروض — انسخه نوعًا جديدًا»', lockedMsg.includes('انسخه نوعًا جديدًا'), lockedMsg);
  // the server refuses the edit too (409 Loan.ProductLocked), the same words
  await fillField(fm.page, '[data-testid="product-form"]', 'قيمة التمويل (جنيه)', 13000);
  // The words stand before the save too, so the answer itself is waited for.
  const [refused] = await Promise.all([
    fm.page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/finance/loans/products/${saved.id}`),
    fm.page.getByRole('button', { name: 'حفظ النوع' }).click(),
  ]);
  const wayOut = await readUntil(async () => (await fm.page.locator('[data-testid="product-error"]').allInnerTexts()).join(' '), (words) => words.includes('انسخه'));
  proof.check('saving a locked type → the 409 way out', refused.status() === 409 && wayOut.includes('انسخه'), `${refused.status()} ${wayOut}`);
  await fm.page.click('[data-testid="product-copy"]');
  const copyName = `${name} (نسخة)`;
  await fm.page.getByRole('button', { name: 'حفظ النوع' }).click();
  await typeRow(fm.page, copyName).waitFor();
  proof.check('«نسخ كنوع جديد» → a new type', !!(await must(FM, 'GET', '/api/finance/loans/products?includeInactive=true')).find((p) => p.nameAr === copyName), copyName);
  await proof.step(fm, 'locked → copy', { allow403: false });

  // ─── 3. center → village ──────────────────────────────────────────────────────────────────────────────
  await visit(fm.page, '/finance/loans?tab=loans');
  await fm.page.click('[data-testid="filters-open"]');
  const filter = (label) => fm.page.locator(`[data-testid="loans-filters"] .ams-fgroup:has(label:text-is("${label}")) select`);
  const everyVillage = await readUntil(() => filter('القرية').locator('option').allInnerTexts(), (options) => options.includes(other.villageName));
  proof.check('with no center chosen, the other center\'s village is offered', everyVillage.includes(other.villageName), `${everyVillage.length} options`);
  await filter('المركز').selectOption(center);
  const apiVillages = (await must(FM, 'GET', `/api/finance/loans/villages?centerId=${center}&includeInactive=true`)).map((v) => v.nameAr).sort().join('|');
  const villagesIn = (options) => options.filter((o) => o !== 'الكل').sort().join('|');
  const villageOpts = await readUntil(() => filter('القرية').locator('option').allInnerTexts(), (options) => villagesIn(options) === apiVillages);
  const madeVillages = [`KPROOF-قرية ${TAG}`, `KPROOF-قرية ثانية ${TAG}`].sort().join('|');
  proof.check('the village filter lists only the center\'s villages', villagesIn(villageOpts) === apiVillages && apiVillages === madeVillages, villageOpts.join(' | '));
  await proof.step(fm, 'loans › center → village');

  // ─── 4. search by national ID; CSV ────────────────────────────────────────────────────────────────────
  await visit(fm.page, '/finance/loans?tab=loans');
  await fm.page.locator('[data-testid="loans-search"]').fill(own.nationalId);
  await settled(fm.page);
  const rowsText = await readUntil(() => fm.page.locator('[data-testid="loans-table"] [data-row-id]').allInnerTexts(), (rows) => rows.length === 1);
  proof.check('search by a national ID → that loan', rowsText.length === 1 && rowsText[0].includes(own.number), rowsText.join(' / '));
  await proof.step(fm, 'loans › search by national ID');
  const [download] = await Promise.all([fm.page.waitForEvent('download'), loansListMenu(fm.page, 'csv')]);
  const csv = readFileSync(await download.path(), 'utf8');
  proof.check('CSV downloads with Arabic headers', csv.includes('رقم القرض') && csv.includes('صافي المستحق') && csv.includes(own.number), `${download.suggestedFilename()} ${csv.length} bytes`);
  await proof.step(fm, 'loans › CSV');

  // ─── 5. the loan page = the API; its sections; print ───────────────────────────────────────────────────────
  const d = await must(FM, 'GET', `/api/finance/loans/${own.id}`);
  await visit(fm.page, `/finance/loans/${own.id}`);
  await fm.page.waitForSelector('[data-testid="loan-figures"]');
  const shown = {
    net: await text(fm.page, '[data-testid="fig-net"]'),
    collected: await text(fm.page, '[data-testid="kpi-collected"]'),
    remaining: await text(fm.page, '[data-testid="kpi-remaining"]'),
    paid: await text(fm.page, '[data-testid="fig-paid-count"]'),
    late: await text(fm.page, '[data-testid="fig-late"]'),
    month: await text(fm.page, '[data-testid="fig-month"]'),
    kpiRemaining: await text(fm.page, '[data-testid="kpi-remaining"]'),
  };
  const want = {
    net: money(d.loan.netDue),
    collected: money(d.loan.figures.collected),
    remaining: money(d.loan.figures.remaining),
    paid: String(d.loan.figures.paidCount),
    late: String(d.loan.figures.late),
    month: money(d.loan.figures.amountThisMonth),
    kpiRemaining: money(d.loan.figures.remaining),
  };
  proof.check(`the loan page's figures = GET /loans/{id} (${d.loan.number})`, JSON.stringify(shown) === JSON.stringify(want), `shown ${JSON.stringify(shown)} want ${JSON.stringify(want)}`);
  const made = { net: money(10800), collected: money(1800), remaining: money(9000), paid: '2', late: '1' };
  proof.check('… and what was made here: 12 × 900, two collected, the third late', Object.entries(made).every(([k, v]) => shown[k] === v), `shown ${JSON.stringify(shown)} made ${JSON.stringify(made)}`);
  proof.check('the API holds 12 installments, 2 collections, 1 contact', d.schedule.length === 12 && d.payments.length === 2 && d.contacts.length === 1, `${d.schedule.length} / ${d.payments.length} / ${d.contacts.length}`);
  await proof.step(fm, 'loan page');
  // The two paid installments are one row until this is pressed.
  await fm.page.click('[data-testid="schedule-expand"]');
  for (const [label, sel, count] of [['الأقساط', '[data-testid="loan-schedule"] tbody tr', d.schedule.length], ['التحصيلات', '[data-testid="loan-payments"] [data-row-id]', d.payments.length], ['التواصل', '[data-testid="loan-contacts"] li', d.contacts.length], ['الإعفاء', '[data-testid="loan-writeoffs"] li', d.writeOffs.length]]) {
    const n = await readUntil(() => fm.page.locator(sel).count(), (rows) => rows === count);
    proof.check(`loan page › «${label}» rows = the API's`, n === count, `${n} vs ${count}`);
    await proof.step(fm, `loan page › ${label}`);
  }
  await fm.page.emulateMedia({ media: 'print' });
  const sheet = await fm.page.evaluate(() => {
    const el = document.querySelector('[data-testid="loan-sheet"]');
    const logo = document.querySelector('.ams-print .ams-print__logo');
    return { visible: !!el && getComputedStyle(el).display !== 'none', logo: !!logo && logo.complete && logo.naturalWidth > 0, rows: el ? el.querySelectorAll('tr').length : 0 };
  });
  proof.check('print media: the A4 sheet with the logo', sheet.visible && sheet.logo && sheet.rows >= 5 + d.payments.length + d.schedule.length, JSON.stringify(sheet));
  await fm.page.pdf({ path: new URL('./out/r2w2-loan-sheet-a4.pdf', import.meta.url).pathname, format: 'A4' });
  await fm.page.emulateMedia({ media: 'screen' });
  await fm.page.screenshot({ path: new URL('./out/r2w-loan-page-1440.png', import.meta.url).pathname, fullPage: true });
  await proof.axe(fm, 'loan page');
  await proof.sweep(fm, 'r2w2-loan-page');
  await visit(fm.page, '/finance/loans?tab=loans');
  await proof.sweep(fm, 'r2w2-loans-list', { table: '[data-testid="loans-table"]' });
  await proof.axe(fm, 'loans list');
  await visit(fm.page, '/finance/settings?tab=loan-types');
  await proof.axe(fm, 'loan setup');
  await proof.sweep(fm, 'r2w2-setup');
  await fm.context.close();

  // ─── 6. the LoansOfficer: no access → the message; access → the list ───────────────────────────────
  loanFundId = (await must('admin@local', 'GET', '/api/finance/funds')).find((f) => f.kind === 'Loan').id;
  const lo = await login(browser, 'LoansOfficer');
  const token = await lo.page.evaluate(async () => (await window.__amsAccessToken()));
  officerId = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')).sub;
  const access = await must('admin@local', 'GET', `/api/finance/funds/${loanFundId}/access`);
  await must('admin@local', 'PUT', `/api/finance/funds/${loanFundId}/access`, { employeeIds: access.map((a) => a.employeeId).filter((id) => id !== officerId) });
  await visit(lo.page, '/finance/loans?tab=loans');
  await lo.page.waitForSelector('[data-testid="no-loan-access"]', { timeout: 10000 }).catch(() => null);
  const noAccess = await lo.page.locator('[data-testid="no-loan-access"]').count();
  proof.check('LoansOfficer without loan-fund access → «ليس لديك وصول إلى صندوق القرض الحسن»', noAccess === 1, '');
  await proof.step(lo, 'LoansOfficer › loans (no access)');
  await must('admin@local', 'PUT', `/api/finance/funds/${loanFundId}/access`, { employeeIds: [...access.map((a) => a.employeeId).filter((id) => id !== officerId), officerId] });
  await visit(lo.page, '/finance/loans?tab=loans');
  await lo.page.waitForSelector('[data-testid="loans-table"]', { timeout: 10000 }).catch(() => null);
  proof.check('LoansOfficer with access → the loans list', (await lo.page.locator('[data-testid="loans-table"] [data-row-id]').count()) > 0, '');
  await proof.step(lo, 'LoansOfficer › loans (access)');
  await visit(lo.page, '/finance/settings?tab=loan-types');
  await typeRow(lo.page, name).waitFor();
  proof.check('LoansOfficer: setup is read-only (no «نوع تمويل جديد»)', (await lo.page.locator('[data-testid="product-new"]').count()) === 0, '');
  await proof.step(lo, 'LoansOfficer › setup');
  await lo.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  // leave the officer with access whatever happened: the later loan proofs sign in as them
  if (officerId && loanFundId) {
    const access = await api('admin@local', 'GET', `/api/finance/funds/${loanFundId}/access`);
    if (access.status === 200 && !access.data.some((a) => a.employeeId === officerId)) {
      await api('admin@local', 'PUT', `/api/finance/funds/${loanFundId}/access`, { employeeIds: [...access.data.map((a) => a.employeeId), officerId] });
    }
  }
  await browser.close();
  proof.finish();
}
