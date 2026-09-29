// W10 live proof (docs/WEB-CHAIN-PLAN.md W10 — Finance 3, sponsorships), as Accountant, FinanceManager, KitchenAccountant
// and Admin through the real /login. The sponsorship is created, activated, paid, suspended and resumed in the UI by the
// Accountant; the FinanceManager approves the payments (through the API, as FinanceManager — never depending on
// RequireDifferentApprover, which another proof may toggle). KPROOF data: a fresh fixture (donor, beneficiary) plus this
// run's own General cash account. Every UI step records role, action, URL, /api/ statuses (no 403, no 5xx) and the
// visible-GUID check; the touched pages get the Latin-word check and the responsive sweep.
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w10');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer').first();
const field = (scope, label) => scope.locator('ams-field').filter({ has: scope.page().locator('label', { hasText: new RegExp(`^\\s*${label.replace(/[()]/g, '\\$&')}\\s*$`) }) }).first();
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const latin = async (session, label) => {
  const words = await latinWords(session.page);
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const pick = async (scope, search, optionText = search) => {
  await scope.locator('.ams-entity-picker__input').first().fill(search);
  const option = scope.locator('[role="option"]', { hasText: optionText }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
const res = (page, method, suffix) => page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.endsWith(suffix));
const tab = async (page, name) => {
  await drawer(page).getByRole('tab', { name }).click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
};
/** The payment form's account: search by name (the lookup answers ≤ 50 rows), then select it. */
const chooseAccount = async (page, payForm, name, id) => {
  await field(payForm, 'ابحث عن حساب').locator('input').fill(name);
  await page.waitForLoadState('networkidle');
  await payForm.locator(`option[value="${id}"]`).waitFor({ state: 'attached', timeout: 10000 });
  await field(payForm, 'حساب الاستلام').locator('select').selectOption(id);
};
/** yyyy-MM-dd + n months − 1 day (a monthly schedule of n installments). */
const monthsLater = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, d - 1)).toISOString().slice(0, 10);
};

