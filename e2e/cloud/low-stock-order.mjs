// OP-81 live proof: «أمر شراء» on «أصناف تحت الحد الأدنى».
// - Admin, desktop: the button is on this report only; the window lists every short item, ticked with its shortage; items of
//   two warehouses make two draft orders with no supplier, listed as links that open the purchase-order window; the same
//   items then read «في أمر شراء مفتوح» and start unticked.
// - InventoryManager, phone: the window fills the screen with its button fixed at the bottom; an item the server refuses
//   (the refusal is played by the proof, once) is named with the server's words and tried again alone; the one order opens.
// Data: two KPROOF-OP81 warehouses (reused), new KPROOF-OP81 items each run, and THREE DRAFT PURCHASE ORDERS EACH RUN, LEFT
// BEHIND AS DRAFTS (BR-007) with «KPROOF-OP81 …» in their notes. The report also lists real items: the proof unticks all of
// them and orders its own only. At the end its items' minimums go to 0, so they leave the report.
//   node e2e/cloud/low-stock-order.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { failedCalls, latinWords, launch, log, login, Proof, readUntil, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('low-stock-order');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const NOTES = `KPROOF-OP81 ${run}`;
const REPORT = '/reports?m=inventory&r=low-stock';
const REFUSAL = 'رفض تجريبي من الاختبار.';
const list = (data) => (Array.isArray(data) ? data : data.items);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const employeeOf = async (role) => JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8')).sub;

