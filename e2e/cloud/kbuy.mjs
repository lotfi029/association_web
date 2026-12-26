// Linux cloud container only. association_docs#91 live proof: a production line's materials are bought and received inside
// its own window.
// - Cook, phone: «شراء المواد» on the filled rows creates the order and starts it in one call; the rows to receive come by
//   themselves; every field is 44px or more with the keyboard of digits, the button at the bottom; more than ordered is
//   refused in words with no call; a partial receipt leaves the rest open; the rest makes the line ready.
// - KitchenManager, desktop: a draft order raised for one of two items shows «بدء التنفيذ» here; once started its rows come
//   first and the other item under them as still short, bought without leaving; a receipt with the supplier's invoice.
// - Cook, desktop: the answer about a purchase is lost, and the API finishes only after the window has read again: pressing
//   again makes no second order.
//   Every step: no failed call, no GUID, no foreign date, no Latin UI text; axe 0 serious; the width sweep of the window.
// Data: KPROOF-KBUY items, one meal and three lines (new each run) in the first active kitchen warehouse, left as they end
// (BR-007).
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/kbuy.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { loseAnswer, SAFE_TO_REPEAT } from './klib.mjs';
import { latinWords, launch, log, login, Proof, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kbuy');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const PHONE = { width: 390, height: 844 };
const LINES = '/api/kitchen/production-lines';
const ORDERS = '/api/inventory/purchase-orders';
const list = (data) => (Array.isArray(data) ? data : data.items);
const id = (t) => `[data-testid="${t}"]`;
/** The button itself: its `ams-button` host has no box of its own. */
const MAIN = `${id('line-main')} button`;

// ─── data (Admin through the API) ─────────────────────────────────────────────────────────────────────────────────
async function seed() {
  const store = (await must('Admin', 'GET', '/api/kitchen/warehouses')).find((w) => w.warehouseIsActive);
  if (!store) throw new Error('no active kitchen warehouse: add one to «مخازن المطبخ» first');
  const fund = (await must('Admin', 'GET', '/api/kitchen/lookups/funds')).find((f) => f.isActive);
  const unit = list(await must('Admin', 'GET', '/api/inventory/uoms')).find((u) => u.allowsFractions);
  const group = list(await must('Admin', 'GET', '/api/inventory/item-groups'))[0];
  const item = async (name) => {
    const nameAr = `KPROOF-KBUY ${name} ${run}`;
    const made = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: group.id, stockUomId: unit.id, attributeIds: null, description: null });
    return { id: made.id, nameAr };
  };
  const rice = await item('أرز');
  const oil = await item('زيت');
  const meal = await must('Admin', 'POST', '/api/kitchen/meals', { nameAr: `KPROOF-KBUY وجبة ${run}`, categoryId: null, unitLabel: 'وجبة', shelfLife: 24, shelfLifeUnit: 'Hours', description: null });
  const recipe = await must('Admin', 'POST', `/api/kitchen/meals/${meal.id}/recipe-versions`, { nameAr: 'KPROOF', mode: 'PerMeal', yieldServings: 1, copyFromVersionId: null });
  for (const it of [rice, oil]) await must('Admin', 'POST', `/api/kitchen/recipe-versions/${recipe.id}/ingredients`, { itemId: it.id, uomId: null, qty: 0.5, notes: null });
  await must('Admin', 'POST', `/api/kitchen/recipe-versions/${recipe.id}/activate`, {});
  /** Ten meals: five of each item, none of it in the warehouse. */
  const line = async (name) => {
    const plannedDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const made = await must('Admin', 'POST', LINES, { mealId: meal.id, servings: 10, plannedDate, recipeVersionId: null, sponsorSupplierId: null, fundId: fund?.id ?? null, warehouseId: store.warehouseId, nameAr: `KPROOF-KBUY ${name} ${run}`, notes: null });
    await must('Admin', 'POST', `${LINES}/${made.id}/activate`, {});
    return made.id;
  };
  return { rice, oil, cookLine: await line('بند الطباخ'), managerLine: await line('بند المدير'), lostLine: await line('بند انقطع رده') };
}
/** The line's newest purchase order, once it is in `status`; the API makes and starts it a moment after it answers. */
async function orderIn(lineId, status) {
  for (let i = 0; i < 40; i++) {
    const { materialRequests } = await must('Admin', 'GET', `${LINES}/${lineId}`);
    const found = materialRequests.find((r) => r.purchaseOrderId && r.purchaseOrderStatus === status);
    if (found) return must('Admin', 'GET', `${ORDERS}/${found.purchaseOrderId}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`the line has no ${status} order after 20 s`);
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const step = (page, name) => page.locator(`${id('line-step')}[data-step="${name}"]`);
const row = (page, item) => page.getByRole('group', { name: item.nameAr }).filter({ visible: true });
const main = (page) => page.locator(MAIN);
const label = async (page) => (await main(page).innerText()).trim();
const settle = async (page, ms = 400) => {
  await settled(page);
  await page.waitForTimeout(ms);
};
/** Clicks and waits for the call it makes; the request as sent and the answer. */
async function sends(page, method, path, click) {
  const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname === path, { timeout: 15000 }), click()]);
  await settle(page);
  return res;
}
async function clean(s, name, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400);
  proof.check(`${name}: no failed call (${s.role})`, bad.length === 0, bad.map((c) => `${c.status} ${c.method} ${c.path}`).join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${name}: Arabic only (${s.role})`, latin.length === 0, latin.join(', '));
  await proof.step(s, name);
}
const oneWindow = async (page, name) => proof.check(`${name}: still the line's one window`, (await page.locator('[role="dialog"]:visible').count()) === 1);
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/kbuy-${name}.png` }) : undefined);

/** One hand: fields a thumb can hit, digits on the keyboard, and the button at the bottom. */
async function oneHand(page, name) {
  const fields = await page.locator(`${id('drawer-window')} input[type="number"]`).filter({ visible: true }).evaluateAll((els) => els.map((e) => ({ height: e.getBoundingClientRect().height, keyboard: e.inputMode })));
  proof.check(`${name}: fields of 44px or more, with the keyboard of digits`, fields.length > 0 && fields.every((f) => f.height >= 44 && f.keyboard === 'decimal'), JSON.stringify(fields));
  const box = await main(page).boundingBox();
  const bottom = box.y + box.height;
  proof.check(`${name}: the button is at the bottom, 44px or more`, box.height >= 44 && bottom <= PHONE.height && bottom >= PHONE.height - 60, JSON.stringify(box));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${name}: nothing wider than the screen`, wide <= 0, String(wide));
}

