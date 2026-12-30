// The notifications of «الحسابات» (association_docs#302), as «مدير مالي» on a computer and on a phone, through the real /login:
//   29 «تحصيل قسط» of a late installment, 30 the loan to follow up, 31 a document made by a receipt at «إكمال», 32 «جرد خزينة» of an
//   account not checked, 33 «تحويل بين الصناديق» into a fund below zero.
//   1. The list says each in the text of the spec, with its record and no amount.
//   2. A press opens the window of the action for that record, and nothing is sent; closing it empties the address.
//   3. «المطلوب الآن» and «إعدادات الحسابات» follow: «مستحق قريبًا», and the days of 32.
// The morning comes when the day the kinds were told on is moved back in the stack's database (as ntflib.mjs of the API does).
// Data: KPROOF-NTFF loan, account, fund and receipt, new each run (never deleted, BR-007); the fund is filled again at the end.
//   node e2e/cloud/ntf-finance.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visit } from './login.mjs';
import { categoryByCode, daysAgo, fundedAccount, fundOf, loanWorld, newTag, nid, today } from './r2lib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-finance');
const TAG = newTag('NTFF');
const ROLE = 'FinanceManager';
const T = '/api/finance/transactions';
const rows = (data) => (Array.isArray(data) ? data : data.items);
const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);
const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();

