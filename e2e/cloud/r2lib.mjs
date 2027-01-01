// Finance rev. 2 proofs: KPROOF fixtures through the API in node (UTF-8 JSON, never a shell argument). Every name carries
// the run tag; nothing is ever deleted (BR-007). A proof acts on its own data only: the loans of others are never touched (N3).
import { client, must, tokenFor } from './api.mjs';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
/** The Cairo date `n` days before today. */
export const daysAgo = (n) => {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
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
      date: today(), amount, accountId: id, fundId: fund.id, categoryId: category.id, paymentMethod: null, sourceSupplierId: null, sourceText: 'KPROOF donor',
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

/**
 * A paid-out loan of a new borrower in `world` that began `days` ago (registered two days before), with one collection of today for
 * each amount of `paid`, and one contact when `contact`. Its installments are due a month apart from the day it began: of a loan that
 * began 118 days ago three are due, the third 26 days ago at least (so late with up to 25 grace days), and the fourth is not.
 */
export async function backdatedLoan(role, world, { name, days, account, phone = '01012345678', paid = [], contact = false }) {
  const nationalId = nid();
  const { id } = await must(role, 'POST', '/api/finance/loans', {
    borrowerId: null,
    newBorrower: { fullName: name, nationalId, phone, centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: daysAgo(days + 2), executionDateOverride: daysAgo(days), guarantor: null, notes: 'KPROOF',
  });
  await payOut(role, id, account);
  for (const amount of paid) {
    await must(role, 'POST', `/api/finance/loans/${id}/collections`, { date: today(), amount, accountId: account, method: null, notes: 'KPROOF' });
  }
  if (contact) await must(role, 'POST', `/api/finance/loans/${id}/contacts`, { reason: 'Overdue', outcome: 'Promised', followUpOn: null, note: 'KPROOF' });
  const { loan } = await must(role, 'GET', `/api/finance/loans/${id}`);
  return { id, nationalId, number: loan.number, borrower: loan.borrowerId };
}

/** Puts `role`'s user on the loan fund's access list (the seed does not), and leaves them there. */
export async function ensureLoanAccess(role) {
  const { sub } = JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8'));
  const path = `/api/finance/funds/${(await fundOf('Loan')).id}/access`;
  // The list is replaced by the PUT, so its members are sent back with this one added.
  const members = (await must('admin@local', 'GET', path)).map((a) => a.employeeId);
  if (!members.includes(sub)) await must('admin@local', 'PUT', path, { employeeIds: [...members, sub] });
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

// ─── the loan windows ──────────────────────────────────────────────────────────────────────────────────────────────
/** «قرض جديد» / «قرض قائم», the collection window's button, and the loan window's main one. */
export const NEW_LOAN = '[data-testid="new-loan"]';
export const COLLECT_SAVE = '[data-testid="collect-dialog"] [data-testid="dialog-save"]';
export const LOAN_MAIN = '[data-testid="loan-main"]';

/** The borrower of a new loan, searched by national ID: `'found'`, or `'new'` with the fields filled when a `name` is given. */
export async function pickBorrower(page, world, nationalId, { name = null, phone = null } = {}) {
  await field(page, `${NEW_LOAN} [data-testid="new-loan-borrower"]`, 'الرقم القومي أو الاسم أو التليفون', nationalId);
  const fresh = '[data-testid="new-loan-new-borrower"]';
  await page.locator(`${fresh}, [data-testid="new-loan-found"]`).first().waitFor({ timeout: 10000 });
  if (!(await page.locator(fresh).count())) return 'found';
  if (!name) return 'new';
  await field(page, fresh, 'الاسم', name);
  if (phone) await field(page, fresh, 'تليفون', phone);
  await field(page, fresh, 'المركز', world.center);
  await field(page, fresh, 'القرية', world.village);
  return 'new';
}

/** The terms of a new loan, and the payout's account when one is named. */
export async function fillTerms(page, world, { account = null } = {}) {
  const terms = '[data-testid="new-loan-terms-form"]';
  await field(page, terms, 'نوع التمويل', world.product);
  await field(page, terms, 'اسم المشروع', world.project);
  if (account) await field(page, '[data-testid="new-loan-payout"]', 'الحساب', account);
}

/** «تسجيل وصرف» (`pay`) or the save button; unless `opens` is false, the loan's own window is then on screen. */
export async function pressNewLoan(page, { pay = false, opens = true } = {}) {
  await page.locator(`${NEW_LOAN} [data-testid="${pay ? 'quick-second' : 'dialog-save'}"] button`).click();
  if (opens) await page.locator('[data-testid="loan-head"]').waitFor({ timeout: 15000 });
}

/** One entry of the loan window's «المزيد»: `edit`, `opening`, `borrower`, `contact`, `print`, `cancel`, `writeoff`. */
export async function loanMenu(page, action) {
  await page.locator('[data-testid="loan-more"]').click();
  await page.locator(`[data-testid="loan-actions"] [data-action-id="${action}"]`).click();
}
/** What «تصدير» and then «المزيد» hold for this user and this loan. */
export const loanMenuIds = (page) => page.locator('[data-testid="loan-actions"] [data-action-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-action-id')));

const LOANS_MORE = 'ams-menu-button:has([data-testid="loans-more"])';
/** One entry of «المزيد» above the list of «القروض»: `existing` («قرض قائم»), `columns`, `summary`, `csv`. */
export async function loansListMenu(page, action) {
  await page.locator('[data-testid="loans-more"]').click();
  await page.locator(`${LOANS_MORE} [data-action-id="${action}"]`).click();
}
/** What that menu holds for this user, each as `id:words`. */
export const loansListMenuItems = (page) => page.locator(`${LOANS_MORE} [data-action-id]`).evaluateAll((els) => els.map((e) => `${e.getAttribute('data-action-id')}:${e.textContent.trim()}`));
/** How many menus «جديد» the page has: «القرض الحسن» had one that repeated the buttons of its tabs (association_docs#286). */
export const newMenus = (page) => page.locator('.hub').getByRole('button', { name: 'جديد', exact: true }).count();

/** What the collection window says the amount covers, one line for each installment. */
export const covered = (page) =>
  page.locator('[data-testid="collect-coverage"] dt').evaluateAll((els) =>
    els.map((dt) => {
      const text = dt.nextElementSibling.textContent.trim();
      return { seqNo: Number(dt.getAttribute('data-seq')), applied: Number(text.split(' ')[0].replace(/,/g, '')), rest: dt.textContent.includes('باقي'), text };
    }),
  );

/** A KPROOF user with no role and these permissions only (created once, never deleted) → its id. */
async function ensurePerson({ userName, nationalId, firstNameAr, lastNameAr, permissions, proof }) {
  const admin = await tokenFor('Admin');
  const user = { email: `${userName}@local`, nationalId };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    if (!department) throw new Error('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr, lastNameAr, nationalId, departmentId: department.id, hireDate: '2026-01-01',
      notes: `KPROOF ${proof}: ${permissions.join(', ')} only, no role`, email: user.email,
    });
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? userName, { grant: !emp.hasSystemAccess });
  const map = await must('Admin', 'GET', `/api/employees/${emp.id}/permissions/map`);
  for (const permission of permissions) {
    if (map.permissions.find((p) => p.permission === permission)?.overrideState === 'Granted') continue;
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: `KPROOF ${proof}: ${lastNameAr}`, expiresAt: null });
  }
  return emp.id;
}