// ─── the cook, on a phone ───────────────────────────────────────────────────────────────────────────────────────────
async function cook(browser, d) {
  const s = await login(browser, 'Cook', { viewport: PHONE, touch: true });
  const { page } = s;
  const from = s.net.length;
  await visit(page, `/kitchen/production?tab=lines&open=${d.cookLine}`);
  await row(page, d.rice).waitFor({ timeout: 15000 });
  await settle(page);
  const filled = await row(page, d.rice).getByLabel('الكمية').inputValue();
  proof.check('cook: the rows are filled with what is short', filled === '5' && (await row(page, d.oil).count()) === 1 && (await label(page)) === 'شراء المواد', filled);
  await oneHand(page, 'cook: buying');
  await proof.axe(s, 'buying in the line');
  await shot(page, 'cook-buy');

  // One call creates the order and starts it.
  const before = s.net.length;
  await sends(page, 'POST', `${LINES}/${d.cookLine}/purchase-order`, () => main(page).click());
  await step(page, 'receive').waitFor({ timeout: 25000 });
  await row(page, d.rice).waitFor({ timeout: 15000 });
  await settle(page);
  const written = s.net.slice(before).filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/auth/'));
  const order = await orderIn(d.cookLine, 'InProgress');
  proof.check('cook: bought and started in one call', written.length === 1 && order.lines.length === 2, `${written.map((c) => `${c.method} ${c.path}`).join(', ')} → ${order.number} ${order.status}`);
  await oneWindow(page, 'cook: receiving');
  await oneHand(page, 'cook: receiving');
  await proof.axe(s, 'receiving in the line');
  await shot(page, 'cook-receive');

  // More than ordered: refused here, in words, with no call.
  const receipt = `/api/kitchen/purchase-orders/${order.id}/receive`;
  for (const it of [d.rice, d.oil]) await row(page, it).getByLabel('السعر', { exact: true }).fill('30');
  await row(page, d.rice).getByLabel('المستلم').fill('6');
  const sent = s.net.length;
  await main(page).click();
  await settle(page);
  const alert = page.locator(`${id('drawer-window')} [role="alert"]`).filter({ visible: true }).first();
  const said = await alert.innerText();
  proof.check('cook: more than ordered is refused in words', said.includes('أكبر من الباقي في الأمر') && !s.net.slice(sent).some((c) => c.path === receipt), said);
  const at = await alert.boundingBox();
  proof.check('cook: the reason is in view', at.y >= 0 && at.y + at.height <= PHONE.height, JSON.stringify(at));

  // A partial receipt, then the rest.
  await row(page, d.rice).getByLabel('المستلم').fill('3');
  await sends(page, 'POST', receipt, () => main(page).click());
  await row(page, d.oil).waitFor({ state: 'detached', timeout: 15000 });
  await settle(page);
  const left = await row(page, d.rice).getByLabel('المستلم').inputValue();
  const partly = await must('Admin', 'GET', `${ORDERS}/${order.id}`);
  proof.check('cook: a partial receipt leaves the rest open', partly.status === 'PartiallyReceived' && left === '2', `${partly.status}, left ${left}`);
  await row(page, d.rice).getByLabel('السعر', { exact: true }).fill('30');
  await sends(page, 'POST', receipt, () => main(page).click());
  await step(page, 'start').waitFor({ timeout: 25000 });
  proof.check('cook: with everything in, the line is ready', (await label(page)) === 'بدء الإنتاج', await label(page));
  await clean(s, 'cook: the whole walk', from);
  await s.context.close();
}

