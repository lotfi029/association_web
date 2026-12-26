// RETIRED (NOAPP, review 2026-12-16): this proof drove the transaction approve / self-approval rules (NOAPP: «ترحيل» posts at submit); those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('w9.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// W9 live proof (docs/WEB-CHAIN-PLAN.md W9 — Finance transactions and approvals), as Accountant, FinanceManager,
// KitchenAccountant and Admin through the real /login. KPROOF data: this run's own accounts (createAccount, KPROOF names,
// with an opening balance) and the chain fixture (vendor, main warehouse kept by the Storekeeper, a product). The
// Storekeeper's vendor receipt is confirmed through the API (the fixture's helper). `Finance.RequireDifferentApprover` is
// switched on for the run (Admin, API) and restored to its previous value in `finally`. Every UI step records role,
// action, URL, /api/ statuses (no 403, no 5xx) and the visible-GUID check; the touched pages get the Latin-word check and
// the responsive sweep.
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w9');
const browser = await launch();
const numbers = {};
const SETTING = 'Finance.RequireDifferentApprover';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

const drawer = (page) => page.locator('.ams-drawer').last();
/** The `ams-field` whose label is exactly `label`. */
const field = (scope, label) => scope.locator('ams-field').filter({ has: scope.page().locator('label', { hasText: new RegExp(`^\\s*${label}\\s*$`) }) }).first();
/** An `app-account-picker` by its label: types the account's name and clicks the matching option. */
const pickAccount = async (scope, label, name) => {
  const picker = scope.locator('app-account-picker').filter({ has: scope.page().locator('label', { hasText: new RegExp(`^\\s*${label}\\s*$`) }) }).first();
  await picker.locator('.ams-entity-picker__input').fill(name);
  const option = picker.locator('[role="option"]', { hasText: name }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const latin = async (session, label) => {
  const words = await latinWords(session.page);
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const res = (page, method, suffix) => page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.endsWith(suffix));
const detailNumber = async (page) => text(drawer(page).locator('[data-testid="transaction-detail"] dd').first());
const statusOf = async (page) => text(drawer(page).locator('[data-testid="transaction-status"]'));

/** «صرف / تحويل» in the UI: fills the new-document drawer and creates the Draft; returns { id, number }. */
async function createInUi(session, kind, fill) {
  const { page } = session;
  await page.locator('[data-testid="register-actions"]').getByRole('button', { name: kind === 'Expense' ? 'صرف' : kind === 'Income' ? 'قبض' : 'تحويل', exact: true }).click();
  const form = drawer(page).locator('[data-testid="transaction-form"]');
  await form.waitFor({ timeout: 8000 });
  await fill(form);
  const path = kind === 'Expense' ? '/api/finance/expenses' : kind === 'Income' ? '/api/finance/incomes' : '/api/finance/transfers';
  const [r] = await Promise.all([res(page, 'POST', path), drawer(page).getByRole('button', { name: 'إنشاء المسودة' }).click()]);
  if (r.status() !== 201) throw new Error(`create ${kind} -> ${r.status()} ${await r.text()}`);
  const { id } = await r.json();
  await drawer(page).locator('[data-testid="transaction-detail"]').waitFor({ timeout: 8000 });
  return { id, number: await detailNumber(page) };
}

async function reason(page, textValue, confirm) {
  const dialog = page.getByTestId('reason-window');
  await dialog.waitFor({ timeout: 8000 });
  await dialog.locator('textarea').fill(textValue);
  await dialog.getByRole('button', { name: confirm, exact: true }).click();
}

let admin;
let previous = null;
try {
  // ─── data ────────────────────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  admin = f.tokens.admin;
  const fm = ff.tokens.financemanager;
  const acc = ff.tokens.accountant;
  const ka = ff.tokens.kitchenaccountant;
  const tag = f.tag;
  const GEN = fin.FUND.general();
  const KIT = fin.FUND.kitchen();
  const settings = await lib.api('GET', '/api/finance/settings', admin);
  previous = settings.find((s) => s.key === SETTING)?.value ?? 'false';
  await fin.setSetting(admin, SETTING, 'true');
  log(`${SETTING}: was ${previous}, set to true for the run`);

  const genName = `KPROOF-W9 خزينة عامة ${tag}`;
  const kitName = `KPROOF-W9 خزينة المطبخ ${tag}`;
  const genCash = await fin.createAccount(fm, { nameAr: genName, fundId: GEN, opening: 1000 });
  const kitCash = await fin.createAccount(fm, { nameAr: kitName, fundId: KIT, opening: 500 });
  const generalExp = fin.categoryId('GENERAL-EXP');
  const kitchenPurch = fin.categoryId('KITCHEN-PURCH');

  // An approved expense to reverse in the UI (created by the Accountant, approved by the FinanceManager).
  const toReverse = await fin.expense(acc, { accountId: genCash, amount: 40 });
  await fin.submit(acc, toReverse);
  await fin.approve(fm, toReverse);
  numbers.approvedToReverse = (await fin.txn(fm, toReverse)).number;

  // The KitchenAccountant's own pending expense (Approve granted per user, N2) — their own approval must be refused.
  // D1 run: a fresh database has no such grant yet — make it (idempotent, KPROOF setup through the API, like the
  // kitchen-fund-only deny of scope-kitchen-accountant.mjs).
  {
    const kaMap = await lib.api('GET', `/api/employees/${ff.users.kitchenaccountant.id}/permissions/map`, f.tokens.admin);
    const approve = kaMap.permissions.find((p) => p.permission === 'Finance.Transactions.Approve');
    if (!approve || approve.overrideState !== 'Granted') {
      await lib.api('POST', `/api/employees/${ff.users.kitchenaccountant.id}/permissions/grant`, f.tokens.admin,
        { permission: 'Finance.Transactions.Approve', reason: 'KPROOF: kitchen accountant approves (W9 N2)', expiresAt: null }, [200, 201, 204]);
    }
  }
  const own = await fin.expense(ka, { accountId: kitCash, amount: 15, category: 'KITCHEN-PURCH' });
  await fin.submit(ka, own);
  numbers.kitchenAccountantOwn = (await fin.txn(ka, own)).number;

  // A vendor receipt (Storekeeper, main warehouse, no unit value) → a General-fund Draft at 0, no account.
  const product = await f.product('W9');
  const receipt = await f.receipt(f.ids.main, [[product, 3]], { token: f.tokens.sk });
  const vendorDraft = await lib.waitFor(() => lib.sql1(`select "Id" from fin."FinancialTransactions" where "SourceReceiptId" = '${receipt}'`), 'vendor-receipt draft');
  const vd = await fin.txn(fm, vendorDraft);
  numbers.vendorDraft = vd.number;
  proof.check('W9 vendor receipt (Storekeeper) → a system Draft, amount 0, no account', vd.isSystemGenerated && vd.status === 'Draft' && Number(vd.amount) === 0 && !vd.accountId,
    `${vd.number} ${vd.status} amount ${vd.amount} account ${vd.accountId ?? 'none'}`);

  // ─── Accountant: register, create + attachment + submit, create + cancel, transfer, vendor draft ─────────────
  const as = await login(browser, 'Accountant');
  await visit(as.page, '/finance/transactions');
  await as.page.locator('[data-testid="transactions-table"]').waitFor({ timeout: 10000 });
  await proof.step(as, 'W9 register «الحركات»', { expectUrl: '/finance/transactions' });
  await latin(as, 'the register');
  await proof.sweep(as, 'w9-acc-register', { table: true });

  const chip = as.page.locator('[data-view="review"]');
  const [chipRes] = await Promise.all([
    as.page.waitForResponse((r) => r.url().includes('/api/finance/transactions?') && r.url().includes('needsReview=true') && !r.url().includes('size=1')),
    chip.click(),
  ]);
  proof.check('W9 Accountant: the ready list «تحتاج مراجعة» asks for needsReview=true', chipRes.status() === 200, await text(chip));
  await as.page.locator('[data-view="all"]').click();

  const exp1 = await createInUi(as, 'Expense', async (form) => {
    await pickAccount(form, 'الحساب', genName);
    await field(form, 'البند').locator('select').selectOption(generalExp);
    await field(form, 'المبلغ').locator('input').fill('120.50');
    await field(form, 'مرجع').locator('input').fill(`KPROOF-W9 ${tag}`);
    await field(form, 'ملاحظات').locator('input').fill('KPROOF W9: مصروف تجريبي');
  });
  numbers.expenseSubmitted = exp1.number;
  proof.check('W9 Accountant: «صرف» → a Draft EXP_', exp1.number.startsWith('EXP_') && (await statusOf(as.page)) === 'مسودة', exp1.number);
  await proof.step(as, `W9 expense ${exp1.number} created`);
  await latin(as, 'the transaction drawer');
  await proof.sweep(as, 'w9-acc-draft', { drawer: '.ams-drawer' });

  const [upRes] = await Promise.all([
    res(as.page, 'PUT', `/api/finance/transactions/${exp1.id}/attachment`),
    drawer(as.page).locator('input[type="file"]').setInputFiles({ name: 'kproof-w9.png', mimeType: 'image/png', buffer: PNG }),
  ]);
  await drawer(as.page).locator('[data-testid="transaction-attachment"]', { hasText: 'kproof-w9.png' }).waitFor({ timeout: 8000 });
  proof.check('W9 Accountant: attachment uploaded on the Draft (hasAttachment)', upRes.status() === 204 && (await fin.txn(acc, exp1.id)).hasAttachment, `PUT ${upRes.status()}`);
  const [subRes] = await Promise.all([res(as.page, 'POST', `/api/finance/transactions/${exp1.id}/submit`), drawer(as.page).getByRole('button', { name: 'إرسال للاعتماد', exact: true }).click()]);
  await drawer(as.page).locator('[data-testid="transaction-status"]', { hasText: 'بانتظار الترحيل' }).waitFor({ timeout: 8000 });
  proof.check('W9 Accountant: «إرسال للاعتماد» → PendingApproval', subRes.status() === 204, `${exp1.number} submit ${subRes.status()}`);
  await drawer(as.page).getByRole('tab', { name: 'السجل' }).click();
  const hist = drawer(as.page).locator('[data-testid="transaction-history"]');
  await hist.locator('td', { hasText: 'بانتظار الترحيل' }).first().waitFor({ timeout: 8000 });
  proof.check('W9 Accountant: the history tab lists the status change', (await text(hist)).includes('مسودة ← بانتظار الترحيل'), (await text(hist)).slice(0, 160));
  await proof.step(as, `W9 expense ${exp1.number} submitted + history`);
  await latin(as, 'the history tab');
  await proof.sweep(as, 'w9-acc-history', { drawer: '.ams-drawer' });
  await visit(as.page, '/finance/transactions');

  const exp2 = await createInUi(as, 'Expense', async (form) => {
    await pickAccount(form, 'الحساب', genName);
    await field(form, 'البند').locator('select').selectOption(generalExp);
    await field(form, 'المبلغ').locator('input').fill('33');
  });
  numbers.expenseCancelled = exp2.number;
  await drawer(as.page).getByRole('button', { name: 'إلغاء', exact: true }).click();
  const [cancelRes] = await Promise.all([res(as.page, 'POST', `/api/finance/transactions/${exp2.id}/cancel`), reason(as.page, `KPROOF W9 إلغاء ${tag}`, 'إلغاء المستند')]);
  await drawer(as.page).locator('[data-testid="transaction-status"]', { hasText: 'ملغي' }).waitFor({ timeout: 8000 });
  proof.check('W9 Accountant: «إلغاء» with a reason → Cancelled', cancelRes.status() === 204 && (await fin.txn(acc, exp2.id)).status === 'Cancelled', `${exp2.number} cancel ${cancelRes.status()}`);
  await proof.step(as, `W9 expense ${exp2.number} cancelled`);
  await visit(as.page, '/finance/transactions');

  const trf = await createInUi(as, 'Transfer', async (form) => {
    await pickAccount(form, 'من حساب', genName);
    await pickAccount(form, 'إلى حساب', kitName);
    await field(form, 'المبلغ').locator('input').fill('200');
  });
  numbers.transfer = trf.number;
  const trfDetail = await text(drawer(as.page).locator('[data-testid="transaction-detail"]'));
  proof.check('W9 Accountant: transfer General → Kitchen is inter-fund («نعم — تمويل»)', trf.number.startsWith('TRF_') && trfDetail.includes('نعم — تمويل'), trf.number);
  const [trfSub] = await Promise.all([res(as.page, 'POST', `/api/finance/transactions/${trf.id}/submit`), drawer(as.page).getByRole('button', { name: 'إرسال للاعتماد', exact: true }).click()]);
  proof.check('W9 Accountant: transfer submitted', trfSub.status() === 204, `${trf.number} submit ${trfSub.status()}`);
  await proof.step(as, `W9 transfer ${trf.number} submitted`);

  // The vendor-receipt draft: opens in the form; Submit blocked until account + amount; completed and submitted.
  await visit(as.page, `/finance/transactions?open=${vendorDraft}`);
  await drawer(as.page).locator('[data-testid="system-draft-note"]').waitFor({ timeout: 10000 });
  await drawer(as.page).locator('[data-testid="transaction-form"]').waitFor({ timeout: 8000 });
  await drawer(as.page).getByRole('button', { name: 'رجوع', exact: true }).click();
  const blocked = drawer(as.page).locator('[data-testid="submit-blocked"]');
  await blocked.waitFor({ timeout: 8000 });
  const submitDisabled = await drawer(as.page).getByRole('button', { name: 'إرسال للاعتماد', exact: true }).isDisabled();
  proof.check('W9 Accountant: the vendor draft\'s «إرسال للاعتماد» is off until the account and the amount are set', submitDisabled && (await text(blocked)).includes('الحساب') && (await text(blocked)).includes('المبلغ'), await text(blocked));
  await proof.step(as, `W9 vendor draft ${numbers.vendorDraft} (blocked)`);
  await latin(as, 'the vendor-receipt draft');
  await proof.sweep(as, 'w9-acc-vendor-draft', { drawer: '.ams-drawer' });
  await drawer(as.page).getByRole('button', { name: 'تعديل المسودة', exact: true }).click();
  const vform = drawer(as.page).locator('[data-testid="transaction-form"]');
  await pickAccount(vform, 'الحساب', genName);
  await field(vform, 'المبلغ').locator('input').fill('75.25');
  const [vPut, vSub] = await Promise.all([
    res(as.page, 'PUT', `/api/finance/transactions/${vendorDraft}`),
    res(as.page, 'POST', `/api/finance/transactions/${vendorDraft}/submit`),
    drawer(as.page).getByRole('button', { name: 'حفظ وإرسال للاعتماد', exact: true }).click(),
  ]);
  const vAfter = await fin.txn(acc, vendorDraft);
  proof.check('W9 Accountant: vendor draft completed (account + 75.25) and submitted', vPut.status() === 204 && vSub.status() === 204 && vAfter.status === 'PendingApproval' && Number(vAfter.amount) === 75.25 && vAfter.accountId === genCash,
    `${vAfter.number} PUT ${vPut.status()} submit ${vSub.status()} → ${vAfter.status} ${vAfter.amount}`);
  await proof.step(as, `W9 vendor draft ${numbers.vendorDraft} completed + submitted`);

  // Reverse an approved expense (Accountant holds Reverse): a Reversal, PendingApproval, linked both ways.
  await visit(as.page, `/finance/transactions?open=${toReverse}`);
  await drawer(as.page).getByRole('button', { name: 'عكس المستند', exact: true }).click();
  const [revRes] = await Promise.all([res(as.page, 'POST', `/api/finance/transactions/${toReverse}/reverse`), reason(as.page, `KPROOF W9 عكس ${tag}`, 'عكس المستند')]);
  const reversalId = (await revRes.json()).id;
  await drawer(as.page).locator('[data-testid="reverses-link"]').waitFor({ timeout: 10000 });
  numbers.reversal = await detailNumber(as.page);
  proof.check('W9 Accountant: «عكس المستند» → REV_ PendingApproval linked to the original', revRes.status() === 201 && numbers.reversal.startsWith('REV_') && (await text(drawer(as.page).locator('[data-testid="reverses-link"]'))) === numbers.approvedToReverse,
    `${numbers.reversal} reverses ${numbers.approvedToReverse}`);
  await proof.step(as, `W9 reversal ${numbers.reversal}`);
  await latin(as, 'the reversal drawer');
  await as.context.close();

  // ─── KitchenAccountant: their own pending document → SelfApproval ──────────────────────────────────────
  const kas = await login(browser, 'KitchenAccountant');
  await visit(kas.page, '/finance/approvals');
  await kas.page.locator('[data-testid="approver-rule"]').waitFor({ timeout: 8000 });
  const kaInbox = await text(kas.page.locator('main').first());
  proof.check('W9 KitchenAccountant: their own document is not in «الاعتمادات» (RequireDifferentApprover on)', !kaInbox.includes(numbers.kitchenAccountantOwn), numbers.kitchenAccountantOwn);
  await proof.step(kas, 'W9 KitchenAccountant approvals inbox', { expectUrl: '/finance/approvals' });
  await visit(kas.page, `/finance/transactions?open=${own}`);
  const [selfRes] = await Promise.all([res(kas.page, 'POST', `/api/finance/transactions/${own}/approve`), drawer(kas.page).getByRole('button', { name: 'اعتماد', exact: true }).click()]);
  const selfMsg = drawer(kas.page).locator('[data-testid="transaction-error"]');
  await selfMsg.waitFor({ timeout: 8000 });
  proof.check('W9 KitchenAccountant: approving their own → 409 Finance.SelfApproval, Arabic way out', selfRes.status() === 409 && (await selfRes.json()).title === 'Finance.SelfApproval' && (await text(selfMsg)).includes('لا يعتمد المستند من أنشأه'),
    `${numbers.kitchenAccountantOwn}: «${await text(selfMsg)}»`);
  await proof.step(kas, `W9 KitchenAccountant self-approval ${numbers.kitchenAccountantOwn}`);
  await latin(kas, 'the self-approval message');
  await proof.sweep(kas, 'w9-ka-self-approval', { drawer: '.ams-drawer' });
  await kas.context.close();

  // ─── FinanceManager: «الاعتمادات» → approve the expense, the transfer, the vendor draft and the reversal ──────
  const fms = await login(browser, 'FinanceManager');
  await visit(fms.page, '/finance/approvals');
  const table = fms.page.locator('[data-testid="approvals-table"]');
  await table.waitFor({ timeout: 10000 });
  const rule = await text(fms.page.locator('[data-testid="approver-rule"]'));
  await proof.step(fms, 'W9 FinanceManager approvals inbox', { expectUrl: '/finance/approvals' });
  await latin(fms, 'the approvals inbox');
  await proof.sweep(fms, 'w9-fm-approvals', { table: true });
  log(`approver rule note: ${rule}`);
  const balBefore = { gen: fin.balanceOf(genCash), kit: fin.balanceOf(kitCash) };
  for (const [label, id, num] of [['expense', exp1.id, exp1.number], ['transfer', trf.id, trf.number], ['vendor draft', vendorDraft, numbers.vendorDraft], ['reversal', reversalId, numbers.reversal]]) {
    // Pages of 50: the run's rows may sit past the first page, so each one is approved from its drawer when not listed.
    await visit(fms.page, '/finance/approvals');
    await table.waitFor({ timeout: 10000 });
    const row = fms.page.locator('tr, .ams-table-card', { hasText: num }).first();
    let r;
    if (await row.count()) {
      [r] = await Promise.all([res(fms.page, 'POST', `/api/finance/transactions/${id}/approve`), row.getByRole('button', { name: 'اعتماد', exact: true }).click()]);
    } else {
      await visit(fms.page, `/finance/approvals?open=${id}`);
      [r] = await Promise.all([res(fms.page, 'POST', `/api/finance/transactions/${id}/approve`), drawer(fms.page).getByRole('button', { name: 'اعتماد', exact: true }).click()]);
    }
    const after = await fin.txn(fm, id);
    proof.check(`W9 FinanceManager: approve the ${label} ${num}`, r.status() === 200 && after.status === 'Approved', `${num} → ${after.status}`);
    await proof.step(fms, `W9 approve ${num}`);
  }
  const balAfter = { gen: fin.balanceOf(genCash), kit: fin.balanceOf(kitCash) };
  // General: -120.50 (expense) -200 (transfer) -75.25 (vendor) +40 (reversal of an expense) = -355.75; Kitchen: +200.
  proof.check('W9 balances: General cash −355.75, Kitchen cash +200', Math.abs(balBefore.gen - balAfter.gen - 355.75) < 0.001 && Math.abs(balAfter.kit - balBefore.kit - 200) < 0.001,
    `General ${balBefore.gen} → ${balAfter.gen}, Kitchen ${balBefore.kit} → ${balAfter.kit}`);

  await visit(fms.page, `/finance/transactions?open=${toReverse}`);
  const revBy = drawer(fms.page).locator('[data-testid="reversed-by-link"]');
  await revBy.waitFor({ timeout: 8000 });
  proof.check('W9 FinanceManager: the original shows «عُكس بـ» the reversal', (await text(revBy)).includes(numbers.reversal), `${numbers.approvedToReverse} ← ${await text(revBy)}`);
  await proof.step(fms, `W9 reversal link on ${numbers.approvedToReverse}`);
  await latin(fms, 'the reversed document');
  await proof.sweep(fms, 'w9-fm-reversed', { drawer: '.ams-drawer' });
  const againRes = await lib.request('POST', `/api/finance/transactions/${toReverse}/reverse`, { token: fm, body: { reason: 'KPROOF W9 again' } });
  proof.check('W9 API: a second reverse is 409 Finance.AlreadyReversed', againRes.status === 409 && againRes.data?.title === 'Finance.AlreadyReversed', `${againRes.status} ${againRes.data?.title}`);
  await visit(fms.page, '/finance/transactions');
  await fms.page.locator('[data-testid="transactions-table"]').waitFor({ timeout: 10000 });
  await proof.step(fms, 'W9 FinanceManager register');
  await latin(fms, 'the register');
  await fms.context.close();

  // ─── Admin: HR regression ────────────────────────────────────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  for (const path of ['/employees', '/departments', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
  }
  await adm.context.close();
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  if (admin && previous !== null) {
    try {
      const fin = await finlib();
      await fin.setSetting(admin, SETTING, previous);
      log(`${SETTING} restored to ${previous}`);
    } catch (error) {
      proof.fail(`restore ${SETTING}: ${error?.message ?? error}`);
    }
  }
  await browser.close();
  proof.finish();
}
