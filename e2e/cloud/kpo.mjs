// Linux cloud container only. association_docs#97 live proof: «أوامر الشراء» in the kitchen, one window per order.
// - KitchenManager, desktop: the three ready lists; a new order by hand with two items, «تأكيد الأمر»; its window
//   opens on the rows to receive; more than ordered is refused in words with no call; a partial receipt leaves the rest
//   open; «إغلاق بما استُلم» asks for a reason in a second side window. A draft is started from its row, then cancelled
//   with a reason.
// - Cook, phone: no «أمر شراء جديد», no start on a draft typed by hand; «استلام» on the row, then in the rows.
// - InventoryManager, the inventory's page (association_docs#241): the three ready lists; the search; an order past its date in red;
//   «تأكيد الأمر» from the row; «استلام» opens the receipt of what is left; cancelled with a reason in a side window.
//   Every step: no failed call, no GUID, no foreign date, no Latin UI text; axe 0 serious on the list, the form and the
//   window; the 390/768/1100/1440 sweep of the list and the window.
// Data: KPROOF-KPO items (new each run), four purchase orders of the first kitchen warehouse, left as they end (BR-007).
//   node e2e/cloud/kpo.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { latinWords, launch, log, login, plainText, Proof, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kpo');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const NOTES = `KPROOF-KPO ${run}`;
const KITCHEN = '/kitchen/supply?tab=purchase-orders';
const ORDERS = '/api/inventory/purchase-orders';
const PHONE = { width: 390, height: 844 };
const list = (data) => (Array.isArray(data) ? data : data.items);