// ─── the kitchen manager, on a desktop ──────────────────────────────────────────────────────────────────────────────
async function manager(browser, d) {
  // A draft order the kitchen raised for the rice only.
  await must('Admin', 'POST', `${LINES}/${d.managerLine}/purchase-order`, {
    lineIds: null, destinationWarehouseId: null, fundId: null, supplierId: null, purchaseOrderId: null, requestedDeliveryDate: null, notes: null, sendForApproval: false,
    items: [{ itemId: d.rice.id, quantity: 5, uomId: null, unitPrice: 30, lineId: d.managerLine }],
  });
  const draft = await orderIn(d.managerLine, 'Draft');
  const s = await login(browser, 'KitchenManager');
  const { page } = s;
  const from = s.net.length;
  await visit(page, `/kitchen/production?tab=lines&open=${d.managerLine}`);
  await main(page).waitFor({ timeout: 15000 });
  proof.check('manager: a draft order shows «بدء التنفيذ» here', (await label(page)) === 'بدء التنفيذ', await label(page));
  await sends(page, 'PUT', `${ORDERS}/${draft.id}/send`, () => main(page).click());
  await row(page, d.rice).waitFor({ timeout: 15000 });
  await settle(page);

  // Both apply: the rows to receive, then what is still short.
  const short = page.locator(id('line-still-short'));
  const [rows, under] = [await page.locator('ams-receive-rows').boundingBox(), await short.boundingBox()];
  proof.check('manager: the rows to receive come first, what is short under them', rows.y + rows.height <= under.y && (await short.innerText()).includes(d.oil.nameAr) && (await label(page)) === 'استلام');
  await proof.axe(s, 'receiving with something still short');
  await proof.sweep(s, 'kbuy-window', { drawer: id('drawer-window') });
  await shot(page, 'manager-receive');

  // The rest is bought without leaving, and what was typed to receive is still there after.
  await row(page, d.rice).getByLabel('المستلم').fill('4');
  await page.locator(`${id('line-buy-rest')} button`).click();
  await row(page, d.oil).waitFor({ timeout: 10000 });
  await settle(page);
  proof.check('manager: buying takes the button', (await label(page)) === 'شراء المواد' && (await page.locator(id('line-main')).count()) === 1);
  await oneWindow(page, 'manager: buying the rest');
  await proof.axe(s, 'buying the rest');
  const price = row(page, d.oil).getByLabel('سعر الوحدة (اختياري)', { exact: true });
  await price.fill('31.505');
  const before = s.net.length;
  await main(page).click();
  await settle(page);
  const calls = s.net.slice(before).filter((c) => c.method === 'POST' && c.path.includes('/purchase-order'));
  proof.check('manager: a price of three decimals is refused in its row, and nothing is sent', !calls.length && (await row(page, d.oil).getByRole('alert').innerText()).includes('برقمين'), JSON.stringify(calls));
  await price.fill('31.5');
  await sends(page, 'POST', `${LINES}/${d.managerLine}/purchase-order`, () => main(page).click());
  await row(page, d.rice).waitFor({ timeout: 15000 });
  proof.check('manager: back at receiving with what was typed', (await row(page, d.rice).getByLabel('المستلم').inputValue()) === '4' && (await label(page)) === 'استلام');

  // A receipt with the supplier's invoice.
  await row(page, d.rice).getByLabel('السعر', { exact: true }).fill('31');
  await row(page, d.rice).getByText('تحديث سعر الصنف؟').click();
  await page.locator('ams-receive-rows input[type="file"]').setInputFiles({ name: 'KPROOF-KBUY.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n') });
  await settle(page);
  const res = await sends(page, 'POST', `/api/kitchen/purchase-orders/${draft.id}/receive`, () => main(page).click());
  const type = (await res.request().allHeaders())['content-type'] ?? '';
  const partly = await must('Admin', 'GET', `${ORDERS}/${draft.id}`);
  proof.check('manager: the receipt went with its invoice', res.ok() && type.startsWith('multipart/form-data') && partly.status === 'PartiallyReceived', `${res.status()} ${type.split(';')[0]} ${partly.status}`);
  await clean(s, 'manager: the whole walk', from);
  await s.context.close();
}