async function warehouse(code, nameAr) {
  const all = list(await must('Admin', 'GET', '/api/inventory/warehouses?includeInactive=true&kind=All'));
  // Every warehouse has a category; the general one («عام») comes with the system.
  const category = list(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const id =
    all.find((w) => w.nameAr === nameAr)?.id ??
    (await must('Admin', 'POST', '/api/inventory/warehouses', { code, nameAr, warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-OP81' })).id;
  for (const role of ['Admin', 'InventoryManager']) {
    const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
    if (mine.warehouses.find((w) => w.id === id)?.canOperate ?? mine.canOperateAll) continue;
    await must('Admin', 'POST', `/api/inventory/warehouses/${id}/keepers`, { employeeId: await employeeOf(role) });
  }
  return { id, nameAr };
}

const minimums = [];
async function item(name, store, minQty, place) {
  const nameAr = `KPROOF-OP81 ${name} ${run}`;
  const { id } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: place.group, stockUomId: place.unit.id, attributeIds: null, description: null });
  await must('Admin', 'PUT', `/api/inventory/items/${id}/reorder-levels`, { warehouseId: store.id, minQty });
  minimums.push([id, store.id]);
  return { id, nameAr, minQty };
}

async function seed() {
  const units = list(await must('Admin', 'GET', '/api/inventory/uoms'));
  const unit = units.find((u) => u.nameAr === 'KPROOF-OP81 وحدة') ?? { nameAr: 'KPROOF-OP81 وحدة', ...(await must('Admin', 'POST', '/api/inventory/uoms', { nameAr: 'KPROOF-OP81 وحدة', symbol: null, allowsFractions: true })) };
  const groups = list(await must('Admin', 'GET', '/api/inventory/item-groups'));
  const group = (groups.find((g) => g.nameAr === 'KPROOF-OP81 قسم') ?? (await must('Admin', 'POST', '/api/inventory/item-groups', { nameAr: 'KPROOF-OP81 قسم', parentId: null }))).id;
  const place = { unit, group };
  const first = await warehouse('KPOP81A', 'KPROOF-OP81 مخزن أول');
  const second = await warehouse('KPOP81B', 'KPROOF-OP81 مخزن ثان');
  return {
    unit, first, second,
    lentils: await item('عدس', first, 12, place), rice: await item('أرز', first, 5, place), blanket: await item('بطانية', second, 8, place),
    sugar: await item('سكر', second, 6, place), salt: await item('ملح', second, 4, place),
  };
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** Every order the page creates is named in its notes; `made` keeps the ids and what the app itself sent. */
async function nameOrders(page, made) {
  await page.route('**/api/inventory/purchase-orders', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = route.request().postDataJSON();
    const response = await route.fetch({ postData: JSON.stringify({ ...body, notes: NOTES }) });
    if (response.ok()) made.push({ id: (await response.json()).id, body });
    return route.fulfill({ response });
  });
}

const orderButton = (page) => page.locator('[data-testid="report-order"] button');
const orderWindow = (page) => page.getByRole('dialog', { name: 'أمر شراء', exact: true });
const rowOf = (page, it) => orderWindow(page).locator('[data-order-item]', { hasText: it.nameAr });
const tick = (page, it) => rowOf(page, it).locator('input[type="checkbox"]');
const amount = (page, it) => rowOf(page, it).locator('input[type="number"]');
const says = async (page) => (await orderWindow(page).locator('[data-testid="order-says"]').innerText()).trim();
const confirm = (page) => orderWindow(page).locator('.ams-drawer__foot button').first();
/** The existing purchase-order window, once it shows the order's number. */
const poWindow = (page, number) => page.locator('[role="dialog"]', { hasText: number });

async function openReport(page, query = '') {
  await visit(page, REPORT + query);
  await page.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
}
async function openWindow(page, it) {
  await orderButton(page).click();
  await rowOf(page, it).waitFor({ timeout: 60000 });
  await settled(page);
}

/** Unticks every row, and waits until they show it: a row ticked too early would be left as it is, then unticked. */
async function tickNone(page) {
  const all = orderWindow(page).locator('[data-testid="order-all"]');
  const ticked = () => orderWindow(page).locator('[data-order-item] input[type="checkbox"]:checked').count();
  const rows = await orderWindow(page).locator('[data-order-item]').count();
  // Some may start unticked (already on order): the first press then ticks the rest.
  if (!(await all.isChecked())) {
    await all.click();
    await readUntil(ticked, (n) => n === rows);
  }
  await all.click();
  await readUntil(ticked, (n) => n === 0);
}

async function checkOrder(label, id, store, lines) {
  const o = await must('Admin', 'GET', `/api/inventory/purchase-orders/${id}`);
  const got = o.lines.map((l) => [l.productId, l.quantity]).sort();
  const want = lines.map(([it, qty]) => [it.id, qty]).sort();
  proof.check(`${label}: a draft for ${store.nameAr}, no supplier, its items in their quantities`, o.status === 'Draft' && o.supplierId === null && o.warehouseId === store.id && o.notes === NOTES && eq(got, want), `${o.number} ${o.status} ${JSON.stringify(o.lines.map((l) => l.quantity))}`);
  return o.number;
}

async function admin(browser, d) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  const made = [];
  await nameOrders(page, made);
  await visit(page, '/reports?m=inventory&r=stock-balance');
  await page.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  proof.check('Admin: another report has no «أمر شراء»', (await orderButton(page).count()) === 0);

  await openReport(page);
  await openWindow(page, d.lentils);
  const total = (await must('Admin', 'GET', '/api/inventory/reports/low-stock')).length;
  const shown = await orderWindow(page).locator('[data-order-item]').count();
  const out = orderWindow(page).locator('[data-testid="order-left-out"]');
  proof.check('Admin: every short item is listed, or the window says that some were left out', shown === total || (shown < total && (await out.count()) === 1), `${shown} of ${total}`);
  for (const it of [d.lentils, d.rice, d.blanket]) {
    // The unit comes from the item's own read, after the row.
    await proof.until(`Admin: ${it.nameAr} starts ticked with its shortage, in its unit`, async () => (await tick(page, it).isChecked()) && Number(await amount(page, it).inputValue()) === it.minQty && (await rowOf(page, it).innerText()).includes(d.unit.nameAr), () => amount(page, it).inputValue());
  }
  await proof.axe(s, 'low-stock order window');
  if (shots) await page.screenshot({ path: `${shots}/window-desktop.png` });

  await tickNone(page);
  await proof.until('Admin: nothing ticked, the confirm button is off', () => confirm(page).isDisabled(), () => says(page));
  for (const it of [d.lentils, d.rice, d.blanket]) await tick(page, it).check();
  await proof.until('Admin: two warehouses, two orders, said before confirming', async () => (await says(page)) === 'سيُنشأ أمرا شراء، أمر لكل مخزن.', () => says(page));
  await amount(page, d.rice).fill('0');
  await proof.until('Admin: a quantity of zero is refused', async () => (await confirm(page).isDisabled()) && (await rowOf(page, d.rice).innerText()).includes('أكبر من صفر'), () => says(page));
  await amount(page, d.rice).fill('7.5');
  const latin = await latinWords(page, '[role="dialog"]');
  proof.check('Admin: Arabic only', latin.length === 0, latin.join(' '));
  await proof.step(s, 'the window before confirming');

  await confirm(page).click();
  await orderWindow(page).locator('.order__open').nth(1).waitFor({ timeout: 30000 });
  proof.check('Admin: the app names no supplier', made.length === 2 && made.every((m) => m.body.supplierId === null), JSON.stringify(made.map((m) => m.body)));
  const byStore = (store) => made.find((m) => m.body.warehouseId === store.id)?.id;
  await checkOrder('Admin, first order', byStore(d.first), d.first, [[d.lentils, 12], [d.rice, 7.5]]);
  const number = await checkOrder('Admin, second order', byStore(d.second), d.second, [[d.blanket, 8]]);
  await proof.axe(s, 'the created orders');
  if (shots) await page.screenshot({ path: `${shots}/orders-desktop.png` });
  await orderWindow(page).getByRole('button', { name: `أمر شراء ${d.second.nameAr}` }).click();
  const opened = await poWindow(page, number).waitFor({ timeout: 20000 }).then(() => true, () => false);
  await settled(page);
  proof.check('Admin: a link opens its order in the purchase-order window, where the draft can be completed', opened && (await poWindow(page, number).getByRole('button', { name: 'تعديل المورد والملاحظات' }).count()) === 1, number);
  await proof.step(s, 'an order opened from the list');
  await page.keyboard.press('Escape');
  await poWindow(page, number).waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined);
  proof.check('Admin: Escape closes the order only, the list is still there', (await poWindow(page, number).count()) === 0 && (await orderWindow(page).count()) === 1);
  await page.keyboard.press('Escape');

  await openReport(page, `&f.warehouseId=${d.first.id}`);
  await openWindow(page, d.lentils);
  await rowOf(page, d.lentils).getByText('في أمر شراء مفتوح').waitFor({ timeout: 20000 }).catch(() => undefined);
  proof.check('Admin: an item now on an open order says so and starts unticked', (await rowOf(page, d.lentils).innerText()).includes('في أمر شراء مفتوح') && !(await tick(page, d.lentils).isChecked()));
  await proof.step(s, 'the same report again');
  await s.context.close();
}

