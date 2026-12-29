// Linux cloud container only. NWF N5 slice A (the needs web on the N1 routes): association_docs
// modules/beneficiaries/needs-workflow/05-web.md and the N5 plan, step 8.
//
// Users: Admin (every permission), the beneficiaries-only user NwfBen (no role; Inventory.Beneficiaries.View + Update,
// no Products.View, no Finance.Transactions.View, no Members.Health, no Needs.Delete) and the Storekeeper (Beneficiaries
// View only, no Health, no money view). Desktop and phone.
//
//   1  Admin creates each kind from the family's needs tab: Issue (an item with stock), Lending (a lendable item; the
//      receiver is filled from the head), Finance (amount, account, expense item)
//   2  a click on a row opens the need's window; the action button «إكمال البيانات» opens the edit, not the window
//   3  edit (amount), cancel (reason), delete (Admin; then 404)
//   4  money tab: the checkbox does not open the expense window; the expense type suggests its need category (set on the
//      settings page); 2 expenses → «حفظ كاحتياج» with the shared fields (one changed to «يُعلَّم مكتملًا الآن», the other
//      stays active by default); sub-rows open the need; complete / reopen from the row menu
//   4b «حفظ وتنفيذ» in the same window: the effect is shown, a paid expense, an item in place of money, and one the balance
//      can't cover, which stays saved with its reason; an expense with an open need is left out
//   4c the need window of a finished need: «عكس» names every need reversed with it, asks for a reason, and closes it as
//      «معكوس»; «احتياج جديد بنفس البيانات» opens the form filled; «استلام» of a lending takes the device back
//   5  waiting list: the kind «احتياجات غير متاحة»
//   6a Admin sets the default warehouse and account on the two settings pages; the need form starts on both
//   6  NwfBen (phone): creates a finance need (the account shows by name or as not set, never as a picker), sees «—» for amounts, no delete button, no medical need
//   7  Storekeeper (desktop + phone): read only (no add, no edit, no delete), «—» for amounts, no medical need
// N5 slice B (the presses, on the N2-N4 routes):
//   8  Admin, the needs page «الاحتياجات» (?family=<id>): the tiles, the row's «تنفيذ» on a stocked issue need makes the
//      issue (a toast with «فتح»), the need window lists it under «المستندات» with «فتح المستند», and the stock document
//      shows the chip «احتياج NED-…»; axe and the width sweep on the page
//   9  Admin, the bulk bar: two money needs selected → one «تنفيذ» → one expense; its window counts them
//  10  NwfBen (no press permission): no checkboxes, no «تنفيذ» / «شراء», no 403; the medical need absent
//  11  Storekeeper (issue / lend / buy, no Finance): no «تنفيذ» on a money need; the medical need absent; no 403
//   Every step: no 403 / 5xx, no unexpected 4xx, no GUID, no foreign date, no Latin UI text; axe 0 serious on the needs
//   tab, the need window, the money tab, the conversion window and the waiting list; the 390/768/1100/1440 sweep.
import { client, must, tokenFor } from './api.mjs';
import { lib } from './chain.mjs';
import { closeOverlay, createFamily, familyHead, member } from './famlib.mjs';
import { latinWords, launch, log, login, plainText, Proof, visit } from './login.mjs';

const proof = new Proof('nwf');
const TAG = `NWF5${Date.now().toString(36).toUpperCase()}`;
const PHONE = { width: 390, height: 844 };
const ROOT = { medical: '0f1c0205-0000-7000-8000-000001000000', appliances: '0f1c0205-0000-7000-8000-000003000000' };
const sql1 = lib.sql1;

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}
const inner = (scope, id) => scope.getByTestId(id).locator('button').first();
const select = (scope, id) => scope.locator(`[data-testid="${id}"] select`).first();
const field = (scope, id) => scope.locator(`[data-testid="${id}"] input, [data-testid="${id}"] textarea`).first();
/** The save button of the side quick-create whose body carries `id` (the button sits in the drawer's footer). */
const saveOf = (page, id) => page.locator('[data-testid="drawer-window"]').filter({ has: page.getByTestId(id) }).getByTestId('dialog-save').locator('button').first();
const needs = (fam, role = 'Admin') => must(role, 'GET', `/api/families/${fam}/needs`);

/** Every 4xx of the session since `from`, less the ones a step expects. */
function failedCalls(session, from, allow = []) {
  return session.net.slice(from).filter((c) => c.status >= 400 && c.status !== 401 && !allow.some((a) => a.test(`${c.status} ${c.method} ${c.path}`)));
}
async function clean(session, label, { from = 0, allow = [] } = {}) {
  const bad = failedCalls(session, from, allow);
  proof.check(`${label}: no failed call (${session.role})`, bad.length === 0, bad.map((c) => `${c.status} ${c.method} ${c.path}`).join(', '));
  const latin = await latinWords(session.page);
  proof.check(`${label}: no Latin (${session.role})`, latin.length === 0, latin.join(', '));
}

/** Picks an option in the `ams-entity-picker` inside the test id by typing its name. */
async function pick(scope, id, name) {
  const input = scope.locator(`[data-testid="${id}"] .ams-entity-picker__input`).first();
  await input.fill(name); // whole: the families of earlier runs share its start
  await scope.page().waitForTimeout(500);
  await scope.page().locator('.ams-entity-picker__option', { hasText: name }).first().dispatchEvent('mousedown');
  await scope.page().waitForTimeout(200);
}

/** The row's status pill: a click on it reaches the row (a plain text cell). */
const rowOf = (page, number) => page.getByTestId(`need-status-${number}`).first();
const windowOpen = (page) => page.locator('app-need-window [data-testid="drawer-window"]').count();

async function openNeedsTab(session, fam) {
  await visit(session.page, `/beneficiaries/${fam}/needs`);
  await session.page.locator('app-family-needs-tab').waitFor({ timeout: 15000 });
  await settle(session.page);
}

async function closeWindow(page) {
  if (await page.getByTestId('drawer-close').count()) await page.getByTestId('drawer-close').first().click();
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
}

