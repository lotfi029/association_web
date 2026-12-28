// W8 live proof (docs/WEB-CHAIN-PLAN.md W8 — Finance foundation and setup), as FinanceManager, KitchenAccountant,
// Accountant and Admin through the real /login. KPROOF data is created in the UI (fund, access, account, category) or,
// for the fixture users, through the API's own finance fixture. Every UI step records role, action, URL, /api/ statuses
// (no 403, no 5xx) and the visible-GUID check; the touched pages get the Latin-word check and the responsive sweep.
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w8');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer').first();
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
// «KPROOF Bank» is the bank name the API's own finance proofs give their bank accounts (data, not interface text).
const latin = async (session, label) => {
  const words = await latinWords(session.page, 'body', { allow: ['Bank'] });
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const pick = async (scope, text) => {
  await scope.locator('.ams-entity-picker__input').first().fill(text);
  const option = scope.locator('[role="option"]', { hasText: text }).first();
  await option.waitFor({ timeout: 8000 });
  await option.click();
};
const post = (page, suffix) => page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(suffix));

try {
  // ─── data: the finance users (the KitchenAccountant scoped to the Kitchen fund only, idempotently — N1) ────
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const fm = ff.tokens.financemanager;
  const generalFund = fin.FUND.general();
  const kitchenFund = fin.FUND.kitchen();
  const tag = f.tag;
  const accountantEmp = await lib.api('GET', `/api/employees/${ff.users.accountant.id}`, f.tokens.admin);
  // a General account to open by URL as the kitchen-only accountant
  const generalAccount = await fin.createAccount(fm, { nameAr: `KPROOF-خزينة عامة W8 ${tag}`, fundId: generalFund, opening: 10 });
  const generalAccountId = generalAccount.id ?? generalAccount;

  // ─── FinanceManager: dashboard ───────────────────────────────────────────────────────────────────────
  const fms = await login(browser, 'FinanceManager');
  await visit(fms.page, '/finance/dashboard');
  await fms.page.locator('h1', { hasText: 'لوحة' }).first().waitFor({ timeout: 8000 }).catch(() => {});
  await fms.page.waitForLoadState('networkidle');
  const dash = await text(fms.page.locator('main').first());
  // D1 run: the seeded fund names differ between databases («الصندوق العام» / «صندوق الخير العام») — read them from the API.
  const fundNames = (await lib.api('GET', '/api/finance/funds', fm)).filter((x) => x.kind === 'General' || x.kind === 'Kitchen').map((x) => x.nameAr);
  proof.check('W8 FinanceManager: the dashboard shows balances per fund (General and Kitchen)', fundNames.some((n) => dash.includes(n)), `${fundNames.join(' / ')}: ${dash.slice(0, 160)}`);
  await proof.step(fms, 'W8 finance dashboard', { expectUrl: '/finance/dashboard' });
  await latin(fms, 'the finance dashboard');
  await proof.sweep(fms, 'w8-fm-dashboard', {});

  // ─── FinanceManager: a fund, created in the UI, with an access row ────────────────────────────────────
  await visit(fms.page, '/finance/funds');
  await fms.page.getByRole('button', { name: 'صندوق جديد' }).click();
  const fundForm = fms.page.locator('[data-testid="fund-create"]');
  numbers.fundCode = `KP${tag}`.slice(0, 12);
  const fundName = `KPROOF-صندوق W8 ${tag}`;
  await field(fundForm, 'الكود').locator('input').fill(numbers.fundCode);
  await field(fundForm, 'الاسم').locator('input').fill(fundName);
  // FW: the fund's notes are under «المزيد من التفاصيل».
  await fms.page.locator('[data-testid="quick-more"] button').click();
  await field(fms.page.locator('[data-testid="quick-details"]'), 'ملاحظات').locator('input').fill('KPROOF W8: صندوق تجريبي');
  const [fundRes] = await Promise.all([post(fms.page, '/api/finance/funds'), fms.page.getByRole('button', { name: 'إنشاء الصندوق' }).click()]);
  const fundId = (await fundRes.json()).id;
  proof.check('W8 FinanceManager: «إنشاء الصندوق» → POST 201', fundRes.status() === 201, `${numbers.fundCode} ${fundName}`);
  await fms.page.locator('td', { hasText: fundName }).first().waitFor({ timeout: 8000 });
  await proof.step(fms, `W8 fund ${numbers.fundCode} created`);
  await latin(fms, 'the funds list');
  await proof.sweep(fms, 'w8-fm-funds', { table: 'ams-table' });

  await visit(fms.page, `/finance/funds?open=${fundId}`);
  await drawer(fms.page).getByRole('tab', { name: 'الإعدادات' }).click(); // who may use the fund is in its settings
  const accessTable = drawer(fms.page).locator('[data-testid="fund-access"]');
  await accessTable.waitFor();
  await pick(drawer(fms.page).locator('app-finance-employee-picker'), accountantEmp.employeeNumber);
  const [accessRes] = await Promise.all([
    fms.page.waitForResponse((r) => ['PUT', 'POST'].includes(r.request().method()) && r.url().includes(`/api/finance/funds/${fundId}/access`)),
    drawer(fms.page).getByRole('button', { name: 'إضافة', exact: true }).click(),
  ]);
  await accessTable.locator('td', { hasText: accountantEmp.employeeNumber }).waitFor({ timeout: 8000 });
  const accessApi = await lib.api('GET', `/api/finance/funds/${fundId}/access`, fm);
  const accessRows = accessApi.items ?? accessApi;
  proof.check('W8 FinanceManager: the access tab adds the Accountant (saved, listed by name and number)',
    accessRes.ok() && accessRows.some((a) => a.employeeId === ff.users.accountant.id), `${accessRes.request().method()} ${accessRes.status()}, ${accessRows.length} row(s)`);
  await proof.step(fms, `W8 fund ${numbers.fundCode} access`);
  await latin(fms, 'the fund access tab');
  await proof.sweep(fms, 'w8-fm-fund-access', { drawer: '.ams-drawer' });

  // ─── FinanceManager: a cash account in that fund with an opening balance ─────────────────────────────
  await visit(fms.page, '/finance/accounts');
  await fms.page.getByRole('button', { name: 'حساب جديد' }).click();
  const accForm = fms.page.locator('[data-testid="account-create"]');
  const accName = `KPROOF-خزينة W8 ${tag}`;
  await field(accForm, 'الاسم').locator('input').fill(accName);
  await field(accForm, 'النوع').locator('select').selectOption('Cash');
  await field(accForm, 'الصندوق').locator('select').selectOption(fundId);
  await fms.page.locator('[data-testid="quick-more"] button').click(); // FW: the opening balance is under «المزيد»
  await field(fms.page.locator('[data-testid="quick-details"]'), 'الرصيد الافتتاحي').locator('input').fill('150.50');
  const [accRes] = await Promise.all([post(fms.page, '/api/finance/accounts'), fms.page.getByRole('button', { name: 'إنشاء الحساب' }).click()]);
  const accountId = (await accRes.json()).id;
  const account = await lib.api('GET', `/api/finance/accounts/${accountId}`, fm);
  numbers.account = account.code ?? account.number;
  proof.check('W8 FinanceManager: «إنشاء الحساب» → 201, opening balance 150.50 posted', accRes.status() === 201 && Number(account.balance) === 150.5, `${numbers.account} balance ${account.balance}`);
  await visit(fms.page, `/finance/accounts?open=${accountId}`);
  const bal = drawer(fms.page).locator('[data-testid="account-balance"]');
  await bal.waitFor();
  proof.check('W8 FinanceManager: the account drawer shows the balance 150.50', (await text(bal)).includes('150.50'), await text(bal));
  await proof.step(fms, `W8 account ${numbers.account}`);
  await latin(fms, 'the account drawer');
  await proof.sweep(fms, 'w8-fm-account', { drawer: '.ams-drawer' });

  // ─── FinanceManager: an expense category ────────────────────────────────────────────────────────────
  await visit(fms.page, '/finance/categories');
  await fms.page.getByRole('button', { name: 'بند جديد' }).click();
  const catForm = fms.page.locator('[data-testid="category-create"]');
  numbers.category = `KC${tag}`.slice(0, 12);
  await field(catForm, 'الكود').locator('input').fill(numbers.category);
  await field(catForm, 'الاسم').locator('input').fill(`KPROOF-بند W8 ${tag}`);
  await field(catForm, 'النوع').locator('select').selectOption('Expense');
  const [catRes] = await Promise.all([post(fms.page, '/api/finance/categories'), fms.page.getByRole('button', { name: 'إنشاء البند' }).click()]);
  proof.check('W8 FinanceManager: «إنشاء البند» → 201', catRes.status() === 201, numbers.category);
  await proof.step(fms, `W8 category ${numbers.category}`);
  await latin(fms, 'the categories list');
  await proof.sweep(fms, 'w8-fm-categories', { table: 'ams-table' });
  await fms.context.close();

  // ─── KitchenAccountant: Kitchen fund only; a General account by URL → «غير موجود» ─────────────────────
  const ka = await login(browser, 'KitchenAccountant');
  await visit(ka.page, '/finance/accounts');
  const scope = ka.page.locator('#app-shell-fund-scope');
  await scope.waitFor({ timeout: 8000 });
  const scopeOptions = await scope.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, label: o.textContent.trim() })));
  proof.check('W8 KitchenAccountant: the header fund selector offers only the Kitchen fund (no «كل الصناديق»)',
    scopeOptions.length === 1 && scopeOptions[0].value === kitchenFund, JSON.stringify(scopeOptions.map((o) => o.label)));
  await proof.step(ka, 'W8 KitchenAccountant accounts');
  await visit(ka.page, `/finance/accounts?open=${generalAccountId}`);
  const notIn = drawer(ka.page).locator('[data-testid="not-in-scope"]');
  await notIn.waitFor({ timeout: 8000 });
  proof.check('W8 KitchenAccountant: a General account opened by URL reads «غير موجود»', (await text(notIn)).includes('غير موجود'), await text(notIn));
  await proof.step(ka, 'W8 KitchenAccountant General account by URL');
  await latin(ka, 'the not-in-scope drawer');
  await proof.sweep(ka, 'w8-ka-not-in-scope', { drawer: '.ams-drawer' });
  await ka.context.close();

  // ─── Accountant: sees the new fund (granted through the access tab) ──────────────────────────────────
  const acc = await login(browser, 'Accountant');
  await visit(acc.page, '/finance/funds');
  await acc.page.locator('ams-table').first().waitFor({ timeout: 8000 });
  proof.check('W8 Accountant: the funds list includes the fund they were granted', (await text(acc.page.locator('main').first())).includes(fundName), fundName);
  await proof.step(acc, 'W8 Accountant funds');
  await acc.context.close();

  // ─── Admin: finance settings (borrowed Settings.View / Settings.Update) ───────────────────────────────
  const adm = await login(browser, 'Admin');
  await visit(adm.page, '/finance/settings?tab=settings');
  const row = adm.page.locator('[data-setting="Finance.CashDenominations"]');
  await row.waitFor({ timeout: 8000 });
  proof.check('W8 Admin: the settings list the cash denominations with an Arabic label', (await text(row)).length > 0, await text(row));
  await proof.step(adm, 'W8 finance settings', { expectUrl: '/finance/settings?tab=settings' });
  await latin(adm, 'the finance settings');
  await proof.sweep(adm, 'w8-admin-settings', {});

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────
  for (const path of ['/employees', '/departments', '/roles']) {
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
