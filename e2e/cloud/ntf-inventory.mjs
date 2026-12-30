// The inventory kinds of the notification center (association_docs#297), as the storekeeper, through the real /login.
//   1. A transfer on its way: «استلام» opens it at its receipt, over its own window; confirming it there is «تم».
//   2. An order whose goods are due today, told in the morning: «استلام» opens the receipt filled with what is left of the order.
//   3. A request to retire: «تكهين» opens it at that form.
//   4. A person who holds a loan is recorded as dead: told by the family's name only, with no button; the row opens the loan.
//   None of them writes anything until its form is sent, and the address does not ask for the form again.
// The morning comes when the day the orders were told on is moved back in the stack's database (as ntf-morning.mjs of the API does).
// Data: two KPROOF-NTI warehouses, two units, a group and a supplier (reused), and two new items and a family each run (never deleted, BR-007).
//   node e2e/cloud/ntf-inventory.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must, tokenFor } from './api.mjs';
import { createFamily, familyHead, freshNationalId } from './famlib.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visibleGuids, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-inventory');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (data) => (Array.isArray(data) ? data : data.items);
const ROLE = 'Storekeeper';

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const same = async (path, body, make) => list(await must('Admin', 'GET', path)).find((x) => x.nameAr === body.nameAr)?.id ?? (await must('Admin', 'POST', make ?? path, body)).id;