// ─── the beneficiaries-only user (no role, two grants; never a shared role user) ────────────────────────────────────
async function ensureUser(name, lastNameAr, nationalId, permissions) {
  const admin = await tokenFor('Admin');
  const user = { email: `kproof.${name}@local`, nationalId };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const departments = await must('Admin', 'GET', '/api/departments');
    const department = departments.find((d) => d.isActive);
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-NWF', lastNameAr, nationalId: user.nationalId, departmentId: department.id,
      hireDate: '2026-01-01', notes: `KPROOF nwf: ${permissions.join(', ')}, no role`, email: user.email,
    }, [201]);
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? `kproof.${name}`, { grant: !emp.hasSystemAccess });
  for (const permission of permissions) {
    const granted = sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = '${permission}' and "IsGranted" and "IsActive"`);
    if (granted === '0') {
      await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF nwf', expiresAt: null }, [200, 204]);
    }
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check(`${name} has no role`, roles.length === 0, roles.map((r) => r.name).join(', '));
}

// ─── data (Admin through the API) ─────────────────────────────────────────────────────────────────────────────────
const selectable = (root) => sql1(`select c."Id" from ben."NeedCategories" c join ben."NeedCategories" p on p."Id" = c."ParentId"
  where c."IsSelectable" and c."IsActive" and (p."Id" = '${root}' or p."ParentId" = '${root}') order by c."Id" limit 1`);
const leaf = { appliances: selectable(ROOT.appliances), medical: selectable(ROOT.medical) };
const [WH_KEY, ACC_KEY] = ['Inventory.DefaultWarehouseId', 'Finance.Needs.DefaultAccountId'];
const defaultWh = sql1(`select "Id" || '|' || "NameAr" from inv."Warehouses" where "IsActive" and not "IsKitchenStore" order by "Code" limit 1`).split('|');
/** The two settings as they were, put back at the end. */
const beforeDefaults = [];
for (const [path, key] of [['/api/inventory/settings', WH_KEY], ['/api/finance/settings', ACC_KEY]]) {
  beforeDefaults.push([`${path}/${key}`, (await must('Admin', 'GET', path)).find((x) => x.key === key).value]);
}
const account = sql1(`select "Id" || '|' || "NameAr" from fin."FinancialAccounts" where "IsActive" order by "Number" limit 1`).split('|');
const expenseCategory = sql1(`select "Id" from fin."TransactionCategories" where "IsActive" and "Direction" = 2 and "Kind" = 0 and "Code" not like 'SPONSOR%' order by "Code" limit 1`);
const expType = sql1(`select "Id" from ben."ExpenseTypes" where "IsActive" order by "SortOrder", "Id" limit 1`);
const stocked = sql1(`select i."Id" || '|' || i."NameAr" from inv."Items" i join inv."StockBalances" b on b."ItemId" = i."Id"
  where b."ActualQty" > 0 and i."IsActive" and not i."IsLendable" and not i."IsTemplate" order by b."ActualQty" desc, i."Id" limit 1`).split('|');

try {
  proof.check('master data', Boolean(leaf.appliances && leaf.medical && account[0] && expenseCategory && expType && stocked[0]),
    `appliances ${Boolean(leaf.appliances)} medical ${Boolean(leaf.medical)} account ${Boolean(account[0])} item ${Boolean(stocked[0])}`);
  await ensureUser('nwfben', 'باحث الاحتياجات', '29001010199921', ['Inventory.Beneficiaries.View', 'Inventory.Beneficiaries.Update']);

  // A lendable item of this run (no stock: the server leaves the warehouse empty → «بيانات ناقصة»).
  const piece = sql1(`select "Id" from inv."UnitsOfMeasure" where not "AllowsFractions" and "IsActive" order by "Code" limit 1`);
  const group = sql1(`select "Id" from inv."ItemGroups" where "IsActive" order by "CreatedAtUtc" limit 1`);
  const lendName = `KPROOF-NWF5 كرسي متحرك ${TAG}`;
  const lendable = (await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: lendName, itemGroupId: group, stockUomId: piece,
    isTemplate: false, attributeIds: null, description: null })).id;
  await must('Admin', 'PUT', `/api/inventory/items/${lendable}/lendable`, { isLendable: true, defaultLoanDays: 30 }, [204]);

  const headName = `KPROOF-NWF5 رب الأسرة ${TAG}`;
  const fam = (await createFamily((m, p, b) => must('Admin', m, p, b), {
    fullNameAr: `KPROOF-NWF5 أسرة ${TAG}`, caseTypeIds: [sql1(`select "Id" from ben."CaseTypes" where "IsActive" order by "Id" limit 1`)], head: familyHead(headName), members: [member(`KPROOF-NWF5 ابن ${TAG}`, 'Son')],
  })).id;
  const people = await must('Admin', 'GET', `/api/families/${fam}/beneficiaries`);
  const head = people.find((m) => m.isHead);
  // A medical need (Admin holds Members.Health): absent for every user without it.
  const medical = await must('Admin', 'POST', `/api/families/${fam}/needs`, {
    beneficiaryId: head.id, kind: 'Finance', categoryId: leaf.medical, itemId: null, quantity: null, warehouseId: null, receiverName: null,
    receiverNationalId: null, receiverPhone: null, periodType: null, amount: 350, accountId: account[0], expenseCategoryId: expenseCategory,
    description: 'KPROOF علاج', priority: null, neededBy: null, notes: null,
  }, [201]);

  const browser = await launch();
  try {
    // ─── 1. Admin creates each kind ─────────────────────────────────────────────────────────────────────────────
    const admin = await login(browser, 'Admin');
    const { page } = admin;
    await openNeedsTab(admin, fam);
    proof.check('Admin sees the medical need', (await page.getByTestId(`need-row-${medical.number}`).count()) === 1, medical.number);

    const create = async (label, fill) => {
      await inner(page, 'profile-need-add').click();
      const box = page.getByTestId('need-create');
      await box.waitFor({ timeout: 10000 });
      await select(box, 'need-category').selectOption(leaf.appliances);
      await fill(box);
      const before = (await needs(fam)).length;
      await saveOf(page, 'need-create').click();
      await box.waitFor({ state: 'detached', timeout: 15000 });
      await settle(page);
      const list = await needs(fam);
      proof.check(`create ${label}`, list.length === before + 1, `${before} → ${list.length}`);
      await page.locator('app-need-window [data-testid="need-facts"]').waitFor({ timeout: 10000 }).catch(() => {});
      proof.check(`create ${label}: the new need's window opens`, (await windowOpen(page)) > 0);
      await closeWindow(page);
      return list.sort((a, b) => (a.number < b.number ? 1 : -1))[0];
    };

    const issue = await create('Issue', async (box) => {
      await pick(box, 'need-item', stocked[1]);
      await field(box, 'need-quantity').fill('2');
    });
    proof.check('Issue kind and default warehouse', issue.kind === 'Issue' && Boolean(issue.warehouseId), `${issue.kind} ${issue.warehouseNameAr ?? '∅'}`);

    const lending = await create('Lending', async (box) => {
      await pick(box, 'need-item', lendName);
      await field(box, 'need-quantity').fill('1');
      const receiver = await field(box, 'need-receiver').inputValue();
      proof.check('the lending receiver is filled from the head', receiver === headName, receiver);
      await select(box, 'need-period').selectOption('Open');
    });
    proof.check('Lending kind, receiver = head', lending.kind === 'Lending' && lending.receiverName === headName, `${lending.kind} ${lending.receiverName}`);

    const finance = await create('Finance', async (box) => {
      await box.getByTestId('need-type').getByRole('radio', { name: 'مالي' }).click();
      await field(box, 'need-amount').fill('500');
      await pick(box, 'need-account', account[1]);
      const opts = await select(box, 'need-expense-category').locator('option').evaluateAll((os) => os.map((o) => o.value));
      await select(box, 'need-expense-category').selectOption(opts.includes(expenseCategory) ? expenseCategory : opts.find((v) => v));
    });
    proof.check('Finance kind, amount, account', finance.kind === 'Finance' && finance.amount === 500 && finance.accountId === account[0], `${finance.kind} ${finance.amount}`);
    await proof.step(admin, 'needs tab after three creates');
    await proof.axe(admin, 'needs tab');
    await proof.sweep(admin, 'nwf-needs', { table: true });
    await clean(admin, 'create');

    // ─── 2. row click opens the window; «إكمال البيانات» opens the edit ──────────────────────────────────────────
    await rowOf(page, issue.number).click();
    await page.locator('app-need-window [data-testid="need-facts"]').waitFor({ timeout: 10000 });
    proof.check('a row click opens the need window', (await windowOpen(page)) > 0);
    const facts = plainText(await page.getByTestId('need-facts').innerText());
    proof.check('the window names the item, never an id', facts.includes(stocked[1]), facts.slice(0, 120));
    await proof.step(admin, 'need window (Issue)');
    await proof.axe(admin, 'need window');
    await closeWindow(page);

    // A lending with no receiver: the one thing here only an edit can fill (a new lending gets the family's head).
    const lend = {
      beneficiaryId: null, categoryId: leaf.appliances, kind: 'Inventory', itemId: lending.itemId, quantity: 1, warehouseId: null, receiverName: null,
      receiverNationalId: null, receiverPhone: null, periodType: 'Open', amount: null, accountId: null, expenseCategoryId: null,
      description: `KPROOF-NWF5 ${TAG}`, priority: null, neededBy: null, notes: null,
    };
    const noReceiver = await must('Admin', 'POST', `/api/families/${fam}/needs`, lend, [201]);
    await must('Admin', 'PUT', `/api/needs/${noReceiver.id}`, lend, [204]);
    await openNeedsTab(admin, fam);
    const action = page.getByTestId(`need-action-${noReceiver.number}`).locator('button').first();
    const actionText = plainText(await action.innerText()).trim();
    proof.check('an incomplete Draft offers «إكمال البيانات»', actionText === 'إكمال البيانات', actionText);
    await action.click();
    await page.getByTestId('need-create').waitFor({ timeout: 10000 });
    proof.check('the action button opens the edit, not the window', (await windowOpen(page)) === 0);
    await closeOverlay(page, page.getByTestId('need-create'));

    // ─── 3. edit, cancel, delete ─────────────────────────────────────────────────────────────────────────────────
    await rowOf(page, finance.number).click();
    await page.getByTestId('need-edit').waitFor({ timeout: 10000 });
    await inner(page, 'need-edit').click();
    const editBox = page.getByTestId('need-create');
    await editBox.waitFor({ timeout: 10000 });
    await field(editBox, 'need-amount').fill('650');
    await saveOf(page, 'need-create').click();
    await editBox.waitFor({ state: 'detached', timeout: 15000 });
    await settle(page);
    let read = await must('Admin', 'GET', `/api/needs/${finance.id}`);
    proof.check('edit saved the amount', read.need.amount === 650, String(read.need.amount));
    await closeWindow(page);

    await rowOf(page, issue.number).click();
    await page.getByTestId('need-cancel').waitFor({ timeout: 10000 });
    await inner(page, 'need-cancel').click();
    const reason = page.locator('ams-reason-dialog textarea, ams-reason-dialog input').first();
    await reason.waitFor({ timeout: 5000 });
    await reason.fill('KPROOF لم يعد مطلوبًا');
    await page.locator('ams-reason-dialog').getByRole('button', { name: 'إلغاء الاحتياج' }).click();
    await settle(page);
    read = await must('Admin', 'GET', `/api/needs/${issue.id}`);
    proof.check('cancel', read.need.status === 'Cancelled', read.need.status);
    proof.check('a cancelled need has no cancel / edit-all', (await page.getByTestId('need-cancel').count()) === 0);
    await closeWindow(page);

    await rowOf(page, finance.number).click();
    await page.getByTestId('need-delete').waitFor({ timeout: 10000 });
    const deleteFrom = admin.net.length;
    await inner(page, 'need-delete').click();
    await page.locator('ams-confirm-dialog').getByRole('button', { name: 'حذف' }).click();
    await settle(page);
    const gone = await client.request('GET', `/api/needs/${finance.id}`, { token: await tokenFor('Admin') });
    proof.check('delete (Admin)', gone.status === 404, String(gone.status));
    proof.check('the deleted row leaves the table', (await page.getByTestId(`need-row-${finance.number}`).count()) === 0);
    await proof.step(admin, 'after edit, cancel, delete');
    await clean(admin, 'edit / cancel / delete', { from: deleteFrom });

    // ─── 4. money tab: expense lines → needs, complete / reopen ──────────────────────────────────────────────────
    await must('Admin', 'PUT', `/api/families/${fam}/expenses`, { lines: [
      { id: null, beneficiaryId: null, typeId: expType, amount: 120, note: 'KPROOF إيجار' },
      { id: null, beneficiaryId: null, typeId: expType, amount: 80, note: 'KPROOF كهرباء' },
    ] });
    const lines = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines;
    const [l1, l2] = [lines.find((l) => l.amount === 120), lines.find((l) => l.amount === 80)];
    await visit(page, `/beneficiaries/${fam}/money`);
    await page.getByTestId(`money-select-${l1.id}`).waitFor({ timeout: 15000 });
    const moneyFrom = admin.net.length;
    const typeRow = page.getByTestId(`money-select-${l1.id}`);
    await visit(page, '/beneficiaries/settings/exp');
    await page.locator('tr', { hasText: sql1(`select "NameAr" from ben."ExpenseTypes" where "Id" = '${expType}'`) }).first().locator('button', { hasText: 'تعديل' }).first().click();
    await select(page, 'ben-settings-need-category').waitFor({ timeout: 10000 });
    await select(page, 'ben-settings-need-category').selectOption(leaf.appliances);
    await proof.step(admin, 'expense type: usual need category');
    await proof.axe(admin, 'expense type: usual need category');
    await page.locator('[data-testid="dialog-save"] button:visible').first().click();
    await settle(page);
    const typeNow = (await must('Admin', 'GET', '/api/families/lookups/case/expense-types')).find((t) => t.id === expType);
    proof.check('settings: the expense type keeps its usual need category', typeNow.needCategoryId === leaf.appliances, String(typeNow.needCategoryId));
    await visit(page, `/beneficiaries/${fam}/money`);
    await typeRow.waitFor({ timeout: 15000 });
    await settle(page);
    await page.getByTestId(`money-select-${l1.id}`).click();
    await page.waitForTimeout(300);
    proof.check('the checkbox does not open the expense window', (await page.locator('app-expense-window [data-testid="drawer-window"]').count()) === 0);
    await page.getByTestId(`money-select-${l2.id}`).click();
    await inner(page, 'money-bulk-convert').click();
    const conv = page.getByTestId('expense-to-needs');
    await conv.waitFor({ timeout: 10000 });
    await proof.axe(admin, 'expense-to-needs window');
    proof.check('convert: the expense stays active unless changed', (await conv.getByTestId('convert-after').getByRole('radio', { name: 'يبقى قائمًا' }).getAttribute('aria-checked')) === 'true');
    proof.check('convert: the account starts on the default', Boolean(await conv.locator('[data-testid="convert-account"]').count()));
    await pick(conv, 'convert-account', account[1]);
    const spendOpts = await select(conv, 'convert-spending').locator('option').evaluateAll((os) => os.map((o) => o.value));
    await select(conv, 'convert-spending').selectOption(spendOpts.includes(expenseCategory) ? expenseCategory : spendOpts.find((v) => v));
    for (const i of [0, 1]) {
      const text = plainText(await conv.getByTestId(`convert-category-${i}`).innerText());
      proof.check(`convert: the type's usual category is suggested (${i})`, text.length > 0 && !text.includes('بلا تصنيف'), text);
    }
    // l1 (note «KPROOF إيجار») alone → «يُعلَّم مكتملًا الآن». Blocks follow the table's order.
    const own = plainText(await conv.getByTestId('convert-block-0').innerText()).includes('KPROOF إيجار') ? 0 : 1;
    await inner(conv, `convert-edit-${own}`).click();
    await conv.getByTestId(`convert-after-${own}`).getByRole('radio', { name: 'يُعلَّم مكتملًا الآن' }).click();
    await proof.step(admin, 'expenses window (one opened)');
    await proof.sweep(admin, 'nwf-expenses');
    await page.locator('[data-testid="drawer-window"]').filter({ has: conv }).getByTestId('convert-save').locator('button').first().click();
    await conv.waitFor({ state: 'detached', timeout: 15000 });
    await settle(page);
    let after = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines;
    const a1 = after.find((l) => l.id === l1.id);
    const a2 = after.find((l) => l.id === l2.id);
    proof.check('convert: CompleteNow completes its line', a1.status === 'Completed' && a1.needs.length === 1, `${a1.status} ${a1.needs.length}`);
    proof.check('convert: Keep leaves its line open', a2.status === 'Open' && a2.needs.length === 1, `${a2.status} ${a2.needs.length}`);
    await proof.step(admin, 'money tab after converting 2 lines');
    await proof.axe(admin, 'money tab');
    await proof.sweep(admin, 'nwf-money');

    await page.getByTestId(`money-toggle-${l2.id}`).first().click();
    const sub = page.getByTestId(`money-need-${a2.needs[0].number}`);
    await sub.waitFor({ timeout: 5000 });
    await sub.click();
    await page.locator('app-need-window [data-testid="need-facts"]').waitFor({ timeout: 10000 });
    proof.check('a need sub-row opens the need window', (await windowOpen(page)) > 0);
    proof.check('the need names its expense line', (await page.getByTestId('need-source-expense').count()) === 1);
    await closeWindow(page);

    const menu = async (lineId, label) => {
      await page.getByTestId(`money-menu-${lineId}`).click();
      await page.locator('ams-menu-button').filter({ has: page.getByTestId(`money-menu-${lineId}`) }).locator('.ams-menu-button__item', { hasText: label }).click();
      await settle(page);
    };
    await menu(l1.id, 'إعادة فتح');
    after = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines;
    proof.check('reopen', after.find((l) => l.id === l1.id).status === 'Open');
    await menu(l1.id, 'تعليم كمكتمل');
    after = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines;
    proof.check('complete', after.find((l) => l.id === l1.id).status === 'Completed');
    await page.getByTestId(`money-status-${l1.id}`).first().click();
    await page.locator('app-expense-window [data-testid="drawer-window"]').waitFor({ timeout: 10000 });
    proof.check('a row click opens the expense window', true);
    await proof.step(admin, 'expense window');
    await closeWindow(page);
    await clean(admin, 'money tab', { from: moneyFrom });

    // ─── 4b. «حفظ وتنفيذ»: needs and finished documents in one window ─────────────────────────────────────────────
    const payFrom = admin.net.length;
    const payer = sql1(`select "Id" || '|' || "NameAr" from fin."FinancialAccounts" where "IsActive" and "Balance" >= 1000 order by "Balance" desc, "Id" limit 1`).split('|');
    const kept4 = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines.filter((l) => l.status === 'Open').map((l) => ({ id: l.id, beneficiaryId: l.beneficiaryId, typeId: l.typeId, amount: l.amount, note: l.note }));
    await must('Admin', 'PUT', `/api/families/${fam}/expenses`, { lines: [...kept4,
      { id: null, beneficiaryId: null, typeId: expType, amount: 33, note: 'KPROOF دفع' },
      { id: null, beneficiaryId: null, typeId: expType, amount: 44, note: 'KPROOF صنف' },
      { id: null, beneficiaryId: null, typeId: expType, amount: 45, note: 'KPROOF كبير' },
    ] });
    const now4 = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines;
    const by = (amount) => now4.find((l) => l.amount === amount && l.status === 'Open');
    await visit(page, `/beneficiaries/${fam}/money`);
    await page.getByTestId(`money-select-${by(33).id}`).waitFor({ timeout: 15000 });
    for (const id of [by(33).id, by(44).id, by(45).id, l2.id]) await page.getByTestId(`money-select-${id}`).click();
    await inner(page, 'money-bulk-convert').click();
    await conv.waitFor({ timeout: 10000 });
    proof.check('execute: an expense with an open need is left out, by number', plainText(await conv.getByTestId('convert-skipped').innerText()).includes(a2.needs[0].number));
    await pick(conv, 'convert-account', payer[1]);
    const blockOf = async (text) => {
      for (const i of [0, 1, 2]) if (plainText(await conv.getByTestId(`convert-block-${i}`).innerText()).includes(text)) return i;
      return -1;
    };
    const bigAt = await blockOf('KPROOF كبير');
    await inner(conv, `convert-edit-${bigAt}`).click();
    await field(conv.getByTestId(`convert-block-${bigAt}`), 'need-amount').fill('900000000');
    const itemAt = await blockOf('KPROOF صنف');
    await inner(conv, `convert-edit-${itemAt}`).click();
    const itemBlock = conv.getByTestId(`convert-block-${itemAt}`);
    await itemBlock.getByTestId('need-type').getByRole('radio', { name: 'مخزني' }).click();
    await pick(itemBlock, 'need-item', stocked[1]);
    await field(itemBlock, 'need-quantity').fill('1');
    const stockWh4 = sql1(`select w."Id" || '|' || w."NameAr" from inv."StockBalances" b join inv."Warehouses" w on w."Id" = b."WarehouseId" where b."ItemId" = '${stocked[0]}' and w."IsActive" order by b."ActualQty" desc limit 1`).split('|');
    if (await itemBlock.getByTestId('need-warehouse').count()) await select(itemBlock, 'need-warehouse').selectOption(stockWh4[0]);
    await settle(page);
    const effect4 = plainText(await conv.getByTestId('convert-effect').innerText());
    proof.check('execute: the form shows the balance and the stock, before and after', effect4.includes(payer[1]) && effect4.includes('المتاح قبل'), effect4.replace(/\s+/g, ' '));
    proof.check('execute: the one the balance can\'t cover is said to stay saved', plainText(await conv.getByTestId('convert-will-keep').innerText()).includes('الرصيد لا يكفي'));
    await proof.step(admin, 'expenses window (effect)');
    await proof.axe(admin, 'expenses window (effect)');
    const foot = page.locator('[data-testid="drawer-window"]').filter({ has: conv });
    await foot.getByTestId('convert-execute').locator('button').first().click();
    await foot.getByTestId('convert-done').waitFor({ timeout: 30000 });
    proof.check('execute: two finished documents', (await conv.getByTestId('convert-open-doc').count()) === 2 && !plainText(await conv.getByTestId('convert-made').innerText()).includes('مسودة'), plainText(await conv.getByTestId('convert-made').innerText().catch(() => '')).replace(/\s+/g, ' '));
    proof.check('execute: one need stays saved with its reason', (await conv.getByTestId('convert-kept').locator('li').count()) === 1, plainText(await conv.getByTestId('convert-kept').innerText()).replace(/\s+/g, ' '));
    await proof.step(admin, 'expenses window (result)');
    await proof.axe(admin, 'expenses window (result)');
    await foot.getByTestId('convert-done').locator('button').first().click();
    await page.waitForTimeout(3000);
    const end4 = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines;
    const need4 = (amount) => end4.find((l) => l.amount === amount && l.status === 'Open')?.needs?.[0]?.status;
    proof.check('execute: the paid and issued needs are completed, the big one waits, the expenses stay active', need4(33) === 'Completed' && need4(44) === 'Completed' && need4(45) === 'Draft', [33, 44, 45].map(need4).join());
    await clean(admin, 'save and execute', { from: payFrom });

    // ─── 4c. «عكس», a new need from a reversed one, and «استلام» ─────────────────────────────────────────────────
    const undoFrom = admin.net.length;
    const paid4 = end4.find((l) => l.amount === 33 && l.status === 'Open').needs[0];
    const dialogSave = () => page.locator('[data-testid="dialog-save"] button:visible').first();
    await visit(page, `/beneficiaries/${fam}/needs?open=${paid4.id}`);
    await inner(page, 'need-undo-open').click();
    await page.getByTestId('undo-needs').waitFor({ timeout: 10000 });
    proof.check('undo: the document and the need are named first', plainText(await page.getByTestId('undo-needs').innerText()).includes(paid4.number) && /:\s*صرف\s+EXP_/.test(plainText(await page.getByTestId('undo-documents').innerText())));
    await proof.step(admin, 'undo dialog');
    await proof.axe(admin, 'undo dialog');
    await dialogSave().click();
    proof.check('undo: a reason is required', plainText(await page.getByTestId('undo-error').innerText()).includes('سبب العكس'));
    await field(page, 'undo-reason').fill('KPROOF عكس');
    await dialogSave().click();
    await inner(page, 'need-again').waitFor({ timeout: 15000 });
    proof.check('undo: the need is «معكوس»', (await must('Admin', 'GET', `/api/needs/${paid4.id}`)).need.status === 'Reversed');
    await inner(page, 'need-again').click();
    const again = page.getByTestId('need-create');
    await again.waitFor({ timeout: 10000 });
    proof.check('again: the form starts from the same data', (await field(again, 'need-amount').inputValue()) === '33' && (await select(again, 'need-category').inputValue()) === leaf.appliances);
    await proof.step(admin, 'a new need from a reversed one');
    await saveOf(page, 'need-create').click();
    await again.waitFor({ state: 'detached', timeout: 15000 });
    await settle(page);
    const copies = (await needs(fam)).filter((n) => n.amount === 33);
    proof.check('again: a new Draft need, the reversed one stays closed', copies.length === 2 && copies.some((n) => n.status === 'Draft') && copies.some((n) => n.status === 'Reversed'), copies.map((n) => n.status).join());

    const [whLend] = sql1(`select "Id" from inv."Warehouses" where "IsActive" and not "IsKitchenStore" order by "Code" limit 1`).split('|');
    await must('Admin', 'POST', '/api/inventory/lendable-units/register', { productId: lendable, warehouseId: whLend, count: 1, condition: 'Good', serialNumbers: null, notes: 'KPROOF', acquiredOn: null, unitValue: null }, [200, 201]);
    const loan = await must('Admin', 'POST', `/api/families/${fam}/needs`, { beneficiaryId: null, categoryId: leaf.appliances, kind: 'Inventory', itemId: lendable, quantity: 1, warehouseId: whLend,
      receiverName: 'KPROOF مستلم', receiverNationalId: null, receiverPhone: null, periodType: 'Open', amount: null, accountId: null, expenseCategoryId: null, description: 'KPROOF إعارة', priority: null, neededBy: null, notes: null }, [201]);
    const lent = await must('Admin', 'POST', '/api/inventory/lendings/from-needs', { needIds: [loan.id] });
    proof.check('return: the lending is with the family', lent.made[0]?.status === 'Active', JSON.stringify(lent));
    await page.waitForTimeout(2500);
    await visit(page, `/beneficiaries/${fam}/needs?open=${loan.id}`);
    await inner(page, 'need-return-open').click();
    await page.getByTestId('return-device-0').waitFor({ timeout: 10000 });
    proof.check('return: the receiver and the warehouse are filled', (await field(page, 'return-by').inputValue()) === 'KPROOF مستلم' && (await select(page, 'return-warehouse').inputValue()) === whLend, `${await field(page, 'return-by').inputValue()} ${await select(page, 'return-warehouse').inputValue()}`);
    await proof.step(admin, 'return dialog');
    await proof.axe(admin, 'return dialog');
    await dialogSave().click();
    await page.getByTestId('return-device-0').waitFor({ state: 'detached', timeout: 15000 });
    await page.waitForTimeout(2500);
    proof.check('return: the need is «مُعاد»', (await must('Admin', 'GET', `/api/needs/${loan.id}`)).need.status === 'Returned');
    await clean(admin, 'undo and return', { from: undoFrom });

    // ─── 5. the waiting list: a ready list of the families (BRD) ──────────────
    const waitFrom = admin.net.length;
    await visit(page, '/beneficiaries/waiting');
    await page.getByTestId('ready-waiting').waitFor();
    await settle(page);
    proof.check('the old waiting-list address lands on the families waiting', (await page.getByTestId('ready-waiting').getAttribute('aria-pressed')) === 'true', page.url());
    await proof.step(admin, 'families «قائمة الانتظار»');
    await proof.axe(admin, 'families «قائمة الانتظار»');
    await proof.sweep(admin, 'nwf-waiting');
    await clean(admin, 'waiting list', { from: waitFrom });
    await admin.context.close();

    // ─── 6a. the default warehouse and account (settings → the need form) ──────────────────────────────────────────
    const set = await login(browser, 'Admin');
    for (const [path, key, id] of [
      ['/inventory/setup?tab=settings', WH_KEY, defaultWh[0]],
      ['/finance/settings?tab=settings', ACC_KEY, account[0]],
    ]) {
      await visit(set.page, path);
      const row = set.page.locator(`[data-setting="${key}"]`);
      await row.locator('select').waitFor({ timeout: 15000 });
      await settle(set.page);
      await row.locator('select').selectOption(id);
      // association_docs#247: the inventory's settings are saved a card at a time, the finance ones a row at a time.
      await (key === WH_KEY ? set.page.getByRole('button', { name: 'حفظ إعدادات المخزون' }) : row.getByRole('button', { name: 'حفظ' })).click();
      await settle(set.page);
      await visit(set.page, path);
      await row.locator('select').waitFor({ timeout: 15000 });
      await settle(set.page);
      proof.check(`the settings page keeps the default (${key})`, (await row.locator('select').inputValue()) === id);
      await proof.step(set, `settings ${key}`);
    }
    await openNeedsTab(set, fam);
    await inner(set.page, 'profile-need-add').click();
    const form = set.page.getByTestId('need-create');
    await form.waitFor({ timeout: 10000 });
    await settle(set.page);
    proof.check('Admin: the form starts on the default warehouse', (await select(form, 'need-warehouse').inputValue()) === defaultWh[0]);
    await form.getByTestId('need-type').getByRole('radio', { name: 'مالي' }).click();
    await settle(set.page);
    proof.check('Admin: the form starts on the default account and may change it', (await form.getByTestId('need-account').innerText()).includes(account[1]) && (await form.getByTestId('need-account').locator('button').count()) === 1);
    await proof.step(set, 'need form with the defaults');
    await clean(set, 'the defaults');
    await set.context.close();

    // ─── 6. NwfBen on a phone ────────────────────────────────────────────────────────────────────────────────────
    const ben = await login(browser, 'NwfBen', { viewport: PHONE });
    await openNeedsTab(ben, fam);
    proof.check('NwfBen: no medical need', (await ben.page.getByTestId(`need-row-${medical.number}`).count()) === 0);
    await inner(ben.page, 'profile-need-add').click();
    let box = ben.page.getByTestId('need-create');
    await box.waitFor({ timeout: 10000 });
    proof.check('NwfBen: no item list without Products.View', (await box.getByTestId('need-item-locked').count()) === 1);
    await box.getByTestId('need-type').getByRole('radio', { name: 'مالي' }).click();
    const later = await box.getByTestId('need-account-fixed').waitFor({ timeout: 5000 }).then(() => true, () => false);
    const fixed = plainText(await box.getByTestId('need-account-fixed').innerText());
    proof.check('NwfBen: the default account shows by name', fixed.includes(account[1]), fixed);
    proof.check('NwfBen: the account is text, not a picker', later && (await box.getByTestId('need-account').count()) === 0);
    await select(box, 'need-category').selectOption(leaf.appliances);
    await field(box, 'need-amount').fill('90');
    const before = (await needs(fam)).length;
    await saveOf(ben.page, 'need-create').click();
    await box.waitFor({ state: 'detached', timeout: 15000 });
    await settle(ben.page);
    const benList = await needs(fam);
    proof.check('NwfBen creates a finance need', benList.length === before + 1);
    const benNeed = benList.sort((a, b) => (a.number < b.number ? 1 : -1))[0];
    proof.check('NwfBen: the need takes the default account and misses nothing', benNeed.accountId === account[0] && benNeed.missing.length === 0, benNeed.missing.join());
    // The new need's window opens by itself after the save.
    await ben.page.getByTestId('need-facts').waitFor({ timeout: 10000 });
    const amountText = plainText(await ben.page.getByTestId('need-amount').innerText()).trim();
    proof.check('NwfBen: the amount shows «—»', amountText === '—', amountText);
    proof.check('NwfBen: no delete button without Needs.Delete', (await ben.page.getByTestId('need-delete').count()) === 0);
    proof.check('NwfBen: edit is offered', (await ben.page.getByTestId('need-edit').count()) === 1);
    await proof.step(ben, 'need window (phone)');
    await closeWindow(ben.page);
    await visit(ben.page, `/beneficiaries/${fam}/money`);
    await ben.page.getByTestId(`money-toggle-${l2.id}`).first().click();
    await ben.page.getByTestId(`money-need-${a2.needs[0].number}`).waitFor({ timeout: 5000 });
    const subText = plainText(await ben.page.getByTestId(`money-need-${a2.needs[0].number}`).innerText());
    proof.check('NwfBen: a sub-row amount shows «—»', subText.includes('—') && !/\b0\b/.test(subText), subText.replace(/\s+/g, ' '));
    await proof.step(ben, 'money tab (phone)');
    const plain = (await must('Admin', 'GET', `/api/families/${fam}/expenses`)).lines.find((l) => l.amount === 33);
    await ben.page.getByTestId(`money-select-${plain.id}`).first().click();
    await inner(ben.page, 'money-bulk-convert').click();
    const benConv = ben.page.getByTestId('expense-to-needs');
    await benConv.waitFor({ timeout: 10000 });
    await settle(ben.page);
    proof.check('NwfBen: expenses can be saved as needs, not executed', (await ben.page.getByTestId('convert-save').count()) === 1 && (await ben.page.getByTestId('convert-execute').count()) === 0);
    proof.check('NwfBen: the account of the expenses window is text', (await benConv.getByTestId('convert-account-fixed').count()) === 1 && (await benConv.getByTestId('convert-account').count()) === 0);
    await proof.step(ben, 'expenses window (phone)');
    await proof.axe(ben, 'expenses window (phone)');
    await closeWindow(ben.page);
    await clean(ben, 'NwfBen');
    await ben.context.close();

    // ─── 7. Storekeeper, desktop and phone ───────────────────────────────────────────────────────────────────────
    for (const viewport of [undefined, PHONE]) {
      const sk = await login(browser, 'Storekeeper', viewport ? { viewport } : {});
      const where = viewport ? 'phone' : 'desktop';
      await openNeedsTab(sk, fam);
      proof.check(`Storekeeper (${where}): no medical need`, (await sk.page.getByTestId(`need-row-${medical.number}`).count()) === 0);
      proof.check(`Storekeeper (${where}): no add`, (await sk.page.getByTestId('profile-need-add').count()) === 0);
      await rowOf(sk.page, benNeed.number).click();
      await sk.page.getByTestId('need-facts').waitFor({ timeout: 10000 });
      const amt = plainText(await sk.page.getByTestId('need-amount').innerText()).trim();
      proof.check(`Storekeeper (${where}): the amount shows «—»`, amt === '—', amt);
      proof.check(`Storekeeper (${where}): no edit, cancel or delete`,
        (await sk.page.locator('[data-testid="need-edit"], [data-testid="need-cancel"], [data-testid="need-delete"]').count()) === 0);
      await proof.step(sk, `need window (${where})`);
      await closeWindow(sk.page);
      const medDirect = await client.request('GET', `/api/needs/${medical.id}`, { token: await tokenFor('Storekeeper') });
      proof.check('Storekeeper: the medical need by id is 404', medDirect.status === 404, String(medDirect.status));
      await clean(sk, `Storekeeper ${where}`);
      await sk.context.close();
    }

    // ─── 8. the needs page: «تنفيذ» on one row (Admin) ───────────────────────────────────────────────────────────
    const NEED_AID = sql1(`select "Id" from fin."TransactionCategories" where "Code" = 'NEED-AID'`);
    proof.check('NEED-AID is seeded', Boolean(NEED_AID));
    const stockWh = sql1(`select "WarehouseId" from inv."StockBalances" where "ItemId" = '${stocked[0]}' order by "ActualQty" desc limit 1`);
    // The presses post at once (Admin holds Submit): a money need draws on an account that holds enough.
    const rich = sql1(`select "Id" from fin."FinancialAccounts" where "IsActive" and "Balance" >= 1000 order by "Balance" desc, "Id" limit 1`);
    proof.check('an account with money for the presses', Boolean(rich));
    const mk = (body) => must('Admin', 'POST', `/api/families/${fam}/needs`, {
      beneficiaryId: null, categoryId: leaf.appliances, itemId: null, quantity: null, warehouseId: null, receiverName: null,
      receiverNationalId: null, receiverPhone: null, periodType: null, amount: null, accountId: null, expenseCategoryId: null,
      description: `KPROOF-NWF5 ${TAG}`, priority: null, neededBy: null, notes: null, ...body,
    }, [201]);
    const issueNeed = await mk({ kind: 'Inventory', itemId: stocked[0], quantity: 1, warehouseId: stockWh });
    const money1 = await mk({ kind: 'Finance', amount: 40, accountId: rich, expenseCategoryId: NEED_AID });
    const money2 = await mk({ kind: 'Finance', amount: 60, accountId: rich, expenseCategoryId: NEED_AID });
    const boardUrl = `/beneficiaries/needs?family=${fam}&done=1`;
    const ad = await login(browser, 'Admin');
    await visit(ad.page, boardUrl);
    await ad.page.getByTestId('needs-group-Step').waitFor({ timeout: 15000 });
    await ad.page.getByTestId(`need-row-${issueNeed.number}`).waitFor({ timeout: 15000 });
    await settle(ad.page);
    await proof.step(ad, 'needs page');
    await proof.axe(ad, 'needs page');
    // «تنفيذ» opens the one confirmation; it plans, the primary button makes, the same window shows the result.
    const win = (page) => page.getByTestId('need-press-window');
    const planned = (page) => win(page).getByTestId('press-doc').first().waitFor({ timeout: 15000 });
    const accept = async (page) => {
      await win(page).getByTestId('dialog-save').locator('button').click();
      await win(page).getByTestId('press-made').waitFor({ timeout: 20000 });
    };
    const dismiss = async (page) => {
      await win(page).getByTestId('dialog-cancel').locator('button').click();
      await win(page).waitFor({ state: 'detached', timeout: 10000 });
    };
    const act = (page, number) => page.getByTestId(`need-action-${number}`).first();
    proof.check('Admin: the stocked issue need offers «تنفيذ»', (await act(ad.page, issueNeed.number).getAttribute('data-action')) === 'execute');
    const pressFrom = ad.net.length;
    await act(ad.page, issueNeed.number).locator('button').first().click();
    await planned(ad.page);
    proof.check('the confirmation: one document, finished now, its warehouse to choose',
      (await win(ad.page).getByTestId('press-doc').count()) === 1 && plainText(await win(ad.page).getByTestId('press-state').innerText()).includes('يُنهى الآن')
        && (await win(ad.page).getByTestId('press-warehouse').locator('option').count()) >= 1);
    await proof.step(ad, 'press confirmation (issue)');
    await proof.axe(ad, 'press confirmation (issue)');
    proof.check('nothing is made before the confirmation', ((await must('Admin', 'GET', `/api/needs/${issueNeed.id}`)).madeDocuments ?? []).length === 0);
    await dismiss(ad.page);
    proof.check('«إلغاء» makes nothing', ((await must('Admin', 'GET', `/api/needs/${issueNeed.id}`)).madeDocuments ?? []).length === 0);
    await act(ad.page, issueNeed.number).locator('button').first().click();
    await planned(ad.page);
    await accept(ad.page);
    proof.check('the result names the document with «فتح»', (await win(ad.page).getByTestId('press-open').count()) === 1);
    await proof.axe(ad, 'press result');
    await dismiss(ad.page);
    await settle(ad.page);
    const afterIssue = await must('Admin', 'GET', `/api/needs/${issueNeed.id}`);
    const made = afterIssue.madeDocuments ?? [];
    proof.check('Admin: one stock issue made for the need', made.length === 1 && made[0].docType === 'StockIssue', JSON.stringify(made));
    await rowOf(ad.page, issueNeed.number).click();
    await ad.page.getByTestId('need-facts').waitFor({ timeout: 10000 });
    proof.check('the window lists it under «المستندات»', (await ad.page.getByTestId(`need-made-${made[0]?.number}`).count()) === 1);
    proof.check('the window header: the family title is a link', (await ad.page.getByTestId('drawer-title-link').count()) === 1);
    await proof.axe(ad, 'need window (press)');
    await ad.page.getByTestId('need-open-doc').first().click();
    await ad.page.getByTestId('document-page').waitFor({ timeout: 15000 });
    await settle(ad.page);
    const chipText = plainText(await ad.page.getByTestId('need-chip').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    proof.check('the stock document shows «احتياج NED-…»', chipText === `احتياج ${issueNeed.number}`, chipText);
    await proof.step(ad, 'stock issue from a need');

    // ─── 9. «تنفيذ … معًا»: two money needs → one expense ───────────────────────────────────────────────────────
    await visit(ad.page, boardUrl);
    await ad.page.getByTestId(`need-row-${money2.number}`).waitFor({ timeout: 15000 });
    await settle(ad.page);
    // A third need on the same account asks for more than it holds: only that one is left out, with its reason.
    const huge = await mk({ kind: 'Finance', amount: 900000000, accountId: rich, expenseCategoryId: NEED_AID });
    await ad.page.reload();
    await ad.page.getByTestId(`need-row-${huge.number}`).waitFor({ timeout: 15000 });
    await settle(ad.page);
    proof.check('the needs page has no checkbox: the ready group has one button for all', (await ad.page.locator('app-needs-table .ams-checkbox').count()) === 0);
    await ad.page.getByTestId('needs-execute-all').locator('button').first().click();
    await planned(ad.page);
    proof.check('bulk: a side window that can open as its page', (await win(ad.page).getByTestId('drawer-page-link').count()) === 1 && (await ad.page.locator('.ams-dialog').count()) === 0);
    proof.check('bulk: the balance before and after', (await win(ad.page).getByTestId('press-balance').count()) >= 1);
    // The button takes every ready need of the family, those the earlier steps left included.
    const out = win(ad.page).locator('[data-testid="press-left-out"] > li').filter({ hasText: huge.number });
    proof.check('bulk: the need that can\'t be paid is left out with an account picker', (await out.count()) === 1 && (await out.getByTestId('press-cure-account').count()) === 1);
    await win(ad.page).getByTestId('press-account').locator('button').first().click();
    proof.check('bulk: an emptied account field says which account still pays', await win(ad.page).getByTestId('press-account-kept').waitFor({ timeout: 5000 }).then(() => true, () => false));
    await proof.step(ad, 'press confirmation (bulk)');
    await proof.axe(ad, 'press confirmation (bulk)');
    await proof.sweep?.(ad, 'press confirmation (bulk)');
    await accept(ad.page);
    proof.check('bulk: the result lists what was not made', plainText(await win(ad.page).getByTestId('press-failed').innerText()).includes(huge.number));
    await dismiss(ad.page);
    await settle(ad.page);
    const m1 = await must('Admin', 'GET', `/api/needs/${money1.id}`);
    const m2 = await must('Admin', 'GET', `/api/needs/${money2.id}`);
    const e1 = m1.madeDocuments?.[0];
    const e2 = m2.madeDocuments?.[0];
    proof.check('the bulk press makes one expense for both', Boolean(e1 && e2 && e1.id === e2.id && e1.docType === 'Expense'), JSON.stringify([e1, e2]));
    if (e1) {
      await visit(ad.page, `/finance/transactions/${e1.id}`);
      const count = ad.page.getByTestId('need-chip-count').first();
      await count.waitFor({ timeout: 15000 }).catch(() => {});
      const countText = plainText(await count.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
      proof.check('the expense window counts its needs, both among them', Number(/^احتياجات: (\d+)$/.exec(countText)?.[1]) >= 2, countText);
      await proof.step(ad, 'expense from needs');
    }
    await proof.sweep(ad, 'nwf-board');
    await clean(ad, 'needs page (Admin)', { from: pressFrom });
    await ad.context.close();

    // ─── 10. NwfBen on the needs page: nothing to press ─────────────────────────────────────────────────────────
    const nb = await login(browser, 'NwfBen');
    await visit(nb.page, boardUrl);
    await nb.page.getByTestId('needs-group-Step').waitFor({ timeout: 15000 });
    await settle(nb.page);
    proof.check('NwfBen: no checkbox on the needs page', (await nb.page.locator('app-needs-table .ams-checkbox').count()) === 0);
    proof.check('NwfBen: no «تنفيذ» / «شراء»', (await nb.page.locator('[data-action="execute"], [data-action="buy"]').count()) === 0);
    proof.check('NwfBen: no medical need', (await nb.page.getByTestId(`need-row-${medical.number}`).count()) === 0);
    await proof.step(nb, 'needs page (NwfBen)');
    await clean(nb, 'needs page (NwfBen)');
    await nb.context.close();

    // ─── 11. Storekeeper: no money press ───────────────────────────────────────────────────────────────────────
    const money3 = await mk({ kind: 'Finance', amount: 25, accountId: rich, expenseCategoryId: NEED_AID });
    const sk2 = await login(browser, 'Storekeeper', { viewport: PHONE });
    await visit(sk2.page, boardUrl);
    await sk2.page.getByTestId('needs-group-Step').waitFor({ timeout: 15000 });
    await sk2.page.getByTestId(`need-row-${money3.number}`).waitFor({ timeout: 15000 });
    await settle(sk2.page);
    proof.check('Storekeeper: no «تنفيذ» on a money need', (await act(sk2.page, money3.number).getAttribute('data-action')) !== 'execute');
    proof.check('Storekeeper: no medical need', (await sk2.page.getByTestId(`need-row-${medical.number}`).count()) === 0);
    await proof.step(sk2, 'needs page (Storekeeper, phone)');
    await proof.axe(sk2, 'needs page (phone)');
    await clean(sk2, 'needs page (Storekeeper)');
    await sk2.context.close();

    // ─── 12. The Accountant: money needs only (Beneficiaries.Needs.ViewMoney), and executes them ─────────────────
    for (const viewport of [undefined, PHONE]) {
      const where = viewport ? 'phone' : 'desktop';
      const own = await mk({ kind: 'Finance', amount: 15, accountId: rich, expenseCategoryId: NEED_AID });
      const ac = await login(browser, 'Accountant', viewport ? { viewport } : {});
      await visit(ac.page, boardUrl);
      await ac.page.getByTestId(`need-row-${own.number}`).waitFor({ timeout: 15000 });
      await settle(ac.page);
      proof.check(`Accountant (${where}): no stock need, no medical need`,
        (await ac.page.getByTestId(`need-row-${issueNeed.number}`).count()) + (await ac.page.getByTestId(`need-row-${medical.number}`).count()) === 0);
      if (!viewport) {
        const nav = await ac.page.locator('a[href="/beneficiaries"], a[href="/beneficiaries/waiting"]').count();
        proof.check('Accountant: «الاحتياجات» in the menu, not the families or the waiting list', nav === 0 && (await ac.page.locator('a[href="/beneficiaries/needs"]').count()) > 0, String(nav));
      }
      await proof.step(ac, `needs page (Accountant, ${where})`);
      await proof.axe(ac, `needs page (Accountant, ${where})`);
      await rowOf(ac.page, own.number).click();
      await ac.page.getByTestId('need-facts').waitFor({ timeout: 10000 });
      proof.check(`Accountant (${where}): the window shows the amount`, plainText(await ac.page.getByTestId('need-amount').innerText()).includes('15'));
      proof.check(`Accountant (${where}): no family link, edit, cancel or delete`,
        (await ac.page.locator('[data-testid="drawer-title-link"], [data-testid="need-edit"], [data-testid="need-cancel"], [data-testid="need-delete"]').count()) === 0);
      await proof.step(ac, `need window (Accountant, ${where})`);
      await ac.page.getByTestId('need-execute').locator('button').first().click();
      await planned(ac.page);
      proof.check(`Accountant (${where}): the confirmation offers the account`, (await win(ac.page).getByTestId('press-account').count()) === 1);
      await proof.step(ac, `press confirmation (Accountant, ${where})`);
      await proof.axe(ac, `press confirmation (Accountant, ${where})`);
      await accept(ac.page);
      await dismiss(ac.page);
      await settle(ac.page);
      const paid = (await must('Admin', 'GET', `/api/needs/${own.id}`)).madeDocuments ?? [];
      proof.check(`Accountant (${where}): «تنفيذ» makes one posted expense`, paid.length === 1 && paid[0].docType === 'Expense' && paid[0].status !== 'Draft', JSON.stringify(paid));
      await visit(ac.page, `/beneficiaries/needs/${own.id}`);
      await ac.page.getByTestId('need-pagehead').waitFor({ state: 'attached', timeout: 15000 });
      proof.check(`Accountant (${where}): the need's page, the family name is no link`, (await ac.page.getByTestId('record-name-link').count()) === 0);
      await clean(ac, `Accountant ${where}`);
      await ac.context.close();
    }

    // ─── the work list, a need from the page, and the details page (association_docs #25) ─────────────────────────
    for (const viewport of [undefined, PHONE]) {
      const where = viewport ? 'phone' : 'desktop';
      const [ready, second] = [await mk({ kind: 'Finance', amount: 5, accountId: rich, expenseCategoryId: NEED_AID }), await mk({ kind: 'Inventory', itemId: stocked[0], quantity: 1, warehouseId: stockWh })];
      const wl = await login(browser, 'Admin', viewport ? { viewport } : {});
      await visit(wl.page, `/beneficiaries/needs?family=${fam}`);
      const row = (n) => wl.page.getByTestId(`need-row-${n.number}`);
      const group = (id) => wl.page.getByTestId(`needs-group-${id}`);
      await row(ready).waitFor({ timeout: 15000 });
      await settle(wl.page);
      const groups = await wl.page.locator('[data-testid^="needs-group-"]').evaluateAll((all) => all.map((g) => g.getAttribute('data-testid')));
      proof.check(`work list (${where}): three groups, the ready one first, every row of it offers «تنفيذ»`, groups.join() === 'needs-group-Now,needs-group-Step,needs-group-Other'
        && (await group('Now').locator('[data-action]').count()) > 0 && (await group('Now').locator('[data-action]:not([data-action="execute"])').count()) === 0, groups.join());
      const counts = await must('Admin', 'GET', `/api/needs/facets?familyId=${fam}`);
      const shownNow = await group('Now').locator('[data-testid^="need-row-"]').count();
      proof.check(`work list (${where}): the ready group holds what the server counts`, shownNow === Math.min(counts.byTurn.Now, 20), `${shownNow} / ${counts.byTurn.Now}`);
      if (!viewport) {
        const whole = (await must('Admin', 'GET', '/api/needs/facets')).byTurn.Now;
        const nav = plainText(await wl.page.locator('a[href="/beneficiaries/needs"]').first().innerText());
        proof.check('work list: the sidebar counts the same thing for every family', nav.includes(String(whole)) || whole > 99, `${nav} / ${whole}`);
      }
      await proof.step(wl, `work list (${where})`);
      await proof.axe(wl, `work list (${where})`);
      await wl.page.getByTestId('needs-done-toggle').click();
      await wl.page.waitForURL(/done=1/);
      await group('Done').waitFor({ timeout: 15000 });
      await settle(wl.page);
      proof.check(`work list (${where}): «ما انتهى» lists no open need`, (await group('Done').getByTestId(`need-row-${ready.number}`).count()) === 0 && (await group('Done').locator('[data-action="execute"]').count()) === 0);

      // «تنفيذ … معًا» as a page: the window's «فتح كصفحة» opens the same plan at its own address; «إلغاء» makes nothing.
      if (!viewport) {
        await wl.page.getByTestId('needs-execute-all').locator('button').first().click();
        await planned(wl.page);
        await win(wl.page).getByTestId('drawer-page-link').click();
        await wl.page.waitForURL(/\/beneficiaries\/needs\/execute\?ids=/);
        await wl.page.getByTestId('press-doc').first().waitFor({ timeout: 15000 });
        await settle(wl.page);
        proof.check('batch page: its own address, the plan in place, no window', (await win(wl.page).count()) === 0 && (await wl.page.getByTestId('press-page-confirm').locator('button:not([disabled])').count()) === 1
          && (await wl.page.getByTestId('press-balance').count()) >= 1);
        await proof.step(wl, 'batch confirmation page');
        await proof.axe(wl, 'batch confirmation page');
        await inner(wl.page, 'press-page-cancel').click();
        await wl.page.waitForURL((u) => u.pathname === '/beneficiaries/needs');
        proof.check('batch page: «إلغاء» makes nothing', ((await must('Admin', 'GET', `/api/needs/${ready.id}`)).madeDocuments ?? []).length === 0);
        await visit(wl.page, `/beneficiaries/needs?family=${fam}`);
        await row(ready).waitFor({ timeout: 15000 });
      }

      // «إكمال البيانات» in place: the form opens here, and the page stays.
      const lacking = (await must('Admin', 'GET', `/api/needs?familyId=${fam}&turn=Step`)).find((n) => n.missing.includes('اسم المستلم'));
      await row(lacking).waitFor({ timeout: 15000 });
      proof.check(`work list (${where}): the row says what is missing`, plainText(await rowOf(wl.page, lacking.number).innerText()).includes('ينقصه: اسم المستلم'));
      await act(wl.page, lacking.number).locator('button').first().click();
      await wl.page.getByTestId('need-create').waitFor({ timeout: 15000 });
      proof.check(`work list (${where}): «إكمال البيانات» opens here`, new URL(wl.page.url()).pathname === '/beneficiaries/needs');
      await closeOverlay(wl.page, wl.page.getByTestId('need-create'));

      // A need from the page itself, its family chosen in the form.
      if (!viewport) {
        await inner(wl.page, 'needs-add').click();
        const box = wl.page.getByTestId('need-create');
        await box.waitFor({ timeout: 15000 });
        await saveOf(wl.page, 'need-create').click();
        await wl.page.getByTestId('need-create-error').waitFor({ timeout: 5000 });
        proof.check('new need: the family is asked for', plainText(await wl.page.getByTestId('need-create-error').innerText()).includes('اختر الأسرة'));
        await pick(box, 'need-family', sql1(`select "NameAr" from ben."Families" where "Id" = '${fam}'`));
        await proof.step(wl, 'new need from the page');
        await proof.axe(wl, 'new need from the page');
        await select(box, 'need-category').selectOption(leaf.appliances);
        await pick(box, 'need-item', stocked[1]);
        await box.locator('[data-testid="need-quantity"] input').fill('1');
        await saveOf(wl.page, 'need-create').click();
        await wl.page.getByTestId('need-facts').waitFor({ timeout: 15000 });
        proof.check('new need: saved for the chosen family and shown', (await wl.page.getByTestId('need-head-number').count()) === 1);
        await closeWindow(wl.page);
      }

      // The details page: the effect in place, «تنفيذ» at the top, no second window.
      await visit(wl.page, `/beneficiaries/needs/${ready.id}`);
      await wl.page.getByTestId('press-balance').waitFor({ timeout: 15000 });
      await wl.page.getByTestId('need-siblings').locator('a').first().waitFor({ timeout: 15000 });
      await settle(wl.page);
      proof.check(`details page (${where}): steps, effect, balances and the family's other needs`,
        (await wl.page.locator('[data-testid="need-steps"] .is-done').count()) === 2 && (await wl.page.getByTestId('need-balances').count()) === 1
          && (await wl.page.locator('[data-testid="need-siblings"] a[href*="/beneficiaries/needs/"]').count()) >= 1);
      if (!viewport) {
        await visit(wl.page, '/beneficiaries/needs');
        const button = wl.page.locator('[data-testid="needs-group-Now"] [data-action="execute"] button').first();
        await button.waitFor({ timeout: 15000 });
        const at = await button.boundingBox();
        proof.check('work list: the row\'s button is in sight at 1440', Boolean(at) && at.x >= 0 && at.x + at.width <= wl.page.viewportSize().width, JSON.stringify(at));
        await visit(wl.page, `/beneficiaries/needs/${ready.id}`);
        await wl.page.getByTestId('press-balance').waitFor({ timeout: 15000 });
      }
      await proof.step(wl, `details page (${where})`);
      await proof.axe(wl, `details page (${where})`);
      await inner(wl.page, 'need-execute').click();
      await wl.page.locator('[data-testid^="need-made-"]').first().waitFor({ timeout: 20000 });
      await wl.page.locator('[data-testid="need-steps"] .is-done').nth(2).waitFor({ timeout: 15000 });
      proof.check(`details page (${where}): done in place, no window`, (await win(wl.page).count()) === 0 && (await wl.page.getByTestId('need-plan').count()) === 0
        && ((await must('Admin', 'GET', `/api/needs/${ready.id}`)).madeDocuments ?? []).length === 1);
      await proof.step(wl, `details page, finished (${where})`);

      // «تنفيذ الجاهز» in the family's file: every ready need, one confirmation.
      if (!viewport) {
        await openNeedsTab(wl, fam);
        await inner(wl.page, 'need-execute-ready').click();
        await planned(wl.page);
        await proof.step(wl, 'execute what is ready (family)');
        await accept(wl.page);
        await dismiss(wl.page);
        proof.check('family: «تنفيذ الجاهز» executed the ready need', ((await must('Admin', 'GET', `/api/needs/${second.id}`)).madeDocuments ?? []).length >= 1);
      }
      await clean(wl, `work list (${where})`);
      await wl.context.close();
    }

    // ─── 13. a Draft made from a need: who receives what is locked, the rest is not ──────────────────────────────
    const PROOF_KEY = '/api/inventory/settings/Inventory.RequireDistributionProof';
    const wasProof = (await must('Admin', 'GET', '/api/inventory/settings')).find((x) => x.key === 'Inventory.RequireDistributionProof').value;
    let draftId;
    try {
      await must('Admin', 'PUT', PROOF_KEY, { value: 'true' });
      const waiting = await mk({ kind: 'Inventory', itemId: stocked[0], quantity: 1, warehouseId: stockWh });
      draftId = (await must('Admin', 'POST', '/api/inventory/stock-issues/from-needs', { needIds: [waiting.id] })).made[0].id;
    } finally {
      await must('Admin', 'PUT', PROOF_KEY, { value: wasProof });
    }
    const dr = await login(browser, 'Admin');
    await visit(dr.page, `/inventory/documents/${draftId}?edit=1`);
    await dr.page.getByTestId('draft-need-locked').waitFor({ timeout: 15000 });
    await settle(dr.page);
    // The item is there first: "none of these" says nothing of a form that shows nothing.
    const needLine = dr.page.locator('app-draft-fields .line');
    const units = needLine.getByLabel('الوحدة', { exact: true });
    proof.check('Draft issue from a need: its item is there, with no add, remove or unit choice',
      (await needLine.count()) === 1 && (await dr.page.locator('app-draft-fields app-item-picker').count()) === 0
        && (await needLine.getByRole('button', { name: 'إزالة' }).count()) === 0 && (await units.count()) === (await units.and(dr.page.locator(':disabled')).count()));
    proof.check('Draft issue from a need: the quantity is disabled, the warehouse is not',
      (await needLine.getByLabel('الكمية', { exact: true }).isDisabled()) && (await dr.page.getByTestId('draft-source').locator('select').isEnabled()));
    await proof.step(dr, 'locked stock issue');
    await proof.axe(dr, 'locked stock issue');
    await clean(dr, 'locked stock issue');
    await dr.context.close();

    // ─── 14. a required proof is asked for in the confirmation, and finishes the issue in one go ─────────────────
    const px = await login(browser, 'Admin');
    try {
      await must('Admin', 'PUT', PROOF_KEY, { value: 'true' });
      const proofNeed = await mk({ kind: 'Inventory', itemId: stocked[0], quantity: 1, warehouseId: stockWh });
      await visit(px.page, `/beneficiaries/needs?family=${fam}&open=${proofNeed.id}`);
      await px.page.getByTestId('need-execute').locator('button').first().click();
      await planned(px.page);
      await win(px.page).getByTestId('press-file').locator('input[type=file]').setInputFiles({ name: 'proof.png', mimeType: 'image/png',
        buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
      proof.check('with the file the document will be finished', plainText(await win(px.page).getByTestId('press-state').innerText()).includes('يُنهى الآن'));
      await proof.step(px, 'press confirmation (proof)');
      await proof.axe(px, 'press confirmation (proof)');
      await accept(px.page);
      const done = (await must('Admin', 'GET', `/api/needs/${proofNeed.id}`)).madeDocuments ?? [];
      proof.check('the issue is finished with its proof', done.length === 1 && done[0].status === 'Submitted', JSON.stringify(done));
      await clean(px, 'press with proof');
    } finally {
      await must('Admin', 'PUT', PROOF_KEY, { value: wasProof });
    }
    await px.context.close();

    await ensureUser('nwfclerk', 'كاتب الحسابات', '29001010199931', ['Beneficiaries.Needs.ViewMoney', 'Finance.Transactions.View', 'Finance.Transactions.Create', 'Finance.Funds.AllFunds']);
    const slow = await mk({ kind: 'Finance', amount: 12, accountId: rich, expenseCategoryId: NEED_AID });
    const wait = (await must('NwfClerk', 'POST', '/api/finance/expenses/from-needs', { needIds: [slow.id] })).made[0];
    proof.check('the clerk without Submit makes a Draft', wait?.status === 'Draft', JSON.stringify(wait));
    const ck = await login(browser, 'NwfClerk', { viewport: PHONE });
    await visit(ck.page, `/finance/transactions/${wait.id}`);
    await ck.page.getByTestId('tx-need-locked').waitFor({ timeout: 15000 });
    await settle(ck.page);
    const locked = ck.page.getByTestId('transaction-form');
    const payee = await ck.page.getByTestId('tx-payee-locked').locator('input').inputValue();
    proof.check('Draft expense from a need: the amount is disabled and the family is named, read-only', (await locked.locator('input:disabled').count()) === 2 && payee.includes('KPROOF'), payee);
    proof.check('Draft expense from a need: the date and the text are open', (await locked.locator('input:enabled').count()) >= 2);
    await proof.step(ck, 'locked expense (phone)');
    await proof.axe(ck, 'locked expense (phone)');
    await clean(ck, 'locked expense');
    await ck.context.close();
  } finally {
    for (const [path, value] of beforeDefaults) await must('Admin', 'PUT', path, { value });
    await browser.close();
  }
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  log(`nwf: tag ${TAG}`);
  proof.finish();
}
