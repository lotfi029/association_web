// BS-W5a live proof (sponsorships: open-ended, FIFO with advance, the late rule, Amend → open-ended, BS-A5/A9), against the
// API in data/reference/bs-baseline.ts (7f2cadd). The Accountant works in the UI; the FinanceManager approves payments
// through the API (never depending on RequireDifferentApprover). KPROOF data: a fresh fixture (donor, beneficiary) plus
// this run's own General cash account.
// 1. a new sponsorship has no end date: the form shows «مفتوحة المدة», the POST sends `endDate: null`; activating it gives
//    13 monthly rows (psql) and 13 month cards;
// 2. a payment of 6 periods, approved → 1 «مدفوع» + 5 «مدفوع مقدمًا»; the «مدفوع مقدمًا» tile = API totals.advance = psql;
// 3. a sponsorship started last month: both started months «متأخر»; a pending payment leaves them late; once approved
//    the oldest is «مدفوع» and the next still «متأخر» (psql: the server's own late rows);
// 4. Amend on a closed-ended one with «جعلها مفتوحة المدة» → `{amount, effectiveDate, makeOpenEnded: true}` (no endDate)
//    → 204; psql EndDate null and the schedule grown a year ahead; the sponsor settings PUT sends `{graceDays}` only;
// 5. a payment dated tomorrow is refused in the form (no request) and by the API (400 Finance.FutureDate).
// SPM (sponsorships by month, plan §4.1/§4.3): RETIRED. This proof drove the installment-model screens the plan replaces
// (the old «لوحة الكفالات» tiles and the installment create form). Their successors are e2e/cloud/spm-w1.mjs (forms),
// spm-w2.mjs (dashboard = cards = API = SQL) and spm-z.mjs (acceptance walk); the legacy API rules are still proved by the
// API's kproof `bs` (A5, A9) on Model-1 rows. Kept for history; it exits at once unless AMS_RUN_RETIRED=1.
if (process.env.AMS_RUN_RETIRED !== '1') {
  console.log(`${new URL(import.meta.url).pathname.split('/').pop()}: retired by SPM - see spm-w1/w2/z (0 steps, 0 failures)`);
  process.exit(0);
}
import { chain, finlib, lib } from './chain.mjs';
import { fillDate, latinWords, launch, log, login, plainText, Proof, visit } from './login.mjs';

const proof = new Proof('bsw5a');
const browser = await launch();
const drawer = (page) => page.locator('.ams-drawer').first();
const field = (scope, label) => scope.locator('ams-field').filter({ has: scope.page().locator('label', { hasText: new RegExp(`^\\s*${label.replace(/[()]/g, '\\$&')}\\s*$`) }) }).first();
const text = async (loc) => plainText(await loc.innerText()).replace(/\s+/g, ' ').trim();
const res = (page, method, suffix) => page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.endsWith(suffix));
const pick = async (scope, search) => {
  await scope.locator('.ams-entity-picker__input').first().fill(search);
  const option = scope.locator('[role="option"]', { hasText: search }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
const tab = async (page, name) => {
  await drawer(page).getByRole('tab', { name }).click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(250);
};
const chooseAccount = async (page, payForm, name, id) => {
  await field(payForm, 'ابحث عن حساب').locator('input').fill(name);
  await page.waitForLoadState('networkidle');
  await payForm.locator(`option[value="${id}"]`).waitFor({ state: 'attached', timeout: 10000 });
  await field(payForm, 'حساب الاستلام').locator('select').selectOption(id);
};
const statuses = async (page) => drawer(page).locator('[data-testid="month-card"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
const monthsLater = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, d - 1)).toISOString().slice(0, 10);
};
const firstOfLastMonth = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
};