async function warehouse(code, nameAr) {
  const category = list(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const id = await same('/api/inventory/warehouses?includeInactive=true&kind=All', { code, nameAr, warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-NTI' }, '/api/inventory/warehouses');
  for (const role of ['Admin', ROLE]) {
    const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
    if (mine.warehouses.find((w) => w.id === id)?.canOperate ?? mine.canOperateAll) continue;
    const employeeId = JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8')).sub;
    await must('Admin', 'POST', `/api/inventory/warehouses/${id}/keepers`, { employeeId });
  }
  return { id, nameAr };
}
async function document(route, over, lines) {
  const { id } = await must('Admin', 'POST', `/api/inventory/${route}`, {
    header: {
      postingDate: today, sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null, familyId: null,
      beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF-NTI', ...over,
    },
    lines: lines.map(([itemId, line]) => ({
      itemId, uomId: null, qty: 0, rate: null, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false,
      unitIds: null, notes: null, ...line,
    })),
  });
  return id;
}

async function seed() {
  const main = await warehouse('KPNTI', 'KPROOF-NTI مخزن');
  const branch = await warehouse('KPNTB', 'KPROOF-NTI فرع');
  await must('Admin', 'PUT', `/api/inventory/warehouses/${branch.id}/require-receiving`, { requireReceiving: true });
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTI وحدة', symbol: null, allowsFractions: true });
  const group = await same('/api/inventory/item-groups', { nameAr: 'KPROOF-NTI قسم', parentId: null });
  const vendor = { nameAr: 'KPROOF-NTI مورد' };
  vendor.id = await same('/api/suppliers', { ...vendor, supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTI' });
  const item = { nameAr: `KPROOF-NTI بطانية ${run}` };
  item.id = (await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: item.nameAr, itemGroupId: group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null })).id;
  const receipt = await document('purchase-receipts', { targetWarehouseId: main.id, receiptKind: 'Purchase', supplierId: vendor.id }, [[item.id, { qty: 50, rate: 1 }]]);
  await must('Admin', 'POST', `/api/inventory/purchase-receipts/${receipt}/submit`, {});
  return { main, branch, vendor, item, group };
}

/** A device that is with a person of a new family, and then that person is recorded as dead. */
async function departed(d) {
  const admin = (method, path, body) => must('Admin', method, path, body);
  const nameAr = `KPROOF-NTI أسرة ${run}`;
  const socialStatusId = await same('/api/social-statuses', { nameAr: 'KPROOF-NTI حالة' });
  const caseType = await same('/api/case-types', { nameAr: 'KPROOF-NTI نوع' });
  const { id: family } = await createFamily(admin, { fullNameAr: nameAr, socialStatusId, caseTypeIds: [caseType], head: familyHead(nameAr) });
  const { id: person } = await admin('POST', `/api/families/${family}/beneficiaries`, { fullNameAr: `KPROOF-NTI ابن ${run}`, relation: 'Son', gender: 'Male', nationalId: freshNationalId() });
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTI جهاز', symbol: null, allowsFractions: false });
  const { id: bed } = await admin('POST', '/api/inventory/items', { code: null, nameAr: `KPROOF-NTI سرير ${run}`, itemGroupId: d.group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null });
  await admin('PUT', `/api/inventory/items/${bed}/lendable`, { isLendable: true, defaultLoanDays: 30 });
  const { id } = await admin('POST', '/api/inventory/lendings/opening', {
    familyId: family, beneficiaryId: person, warehouseId: d.main.id, productId: bed, supplierId: null, count: 1, serialNumbers: null, condition: 'Good', unitValue: null,
    purpose: 'KPROOF-NTI', periodType: 'Open', lentOn: today, expectedReturnDate: null, receiverName: 'KPROOF-NTI', receiverNationalId: null, receiverPhone: null, notes: null,
  });
  await admin('POST', `/api/families/${family}/beneficiaries/${person}/status`, { status: 'Deceased', date: null, reason: 'KPROOF-NTI', reasonKind: 'Death' });
  return { id, nameAr };
}

/** The morning of the orders comes again in the stack. */
async function morning() {
  const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);
  const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();
  sql('update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" = 15');
  await readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" = 15 and "ToldOn" = date '${today}'`), (n) => n === '1', 40000);
}

/** One of each: what the storekeeper is told, and the record behind it. */
async function make(d) {
  await morning(); // what the runs before this one left
  const mine = async () => list(await must(ROLE, 'GET', '/api/notifications?pageSize=50'));
  const had = new Set((await mine()).map((n) => n.id));

  const transfer = await document('stock-transfers', { sourceWarehouseId: d.main.id, targetWarehouseId: d.branch.id }, [[d.item.id, { qty: 3 }]]);
  await must('Admin', 'POST', `/api/inventory/stock-transfers/${transfer}/dispatch`, {});
  const { id: request } = await must('Admin', 'POST', '/api/inventory/retirement-requests', {
    warehouseId: d.main.id, reason: 'Damaged', details: 'KPROOF-NTI', disposalMethod: null, unitIds: null, lines: [{ productId: d.item.id, quantity: 1 }],
  });
  const { number } = (await must('Admin', 'GET', `/api/inventory/retirement-requests/${request}`)).request;
  const { id: order } = await must('Admin', 'POST', '/api/inventory/purchase-orders', { warehouseId: d.main.id, supplierId: d.vendor.id, notes: 'KPROOF-NTI', requestedDeliveryDate: today });
  await must('Admin', 'POST', `/api/inventory/purchase-orders/${order}/lines`, { productId: d.item.id, quantity: 7, notes: null });
  await must('Admin', 'PUT', `/api/inventory/purchase-orders/${order}/send`);
  const loan = await departed(d);
  await morning();

  const told = (kind) => readUntil(async () => (await mine()).find((n) => n.kind === kind && !had.has(n.id)), Boolean, 40000);
  return {
    transfer: { id: transfer, told: (await told(12)).id, title: 'تحويل في الطريق بانتظار الاستلام', line: `من ${d.main.nameAr} إلى ${d.branch.nameAr}` },
    order: { id: order, told: (await told(15)).id, title: 'موعد توريد أمر شراء اليوم', line: d.vendor.nameAr },
    request: { id: request, told: (await told(17)).id, title: 'طلب تكهين بانتظار التنفيذ', line: number },
    loan: { id: loan.id, told: (await told(18)).id, title: 'وفاة فرد لديه عهدة', line: loan.nameAr },
  };
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/ntf-inventory-${name}.png` }) : null);

/** Presses the button of a notification of one record in the list: it opens at its action, and nothing is written. */
async function press(s, { told, title, line }, button, name, opened) {
  const { page, net } = s;
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  const row = listWindow(page).locator(`[data-notification="${told}"]`);
  await row.waitFor({ timeout: 20000 });
  const text = spaces(await row.innerText());
  proof.check(`${name}: its text, what it is about and «${button}»`, text.startsWith(title) && text.includes(line) && text.includes(button), text);
  const sent = net.length;
  await row.getByRole('button', { name: new RegExp(`^${button}`) }).click();
  await proof.until(`${name}: «${button}» opens at the action`, opened, () => page.url());
  await settled(page);
  proof.check(`${name}: the list is closed`, (await listWindow(page).count()) === 0);
  // `/preview` only works out what a document would do to the balance.
  const wrote = net.slice(sent).filter((c) => c.method !== 'GET' && c.path.startsWith('/api/inventory') && !c.path.endsWith('/preview')).map((c) => `${c.method} ${c.path}`);
  proof.check(`${name}: nothing is written`, wrote.length === 0, wrote.join(' '));
  const latin = await latinWords(page, '[role="dialog"]');
  proof.check(`${name}: Arabic only`, latin.length === 0, latin.join(' '));
  const guids = await visibleGuids(page);
  proof.check(`${name}: no id on screen`, guids.length === 0, guids.join(' '));
  await shot(s, name);
}
/** A row with no button: it opens its record itself, which only marks it as read. */
async function openRow(s, { told, title, line }, name, opened) {
  const { page, net } = s;
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  const row = listWindow(page).locator(`[data-notification="${told}"]`);
  await row.waitFor({ timeout: 20000 });
  const text = spaces(await row.innerText());
  proof.check(`${name}: its text and the family, and nothing else but the time`, text.startsWith(`${title} ${line}`) && /^\d\d:\d\d$/.test(text.slice(`${title} ${line}`.length).trim()), text);
  proof.check(`${name}: no button beside it`, (await row.locator('ams-button').count()) === 0);
  const sent = net.length;
  await row.locator('[data-testid="notification-open"]').click();
  await proof.until(`${name}: its row opens the record`, opened, () => page.url());
  await settled(page);
  const wrote = net.slice(sent).filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
  proof.check(`${name}: only the mark is written`, wrote.join() === `PUT /api/notifications/${told}/read`, wrote.join());
  const guids = await visibleGuids(page);
  proof.check(`${name}: no id on screen`, guids.length === 0, guids.join(' '));
  await shot(s, name);
}
const isDone = (id) => readUntil(async () => list(await must(ROLE, 'GET', '/api/notifications?pageSize=50')).find((n) => n.id === id)?.isDone, Boolean, 40000);

const browser = await launch();
try {
  const d = await seed();
  const { transfer, order, request, loan } = await make(d);
  const s = await login(browser, ROLE);
  const { page } = s;

  const receipt = page.locator('[data-testid="doc-receive-dialog"]');
  await press(s, transfer, 'استلام', 'transfer', async () => (await receipt.count()) === 1 && page.url().includes(`open=${transfer.id}`) && !page.url().includes('do='));
  await receipt.getByRole('button', { name: 'تأكيد الاستلام' }).click();
  proof.check('transfer: received there, it is «تم»', await isDone(transfer.told));

  await press(s, order, 'استلام', 'order', async () => page.url().includes('/inventory/documents/new') && spaces(await page.locator('body').innerText()).includes(d.item.nameAr));
  proof.check('order: the receipt is of this order', page.url().includes(`purchaseOrderId=${order.id}`), page.url());

  const form = page.getByRole('dialog', { name: 'تكهين', exact: true });
  await press(s, request, 'تكهين', 'request', async () => (await form.count()) === 1 && page.url().includes(`open=${request.id}`) && !page.url().includes('do='));
  await form.getByRole('button', { name: 'رجوع' }).click();
  await proof.until('request: closing the form leaves the request', async () => (await form.count()) === 0 && (await page.getByRole('dialog', { name: d.item.nameAr }).count()) === 1, () => page.url());

  await openRow(s, loan, 'loan', async () => page.url().includes(`open=${loan.id}`) && (await page.getByRole('dialog', { name: loan.line }).count()) === 1);

  const failed = failedCalls(s.net);
  proof.check('no failed call', failed.length === 0, JSON.stringify(failed));
  await s.context.close();
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