async function manager(browser, d) {
  const s = await login(browser, 'InventoryManager', { viewport: { width: 390, height: 844 } });
  const { page } = s;
  const made = [];
  const sent = [];
  await nameOrders(page, made);
  await page.route('**/api/inventory/purchase-orders/*/lines', (route) => {
    const { productId } = route.request().postDataJSON();
    sent.push(productId);
    if (sent.length > 1) return route.continue();
    return route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ title: 'Kproof.Refused', status: 409, detail: REFUSAL }) });
  });
  await openReport(page, `&f.warehouseId=${d.second.id}`);
  await openWindow(page, d.sugar);
  const box = await orderWindow(page).boundingBox();
  proof.check('InventoryManager (phone): the window fills the screen', box.x === 0 && box.y === 0 && box.width === 390 && box.height === 844, JSON.stringify(box));
  const button = await confirm(page).boundingBox();
  proof.check('InventoryManager (phone): the main button is fixed at the bottom, at least 44px', button.height >= 44 && button.y + button.height <= 844 && button.y > 844 - 120, JSON.stringify(button));
  const small = await orderWindow(page).locator('button, label, input[type="number"]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.getAttribute('aria-label') ?? e.textContent.trim()));
  proof.check('InventoryManager (phone): every target is at least 44px', small.length === 0, small.join(' | '));
  proof.check('InventoryManager (phone): no sideways scroll', (await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await proof.axe(s, 'low-stock order window (phone)');
  if (shots) await page.screenshot({ path: `${shots}/window-phone.png` });

  // Rows of earlier runs have left the report; an item still on an open order starts unticked.
  await tickNone(page);
  await tick(page, d.sugar).check();
  await tick(page, d.salt).check();
  await confirm(page).click();
  await orderWindow(page).getByText(REFUSAL).waitFor({ timeout: 30000 });
  const refused = [d.sugar, d.salt].find((it) => it.id === sent[0]);
  const left = await orderWindow(page).locator('[data-order-item]').allInnerTexts();
  proof.check('InventoryManager: the refused item is the only one left, with the server\'s words', left.length === 1 && left[0].includes(refused.nameAr) && left[0].includes(REFUSAL), left.join(' | '));
  await proof.axe(s, 'an item was refused (phone)');
  if (shots) await page.screenshot({ path: `${shots}/refused-phone.png` });
  await orderWindow(page).getByRole('button', { name: 'إعادة المحاولة' }).click();
  await page.locator('[role="dialog"]', { hasText: 'PO' }).waitFor({ timeout: 30000 });
  await settled(page);
  proof.check('InventoryManager: trying again sends that item only, and no second order', made.length === 1 && sent.length === 3 && sent[2] === refused.id, `${made.length} orders, ${sent.length} item calls`);
  const number = await checkOrder('InventoryManager', made[0].id, d.second, [[d.sugar, 6], [d.salt, 4]]);
  proof.check('InventoryManager: the one order is open in the purchase-order window', (await poWindow(page, number).count()) === 1, number);
  await proof.step(s, 'the order opened by itself (phone)');
  // The played 409 never left the browser; anything else that failed did.
  const failed = failedCalls(s.net);
  proof.check('InventoryManager: no failed call but the played refusal', failed.length === 1 && failed[0].startsWith('409') && failed[0].endsWith('/lines'), failed.join(', '));
  await s.context.close();
}

const browser = await launch();
try {
  const data = await seed();
  await admin(browser, data);
  await manager(browser, data);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  for (const [id, warehouseId] of minimums) await must('Admin', 'PUT', `/api/inventory/items/${id}/reorder-levels`, { warehouseId, minQty: 0 }).catch((e) => proof.fail(`minimum not reset: ${e.message}`));
  log(`draft purchase orders of this run stay behind, with «${NOTES}» in their notes`);
  proof.finish();
}
