// Finance rev. 2 proofs: KPROOF fixtures through the API in node (UTF-8 JSON, never a shell argument). Every name carries
// the run tag; nothing is ever deleted (BR-007). Reads only - the fin11 loans are never acted on (N3).
import { must } from './api.mjs';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
export const newTag = (step) => `${step}-${Date.now().toString(36)}`;
export const money = (n) => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ج.م.`;
let nidCounter = 0;
/** A 14-digit national ID unique to this run. */
export const nid = () => `2${String(Date.now()).slice(-11)}${String(nidCounter++ % 100).padStart(2, '0')}`;

const FM = 'FinanceManager';
let fundCache = null;
export async function funds() {
  fundCache ??= await must('admin@local', 'GET', '/api/finance/funds');
  return fundCache;
}
export const fundOf = async (kind) => (await funds()).find((f) => f.kind === kind && f.isActive);
export async function categoryByCode(code) {
  return (await must(FM, 'GET', '/api/finance/categories?includeInactive=true')).find((c) => c.code === code);
}

/** A cash account in `fundKind`'s fund with a posted income `amount` (FinanceManager, AllFunds); `submit` posts (NOAPP). */
export async function fundedAccount(tag, { fundKind = 'Loan', label = 'خزينة', amount = 0, categoryCode = 'LOAN-DONATIONS' } = {}) {
  const fund = await fundOf(fundKind);
  const id = (await must(FM, 'POST', '/api/finance/accounts', {
    nameAr: `KPROOF-${label} ${tag}`, type: 'Cash', fundId: fund.id, bankName: null, bankBranch: null, accountNumber: null, iban: null,
    custodianEmployeeId: null, openingBalance: 0, openingDate: today(), notes: 'KPROOF',
  })).id;
  if (amount > 0) {
    const category = await categoryByCode(categoryCode);
    const income = (await must(FM, 'POST', '/api/finance/incomes', {
      date: today(), amount, accountId: id, categoryId: category.id, paymentMethod: null, sourceSupplierId: null, sourceText: 'KPROOF donor',
      reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null,
    })).id;
    await must(FM, 'POST', `/api/finance/transactions/${income}/submit`, {});
  }
  return id;
}

/** A center with two villages, a project and a funding type (12,000 / 10 % / 12 by default). */
export async function loanWorld(tag, { amount = 12000, rate = 0.1, months = 12 } = {}) {
  const center = (await must(FM, 'POST', '/api/finance/loans/centers', { nameAr: `KPROOF-مركز ${tag}` })).id;
  const village = (await must(FM, 'POST', '/api/finance/loans/villages', { centerId: center, nameAr: `KPROOF-قرية ${tag}` })).id;
  const project = (await must(FM, 'POST', '/api/finance/loans/projects', { nameAr: `KPROOF-مشروع ${tag}` })).id;
  const productName = `KPROOF-تمويل ${tag}`;
  const product = (await must(FM, 'POST', '/api/finance/loans/products', { nameAr: productName, amount, discountRate: rate, months, notes: null })).id;
  return { center, village, project, product, productName, centerName: `KPROOF-مركز ${tag}`, villageName: `KPROOF-قرية ${tag}`, projectName: `KPROOF-مشروع ${tag}` };
}

/** Registers a loan for a new borrower through the API (role = who registers) → { loan, borrower }. */
export async function registerLoan(role, world, { name, phone = '01000000000', nationalId = nid() } = {}) {
  const loan = (await must(role, 'POST', '/api/finance/loans', {
    borrowerId: null,
    newBorrower: { fullName: name, nationalId, phone, centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: today(), executionDateOverride: null, guarantor: null, notes: 'KPROOF',
  })).id;
  const d = await must(role, 'GET', `/api/finance/loans/${loan}`);
  return { loan, borrower: d.loan.borrowerId, number: d.loan.number, nationalId };
}

/** Payout of a Draft loan from `account`: the one request creates the document and posts it (NOAPP) → Active. */
export async function payOut(role, loan, account) {
  return must(role, 'POST', `/api/finance/loans/${loan}/payout`, { accountId: account, date: today(), method: null, reference: null });
}

/** The words of the removed approval step still written in `scope` (a collection and a payout post at once); [] = none. */
export async function approvalWords(page, scope) {
  await page.locator(scope).first().waitFor({ timeout: 10000 });
  const text = (await page.locator(scope).allInnerTexts()).join('\n');
  return ['ينتظر الاعتماد', 'كمسودة'].filter((w) => text.includes(w));
}

/** The texts of the toasts on screen now (a plain one stays 2.4 s). */
export const toasts = async (page) => (await page.locator('.ams-toast').allInnerTexts()).join(' | ');

/** Approves a pending document from its drawer on «الاعتمادات» (`?open=`), as the session's user. */
export async function approveInUi(page, transactionId) {
  await page.goto(`${process.env.WEB_URL ?? 'http://localhost:4200'}/finance/transactions?tab=approvals&open=${transactionId}`);
  await page.waitForLoadState('networkidle');
  const btn = page.locator('[data-testid="pending-actions"] button', { hasText: 'اعتماد' }).first();
  await btn.waitFor({ timeout: 10000 });
  await btn.click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
}

/** Fills an `ams-field` by its label inside `scope` (input, textarea or select). */
export async function field(page, scope, label, value) {
  const group = page.locator(`${scope} .ams-fgroup:has(label:text-is("${label}"))`).first();
  await group.waitFor({ timeout: 10000 });
  if (await group.locator('select').count()) await group.locator('select').selectOption(String(value));
  else await group.locator('input, textarea').first().fill(String(value));
}
