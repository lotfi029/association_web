// The notification center (association_docs#293), as «مدير النظام» on a computer and as the storekeeper on a phone, through the real
// /login. The stack has it open for everyone (`Notifications:OpenForAll`). The proof makes two items fall under «حد الطلب» in one document.
//   1. The bell «الإشعارات» counts the unread; its list opens at the side (a bottom sheet on a phone), by day, Arabic only.
//   2. A notification opens its items, each with «شراء», which opens an order already filled for that item and writes nothing.
//   3. One of the two back over its limit: «بقي 1 من 2». Both: «تم».
//   4. Reading it is the person's own.
//   5. «تحديد الكل كمقروء» empties the bell. A person who has none, whatever the others were told of, is told so.
//   6. Loans (association_docs#294), told in the morning: a late one says «متأخر»; «إرجاع», «تمديد» and «تحديد موعد» open the loan at that
//      form, over its own window, and write nothing until the form is sent.
//   7. A person the center is closed for (an operator turned `Notifications:OpenForAll` off): no bell, nothing is asked, and the menu keeps its counts.
// The morning comes when the day the loans were told on is moved back in the stack's database (as ntf-morning.mjs of the API does).
// It holds on a stack where other proofs left notifications of any module, for anybody but the person of 5.
// Data: one KPROOF-NTF warehouse, unit and group (reused), one employee with no role (reused), and two new items each run (never deleted,
// BR-007); back over the limit at the end.
//   node e2e/cloud/ntf.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { client, draftIssue, must, tokenFor } from './api.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { failedCalls, latinWords, launch, login, openLogin, Proof, readUntil, ROLES, settled, signInOnPage, visit } from './login.mjs';
import { listWindow, morning, spaces } from './ntflib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (data) => (Array.isArray(data) ? data : data.items);

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const employeeOf = async (role) => JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8')).sub;
const same = async (path, body, make) => list(await must('Admin', 'GET', path)).find((x) => x.nameAr === body.nameAr)?.id ?? (await must('Admin', 'POST', make ?? path, body)).id;

async function document(route, target, lines, over = {}) {
  const { id } = await must('Admin', 'POST', `/api/inventory/${route}`, {
    header: {
      postingDate: today, sourceWarehouseId: null, targetWarehouseId: target, receiptKind: null, supplierId: null, issueTo: null, familyId: null,
      beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF-NTF', ...over,
    },
    lines: lines.map(([itemId, line]) => ({
      itemId, uomId: null, qty: 0, rate: null, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false,
      unitIds: null, notes: null, ...line,
    })),
  });
  await must('Admin', 'POST', `/api/inventory/${route}/${id}/submit`, {});
}

