// The notification center (association_docs#293), as «مدير النظام» on a computer and as the storekeeper on a phone, through the real
// /login. The stack has it open for everyone (`Notifications:OpenForAll`). The proof makes two items fall under «حد الطلب» in one document.
//   1. The bell «الإشعارات» counts the unread; its list opens at the side (a bottom sheet on a phone), by day, Arabic only.
//   2. A notification opens its items, each with «شراء», which opens an order already filled for that item and writes nothing.
//   3. One of the two back over its limit: «بقي 1 من 2». Both: «تم».
//   4. Reading it is the person's own.
//   5. «تحديد الكل كمقروء» empties the bell. A person who has none is told so.
//   6. An API that does not say the bell is open: today's bell, and nothing is asked.
// Data: one KPROOF-NTF warehouse, unit and group (reused), and two new items each run (never deleted, BR-007); back over the limit at the end.
//   node e2e/cloud/ntf.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, todaysBell, visit } from './login.mjs';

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
  return { store, items };
}
/** One count sets the stock of each item. */
const count = ({ store }, rows) => document('stock-adjustments', store.id, rows.map(([i, countedQty]) => [i.id, { countedQty }]), { reason: 'KPROOF-NTF جرد' });
const told = (role, { items }) =>
  readUntil(async () => list(await must(role, 'GET', '/api/notifications?pageSize=50')).find((n) => n.kind === 11 && items.some((i) => n.lineAr.includes(i.nameAr))), Boolean, 40000);
const rowOf = async (role, id) => list(await must(role, 'GET', '/api/notifications?pageSize=50')).find((n) => n.id === id);

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const bell = (page) => page.locator('[data-testid="bell"] button');
const mark = async (page) => ((await page.locator('[data-testid="bell-number"]').count()) ? (await page.locator('[data-testid="bell-number"]').innerText()).trim() : '');
const says = (n) => (n === 0 ? '' : n > 99 ? '99+' : String(n));
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const oneWindow = (page) => page.getByRole('dialog', { name: 'الأصناف', exact: true });
const rowIn = (page, id) => listWindow(page).locator(`[data-notification="${id}"]`);
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/ntf-${s.role}-${name}.png` }) : null);

async function openList(page) {
  await bell(page).click();
  await listWindow(page).locator('[data-notification], .ams-empty').first().waitFor({ timeout: 20000 });
  await settled(page);
}

async function person(browser, role, d, id, options, phone) {
  const s = await login(browser, role, options);
  const { page, net } = s;
  await visit(page, '/home');
  const { unread } = await must(role, 'GET', '/api/notifications/unread-count');
  await proof.until(`${role}: the bell counts the unread`, async () => (await mark(page)) === says(unread), () => mark(page));
  proof.check(`${role}: and says it`, (await bell(page).getAttribute('aria-label')) === `الإشعارات، ${unread} غير مقروء`, await bell(page).getAttribute('aria-label'));
  proof.check(`${role}: today's bell is not there`, (await page.locator('[data-bell-key], .tb__pop').count()) === 0);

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
  proof.check(`${role}: the three first filters`, JSON.stringify(chips) === JSON.stringify(['الكل', `غير مقروء (${unread})`, 'تنتظر إجراء']), chips.join(' | '));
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
  await admin.page.keyboard.press('Escape');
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

  const cook = await login(browser, 'Cook');
  await openList(cook.page);
  proof.check('Cook: has none, and is told so', spaces(await listWindow(cook.page).innerText()).includes('لا إشعارات لك الآن ما يحتاج إليك سيظهر هنا.'), spaces(await listWindow(cook.page).innerText()));
  await shot(cook, 'empty');
  await proof.step(cook, 'no notifications');

  todaysBell();
  const before = await login(browser, 'Storekeeper');
  await visit(before.page, '/home');
  proof.check('not open for the person: today\'s bell', ((await bell(before.page).getAttribute('aria-label')) ?? '').startsWith('التنبيهات'));
  proof.check('and no notification is asked for', !before.net.some((c) => c.path.startsWith('/api/notifications')));

  for (const s of [admin, keeper, cook, before]) {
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
