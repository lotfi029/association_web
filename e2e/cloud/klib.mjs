// The kitchen data of the live proofs, made through the API as Admin, so a proof never depends on what an earlier one left.
// KPROOF- names only, every item, meal and line is new, all of it in the default kitchen warehouse, and nothing is deleted.
import { must } from './api.mjs';

const LINES = '/api/kitchen/production-lines';
const list = (data) => (Array.isArray(data) ? data : data.items);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
/** Different in every run, and for every record of one. */
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
let made = 0;
const named = (name) => `KPROOF ${name} ${run}-${++made}`;

/** Asks again until `test` holds: the API finishes some steps a moment after it answers. */
async function until(what, read, test) {
  for (let i = 0; i < 40; i++) {
    const answer = await read();
    if (test(answer)) return answer;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what}: not reached after 20 s`);
}

let place;
/** Where the data goes: the default kitchen warehouse, a fund, a unit that takes fractions and an item group. */
const kitchen = () =>
  (place ??= (async () => {
    const warehouses = (await must('Admin', 'GET', '/api/kitchen/warehouses')).filter((w) => w.warehouseIsActive);
    const store = warehouses.find((w) => w.isDefault) ?? warehouses[0];
    if (!store) throw new Error('no active kitchen warehouse: add one to «مخازن المطبخ» first');
    const fund = (await must('Admin', 'GET', '/api/kitchen/lookups/funds')).find((f) => f.isActive);
    if (!fund) throw new Error('the kitchen has no active fund');
    const unit = list(await must('Admin', 'GET', '/api/inventory/uoms')).find((u) => u.allowsFractions);
    const group = list(await must('Admin', 'GET', '/api/inventory/item-groups'))[0];
    return { warehouseId: store.warehouseId, fundId: fund.id, unitId: unit.id, groupId: group.id };
  })());

/** A new item, `quantity` of it in the kitchen warehouse (0 = none). */
export async function kitchenItem(name, quantity = 0) {
  const { warehouseId, unitId, groupId } = await kitchen();
  const nameAr = named(name);
  const { id } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: groupId, stockUomId: unitId, attributeIds: null, description: null });
  if (quantity) {
    const header = {
      postingDate: today(), sourceWarehouseId: null, targetWarehouseId: warehouseId, receiptKind: null, supplierId: null, issueTo: null,
      familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF',
    };
    const line = {
      itemId: id, uomId: null, qty: quantity, rate: 30, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null,
      serialNumbers: null, autoNumber: false, unitIds: null, notes: null,
    };
    const balance = await must('Admin', 'POST', '/api/inventory/opening-balances', { header, lines: [line] });
    await must('Admin', 'POST', `/api/inventory/opening-balances/${balance.id}/submit`, {});
  }
  return { itemId: id, nameAr };
}

/** Buys `quantity` of each item of the line, and receives it all. */
async function buy({ id, items }, quantity) {
  await must('Admin', 'POST', `${LINES}/${id}/purchase-order`, {
    lineIds: null, destinationWarehouseId: null, fundId: null, supplierId: null, purchaseOrderId: null, requestedDeliveryDate: null, notes: 'KPROOF', sendForApproval: true,
    items: items.map(({ itemId }) => ({ itemId, quantity, uomId: null, unitPrice: 30, lineId: id })),
  });
  const { materialRequests } = await until(
    'a started purchase order',
    () => must('Admin', 'GET', `${LINES}/${id}`),
    (line) => line.materialRequests.some((r) => r.purchaseOrderStatus === 'InProgress'),
  );
  const order = materialRequests.find((r) => r.purchaseOrderStatus === 'InProgress').purchaseOrderId;
  const { lines } = await must('Admin', 'GET', `/api/inventory/purchase-orders/${order}`);
  await must('Admin', 'POST', `/api/kitchen/purchase-orders/${order}/receive`, { lines: lines.map((l) => ({ purchaseOrderLineId: l.id, qty: l.quantity, rate: 30 })), notes: 'KPROOF' });
}

const statusOf = async (id) => (await must('Admin', 'GET', `${LINES}/${id}`)).line.status;

/**
 * A new line of a new meal (two items, 0.5 of each a serving), planned for today and taken to `status`. What it needs is in
 * the warehouse, with 5 of each to spare, but for a line that waits for its materials. `bought`: it is bought for the line
 * instead, so what is not used stays on it (what comes from the shared stock never does). `finish`: how many were produced.
 */
export async function kitchenLine(status, { name = 'بند', servings = 10, finish = servings, bought = false } = {}) {
  const { warehouseId, fundId } = await kitchen();
  const supplied = ['Ready', 'InProduction', 'Produced'].includes(status);
  const stock = supplied && !bought ? servings * 0.5 + 5 : 0;
  const items = [await kitchenItem('أرز', stock), await kitchenItem('زيت', stock)];
  const meal = await must('Admin', 'POST', '/api/kitchen/meals', { nameAr: named('وجبة'), categoryId: null, unitLabel: 'وجبة', shelfLife: 24, shelfLifeUnit: 'Hours', description: null });
  const recipe = await must('Admin', 'POST', `/api/kitchen/meals/${meal.id}/recipe-versions`, { nameAr: 'KPROOF', mode: 'PerMeal', yieldServings: 1, copyFromVersionId: null });
  for (const { itemId } of items) await must('Admin', 'POST', `/api/kitchen/recipe-versions/${recipe.id}/ingredients`, { itemId, uomId: null, qty: 0.5, notes: null });
  await must('Admin', 'POST', `/api/kitchen/recipe-versions/${recipe.id}/activate`, {});
  const { id } = await must('Admin', 'POST', LINES, {
    mealId: meal.id, servings, plannedDate: today(), recipeVersionId: null, sponsorSupplierId: null, fundId, warehouseId, nameAr: named(name), notes: null,
  });
  const line = { id, mealId: meal.id, items };
  const reached = (wanted) => until(`a ${wanted} line`, () => statusOf(id), (now) => now === wanted);
  if (status !== 'Draft') await must('Admin', 'POST', `${LINES}/${id}/activate`, {});
  if (status === 'Cancelled') await must('Admin', 'POST', `${LINES}/${id}/cancel`, { reason: 'KPROOF' });
  if (supplied && bought) await buy(line, servings * 0.5);
  if (supplied) await reached('Ready');
  if (status === 'InProduction' || status === 'Produced') await must('Admin', 'POST', `${LINES}/${id}/start`, {});
  if (status === 'Produced') await must('Admin', 'POST', `${LINES}/${id}/finish`, { servings: finish, ingredients: null, notes: 'KPROOF' });
  await reached(status);
  return line;
}

/** What the page says when no answer came to a request that carries its one-time number. */
export const SAFE_TO_REPEAT = 'أعد المحاولة، ولن يتكرر الطلب.';

/**
 * The next POST to `path` is done by the API, and its answer never reaches the page. Until the page sends it again, the reads
 * of `late` (addresses) are answered as they were before it, as when the API finishes only after the window has read again.
 * `once()` says whether both tries were made, the same and with the same number.
 */
export async function loseAnswer(page, path, late = []) {
  const before = new Map();
  for (const address of late) {
    const json = await page.evaluate(async (url) => {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
      if (!res.ok) throw new Error(`${url} -> ${res.status}`);
      return res.json();
    }, address);
    before.set(address.split('?')[0], json);
  }
  const tries = [];
  await page.route(
    (url) => url.pathname === path || before.has(url.pathname),
    async (route) => {
      const request = route.request();
      const address = new URL(request.url()).pathname;
      if (request.method() === 'POST' && address === path) {
        tries.push({ number: request.headers()['idempotency-key'], body: request.postData() });
        if (tries.length > 1) return route.continue();
        const answer = await route.fetch();
        tries[0].status = answer.status();
        return route.abort('connectionreset');
      }
      if (request.method() === 'GET' && tries.length === 1 && before.has(address)) return route.fulfill({ json: before.get(address) });
      return route.continue();
    },
  );
  return {
    once: () => tries.length === 2 && tries[0].status < 300 && !!tries[0].number && tries[0].number === tries[1].number && tries[0].body === tries[1].body,
    told: () => JSON.stringify(tries.map(({ number, status }) => ({ number: number?.slice(0, 8), status }))),
  };
}

/** A new batch of `servings` ready meals, the only one of its line and of its meal. */
export async function readyBatch(servings) {
  const line = await kitchenLine('Produced', { servings });
  const [batch] = await until('the batch of a produced line', () => must('Admin', 'GET', `/api/kitchen/meal-batches?lineId=${line.id}`), (rows) => rows.length > 0);
  return batch;
}