async function seed() {
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTF وحدة', symbol: null, allowsFractions: true });
  const group = await same('/api/inventory/item-groups', { nameAr: 'KPROOF-NTF قسم', parentId: null });
  const category = list(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const store = { nameAr: 'KPROOF-NTF مخزن' };
  store.id = await same('/api/inventory/warehouses?includeInactive=true&kind=All', { code: 'KPNTF', nameAr: store.nameAr, warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-NTF' }, '/api/inventory/warehouses');
  for (const role of ['Admin', 'Storekeeper']) {
    const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
    if (mine.warehouses.find((w) => w.id === store.id)?.canOperate ?? mine.canOperateAll) continue;
    await must('Admin', 'POST', `/api/inventory/warehouses/${store.id}/keepers`, { employeeId: await employeeOf(role) });
  }
  const vendor = await same('/api/suppliers', { nameAr: 'KPROOF-NTF مورد', supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTF' });
  const items = [];
  for (const name of ['أرز', 'سكر']) {
    const nameAr = `KPROOF-NTF ${name} ${run}`;
    const { id } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null });
    items.push({ id, nameAr });
  }
  await document('purchase-receipts', store.id, items.map((i) => [i.id, { qty: 20, rate: 1 }]), { receiptKind: 'Purchase', supplierId: vendor });
  for (const i of items) await must('Admin', 'PUT', `/api/inventory/items/${i.id}/reorder-levels`, { warehouseId: store.id, minQty: 10 });
  return { store, group, items };
}
/** One count sets the stock of each item. */
const count = ({ store }, rows) => document('stock-adjustments', store.id, rows.map(([i, countedQty]) => [i.id, { countedQty }]), { reason: 'KPROOF-NTF جرد' });
const told = (role, { items }) =>
  readUntil(async () => list(await must(role, 'GET', '/api/notifications?pageSize=50')).find((n) => n.kind === 11 && items.some((i) => n.lineAr.includes(i.nameAr))), Boolean, 40000);
const rowOf = async (role, id) => list(await must(role, 'GET', '/api/notifications?pageSize=50')).find((n) => n.id === id);

/** Two late loans and two open ones, each with a family of its own, told in one morning. */
async function lend({ store, group }) {
  const day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
  const socialStatusId = await same('/api/social-statuses', { nameAr: 'KPROOF-NTF حالة' });
  const caseTypeIds = [await same('/api/case-types', { nameAr: 'KPROOF-NTF نوع' })];
  const piece = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTF قطعة', symbol: null, allowsFractions: false });
  const bed = (await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: `KPROOF-NTF سرير ${run}`, itemGroupId: group, stockUomId: piece, isTemplate: false, attributeIds: null, description: null })).id;
  await must('Admin', 'PUT', `/api/inventory/items/${bed}/lendable`, { isLendable: true, defaultLoanDays: 30 });
  await morning(13, 14); // what was there before
  const loans = [];
  for (const [name, due] of [['أسرة أولى', day(-5)], ['أسرة ثانية', day(-5)], ['أسرة ثالثة', null], ['أسرة رابعة', null]]) {
    const nameAr = `KPROOF-NTF ${name} ${run}`;
    const { id: familyId } = await createFamily((m, path, body) => must('Admin', m, path, body), { fullNameAr: nameAr, socialStatusId, caseTypeIds, head: familyHead(nameAr) });
    const { id } = await must('Admin', 'POST', '/api/inventory/lendings/opening', {
      familyId, beneficiaryId: null, warehouseId: store.id, productId: bed, supplierId: null, count: 1, serialNumbers: null, condition: 'Good', unitValue: null,
      purpose: 'KPROOF-NTF', periodType: due ? 'Fixed' : 'Open', lentOn: day(-200), expectedReturnDate: due, receiverName: 'KPROOF-NTF مستلم',
      receiverNationalId: null, receiverPhone: null, notes: null,
    });
    loans.push({ id, nameAr });
  }
  await morning(13, 14);
  return { late: loans.slice(0, 2), open: loans.slice(2) };
}

/** A person with no role and one permission that no kind asks for: nothing is ever told to them. Created once. */
async function nobody() {
  const [email, nationalId, admin] = [ROLES.NtfNone, '29001010199961', await tokenFor('Admin')];
  let person = await client.findEmployee(admin, { email, nationalId });
  if (!person) {
    const departmentId = list(await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive).id;
    await must('Admin', 'POST', '/api/employees', { firstNameAr: 'KPROOF-NTF', lastNameAr: 'بلا إشعارات', nationalId, departmentId, hireDate: '2026-01-01', notes: 'KPROOF-NTF', email });
    person = await client.findEmployee(admin, { email, nationalId });
  }
  await client.ensureUserLogin(admin, person.id, person.userName ?? 'kproof.ntfnone', { grant: !person.hasSystemAccess });
  const { permissions } = await must('Admin', 'GET', `/api/employees/${person.id}/permissions/map`);
  const permission = 'HR.Departments.View';
  if (permissions.find((p) => p.permission === permission)?.overrideState !== 'Granted') await must('Admin', 'POST', `/api/employees/${person.id}/permissions/grant`, { permission, reason: 'KPROOF-NTF', expiresAt: null });
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const bell = (page) => page.locator('[data-testid="bell"] button');
/** In one read: a number that goes away between two would leave the second waiting for it. */
const mark = async (page) => ((await page.locator('[data-testid="bell-number"]').allInnerTexts())[0] ?? '').trim();
const says = (n) => (n === 0 ? '' : n > 99 ? '99+' : String(n));
const loansWindow = (page) => page.getByRole('dialog', { name: 'الإعارات', exact: true });
const oneWindow = (page) => page.getByRole('dialog', { name: 'الأصناف', exact: true });
const rowIn = (page, id) => listWindow(page).locator(`[data-notification="${id}"]`);
/** What the list calls each module: a person with several has a filter for each. */
const MODULES = { sponsorships: 'الكفالات', families: 'الأسر', inventory: 'المخزون', kitchen: 'المطبخ', finance: 'الحسابات', employees: 'الموظفون', me: 'لي' };
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/ntf-${s.role}-${name}.png` }) : null);

async function openList(page) {
  await bell(page).click();
  await listWindow(page).locator('[data-notification], .ams-empty').first().waitFor({ timeout: 20000 });
  await settled(page);
}

/** Opens the notification of these loans and presses a button of one of them: its window opens at that form, and nothing is sent. */
async function loanStep(s, loans, loan, button, form, name) {
  const { page, net } = s;
  await visit(page, '/home');
  await openList(page);
  await listWindow(page).locator('[data-notification]', { hasText: loans[0].nameAr }).locator('[data-testid="notification-open"]').click();
  const record = loansWindow(page).locator(`[data-record="${loan.id}"]`);
  await record.waitFor({ timeout: 20000 });
  const names = spaces(await loansWindow(page).innerText());
  proof.check(`«${button}»: the window names the families, never the device`, loans.every((l) => names.includes(l.nameAr)) && !names.includes('سرير'), names);
  const sent = net.length;
  await record.getByRole('button', { name: button }).click();
  const at = page.getByRole('dialog', { name: form });
  await proof.until(`«${button}» opens the loan at «${form}»`, async () => (await at.count()) === 1, () => page.url());
  await proof.until('and the address keeps the loan alone', () => page.url().includes(`open=${loan.id}`) && !page.url().includes('do='), () => page.url());
  await settled(page);
  await shot(s, name);
  proof.check('and nothing is sent', !net.slice(sent).some((c) => c.method !== 'GET' && c.path.startsWith('/api/inventory')));
  await at.getByRole('button', { name: 'إلغاء' }).click();
  await proof.until('closing the form leaves the loan', async () => (await page.getByRole('dialog', { name: loan.nameAr }).count()) === 1, () => page.url());
}

async function person(browser, role, d, id, options, phone) {
  const s = await login(browser, role, options);
  const { page, net } = s;
  await visit(page, '/home');
  const { unread } = await must(role, 'GET', '/api/notifications/unread-count');
  await proof.until(`${role}: the bell counts the unread`, async () => (await mark(page)) === says(unread), () => mark(page));
  proof.check(`${role}: and says it`, (await bell(page).getAttribute('aria-label')) === `الإشعارات، ${unread} غير مقروء`, await bell(page).getAttribute('aria-label'));

  await openList(page);
  const box = await listWindow(page).boundingBox();
  const { width, height } = page.viewportSize();
  if (phone) proof.check(`${role}: a bottom sheet over the whole width`, box.x === 0 && box.width === width && Math.abs(box.y + box.height - height) <= 1 && box.y > 0, JSON.stringify(box));
  else proof.check(`${role}: at the side, left of the page`, box.x < 40 && box.width < width / 2 && box.height > height * 0.8, JSON.stringify(box));
  const row = rowIn(page, id);
  const text = spaces(await row.innerText());
  proof.check(`${role}: the row has its text, the two items and the time`, text.startsWith('صنفان تحت حد الطلب') && d.items.every((i) => text.includes(i.nameAr)) && /\d\d:\d\d$/.test(text), text);
  proof.check(`${role}: under «اليوم»`, spaces(await listWindow(page).locator('[data-testid="notification-day"]').first().innerText()) === `اليوم، ${today.split('-').reverse().join('/')}`);
  proof.check(`${role}: its button is ${phone ? 'not shown on a phone' : 'beside it'}`, (await row.getByRole('button', { name: /^شراء/ }).filter({ visible: true }).count()) === (phone ? 0 : 1));
  const chips = (await listWindow(page).locator('[data-testid="notification-filters"] button').allInnerTexts()).map(spaces);
  const { modules } = await must(role, 'GET', '/api/notifications');
  proof.check(`${role}: the three first filters, and one for each module when there are several`, JSON.stringify(chips) === JSON.stringify(['الكل', `غير مقروء (${unread})`, 'تنتظر إجراء', ...(modules.length > 1 ? modules.map((m) => MODULES[m]) : [])]), chips.join(' | '));
  if (phone) {
    const small = await listWindow(page).locator('button').filter({ visible: true }).evaluateAll((els) => els.filter((e) => !e.classList.contains('ams-opener') && e.getBoundingClientRect().height < 44).map((e) => e.getAttribute('aria-label') ?? e.textContent.trim()));
    proof.check(`${role}: every target is at least 44px`, small.length === 0, small.join(' | '));
  }
  proof.check(`${role}: no sideways scroll`, (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  const latin = await latinWords(page, '[role="dialog"]');
  proof.check(`${role}: Arabic only`, latin.length === 0, latin.join(' '));
  await shot(s, 'list');
  await proof.axe(s, 'the list');
  await proof.step(s, 'the list');

  await row.locator('[data-testid="notification-open"]').click();
  await oneWindow(page).locator('[data-record]').first().waitFor({ timeout: 20000 });
  const records = (await oneWindow(page).locator('[data-record]').allInnerTexts()).map(spaces);
  proof.check(`${role}: it opens its two items, each with «شراء»`, records.length === 2 && d.items.every((i) => records.includes(`${i.nameAr} شراء`)), records.join(' | '));
  proof.check(`${role}: and says where they come from`, spaces(await oneWindow(page).innerText()).includes('من الإشعار: صنفان تحت حد الطلب'));
  await proof.until(`${role}: the bell counts one less`, async () => (await mark(page)) === says(unread - 1), () => mark(page));
  await shot(s, 'records');
  await proof.axe(s, 'the records');

  const wrote = net.length;
  await oneWindow(page).locator(`[data-record="${d.items[0].id}"] button`).click();
  const order = page.locator('[data-testid="purchase-order-new"]');
  await order.waitFor({ timeout: 30000 });
  await settled(page);
  const lines = await order.locator('[data-item-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id')));
  proof.check(`${role}: «شراء» opens an order for that item alone`, JSON.stringify(lines) === JSON.stringify([d.items[0].id]), String(lines.length));
  proof.check(`${role}: and nothing was written`, net.slice(wrote).every((c) => c.method === 'GET'), net.slice(wrote).filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`).join(' '));
  await shot(s, 'order');
  await proof.step(s, 'the order');
  await page.keyboard.press('Escape');
  await order.waitFor({ state: 'detached', timeout: 10000 });
  proof.check(`${role}: closing the order leaves the items there`, (await oneWindow(page).count()) === 1);
  await page.keyboard.press('Escape');
  await oneWindow(page).waitFor({ state: 'detached', timeout: 10000 });
  proof.check(`${role}: still waiting, and read`, await rowOf(role, id).then((n) => !n.isDone && !n.isUnread && n.remaining === 2));
  return s;
}