/** The user with no role and only `Finance.Loans.View`, on the loan fund's access list. Returns the names of the roles it has: none. */
export async function ensureLoansReader() {
  const id = await ensurePerson({ userName: 'kproof.loansreader', nationalId: '29001010199966', firstNameAr: 'KPROOF-BED', lastNameAr: 'قارئ القروض', permissions: ['Finance.Loans.View'], proof: 'borrower-edit' });
  // The list is replaced by the PUT, so its members are sent back with the reader added.
  const fund = await fundOf('Loan');
  const members = (await must('Admin', 'GET', `/api/finance/funds/${fund.id}/access`)).map((a) => a.employeeId);
  if (!members.includes(id)) await must('Admin', 'PUT', `/api/finance/funds/${fund.id}/access`, { employeeIds: [...members, id] });
  return (await must('Admin', 'GET', `/api/employees/${id}/roles`)).map((r) => r.name);
}

/** `BenReader`: reads the families and the sponsorships, with no permission to export. */
export const ensureBenReader = () =>
  ensurePerson({ userName: 'kproof.benreader', nationalId: '29001010199977', firstNameAr: 'KPROOF-EXB', lastNameAr: 'قارئ الأسر والكفالات', permissions: ['Inventory.Beneficiaries.View', 'Beneficiaries.Sponsorships.View'], proof: 'ben-export' });

/** `KitReader`: reads every record of the kitchen, with no costs and no permission to export. */
export const ensureKitReader = () =>
  ensurePerson({
    userName: 'kproof.kitreader', nationalId: '29001010199999', firstNameAr: 'KPROOF-EXK', lastNameAr: 'قارئ المطبخ', proof: 'kit-export',
    permissions: ['Production', 'MaterialRequests', 'Deliveries', 'MaterialReturns', 'MaterialWriteOffs', 'Stock', 'MealDistributions', 'MealWaste'].map((p) => `Kitchen.${p}.View`),
  });

/** `LoansNoFund`: may read the loans and the funds, and is on no fund's access list. */
export const ensureLoansNoFund = () =>
  ensurePerson({ userName: 'kproof.loansnofund', nationalId: '29001010199955', firstNameAr: 'KPROOF-R2W5', lastNameAr: 'قارئ بلا صندوق', permissions: ['Finance.Loans.View', 'Finance.Funds.View'], proof: 'r2w5' });

/** `LoansNoAccess`: may read the loans but not the funds, and is on no fund's access list. */
export const ensureLoansNoAccess = () =>
  ensurePerson({ userName: 'kproof.loansnoaccess', nationalId: '29001010199944', firstNameAr: 'KPROOF-R2W5', lastNameAr: 'قارئ خارج الصندوق', permissions: ['Finance.Loans.View'], proof: 'r2w5' });
