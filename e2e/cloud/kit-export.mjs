// The files of the kitchen (association_docs#333), in a browser, through the real /login: the administrator (may export) and a person who only
// reads, each on a desktop and on a phone. On two records of its own in each list (production lines, purchase orders, material requests,
// transfers, «الصادر», ready meals, hand-outs and waste):
//   1  two are chosen, «تصدير» gives one PDF and one sheet of both, and another list or filter drops the choice
//   2  the window of one of them exports that one, a draft too; a line has it in «المزيد»
//   3  who only reads gets the PDF and is not offered «إكسل»
// After each step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//
// It writes KPROOF- data that is never deleted, so it runs only on this computer against a database named twice:
//   scripts/kproof/stack/stack.sh walk <web checkout> kit-export        (in association_api)
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { lib } from './chain.mjs';
import { exportWalk, SCREENS } from './exportlib.mjs';
import { refusal } from './invlib.mjs';
import { kitchenLine, readyBatch } from './klib.mjs';
import { launch, login, Proof } from './login.mjs';
import { ensureKitReader, newTag, today } from './r2lib.mjs';

const why = refusal();
if (why) {
  console.error(`kit-export refuses to run: ${why}.`);
  process.exit(2);
}

const shots = process.argv[2]?.startsWith('--') ? null : process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kit-export');
const { walkList } = exportWalk(proof, shots);
const TAG = newTag('EK');
const K = '/api/kitchen';
const call = (method, path, body) => must('Admin', method, path, body);
const twice = async (make) => [await make(0), await make(1)];

const warehouse = async (word) =>
  (await call('POST', '/api/inventory/warehouses', { code: null, nameAr: `KPROOF ${word} ${TAG}`, warehouseType: 'Main', categoryId: '0193a000-0000-7000-8000-00000000c001', address: null, notes: 'KPROOF' })).id;

/** Two of each. A transfer for a request is no longer made by the kitchen: older records have it, so it is tied in the database. */
async function seed() {
  if (!(await call('GET', `${K}/warehouses`)).some((w) => w.warehouseIsActive)) {
    await call('POST', `${K}/warehouses`, { warehouseId: await warehouse('مخزن المطبخ'), makeDefault: true });
  }
  const lines = await twice(async () => (await kitchenLine('Draft')).id);
  const requests = await twice(async () => {
    const line = await kitchenLine('AwaitingMaterials');
    await call('POST', `${K}/production-lines/${line.id}/purchase-order`, {
      lineIds: null, destinationWarehouseId: null, supplierId: null, purchaseOrderId: null, requestedDeliveryDate: null, notes: 'KPROOF', sendForApproval: true,
      items: line.items.map(({ itemId }) => ({ itemId, quantity: 5, uomId: null, unitPrice: 30, lineId: line.id })),
    });
    const [request] = (await call('GET', `${K}/production-lines/${line.id}`)).materialRequests;
    return { id: request.id, orderId: request.purchaseOrderId, line };
  });
  const batches = await twice(() => readyBatch(20));
  const [line] = [await kitchenLine('Ready')]; // its materials are in the store, with some to spare
  const [{ itemId }] = line.items;
  const store = (await call('GET', `${K}/production-lines/${line.id}`)).line.warehouseId;
  const main = await warehouse('مخزن رئيسي');
  const header = {
    postingDate: today(), sourceWarehouseId: main, targetWarehouseId: store, receiptKind: null, supplierId: null, issueTo: null, familyId: null, beneficiaryId: null, purchaseOrderId: null,
    reason: null, referenceNumber: null, notes: 'KPROOF',
  };
  const transfers = await twice(async (i) => {
    const row = {
      itemId, uomId: null, qty: 2, rate: null, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null,
    };
    const { id } = await call('POST', '/api/inventory/stock-transfers', { header, lines: [row] });
    lib.sql(`update inv."StockDocuments" set "ExternalRefType" = 'KitchenMaterialRequest' where "Id" = '${id}'`);
    lib.sql(`update kit."MaterialRequests" set "TransferDocumentId" = '${id}', "TransferDocumentNumber" = (select "Number" from inv."StockDocuments" where "Id" = '${id}') where "Id" = '${requests[i].id}'`);
    return id;
  });
  const out = await twice(async () => (await call('POST', `${K}/write-offs`, { lineId: null, reason: 'Damaged', notes: 'KPROOF', warehouseId: store, lines: [{ itemId, qty: 1 }] })).id);
  const handOuts = await twice(async (i) => (await call('POST', `${K}/meal-distributions`, {
    mode: 'Bulk', recipientNote: `KPROOF مسجد ${TAG}`, plannedDate: today(), lines: [{ mealId: batches[i].mealId, familyId: null, quantity: 2, overrideBatchId: null }],
  })).id);
  const waste = await twice(async (i) => (await call('POST', `${K}/meal-waste`, { mealBatchId: batches[i].id, quantity: 1, reason: 'Spoiled', notes: 'KPROOF' })).id);
  return [
    { list: 'lines', path: '/kitchen/production?tab=lines&pageSize=100', ids: lines, menu: 'lines-export', one: 'line-more', next: 'الكل' },
    { list: 'orders', path: '/kitchen/supply?tab=purchase-orders&pageSize=100', ids: requests.map((r) => r.orderId), menu: 'kitchen-orders-export', one: 'po-export', next: 'الكل', admin: true },
    { list: 'requests', path: '/kitchen/supply?tab=material-requests&pageSize=100', ids: requests.map((r) => r.id), menu: 'kmr-export', one: 'kmr-export-one', next: 'مُرسل' },
    { list: 'transfers', path: '/kitchen/supply?tab=material-requests&part=transfers&pageSize=100', ready: 'الكل', ids: transfers, menu: 'ktr-export', one: 'ktr-export-one', next: 'مسودة' },
    { list: 'material out', path: '/kitchen/supply?tab=returns&pageSize=100', ids: out, menu: 'material-out-export', one: 'material-out-export-one', next: 'تنتظر' },
    { list: 'batches', path: '/kitchen/meals?tab=batches&pageSize=100', ids: batches.map((b) => b.id), menu: 'kmb-export', one: 'kmb-export-one', next: 'الكل' },
    { list: 'hand-outs', path: '/kitchen/meals?tab=distributions&pageSize=100', ids: handOuts, menu: 'kmd-export', one: 'kmd-export-one', next: 'الكل' },
    { list: 'waste', path: '/kitchen/meals?tab=waste&pageSize=100', ids: waste, menu: 'kmx-export', one: 'kmx-export-one' },
  ];
}

async function walk(browser, role, screen, lists, sheet) {
  const s = await login(browser, role, SCREENS[screen]);
  for (const list of lists) await walkList(s, `${sheet ? 'admin' : 'reader'}-${screen}`, { ...list, sheet });
  await s.context.close();
}

const data = await seed();
await ensureKitReader();
const browser = await launch();
try {
  for (const screen of Object.keys(SCREENS)) {
    // The reader has no page of orders: only what the material requests say of them.
    await Promise.all([walk(browser, 'Admin', screen, data, true), walk(browser, 'KitReader', screen, data.filter((l) => !l.admin), false)]);
  }
} finally {
  await browser.close();
  proof.finish();
}