// ─── data (Admin through the API) ─────────────────────────────────────────────────────────────────────────────────
async function seed() {
  const store = (await must('Admin', 'GET', '/api/kitchen/warehouses')).find((w) => w.warehouseIsActive);
  if (!store) throw new Error('no active kitchen warehouse: add one to «مخازن المطبخ» first');
  const unit = list(await must('Admin', 'GET', '/api/inventory/uoms')).find((u) => u.allowsFractions);
  const group = list(await must('Admin', 'GET', '/api/inventory/item-groups'))[0];
  const item = async (name) => {
    const nameAr = `KPROOF-KPO ${name} ${run}`;
    const { id } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: group.id, stockUomId: unit.id, attributeIds: null, description: null });
    return { id, nameAr };
  };
  const rice = await item('أرز');
  const oil = await item('زيت');
  /** An order typed by hand, a draft or started. */
  const order = async (started) => {
    const { id } = await must('Admin', 'POST', ORDERS, { warehouseId: store.warehouseId, supplierId: null, notes: NOTES });
    await must('Admin', 'POST', `${ORDERS}/${id}/lines`, { productId: rice.id, quantity: 4, notes: null, uomId: null });
    if (started) await must('Admin', 'PUT', `${ORDERS}/${id}/send`, {});
    return read(id);
  };
  return { store, rice, oil, order };
}
const read = (id) => must('Admin', 'GET', `${ORDERS}/${id}`);

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Those on screen: the bell's list is a hidden dialog of every page. */
const windows = (page) => page.locator('[role="dialog"]').filter({ visible: true });
const top = (page) => windows(page).last();
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const rowOf = (page, order) => page.locator(`[data-row-id="${order.id}"]`).first();
const receiving = (page, item) => windows(page).first().getByRole('group', { name: item.nameAr });
const settle = async (page, ms = 400) => {
  await settled(page);
  await page.waitForTimeout(ms);
};
/** Clicks and waits for the call it makes. */
async function sends(page, method, path, click) {
  const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname === path), click()]);
  await settle(page);
  return res;
}
async function clean(s, label, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400 && c.status !== 401);
  proof.check(`${label}: no failed call (${s.role})`, bad.length === 0, bad.map((c) => `${c.status} ${c.method} ${c.path}`).join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only (${s.role})`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : undefined);

async function addItem(page, item, quantity) {
  const form = top(page);
  await form.locator('[data-testid="order-add-item"] input').fill(item.nameAr);
  await page.locator('.ams-entity-picker__option', { hasText: item.nameAr }).first().dispatchEvent('mousedown');
  const row = form.getByRole('group', { name: item.nameAr });
  await row.waitFor({ timeout: 10000 });
  await settle(page);
  await row.getByLabel('الكمية').fill(String(quantity));
}

// ─── the kitchen manager ────────────────────────────────────────────────────────────────────────────────────────────
async function manager(browser, d) {
  const s = await login(browser, 'KitchenManager');
  const { page } = s;
  const from = s.net.length;
  const draft = await d.order(false);
  await visit(page, KITCHEN);
  const ready = (await page.locator('.ams-list__pick').allInnerTexts()).map((t) => plainText(t).replace(/[\s\d]+/g, ''));
  proof.check('manager: the ready lists', ready.join('|') === 'مفتوحة|مستلمة|الكل', ready.join('|'));
  await clean(s, 'manager: the list', from);
  await proof.axe(s, 'kitchen orders list');
  await proof.sweep(s, 'kpo-list', { table: true });

  // A new order by hand, started.
  await button(page, 'أمر شراء جديد').click();
  await addItem(page, d.rice, 5);
  await addItem(page, d.oil, 2);
  await button(top(page), 'المزيد من التفاصيل').click();
  await top(page).getByLabel('ملاحظات').fill(NOTES);
  await proof.axe(s, 'the new order');
  await shot(page, 'new-order');
  await sends(page, 'POST', ORDERS, () => button(top(page), 'تأكيد الأمر').click());
  await receiving(page, d.rice).waitFor({ timeout: 15000 });
  await settle(page);
  const id = new URL(page.url()).searchParams.get('open');
  let order = await read(id);
  proof.check('manager: the new order is started with its two items', order.status === 'InProgress' && order.lines.length === 2 && order.notes === NOTES, `${order.number} ${order.status}`);
  proof.check('manager: its one window shows the rows to receive', (await windows(page).count()) === 1 && (await receiving(page, d.oil).count()) === 1);
  await proof.axe(s, 'the order window');
  await proof.sweep(s, 'kpo-window', { drawer: '[data-testid="drawer-window"]' });
  await shot(page, 'receive');

  // More than ordered: refused here, in words, with no call.
  const receipt = `/api/kitchen/purchase-orders/${id}/receive`;
  await receiving(page, d.rice).getByLabel('المستلم').fill('6');
  await receiving(page, d.rice).getByLabel('السعر', { exact: true }).fill('30');
  const before = s.net.length;
  await button(windows(page).first(), 'استلام').click();
  await settle(page);
  const said = await windows(page).first().getByRole('alert').innerText();
  proof.check('manager: more than ordered is refused in words', said.includes('أكبر من الباقي في الأمر') && !s.net.slice(before).some((c) => c.path === receipt), said);

  // A partial receipt.
  await receiving(page, d.rice).getByLabel('المستلم').fill('3');
  await receiving(page, d.oil).getByLabel('المستلم').fill('');
  await sends(page, 'POST', receipt, () => button(windows(page).first(), 'استلام').click());
  order = await read(id);
  const left = await receiving(page, d.rice).getByLabel('المستلم').inputValue();
  proof.check('manager: a partial receipt leaves the rest open', order.status === 'PartiallyReceived' && left === '2' && (await receiving(page, d.oil).count()) === 1, `${order.status}, left ${left}`);

  // Closing short asks for a reason in a window on top.
  await button(windows(page).first(), 'إغلاق بما استُلم').click();
  await top(page).locator('textarea').waitFor();
  proof.check('manager: the reason is asked in a second side window', (await windows(page).count()) === 2 && (await page.locator('.ams-reason-dialog').count()) === 0);
  await top(page).locator('textarea').fill(`${NOTES} لن يصل الباقي`);
  await sends(page, 'POST', `${ORDERS}/${id}/close-short`, () => button(top(page), 'إغلاق').last().click());
  order = await read(id);
  proof.check('manager: closed with what was received', order.status === 'ClosedShort', order.status);
  await page.getByTestId('drawer-close').first().click();
  await settle(page);
  await page.getByTestId('ready-received').click();
  await settle(page);
  proof.check('manager: it is now under «مستلمة»', (await rowOf(page, order).count()) === 1);
  await page.getByTestId('ready-open').click();
  await settle(page);

  // A draft started from its row, then cancelled.
  await sends(page, 'PUT', `${ORDERS}/${draft.id}/send`, () => button(rowOf(page, draft), 'تأكيد الأمر').click());
  proof.check('manager: started from the row, whose next button is now «استلام»', (await windows(page).count()) === 0 && (await button(rowOf(page, draft), 'استلام').count()) === 1);
  await rowOf(page, draft).click();
  await button(windows(page).first(), 'إلغاء الأمر').click();
  await top(page).locator('textarea').fill(`${NOTES} تجربة`);
  await sends(page, 'PUT', `${ORDERS}/${draft.id}/cancel`, () => button(top(page), 'إلغاء الأمر').click());
  proof.check('manager: cancelled with a reason', (await read(draft.id)).status === 'Cancelled');
  await clean(s, 'manager: the whole walk', from);
  await s.context.close();
}

// ─── the cook ───────────────────────────────────────────────────────────────────────────────────────────────────────
async function cook(browser, d) {
  const [draft, started] = [await d.order(false), await d.order(true)];
  const s = await login(browser, 'Cook', { viewport: PHONE, touch: true });
  const { page } = s;
  const from = s.net.length;
  await visit(page, KITCHEN);
  proof.check('cook: no «أمر شراء جديد»', (await button(page, 'أمر شراء جديد').count()) === 0);
  proof.check('cook: a draft typed by hand has no button', (await rowOf(page, draft).count()) === 1 && (await rowOf(page, draft).getByRole('button', { name: 'تأكيد الأمر' }).count()) === 0);
  await shot(page, 'cook-list');
  await button(rowOf(page, started), 'استلام').click();
  const row = receiving(page, d.rice);
  await row.waitFor({ timeout: 15000 });
  await settle(page);
  proof.check('cook: neither cancels nor closes', (await button(windows(page).first(), 'إلغاء الأمر').count()) === 0 && (await button(windows(page).first(), 'إغلاق بما استُلم').count()) === 0);
  await row.getByLabel('السعر', { exact: true }).fill('28');
  await proof.axe(s, 'the order window on a phone');
  await shot(page, 'cook-receive');
  await sends(page, 'POST', `/api/kitchen/purchase-orders/${started.id}/receive`, () => button(windows(page).first(), 'استلام').click());
  proof.check('cook: received all of it', (await read(started.id)).status === 'Received' && (await row.count()) === 0);
  await clean(s, 'cook: the whole walk', from);
  await s.context.close();
  await must('Admin', 'PUT', `${ORDERS}/${draft.id}/cancel`, { reason: NOTES });
}

// ─── the inventory's own page ───────────────────────────────────────────────────────────────────────────────────────
async function inventory(browser, d) {
  const kitchen = (await must('Admin', 'GET', '/api/kitchen/warehouses')).map((w) => w.warehouseId);
  const store = list(await must('Admin', 'GET', '/api/inventory/warehouses')).find((w) => w.isActive && !kitchen.includes(w.id));
  const vendor = list(await must('Admin', 'GET', '/api/suppliers/lookup?type=Vendor'))[0];
  if (!store || !vendor) return log('inventory: no main warehouse outside the kitchen, or no vendor, so its page is not walked');
  const { id } = await must('Admin', 'POST', ORDERS, { warehouseId: store.id, supplierId: vendor.id, notes: NOTES, requestedDeliveryDate: '2026-01-05' });
  await must('Admin', 'POST', `${ORDERS}/${id}/lines`, { productId: d.rice.id, quantity: 4, notes: null, uomId: null });
  const draft = await read(id);
  const s = await login(browser, 'InventoryManager');
  const { page } = s;
  const from = s.net.length;
  await visit(page, '/inventory/purchase-orders');
  const lists = await page.locator('.ams-list__pick').allInnerTexts();
  proof.check('inventory: opens on «تنتظر الاستلام», with «مسودات» and «الكل»', lists.map((t) => t.replace(/[\d\s—]+$/, '')).join('|') === 'تنتظر الاستلام|مسودات|الكل', lists.join('|'));
  await page.getByTestId('orders-search').fill(draft.number);
  await settle(page, 800);
  proof.check('inventory: a draft does not wait for receipt', (await rowOf(page, draft).count()) === 0);
  await page.getByTestId('ready-drafts').click();
  await settle(page);
  proof.check('inventory: the search finds it among the drafts, and a draft is not late', (await page.locator('[data-row-id]').count()) === 1 && (await rowOf(page, draft).locator('.is-late').count()) === 0);
  await sends(page, 'PUT', `${ORDERS}/${id}/send`, () => button(rowOf(page, draft), 'تأكيد الأمر').click());
  proof.check('inventory: confirmed from the row, with no window', (await read(id)).status === 'InProgress' && (await windows(page).count()) === 0);
  await page.getByTestId('ready-waiting').click();
  await settle(page);
  proof.check('inventory: it waits for receipt, and its date is red', (await rowOf(page, draft).locator('.is-late').count()) === 1);
  await proof.axe(s, 'the inventory list');
  await proof.sweep(s, 'kpo-inventory-list', { table: true });
  await shot(page, 'inventory-list');
  await button(rowOf(page, draft), 'استلام').click();
  await page.waitForURL((u) => u.pathname === '/inventory/documents/new' && u.searchParams.get('purchaseOrderId') === id, { timeout: 15000 });
  await settle(page);
  proof.check('inventory: «استلام» opens the receipt of the order', page.url().includes('type=PurchaseReceipt'), page.url());

  await visit(page, `/inventory/purchase-orders?open=${id}`);
  proof.check('inventory: its window says the day has passed', (await windows(page).first().getByTestId('po-late').count()) === 1);
  await proof.axe(s, 'the inventory order window');
  await button(windows(page).first(), 'إلغاء الأمر').click();
  await top(page).locator('textarea').waitFor();
  proof.check('inventory: the reason is asked at the side', (await windows(page).count()) === 2 && (await page.locator('.ams-reason-dialog').count()) === 0);
  await top(page).locator('textarea').fill(`${NOTES} تجربة`);
  await sends(page, 'PUT', `${ORDERS}/${id}/cancel`, () => button(top(page), 'إلغاء الأمر').click());
  proof.check('inventory: cancelled with a reason', (await read(id)).status === 'Cancelled');
  await clean(s, 'inventory: its page', from);
  await s.context.close();
}

const browser = await launch();
try {
  const d = await seed();
  await manager(browser, d);
  await cook(browser, d);
  await inventory(browser, d);
} catch (error) {
  proof.fail(`stopped: ${error.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