async function morning() {
  sql('update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (29, 30, 32)');
  await readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" in (29, 30, 32) and "ToldOn" = date '${today()}'`), (n) => n === '3', 40000);
}

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** An existing loan of 12 months that began `days` ago. */
async function loan(world, name, days) {
  const nameAr = `KPROOF-${name} ${TAG}`;
  const { id } = await must('Admin', 'POST', '/api/finance/loans/opening', {
    borrowerId: null, newBorrower: { fullName: nameAr, nationalId: nid(), phone: '01012345678', centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: daysAgo(days), executionDateOverride: daysAgo(days), guarantor: null, notes: 'KPROOF', collectedToDate: 0, asOfDate: today(),
  });
  await must('Admin', 'POST', `/api/finance/loans/${id}/activate`, {});
  return { id, nameAr };
}

async function receipt() {
  const same = async (path, body, make) => rows(await must('Admin', 'GET', path)).find((x) => x.nameAr === body.nameAr)?.id ?? (await must('Admin', 'POST', make ?? path, body)).id;
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTF وحدة', symbol: null, allowsFractions: true });
  const group = await same('/api/inventory/item-groups', { nameAr: 'KPROOF-NTF قسم', parentId: null });
  const category = rows(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const store = await same('/api/inventory/warehouses?includeInactive=true&kind=All', { code: 'KPNTF', nameAr: 'KPROOF-NTF مخزن', warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-NTF' }, '/api/inventory/warehouses');
  const vendor = await same('/api/suppliers', { nameAr: 'KPROOF-NTF مورد', supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTF' });
  const { id: item } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: `KPROOF-NTFF صنف ${TAG}`, itemGroupId: group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null });
  const { id } = await must('Admin', 'POST', '/api/inventory/purchase-receipts', {
    header: { postingDate: today(), sourceWarehouseId: null, targetWarehouseId: store, receiptKind: 'Purchase', supplierId: vendor, issueTo: null, familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF' },
    lines: [{ itemId: item, uomId: null, qty: 3, rate: 25, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null }],
  });
  await must('Admin', 'POST', `/api/inventory/purchase-receipts/${id}/submit`, {});
  const [document, nameAr] = (await readUntil(async () => sql(`select "Id", "Number" from fin."FinancialTransactions" where "SourceReceiptId" = '${id}'`), Boolean, 40000)).split('|');
  return { id: document, nameAr };
}

async function data() {
  const world = await loanWorld(TAG);
  await fundedAccount(TAG, { label: 'خزينة التحصيل', amount: 100 });
  await morning(); // what was there before
  const [late, followed] = [await loan(world, 'مقترض متأخر', 50), await loan(world, 'مقترض المتابعة', 5)];
  await must(ROLE, 'POST', `/api/finance/loans/${followed.id}/contacts`, { reason: 'DueThisMonth', outcome: 'Promised', followUpOn: today(), note: null });
  const account = { nameAr: `KPROOF-خزينة بلا جرد ${TAG}` };
  account.id = (await must('Admin', 'POST', '/api/finance/accounts', {
    nameAr: account.nameAr, type: 'Cash', fundId: null, bankName: null, accountNumber: null, iban: null, custodianEmployeeId: null, openingBalance: 0, openingDate: daysAgo(40), notes: 'KPROOF',
  })).id;
  const fund = { nameAr: `KPROOF-صندوق سالب ${TAG}` };
  fund.id = (await must('Admin', 'POST', '/api/finance/funds', { code: TAG.toUpperCase().slice(0, 20), nameAr: fund.nameAr, notes: null, allowNegative: true })).id;
  const box = await fundedAccount(TAG, { label: 'خزينة الصرف', fundKind: 'General', amount: 1000, categoryCode: 'DONATIONS' });
  const { id: expense } = await must('Admin', 'POST', '/api/finance/expenses', {
    date: today(), amount: 377, accountId: box, fundId: fund.id, categoryId: (await categoryByCode('GENERAL-EXP')).id, paymentMethod: null, payeeSupplierId: null, payeeFamilyId: null,
    payeeText: 'KPROOF', reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null, productionOrderId: null,
  });
  await must('Admin', 'POST', `${T}/${expense}/submit`, { consent: { missing: 377, fromGeneral: false } });
  const entry = await receipt();
  await morning();
  return { late, followed, account, fund, entry, box };
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

async function person(browser, size, options, d) {
  const s = await login(browser, ROLE, options);
  const { page, net } = s;
  const cases = [
    { of: d.late, title: 'تأخر سداد قسط', at: 'collect-dialog', says: d.late.nameAr },
    { of: d.followed, title: 'موعد متابعة مستفيد اليوم', at: 'loan-head', keeps: `open=${d.followed.id}` },
    { of: d.entry, title: 'حركة تلقائية بانتظار الترحيل أو المراجعة', at: 'tx-complete' },
    { of: d.account, title: 'حساب بلا مراجعة منذ 30 يومًا', at: 'reconciliation-create' },
    { of: d.fund, title: 'صندوق برصيد سالب', at: 'transaction-create', says: 'تحويل بين الصناديق' },
  ];
  for (const c of cases) {
    await visit(page, '/home');
    await page.locator('[data-testid="bell"] button').click();
    const row = listWindow(page).locator('[data-notification]', { hasText: c.of.nameAr }).filter({ hasText: c.title });
    await row.waitFor({ timeout: 20000 });
    await settled(page);
    const text = spaces(await row.innerText());
    proof.check(`${size}: «${c.title}», with its record and no amount`, text.startsWith(c.title) && !/ج\.م|377|\d\.\d{2}/.test(text), text);
    if (c === cases[0]) {
      const latin = await latinWords(page);
      proof.check(`${size}: the list is Arabic only`, latin.length === 0, latin.join(', '));
      if (shots) await page.screenshot({ path: `${shots}/ntf-finance-${size}-list.png` });
    }
    const sent = net.length;
    await tid(row, 'notification-open').click();
    await tid(page, c.at).first().waitFor({ timeout: 20000 });
    await settled(page);
    if (c.says) proof.check(`${size}: it opens for that record`, spaces(await page.locator('[role="dialog"]').last().innerText()).includes(c.says));
    proof.check(`${size}: and nothing is sent`, !net.slice(sent).some((x) => x.method !== 'GET' && x.path.startsWith('/api/finance')));
    if (c.of === d.fund) {
      const chosen = await page.locator('[data-testid="transaction-create"]').evaluate((el) => [...el.querySelectorAll('select')].map((x) => x.value));
      proof.check(`${size}: into the fund below zero`, chosen.includes(d.fund.id), chosen.length);
    }
    if (c.of === d.account) {
      const chosen = await tid(page, 'reconciliation-create').evaluate((el) => [...el.querySelectorAll('select')].map((x) => x.value));
      proof.check(`${size}: the count of that account`, chosen.includes(d.account.id), chosen.length);
    }
    if (c.of === d.entry) {
      proof.check(`${size}: at the account it still lacks`, await page.evaluate(() => !!document.activeElement?.closest('[data-field="accountId"]')));
      await page.keyboard.press('Escape'); // the picker's list, which opened with the focus
    }
    if (shots) await page.screenshot({ path: `${shots}/ntf-finance-${size}-${c.at}.png` });
    await proof.step(s, `${size}: ${c.title}`);
    await page.keyboard.press('Escape');
    await proof.until(`${size}: closed, and the address no longer asks for it`, () => !/collect=|open=|check=|feed=|do=/.test(page.url()), () => page.url());
  }

  await visit(page, '/finance/loans');
  await tid(page, 'worklist').waitFor({ timeout: 20000 });
  await proof.until(`${size}: «المطلوب الآن» says «مستحق قريبًا»`, async () => spaces(await page.locator('[data-view="soon"]').innerText()).startsWith('مستحق قريبًا'));
  await visit(page, '/finance/settings?tab=settings');
  const setting = page.locator('[data-setting="Finance.Accounts.CheckAfterDays"]');
  await setting.waitFor({ timeout: 20000 });
  await settled(page);
  proof.check(`${size}: the days of an account without a check are a setting`, (await setting.locator('input').inputValue()) === '30' && spaces(await setting.innerText()).startsWith('مهلة الجرد والمطابقة (يوم)'), spaces(await setting.innerText()));
  await proof.step(s, `${size}: the pages that follow`);
  const failed = failedCalls(net);
  proof.check(`${size}: no failed call`, failed.length === 0, JSON.stringify(failed));
  await s.context.close();
}

const browser = await launch();
try {
  const d = await data();
  await person(browser, 'desktop', {}, d);
  await person(browser, 'phone', { viewport: { width: 390, height: 844 }, touch: true }, d);
  const general = await fundOf('General');
  const { id } = await must('Admin', 'POST', '/api/finance/fund-transfers', { date: today(), amount: 377, fundId: general.id, toFundId: d.fund.id, accountId: d.box, reference: null, notes: 'KPROOF' });
  await must('Admin', 'POST', `${T}/${id}/submit`);
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