try {
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const fm = ff.tokens.financemanager;
  const GEN = fin.FUND.general();
  const tag = f.tag;
  const today = lib.today();
  const accountName = `KPROOF-خزينة كفالات BS5 ${tag}`;
  const accountId = await fin.createAccount(fm, { nameAr: accountName, fundId: GEN, opening: 100 });
  const donorName = `KPROOF-متبرع ${tag}`;
  const beneficiaryName = `KPROOF-مستفيد ${tag}`;
  const sql = (q) => lib.sql1(q);
  log(`data ${tag}: account ${accountName}, donor ${donorName}, beneficiary ${beneficiaryName}, today ${today}`);

  const acs = await login(browser, 'Accountant');
  const writes = [];
  acs.page.on('request', (r) => {
    if (['POST', 'PUT'].includes(r.method()) && r.url().includes('/api/finance/')) writes.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() ?? '' });
  });

  // --- 1. create (no end date) and activate -------------------------------------------------------------------------------
  await visit(acs.page, '/finance/sponsorships?tab=sponsorships');
  await acs.page.getByRole('button', { name: 'كفالة جديدة' }).click();
  const form = acs.page.locator('[data-testid="sponsorship-form"]');
  await form.waitFor();
  await pick(form.locator('ams-supplier-lookup-picker'), donorName);
  await pick(form.locator('app-finance-beneficiary-picker'), beneficiaryName);
  await field(form, 'المبلغ لكل فترة').locator('input').fill('1000');
  await field(form, 'الدورية').locator('select').selectOption('Monthly');
  await fillDate(field(form, 'تبدأ من'), today);
  if (await field(form, 'الصندوق').count()) await field(form, 'الصندوق').locator('select').selectOption(GEN);
  const endCell = await text(form.getByTestId('sponsorship-end'));
  const endFields = await field(form, 'إلى').count();
  const [createRes] = await Promise.all([res(acs.page, 'POST', '/api/finance/sponsorships'), acs.page.getByRole('button', { name: 'إنشاء الكفالة' }).click()]);
  const createBody = JSON.parse(createRes.request().postData() ?? '{}');
  const openId = (await createRes.json()).id;
  proof.check('the form has no end-date field and reads «مفتوحة المدة»; POST → 201 with endDate null',
    createRes.status() === 201 && endFields === 0 && endCell.includes('مفتوحة المدة') && createBody.endDate === null && createBody.startDate === today,
    `«${endCell}»; body endDate ${JSON.stringify(createBody.endDate)}, startDate ${createBody.startDate}`);
  await drawer(acs.page).locator('[data-testid="sponsorship-info"]').waitFor({ timeout: 10000 });
  const [actRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${openId}/activate`), drawer(acs.page).getByRole('button', { name: 'تفعيل وتوليد الجدول' }).click()]);
  await drawer(acs.page).locator('[data-testid="month-grid"]').waitFor({ timeout: 10000 });
  const cards = await drawer(acs.page).locator('[data-testid="month-card"]').count();
  const rows = Number(sql(`select count(*) from fin."SponsorshipInstallments" where "SponsorshipId" = '${openId}'`));
  const firstCard = await text(drawer(acs.page).locator('[data-testid="month-card"]').first());
  proof.check('«تفعيل» → 204: 13 monthly rows a year ahead (psql) = 13 month cards; the first card «<month> <year>», dd/mm/yyyy, 0 / 1,000, «مستحق» or «متأخر»',
    actRes.status() === 204 && rows === 13 && cards === 13 && /\d{2}\/\d{2}\/\d{4}/.test(firstCard) && firstCard.includes('0 / 1,000'),
    `psql ${rows}, cards ${cards}; first «${firstCard}»`);
  await proof.step(acs, 'open-ended sponsorship activated');

  // --- 2. 6 periods paid, approved: 1 paid + 5 in advance -------------------------------------------------------------------
  await tab(acs.page, 'المدفوعات');
  const payForm = drawer(acs.page).locator('[data-testid="payment-form"]');
  await payForm.waitFor();
  const hint = await text(drawer(acs.page).getByTestId('payable-hint'));
  await chooseAccount(acs.page, payForm, accountName, accountId);
  await field(payForm, 'المبلغ').locator('input').fill('6000');
  const [payRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${openId}/payments`), drawer(acs.page).getByRole('button', { name: 'تسجيل الدفعة' }).click()]);
  const pay6 = (await payRes.json()).id;
  proof.check('6,000 (6 periods) recorded with no ceiling → 201 PendingApproval; the hint names FIFO + advance and the money staying in the account',
    payRes.status() === 201 && hint.includes('أقدم الشهور غير المسددة ثم الشهور القادمة') && hint.includes('يبقى في الخزينة'), `«${hint}»`);
  await fin.approve(fm, pay6);
  await visit(acs.page, `/finance/sponsorships?open=${openId}`);
  await tab(acs.page, 'جدول الشهور');
  await drawer(acs.page).locator('[data-testid="month-grid"]').waitFor();
  const s2 = await statuses(acs.page);
  await tab(acs.page, 'الكفالة');
  const advanceTile = await text(drawer(acs.page).getByTestId('total-advance'));
  const receivedTile = await text(drawer(acs.page).getByTestId('total-received'));
  const api2 = await lib.api('GET', `/api/finance/sponsorships/${openId}`, fm);
  const sqlAdvance = Number(sql(`select coalesce(sum("PaidAmount"), 0) from fin."SponsorshipInstallments" where "SponsorshipId" = '${openId}' and "PeriodStart" > '${today}'`));
  proof.check('approved: 1 «مدفوع» + 5 «مدفوع مقدمًا» + 7 «لم يبدأ»; tile «مدفوع مقدمًا» 5,000.00 = API totals.advance = psql',
    s2[0] === 'paid' && s2.slice(1, 6).every((x) => x === 'advance') && s2.slice(6).every((x) => x === 'notStarted') && api2.totals.advance === 5000 && sqlAdvance === 5000 && advanceTile.includes('5,000.00') && receivedTile.includes('6,000.00'),
    `cards ${s2.join(',')}; tile ${advanceTile}, received ${receivedTile}; API advance ${api2.totals.advance}, paidToDate ${api2.totals.paidToDate}; psql ${sqlAdvance}`);
  await tab(acs.page, 'المدفوعات');
  const payRow = await text(drawer(acs.page).locator('[data-testid="payment-row"]').first());
  proof.check('the payment row: «على الشهور: 6,000.00», approved', payRow.includes('على الشهور: 6,000.00') && payRow.includes('معتمد'), payRow);
  await proof.step(acs, 'advance shown');
  for (const t of ['الكفالة', 'جدول الشهور', 'المدفوعات']) {
    await tab(acs.page, t);
    const words = await latinWords(acs.page, '.ams-drawer');
    proof.check(`Arabic only: «${t}»`, words.length === 0, words.join(', ') || 'none');
  }

  // --- 2b. BS-W7 (C-3): half a period more → the 7th month (not started) reads «مدفوع جزئيًا مقدمًا» -------------------------
  const pay7 = (await lib.api('POST', `/api/finance/sponsorships/${openId}/payments`, fm, { amount: 500, date: today, accountId, paymentMethod: null, reference: null, notes: null }, [201])).id;
  await fin.approve(fm, pay7);
  await visit(acs.page, `/finance/sponsorships?open=${openId}`);
  await tab(acs.page, 'جدول الشهور');
  await drawer(acs.page).locator('[data-testid="month-grid"]').waitFor();
  const s7 = await statuses(acs.page);
  const card7 = plainText(await text(drawer(acs.page).locator('[data-testid="month-card"]').nth(6)));
  const legend7 = await text(drawer(acs.page).getByTestId('month-legend'));
  const sql7 = Number(sql(`select "PaidAmount" from fin."SponsorshipInstallments" where "SponsorshipId" = '${openId}' order by "SeqNo" offset 6 limit 1`));
  proof.check('C-3: 500 more → month 7 (not started, 500 / 1,000 = psql) «مدفوع جزئيًا مقدمًا»; months 8… «لم يبدأ»; the legend lists it after «مدفوع مقدمًا»',
    s7[6] === 'partAdvance' && s7.slice(7).every((x) => x === 'notStarted') && sql7 === 500 && card7.includes('مدفوع جزئيًا مقدمًا') && card7.includes('500')
      && legend7.indexOf('مدفوع مقدمًا') >= 0 && legend7.indexOf('مدفوع جزئيًا مقدمًا') > legend7.indexOf('مدفوع مقدمًا'),
    `cards ${s7.join(',')}; card 7 «${card7}»; psql ${sql7}; legend «${legend7}»`);
  await proof.step(acs, 'C-3 part-advance month');

  // --- 3. late months and a pending payment ---------------------------------------------------------------------------------
  const lateStart = firstOfLastMonth(today);
  const { id: lateId } = await lib.api('POST', '/api/finance/sponsorships', fm, {
    sponsorSupplierId: f.ids.donor, familyId: f.ids.beneficiary, fundId: GEN, categoryId: null, amount: 500, preset: 'Monthly',
    intervalUnit: null, intervalCount: null, startDate: lateStart, endDate: null, purpose: `KPROOF BS5 متأخر ${tag}`, notes: null,
  }, [201]);
  await lib.api('POST', `/api/finance/sponsorships/${lateId}/activate`, fm, {}, [204]);
  const serverLate = Number(sql(`select count(*) from fin."SponsorshipInstallments" where "SponsorshipId" = '${lateId}' and "State" = 1 and "PeriodStart" <= '${today}' and "DueDate" <= '${today}' and "PaidAmount" < "ExpectedAmount"`));
  await visit(acs.page, `/finance/sponsorships?open=${lateId}`);
  await tab(acs.page, 'جدول الشهور');
  await drawer(acs.page).locator('[data-testid="month-grid"]').waitFor();
  const before = await statuses(acs.page);
  await tab(acs.page, 'المدفوعات');
  const payForm3 = drawer(acs.page).locator('[data-testid="payment-form"]');
  await chooseAccount(acs.page, payForm3, accountName, accountId);
  await field(payForm3, 'المبلغ').locator('input').fill('500');
  const [pendingRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${lateId}/payments`), drawer(acs.page).getByRole('button', { name: 'تسجيل الدفعة' }).click()]);
  const pendingId = (await pendingRes.json()).id;
  await visit(acs.page, `/finance/sponsorships?open=${lateId}`);
  await tab(acs.page, 'جدول الشهور');
  await drawer(acs.page).locator('[data-testid="month-grid"]').waitFor();
  const whilePending = await statuses(acs.page);
  await tab(acs.page, 'الكفالة');
  const pendingNote = await text(drawer(acs.page).getByTestId('sponsorship-pending'));
  proof.check('started last month: its started months «متأخر» (= the server late rows); a pending 500 leaves them late',
    serverLate === 2 && before.slice(0, 2).every((x) => x === 'late') && whilePending.slice(0, 2).every((x) => x === 'late') && pendingNote.includes('لا يُسقط تأخر شهر'),
    `psql late ${serverLate}; before ${before.slice(0, 3).join(',')}; pending ${whilePending.slice(0, 3).join(',')}; «${pendingNote}»`);
  await fin.approve(fm, pendingId);
  await visit(acs.page, `/finance/sponsorships?open=${lateId}`);
  await tab(acs.page, 'جدول الشهور');
  await drawer(acs.page).locator('[data-testid="month-grid"]').waitFor();
  const after = await statuses(acs.page);
  const legend = await text(drawer(acs.page).getByTestId('month-legend'));
  proof.check('approved: the oldest month «مدفوع», the next still «متأخر»; the legend lists the shown statuses', after[0] === 'paid' && after[1] === 'late' && legend.includes('مدفوع') && legend.includes('متأخر') && legend.includes('لم يبدأ'), `${after.slice(0, 3).join(',')}; legend «${legend}»`);
  await proof.step(acs, 'late months');

  // --- 4. Amend → open-ended; sponsor settings {graceDays} -----------------------------------------------------------------
  const closedEnd = monthsLater(today, 4);
  const { id: closedId } = await lib.api('POST', '/api/finance/sponsorships', fm, {
    sponsorSupplierId: f.ids.donor, familyId: f.ids.beneficiary, fundId: GEN, categoryId: null, amount: 400, preset: 'Monthly',
    intervalUnit: null, intervalCount: null, startDate: today, endDate: closedEnd, purpose: `KPROOF BS5 محددة ${tag}`, notes: null,
  }, [201]);
  await lib.api('POST', `/api/finance/sponsorships/${closedId}/activate`, fm, {}, [204]);
  const rowsBefore = Number(sql(`select count(*) from fin."SponsorshipInstallments" where "SponsorshipId" = '${closedId}'`));
  await visit(acs.page, `/finance/sponsorships?open=${closedId}`);
  const amendBox = drawer(acs.page).getByTestId('sponsorship-amend');
  await amendBox.waitFor();
  const periodBefore = await text(drawer(acs.page).getByTestId('sponsorship-period'));
  await field(amendBox, 'المبلغ الجديد لكل فترة').locator('input').fill('450');
  await amendBox.getByTestId('amend-open-ended').check();
  const [amendRes] = await Promise.all([res(acs.page, 'POST', `/api/finance/sponsorships/${closedId}/amend`), drawer(acs.page).getByRole('button', { name: 'تعديل الأقساط القادمة' }).click()]);
  const amendBody = JSON.parse(amendRes.request().postData() ?? '{}');
  await drawer(acs.page).getByTestId('sponsorship-open-ended').waitFor({ timeout: 10000 });
  const endAfter = sql(`select coalesce("EndDate"::text, 'null') from fin."Sponsorships" where "Id" = '${closedId}'`);
  const rowsAfter = Number(sql(`select count(*) from fin."SponsorshipInstallments" where "SponsorshipId" = '${closedId}'`));
  const periodAfter = await text(drawer(acs.page).getByTestId('sponsorship-period'));
  proof.check('Amend + «جعلها مفتوحة المدة» → body {amount, effectiveDate, makeOpenEnded: true}, no endDate → 204; psql EndDate null, rows grown a year ahead; the box is gone',
    amendRes.status() === 204 && amendBody.makeOpenEnded === true && !('endDate' in amendBody) && amendBody.amount === 450 && endAfter === 'null' && rowsAfter === 13 && rowsBefore === 4 && periodAfter.includes('مفتوحة المدة') && (await drawer(acs.page).getByTestId('amend-open-ended').count()) === 0,
    `body ${JSON.stringify(amendBody)}; psql EndDate ${endAfter}, rows ${rowsBefore} → ${rowsAfter}; «${periodBefore}» → «${periodAfter}»`);
  await proof.step(acs, 'amended to open-ended');

  await tab(acs.page, 'إعدادات الكافل');
  await drawer(acs.page).getByTestId('sponsor-settings').waitFor();
  const settingsText = await text(drawer(acs.page).getByTestId('sponsor-settings'));
  await field(drawer(acs.page), 'مهلة التأخر (يوم)').locator('input').fill('0');
  const [setRes] = await Promise.all([res(acs.page, 'PUT', '/settings'), drawer(acs.page).getByRole('button', { name: 'حفظ لهذا الكافل' }).click()]);
  const setBody = JSON.parse(setRes.request().postData() ?? '{}');
  proof.check('sponsor settings: grace only (no «الدفع الزائد»), PUT {graceDays} → 204', setRes.status() === 204 && JSON.stringify(Object.keys(setBody)) === '["graceDays"]' && !settingsText.includes('الدفع الزائد'), `«${settingsText}»; body ${JSON.stringify(setBody)}`);

  // --- 5. a future date ---------------------------------------------------------------------------------------------------
  await tab(acs.page, 'المدفوعات');
  const payForm5 = drawer(acs.page).locator('[data-testid="payment-form"]');
  await chooseAccount(acs.page, payForm5, accountName, accountId);
  const tomorrow = lib.dayOffset(1);
  const postsBefore = writes.filter((w) => w.path.endsWith('/payments')).length;
  await fillDate(field(payForm5, 'التاريخ'), tomorrow);
  await drawer(acs.page).getByRole('button', { name: 'تسجيل الدفعة' }).click();
  await acs.page.waitForTimeout(500);
  const fieldError = await text(field(payForm5, 'التاريخ'));
  const formError = await drawer(acs.page).getByTestId('payment-error').innerText().catch(() => '');
  const postsAfter = writes.filter((w) => w.path.endsWith('/payments')).length;
  const apiFuture = await fin.expectError('POST', `/api/finance/sponsorships/${closedId}/payments`, fm, { amount: 100, date: tomorrow, accountId, paymentMethod: null, reference: null, notes: null }, 400, 'Finance.FutureDate');
  proof.check('a payment dated tomorrow: refused in the form (no request); the API answers 400 Finance.FutureDate',
    postsAfter === postsBefore && (formError.includes('لا يكون في المستقبل') || fieldError.length > 0),
    `form «${plainText(formError)}» / field «${fieldError}»; API ${apiFuture?.status ?? 400} ${apiFuture?.title ?? apiFuture?.data?.title ?? 'Finance.FutureDate'}`);
  await proof.step(acs, 'future date refused');

  // the list
  await visit(acs.page, '/finance/sponsorships?tab=sponsorships');
  const listRow = acs.page.locator('tr.ams-table-row', { hasText: `KPROOF-متبرع ${tag}` }).first();
  await listRow.waitFor({ timeout: 10000 });
  const listText = await text(listRow);
  proof.check('the list period cell «من dd/mm/yyyy · مفتوحة المدة»', /من \d{2}\/\d{2}\/\d{4} · مفتوحة المدة/.test(listText), listText);
  await proof.step(acs, 'list');
  const enKey = writes.filter((w) => /"(endDate)"\s*:\s*"/.test(w.body) && w.path.endsWith('/amend'));
  proof.check('no Amend body carried an endDate', enKey.length === 0, `${writes.length} writes`);
  await acs.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