try {
  // ─── data (API, KPROOF): the finance users (kitchen accountant scoped), this run's own General cash account ──────
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const fm = ff.tokens.financemanager;
  const acc = ff.tokens.accountant;
  const ka = ff.tokens.kitchenaccountant;
  const GEN = fin.FUND.general();
  const KIT = fin.FUND.kitchen();
  const tag = f.tag;
  const accountName = `KPROOF-خزينة كفالات W10 ${tag}`;
  const accountId = await fin.createAccount(fm, { nameAr: accountName, fundId: GEN, opening: 100 });
  const donorName = `KPROOF-متبرع ${tag}`;
  const beneficiaryName = `KPROOF-مستفيد ${tag}`;
  const start = lib.dayOffset(-20);
  const end = monthsLater(start, 3);
  log(`data ${tag}: account ${accountName}, donor ${donorName}, beneficiary ${beneficiaryName}, ${start} → ${end}`);

  // ─── Accountant: the list, then a monthly sponsorship created in the UI ──────────────────────────────────
  const acs = await login(browser, 'Accountant');
  await visit(acs.page, '/finance/sponsorships');
  await acs.page.locator('h1', { hasText: 'الكفالات' }).waitFor({ timeout: 10000 });
  await proof.step(acs, 'W10 sponsorships list', { expectUrl: '/finance/sponsorships' });
  await latin(acs, 'the sponsorships list');
  await proof.sweep(acs, 'w10-acc-list', { table: true });

  await acs.page.getByRole('button', { name: 'كفالة جديدة' }).click();
  const form = acs.page.locator('[data-testid="sponsorship-form"]');
  await form.waitFor();
  await pick(form.locator('ams-supplier-lookup-picker'), donorName);
  await pick(form.locator('app-finance-beneficiary-picker'), beneficiaryName);
  await field(form, 'المبلغ لكل فترة').locator('input').fill('1000');
  await field(form, 'الدورية').locator('select').selectOption('Monthly');
  await field(form, 'من').locator('input').fill(start);
  await field(form, 'إلى').locator('input').fill(end);
  if (await field(form, 'الصندوق').count()) await field(form, 'الصندوق').locator('select').selectOption(GEN);
  await field(form, 'الغرض (اختياري)').locator('input').fill(`KPROOF W10 كفالة شهرية ${tag}`);
  const [createRes] = await Promise.all([res(acs.page, 'POST', '/api/finance/sponsorships'), acs.page.getByRole('button', { name: 'إنشاء الكفالة' }).click()]);
  const spnId = (await createRes.json()).id;
  numbers.sponsorship = (await lib.api('GET', `/api/finance/sponsorships/${spnId}`, fm)).number;
  proof.check('W10 Accountant: «إنشاء الكفالة» → POST 201, a Draft opens in the drawer', createRes.status() === 201, numbers.sponsorship);
  await drawer(acs.page).locator('[data-testid="sponsorship-info"]').waitFor({ timeout: 10000 });
  await proof.step(acs, `W10 sponsorship ${numbers.sponsorship} created (Draft)`, { expectUrl: '/finance/sponsorships?open=' });
  await latin(acs, 'the Draft sponsorship drawer');

  // activate
  const [actRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${spnId}/activate`), drawer(acs.page).getByRole('button', { name: 'تفعيل وتوليد الجدول' }).click()]);
  await drawer(acs.page).locator('[data-testid="schedule"]').waitFor({ timeout: 10000 });
  const rows0 = await drawer(acs.page).locator('[data-testid="installment-row"]').count();
  proof.check('W10 Accountant: «تفعيل وتوليد الجدول» → 204; the schedule tab shows 3 monthly installments', actRes.status() === 204 && rows0 === 3, `${rows0} rows`);
  await proof.step(acs, `W10 ${numbers.sponsorship} activated`);
  await latin(acs, 'the schedule tab');
  await proof.sweep(acs, 'w10-acc-schedule', { drawer: '.ams-drawer' });

  // pay 1.5 periods
  await tab(acs.page, 'المدفوعات');
  const payForm = drawer(acs.page).locator('[data-testid="payment-form"]');
  await payForm.waitFor();
  await chooseAccount(acs.page, payForm, accountName, accountId);
  await field(payForm, 'المبلغ').locator('input').fill('1500');
  const [payRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${spnId}/payments`), drawer(acs.page).getByRole('button', { name: 'تسجيل الدفعة' }).click()]);
  const pay1 = (await payRes.json()).id;
  await drawer(acs.page).locator('[data-testid="payment-recorded"]').waitFor({ timeout: 10000 });
  await acs.page.waitForTimeout(500);
  const recorded = await text(drawer(acs.page).locator('[data-testid="payment-recorded"]'));
  const link = drawer(acs.page).locator('[data-testid="payment-link"]');
  const href = (await link.count()) ? await link.getAttribute('href') : null;
  const pay1Tx = await fin.txn(fm, pay1);
  numbers.payment1 = pay1Tx.number;
  proof.check('W10 Accountant: «تسجيل الدفعة» 1,500.00 → POST 201, a PendingApproval income, with a link to it',
    payRes.status() === 201 && pay1Tx.status === 'PendingApproval' && recorded.includes('بانتظار الاعتماد') && href === `/finance/transactions?open=${pay1}`,
    `${numbers.payment1} ${pay1Tx.status}; link ${href ? href.replace(pay1, '<payment id>') : 'none'}`);
  const pendingRow = await text(drawer(acs.page).locator('[data-testid="payment-row"]').first());
  proof.check('W10 Accountant: the pending payment reads «يُوزَّع عند الاعتماد»', pendingRow.includes('يُوزَّع عند الاعتماد'), pendingRow);
  await proof.step(acs, `W10 payment ${numbers.payment1} recorded`);
  await latin(acs, 'the payments tab');
  await proof.sweep(acs, 'w10-acc-payments', { drawer: '.ams-drawer' });

  // FinanceManager approves (API, as FinanceManager)
  await fin.approve(fm, pay1);
  const afterPay = await lib.api('GET', `/api/finance/sponsorships/${spnId}`, fm);
  log(`approved ${numbers.payment1}: installments ${afterPay.installments.map((i) => `${i.seqNo}:${i.paymentStatus}:${i.paidAmount}`).join(', ')}; totals expected ${afterPay.totals.expected}, received ${afterPay.totals.received}, remaining ${afterPay.totals.remaining}, overdue ${afterPay.totals.overdue}`);
  await acs.page.reload();
  await acs.page.waitForLoadState('networkidle');
  await tab(acs.page, 'جدول الاستحقاقات');
  const sch = await drawer(acs.page).locator('[data-testid="installment-row"]').allInnerTexts();
  proof.check('W10 Accountant: after approval the schedule shows installment 1 «مدفوع» (1,000.00) and 2 «مدفوع جزئيًا» (500.00)',
    sch[0]?.includes('مدفوع') && !sch[0]?.includes('جزئي') && sch[1]?.includes('مدفوع جزئيًا') && sch[1]?.includes('500.00'),
    sch.map((r) => r.replace(/\s+/g, ' ')).join(' | '));
  await tab(acs.page, 'الكفالة');
  const totals = await text(drawer(acs.page).locator('[data-testid="sponsorship-totals"]'));
  proof.check('W10 Accountant: totals expected 3,000.00 / received 1,500.00 / remaining 1,500.00', totals.includes('3,000.00') && totals.includes('1,500.00'), totals);
  await tab(acs.page, 'المدفوعات');
  const approvedRow = await text(drawer(acs.page).locator('[data-testid="payment-row"]').first());
  proof.check('W10 Accountant: the approved payment shows its allocation «على الأقساط: 1,500.00»', approvedRow.includes('على الأقساط: 1,500.00') && approvedRow.includes('معتمد'), approvedRow);
  await proof.step(acs, `W10 ${numbers.sponsorship} after approval`);
  await tab(acs.page, 'الكفالة');
  await proof.sweep(acs, 'w10-acc-info', { drawer: '.ams-drawer' });

  // suspend (from today) and resume
  const d = drawer(acs.page);
  await field(d.locator('[data-testid="sponsorship-suspend"]'), 'موقوفة من').locator('input').fill(lib.today());
  const [susRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${spnId}/suspend`), d.getByRole('button', { name: 'إيقاف مؤقت' }).click()]);
  await d.getByRole('button', { name: 'استئناف' }).waitFor({ timeout: 10000 });
  const suspended = await lib.api('GET', `/api/finance/sponsorships/${spnId}`, fm);
  const susText = await text(d.locator('[data-testid="sponsorship-info"]'));
  proof.check('W10 Accountant: «إيقاف مؤقت» → 204, status «موقوفة», the partly-paid future installment parked (remaining 0.00)',
    susRes.status() === 204 && suspended.status === 'Suspended' && susText.includes('موقوفة') && suspended.totals.remaining === 0,
    `status ${suspended.status}, remaining ${suspended.totals.remaining}, installments ${suspended.installments.map((i) => `${i.seqNo}:${i.state}`).join(',')}`);
  await proof.step(acs, `W10 ${numbers.sponsorship} suspended`);
  const [resRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${spnId}/resume`), d.getByRole('button', { name: 'استئناف' }).click()]);
  await d.locator('[data-testid="sponsorship-suspend"]').waitFor({ timeout: 10000 });
  const resumed = await lib.api('GET', `/api/finance/sponsorships/${spnId}`, fm);
  proof.check('W10 Accountant: «استئناف» → 204, Active again, remaining back to 1,500.00', resRes.status() === 204 && resumed.status === 'Active' && resumed.totals.remaining === 1500,
    `status ${resumed.status}, remaining ${resumed.totals.remaining}`);
  await proof.step(acs, `W10 ${numbers.sponsorship} resumed`);

  // overpay under Reject → the Arabic 409
  await tab(acs.page, 'إعدادات الكافل');
  await d.locator('[data-testid="sponsor-settings"]').waitFor({ timeout: 10000 });
  const settings0 = await text(d.locator('[data-testid="sponsor-settings"]'));
  await field(d, 'الدفع الزائد').locator('select').selectOption('Reject');
  const [setRes] = await Promise.all([res(acs.page, 'PUT', '/settings'), d.getByRole('button', { name: 'حفظ لهذا الكافل' }).click()]);
  await acs.page.waitForTimeout(400);
  const settings1 = await text(d.locator('[data-testid="sponsor-settings"]'));
  proof.check('W10 Accountant: «إعدادات الكافل» first reads «الافتراضي العام»; saving Reject → PUT 204 and «مخصص»',
    settings0.includes('الافتراضي العام') && setRes.status() === 204 && settings1.includes('رفض الزيادة') && settings1.includes('مخصص'), `${settings0} → ${settings1}`);
  await latin(acs, 'the sponsor settings tab');
  await proof.sweep(acs, 'w10-acc-settings', { drawer: '.ams-drawer' });
  await tab(acs.page, 'المدفوعات');
  await chooseAccount(acs.page, payForm, accountName, accountId);
  await field(payForm, 'المبلغ').locator('input').fill('1600');
  const [overRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${spnId}/payments`), d.getByRole('button', { name: 'تسجيل الدفعة' }).click()]);
  const overBody = await overRes.json().catch(() => ({}));
  await d.locator('[data-testid="payment-error"]').waitFor({ timeout: 8000 });
  const overMsg = await text(d.locator('[data-testid="payment-error"]'));
  proof.check('W10 Accountant: 1,600.00 on 1,500.00 remaining under Reject → 409 Sponsorship.Overpaid with the Arabic message',
    overRes.status() === 409 && overBody.title === 'Sponsorship.Overpaid' && overMsg.includes('أكبر من المتبقي'), `${overRes.status()} ${overBody.title}: «${overMsg}»`);
  await proof.step(acs, 'W10 overpay under Reject');
  await latin(acs, 'the Overpaid message');

  // under Credit → accepted, approved, credit shown
  await tab(acs.page, 'إعدادات الكافل');
  await d.locator('[data-testid="sponsor-settings"]').waitFor({ timeout: 10000 });
  await field(d, 'الدفع الزائد').locator('select').selectOption('Credit');
  const [setRes2] = await Promise.all([res(acs.page, 'PUT', '/settings'), d.getByRole('button', { name: 'حفظ لهذا الكافل' }).click()]);
  await acs.page.waitForTimeout(400);
  await tab(acs.page, 'المدفوعات');
  await chooseAccount(acs.page, payForm, accountName, accountId);
  await field(payForm, 'المبلغ').locator('input').fill('1600');
  const [creditRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${spnId}/payments`), d.getByRole('button', { name: 'تسجيل الدفعة' }).click()]);
  const pay2 = (await creditRes.json()).id;
  numbers.payment2 = (await fin.txn(fm, pay2)).number;
  proof.check('W10 Accountant: under Credit (PUT 204) the same 1,600.00 → POST 201', setRes2.status() === 204 && creditRes.status() === 201, numbers.payment2);
  await fin.approve(fm, pay2);
  await acs.page.reload();
  await acs.page.waitForLoadState('networkidle');
  const credit = d.locator('[data-testid="sponsorship-credit"]');
  await credit.waitFor({ timeout: 10000 });
  const creditText = await text(credit);
  const afterCredit = await lib.api('GET', `/api/finance/sponsorships/${spnId}`, fm);
  proof.check('W10 Accountant: after approval the drawer shows «رصيد دائن على الكفالة: 100.00»', creditText.includes('100.00') && afterCredit.totals.credit === 100,
    `credit ${afterCredit.totals.credit}, received ${afterCredit.totals.received}, remaining ${afterCredit.totals.remaining}`);
  await tab(acs.page, 'المدفوعات');
  const creditRow = await text(d.locator('[data-testid="payment-row"]', { hasText: numbers.payment2 }).first());
  proof.check('W10 Accountant: the second payment shows «على الأقساط: 1,500.00، رصيد دائن: 100.00»', creditRow.includes('رصيد دائن: 100.00') && creditRow.includes('على الأقساط: 1,500.00'), creditRow);
  await proof.step(acs, `W10 payment ${numbers.payment2} with credit`);

  // filters: overdueOnly and the sponsor filter
  await visit(acs.page, '/finance/sponsorships');
  await acs.page.locator('[data-testid="sponsorship-filters"] ams-supplier-lookup-picker .ams-entity-picker__input').waitFor();
  await pick(acs.page.locator('[data-testid="sponsorship-filters"] ams-supplier-lookup-picker'), donorName);
  await acs.page.waitForLoadState('networkidle');
  await acs.page.waitForTimeout(400);
  const filtered = await text(acs.page.locator('main').first());
  proof.check('W10 Accountant: the sponsor filter lists this run\'s sponsorship', filtered.includes(numbers.sponsorship), numbers.sponsorship);
  await acs.page.locator('[data-testid="overdue-only"]').check();
  await acs.page.waitForLoadState('networkidle');
  await acs.page.waitForTimeout(400);
  const overdueCall = acs.net.filter((c) => c.path.startsWith('/api/finance/sponsorships?') && c.path.includes('overdueOnly=true')).pop();
  proof.check('W10 Accountant: «المتأخرة فقط» sends overdueOnly=true (the fully paid sponsorship drops out)',
    !!overdueCall && overdueCall.status === 200 && !(await text(acs.page.locator('main').first())).includes(numbers.sponsorship), overdueCall ? `${overdueCall.status}` : 'no call');
  await proof.step(acs, 'W10 list filters');
  await acs.context.close();

  // ─── KitchenAccountant: a sponsor with a Kitchen and a General sponsorship → settings 404 (FIN-FIX-1 C2) ──────
  const mixed = (await lib.api('POST', '/api/suppliers', f.tokens.admin, {
    nameAr: `KPROOF-كافل مختلط W10 ${tag}`, nameEn: null, supplierType: 'DonorIndividual', phone: null, email: null, address: null,
    contactPerson: null, taxNumber: null, notes: 'KPROOF W10' })).id;
  const mk = async (fundId) => (await lib.api('POST', '/api/finance/sponsorships', fm, {
    sponsorSupplierId: mixed, beneficiaryId: f.ids.beneficiary, fundId, categoryId: null, amount: 200, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: lib.today(), endDate: monthsLater(lib.today(), 2), purpose: `KPROOF W10 ${tag}`, notes: null }, [201])).id;
  const kitchenSpn = await mk(KIT);
  const generalSpn = await mk(GEN);
  const kaApi = await lib.request('GET', `/api/finance/sponsors/${mixed}/settings`, { token: ka });
  const kaApiGeneral = await lib.request('GET', `/api/finance/sponsors/${f.ids.donor}/settings`, { token: ka });
  const kas = await login(browser, 'KitchenAccountant');
  await visit(kas.page, `/finance/sponsorships?open=${kitchenSpn}`);
  await drawer(kas.page).locator('[data-testid="sponsorship-info"]').waitFor({ timeout: 10000 });
  await tab(kas.page, 'إعدادات الكافل');
  const denied = drawer(kas.page).locator('[data-testid="sponsor-settings-denied"]');
  const deniedShown = await denied.waitFor({ timeout: 8000 }).then(() => true, () => false);
  const settingsCall = kas.net.filter((c) => c.path.endsWith(`/sponsors/${mixed}/settings`)).pop();
  if (kaApi.status === 200) {
    proof.check('W10 FINDING (FIN-FIX-1 C2 not in the API target): the kitchen-only accountant READ a sponsor\'s settings although one of its sponsorships is General', false, `GET → ${kaApi.status}`);
  } else {
    proof.check('W10 KitchenAccountant: a sponsor with a General sponsorship → settings 404 (never 403), the drawer says so in Arabic',
      kaApi.status === 404 && kaApiGeneral.status === 404 && deniedShown && settingsCall?.status === 404,
      `API ${kaApi.status} ${kaApi.data?.title ?? ''} «${kaApi.data?.detail ?? ''}»; General-only sponsor ${kaApiGeneral.status}; UI «${deniedShown ? await text(denied) : 'not shown'}»`);
  }
  await proof.step(kas, 'W10 KitchenAccountant sponsor settings (C2)');
  await latin(kas, 'the denied sponsor settings');
  await proof.sweep(kas, 'w10-ka-settings-denied', { drawer: '.ams-drawer' });
  await visit(kas.page, `/finance/sponsorships?open=${generalSpn}`);
  const notIn = drawer(kas.page).locator('[data-testid="not-in-scope"]');
  await notIn.waitFor({ timeout: 8000 });
  proof.check('W10 KitchenAccountant: a General sponsorship by URL reads «غير موجود»', (await text(notIn)).includes('غير موجود'), await text(notIn));
  await proof.step(kas, 'W10 KitchenAccountant General sponsorship by URL');
  await kas.context.close();

  // ─── Admin: the beneficiary and supplier «الكفالات» tabs ──────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  await visit(adm.page, `/beneficiaries/list?open=${f.ids.beneficiary}`);
  await drawer(adm.page).getByRole('tab', { name: 'الكفالات' }).waitFor({ timeout: 10000 });
  await tab(adm.page, 'الكفالات');
  const benTab = drawer(adm.page).locator('[data-testid="beneficiary-sponsorships"]');
  await benTab.waitFor({ timeout: 10000 });
  const benText = await text(benTab);
  proof.check('W10 Admin: the beneficiary drawer\'s «الكفالات» tab lists the sponsorship with its sponsor', benText.includes(numbers.sponsorship) && benText.includes(donorName), benText.slice(0, 200));
  await proof.step(adm, 'W10 beneficiary «الكفالات» tab');
  await latin(adm, 'the beneficiary sponsorships tab');
  await proof.sweep(adm, 'w10-admin-beneficiary-tab', { drawer: '.ams-drawer' });

  await visit(adm.page, `/suppliers/list?open=${f.ids.donor}`);
  await drawer(adm.page).getByRole('tab', { name: 'الكفالات' }).waitFor({ timeout: 10000 });
  await tab(adm.page, 'الكفالات');
  const supTab = drawer(adm.page).locator('[data-testid="supplier-sponsorships"]');
  await supTab.waitFor({ timeout: 10000 });
  const supSettings = drawer(adm.page).locator('[data-testid="sponsor-settings"]');
  await supSettings.waitFor({ timeout: 10000 });
  const supText = await text(supTab);
  const supSet = await text(supSettings);
  proof.check('W10 Admin: the supplier drawer\'s «الكفالات» tab lists the sponsorship; «إعدادات الكافل» shows Credit «مخصص»',
    supText.includes(numbers.sponsorship) && supText.includes(beneficiaryName) && supSet.includes('رصيد دائن') && supSet.includes('مخصص'), `${supText.slice(0, 120)} | ${supSet}`);
  await proof.step(adm, 'W10 supplier «الكفالات» tab');
  await latin(adm, 'the supplier sponsorships tab');
  await proof.sweep(adm, 'w10-admin-supplier-tab', { drawer: '.ams-drawer' });
  // a vendor gets no «الكفالات» tab
  await visit(adm.page, `/suppliers/list?open=${f.ids.vendor}`);
  await drawer(adm.page).getByRole('tab', { name: 'البيانات' }).waitFor({ timeout: 10000 });
  proof.check('W10 Admin: a vendor\'s drawer has no «الكفالات» tab', (await drawer(adm.page).getByRole('tab', { name: 'الكفالات' }).count()) === 0, 'vendor');
  await proof.step(adm, 'W10 vendor drawer');

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────
  for (const path of ['/employees', '/leaves', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
  }
  await adm.context.close();
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