/** Signs in a person whose preferences say what the API says while the center is not open for them. */
async function closedFor(browser, role) {
  const s = await openLogin(browser, role);
  await s.page.route('**/api/employees/me/preferences', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    return response.ok() ? route.fulfill({ response, json: { ...(await response.json()), notificationsBell: false } }) : route.fulfill({ response });
  });
  await signInOnPage(s.page, role);
  return s;
}

const browser = await launch();
try {
  const d = await seed();
  await count(d, d.items.map((i) => [i, 5]));
  const { id } = await told('Admin', d);
  await told('Storekeeper', d);
  // Each person has a notification of their own.
  const theirs = (await told('Storekeeper', d)).id;

  const admin = await person(browser, 'Admin', d, id, {}, false);
  proof.check('Storekeeper: not read by what Admin did', (await rowOf('Storekeeper', theirs)).isUnread);
  const keeper = await person(browser, 'Storekeeper', d, theirs, { viewport: { width: 390, height: 844 }, touch: true }, true);

  await count(d, [[d.items[0], 15]]);
  await readUntil(async () => (await rowOf('Admin', id)).remaining === 1, Boolean, 40000);
  await openList(admin.page);
  proof.check('one of two is back: «بقي 1 من 2»', spaces(await rowIn(admin.page, id).innerText()).includes('بقي 1 من 2'), spaces(await rowIn(admin.page, id).innerText()));
  await admin.page.mouse.click(admin.page.viewportSize().width - 20, 400); // the menu, beside the window
  await proof.until('a click beside the list closes it, focus back on the bell', async () => (await listWindow(admin.page).count()) === 0 && (await bell(admin.page).evaluate((e) => e === document.activeElement)));
  await count(d, [[d.items[1], 15]]);
  await readUntil(async () => (await rowOf('Admin', id)).isDone, Boolean, 40000);
  await openList(admin.page);
  const done = spaces(await rowIn(admin.page, id).innerText());
  proof.check('both are back: «تم», and no button', done.includes('تم') && !done.includes('شراء'), done);
  await rowIn(admin.page, id).locator('[data-testid="notification-open"]').click();
  await proof.until('its window says that nothing waits', async () => spaces(await oneWindow(admin.page).innerText().catch(() => '')).includes('تم، ولا شيء ينتظر هنا.'));
  await shot(admin, 'done');
  await admin.page.keyboard.press('Escape');

  await openList(keeper.page);
  const all = listWindow(keeper.page).getByRole('button', { name: 'تحديد الكل كمقروء' });
  if (await all.isEnabled()) await all.click();
  await proof.until('Storekeeper: «تحديد الكل كمقروء» empties the bell', async () => (await mark(keeper.page)) === '' && (await all.isDisabled()), () => mark(keeper.page));
  await keeper.page.keyboard.press('Escape');

  await nobody();
  const none = await login(browser, 'NtfNone');
  await openList(none.page);
  proof.check('NtfNone: has none, and is told so', spaces(await listWindow(none.page).innerText()).includes('لا إشعارات لك الآن ما يحتاج إليك سيظهر هنا.'), spaces(await listWindow(none.page).innerText()));
  proof.check('NtfNone: and the bell has no number', (await mark(none.page)) === '' && (await bell(none.page).getAttribute('aria-label')) === 'الإشعارات', await bell(none.page).getAttribute('aria-label'));
  await shot(none, 'empty');
  await proof.step(none, 'no notifications');

  const { late, open } = await lend(d);
  const loans = await login(browser, 'Storekeeper');
  await visit(loans.page, '/home');
  await openList(loans.page);
  const lateRow = listWindow(loans.page).locator('[data-notification]', { hasText: late[0].nameAr });
  const lateText = spaces(await lateRow.innerText());
  proof.check('two late loans: one notification, «متأخر»', lateText.startsWith('تأخر إرجاع إعارتين') && lateText.includes(late[1].nameAr) && lateText.includes('متأخر') && lateText.includes('إرجاع'), lateText);
  const openText = spaces(await listWindow(loans.page).locator('[data-notification]', { hasText: open[0].nameAr }).innerText());
  proof.check('two open loans: another, not late', openText.startsWith('إعارتان مفتوحتان') && openText.includes(open[1].nameAr) && !openText.includes('متأخر'), openText);
  await shot(loans, 'late');
  await proof.step(loans, 'the list with loans');
  await loanStep(loans, late, late[0], 'إرجاع', 'إرجاع الأجهزة', 'return');
  await loanStep(loans, late, late[1], 'تمديد', 'تعديل المدة', 'extend');
  await loanStep(loans, open, open[0], 'تحديد موعد', 'تعديل المدة', 'date');

  await draftIssue('Storekeeper', 'NTF مغلق', today); // so that something waits, and the menu has a count to keep
  const closed = await closedFor(browser, 'Storekeeper');
  await visit(closed.page, '/home');
  await proof.until('closed for the person: the menu keeps its counts', async () => Number((await closed.page.locator('[data-nav-id="docs"] .sb__badge').allInnerTexts())[0] ?? 0) > 0);
  proof.check('and there is no bell', (await closed.page.getByTestId('search-open').isVisible()) && (await closed.page.getByTestId('bell').count()) === 0);
  proof.check('and no notification is asked for', !closed.net.some((c) => c.path.startsWith('/api/notifications')));
  await shot(closed, 'closed');
  await proof.axe(closed, 'without the bell');

  for (const s of [admin, keeper, none, loans, closed]) {
    const failed = failedCalls(s.net);
    proof.check(`${s.role}: no failed call`, failed.length === 0, JSON.stringify(failed));
    await s.context.close();
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