// ─── an answer that is lost ────────────────────────────────────────────────────────────────────────────────────────
async function lostAnswer(browser, d) {
  const s = await login(browser, 'Cook');
  const { page } = s;
  const from = s.net.length;
  const line = `${LINES}/${d.lostLine}`;
  await visit(page, `/kitchen/production?tab=lines&open=${d.lostLine}`);
  await row(page, d.rice).waitFor({ timeout: 15000 });
  await settle(page);
  const lost = await loseAnswer(page, `${line}/purchase-order`, [line, `${line}/materials`]);
  await main(page).click();
  const said = await page.locator(id('drawer-window')).getByText(SAFE_TO_REPEAT).filter({ visible: true }).waitFor({ timeout: 15000 }).then(() => true, () => false);
  await settle(page);
  proof.check('a lost answer: the window says that pressing again is safe', said && (await label(page)) === 'شراء المواد');
  await sends(page, 'POST', `${line}/purchase-order`, () => main(page).click());
  await step(page, 'receive').waitFor({ timeout: 25000 });
  const { materialRequests } = await must('Admin', 'GET', line);
  const orders = new Set(materialRequests.map((r) => r.purchaseOrderId));
  proof.check('a lost answer: pressed again, there is one order', lost.once() && materialRequests.length === 1 && orders.size === 1, `${lost.told()}, requests ${materialRequests.length}, orders ${orders.size}`);
  await clean(s, 'a lost answer', from);
  await s.context.close();
}

const browser = await launch();
try {
  const d = await seed();
  // Three lines, three sessions: none waits for another.
  for (const r of await Promise.allSettled([cook(browser, d), manager(browser, d), lostAnswer(browser, d)])) {
    if (r.status === 'rejected') {
      proof.fail(`aborted: ${String(r.reason?.message ?? r.reason).split('\n')[0]}`);
      log(r.reason?.stack ?? '');
    }
  }
} catch (error) {
  proof.fail(`stopped: ${error.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
