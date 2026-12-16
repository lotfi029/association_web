// RETIRED (NOAPP, review 2026-12-16): this proof drove SE program orders (removed by SPN) and their approval; those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('prgw3.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// SE-3 web proof (orders, money in, delivery), through the real /login. Needs the API with SE-3.
//   0. API set-up (Admin): a KPROOF program in an existing fund the FinanceManager sees, an unearmarked sponsor's
//      commitment, a family with a one-time cash entry for today, and the sponsor's contribution (approved).
//   1. FinanceManager «المستحقات»: the row reads «من رصيد البرنامج»; picks it and prepares an order → «أوامر الصرف» shows it Prepared.
//   2. The preparer has «اعتماد»; the API refuses his approval (self-approval) - the Admin approves in the UI with an account
//      and a category → «معتمد», the line shows its expense.
//   3. Admin approves the expense through the API; the FinanceManager confirms «سُلّم» with a proof file → «مكتمل».
//   4. «التمويل»: money in / out / pool are on screen. No GUID, no Latin, on every step.
import { latinWords, launch, log, login, Proof, visibleGuids, visit } from './login.mjs';
import { api, must } from './api.mjs';

const proof = new Proof('prgw3');
const browser = await launch();
const tag = `KPROOF-PRG3W-${Date.now().toString(36)}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1]);
const clean = async (s, label) => {
  const words = await latinWords(s.page);
  proof.check(`Arabic-only: ${label}`, words.length === 0, words.join(', ') || 'none');
  const guids = await visibleGuids(s.page);
  proof.check(`no GUID: ${label}`, guids.length === 0, guids.join(', ') || 'none');
};
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const openProgram = async (s, id) => {
  await visit(s.page, `/finance/sponsorships?tab=programs&open=${id}`);
  const drawer = s.page.locator('app-program-drawer [role="dialog"]');
  await drawer.getByText(tag).first().waitFor({ timeout: 15000 });
  await s.page.waitForLoadState('networkidle');
  return drawer;
};
try {
  const today = cairoToday();
  const funds = await must('FinanceManager', 'GET', '/api/finance/funds');
  const fund = (funds.items ?? funds).find((f) => f.isActive !== false && (f.kind === 'General' || f.kind === 1)) ?? (funds.items ?? funds)[0];
  const accounts = await must('FinanceManager', 'GET', `/api/finance/lookups/accounts?fundId=${fund.id}`);
  const account = (accounts.items ?? accounts)[0];
  const sponsorId = (await must('Admin', 'POST', '/api/suppliers', { nameAr: `${tag} كافل`, supplierType: 'DonorIndividual',
    phone: `0100${String(Date.now()).slice(-7)}`, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF prgw3' })).id;
  const P = (await must('Admin', 'POST', '/api/finance/programs', { nameAr: tag, description: null, fundId: fund.id, startDate: `${today.slice(0, 7)}-01`,
    endDate: null, supportsCash: true, supportsGoods: false, allowsCashSubstitution: false, leadTimeDays: null, targetFamilies: null, monthlyBudget: null,
    eligibleCaseTypeIds: [], eligiblePriorityIds: [], maxMonthlyIncome: null, notes: 'KPROOF prgw3' })).id;
  const base = `/api/finance/programs/${P}`;
  await must('Admin', 'POST', `${base}/sponsors`, { sponsorSupplierId: sponsorId, kind: 'Fixed', monthlyAmount: 500, startMonth: `${today.slice(0, 7)}-01`,
    endMonth: null, isEarmarked: false, notes: null });
  await must('Admin', 'POST', `${base}/plan`, {});
  await must('Admin', 'POST', `${base}/activate`, {});
  const families = await must('Admin', 'GET', '/api/families?status=Active&page=0&pageSize=1');
  const familyRow = (families.items ?? families)[0];
  const enrollmentId = (await must('Admin', 'POST', `${base}/enrollments`, { familyId: familyRow.id, beneficiaryId: null, needLineId: null, waiting: false, notes: null, shares: [] })).id;
  await must('Admin', 'POST', `${base}/entries`, { enrollmentId, needLineId: null, kind: 'Cash', amount: 120, programItemId: null, quantity: null,
    startDate: today, endDate: null, frequency: 'OneTime', notes: null });
  const contributionId = (await must('Admin', 'POST', `${base}/contributions`, { supplierId: sponsorId, accountId: account.id, amount: 500, date: today,
    paymentMethod: null, reference: null, notes: 'KPROOF prgw3' })).id;
  await must('FinanceManager', 'POST', `/api/finance/transactions/${contributionId}/approve`, {});

  // 1. the due list → an order
  const fm = await login(browser, 'FinanceManager');
  let drawer = await openProgram(fm, P);
  await drawer.getByRole('tab', { name: 'المستحقات' }).click();
  const due = drawer.locator('[data-testid="due-rows"] tbody');
  await due.locator('tr').first().waitFor({ timeout: 15000 });
  await fm.page.waitForLoadState('networkidle');
  proof.check('row funded from the pool', (await due.innerText()).includes('من رصيد البرنامج'), (await due.innerText()).slice(0, 200));
  await due.locator('input[type="checkbox"]').first().check();
  await proof.step(fm, 'due row picked');
  await clean(fm, 'due tab');
  await drawer.getByRole('button', { name: /إعداد أمر صرف/ }).click();
  const orders = drawer.locator('[data-testid="program-orders"] tbody');
  await orders.getByText('مُعدّ').first().waitFor({ timeout: 15000 }).catch(() => {});
  await fm.page.waitForLoadState('networkidle');
  await proof.step(fm, 'order prepared');
  const orderText = await orders.innerText();
  proof.check('orders tab shows the prepared order', orderText.includes('PGO_'), orderText.slice(0, 200));
  await clean(fm, 'orders tab');
  const list = await must('FinanceManager', 'GET', `${base}/orders`);
  const orderId = (list.items ?? list)[0].id;
  const self = await api('FinanceManager', 'POST', `${base}/orders/${orderId}/approve`, { accountId: account.id, categoryId: null, paymentMethod: null, unitValues: null });
  proof.check('the preparer can\'t approve', self.status === 409 || self.status === 400, `${self.status} ${self.data?.title ?? ''}`);

  // 2. the Admin approves in the UI
  const ad = await login(browser, 'Admin');
  drawer = await openProgram(ad, P);
  await drawer.getByRole('tab', { name: 'أوامر الصرف' }).click();
  await drawer.locator('[data-testid="program-orders"] tbody').getByRole('button', { name: 'عرض' }).first().click();
  await drawer.locator('[data-testid="program-order-lines"]').waitFor({ timeout: 15000 });
  await drawer.getByRole('button', { name: 'اعتماد', exact: true }).click();
  const form = drawer.locator('[data-testid="approve-form"]');
  await form.waitFor({ timeout: 15000 });
  await ad.page.waitForLoadState('networkidle');
  await form.getByLabel('الحساب').selectOption(account.id);
  await ad.page.waitForLoadState('networkidle');
  const cat = form.getByLabel('تصنيف المصروف');
  await cat.selectOption({ label: 'مصروفات عامة' });
  const method = form.getByLabel('طريقة الدفع');
  const methodValue = await method.locator('option').nth(1).getAttribute('value');
  if (methodValue) await method.selectOption(methodValue);
  await proof.step(ad, 'approve form');
  await clean(ad, 'approve form');
  await drawer.getByRole('button', { name: 'اعتماد الأمر' }).click();
  await drawer.locator('[data-testid="approve-form"]').waitFor({ state: 'detached', timeout: 15000 })
    .catch(async () => log(`approve error: ${await drawer.locator('.inline-error').allInnerTexts()}`));
  await ad.page.waitForLoadState('networkidle');
  const detail = await must('Admin', 'GET', `${base}/orders/${orderId}`);
  proof.check('order approved, one pending expense', detail.order.status === 'Approved' && detail.lines[0].transactionStatus === 'PendingApproval',
    `${detail.order.status} / ${detail.lines[0].transactionStatus}`);
  await proof.step(ad, 'order approved');
  await clean(ad, 'approved order');
  await ad.context.close();

  // 3. pay, then confirm delivery with a proof
  await must('Admin', 'POST', `/api/finance/transactions/${detail.lines[0].transactionId}/approve`, {});
  drawer = await openProgram(fm, P);
  await drawer.getByRole('tab', { name: 'أوامر الصرف' }).click();
  await drawer.locator('[data-testid="program-orders"] tbody').getByRole('button', { name: 'عرض' }).first().click();
  const lines = drawer.locator('[data-testid="program-order-lines"]');
  await lines.waitFor({ timeout: 15000 });
  await lines.getByRole('button', { name: 'سُلّم' }).first().click();
  const dform = drawer.locator('[data-testid="delivery-form"]');
  await dform.locator('input[type="file"]').setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: PNG });
  await proof.step(fm, 'delivery form');
  await drawer.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await dform.waitFor({ state: 'detached', timeout: 15000 })
    .catch(async () => log(`delivery error: ${await drawer.locator('.inline-error').allInnerTexts()}`));
  await fm.page.waitForLoadState('networkidle');
  const after = await must('Admin', 'GET', `${base}/orders/${orderId}`);
  proof.check('delivered, order completed', after.lines[0].delivery === 'Delivered' && after.order.status === 'Completed', `${after.lines[0].delivery} / ${after.order.status}`);
  await proof.step(fm, 'delivered');
  await clean(fm, 'delivered order');

  // 4. funding
  await drawer.getByRole('tab', { name: 'التمويل' }).click();
  const fu = drawer.locator('[data-testid="program-funding"]');
  await fu.waitFor({ timeout: 15000 });
  await fm.page.waitForLoadState('networkidle');
  const fuText = await fu.innerText();
  proof.check('funding shows in 500, out 120, pool 380', fuText.includes('500') && fuText.includes('120') && fuText.includes('380'), fuText.slice(0, 200));
  await proof.step(fm, 'funding');
  await clean(fm, 'funding tab');
  await fm.context.close();
} catch (e) {
  proof.fail(`exception: ${e.message}`);
} finally {
  await browser.close();
  proof.finish();
  log(tag);
}
