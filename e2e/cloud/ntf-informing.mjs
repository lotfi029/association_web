// A notification that only informs (association_docs#297), shown by kind 16: «أمين المخزن» makes a purchase order, «مدير النظام» receives it.
//   1. The maker's list has «تم استلام أمر الشراء» with the order and the supplier, with no button and no «تم»; it is not in «تنتظر إجراء».
//   2. Its row opens the order's own page, and the notification is read. On a computer and on a phone.
//   3. «مدير النظام», who received it, is not told.
// Data: one KPROOF-NTF warehouse, unit, group and supplier (those of ntf.mjs, reused), a new item and two new orders each run (never deleted, BR-007).
//   node e2e/cloud/ntf-informing.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visibleGuids, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-informing');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (data) => (Array.isArray(data) ? data : data.items);
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const SUPPLIER = 'KPROOF-NTF مورد';

const employeeOf = async (role) => JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8')).sub;
const same = async (path, body, make) => list(await must('Admin', 'GET', path)).find((x) => x.nameAr === body.nameAr)?.id ?? (await must('Admin', 'POST', make ?? path, body)).id;

async function seed() {
  const unit = await same('/api/inventory/uoms', { nameAr: 'KPROOF-NTF وحدة', symbol: null, allowsFractions: true });
  const group = await same('/api/inventory/item-groups', { nameAr: 'KPROOF-NTF قسم', parentId: null });
  const category = list(await must('Admin', 'GET', '/api/inventory/warehouse-categories')).find((c) => c.isGeneral);
  const store = await same('/api/inventory/warehouses?includeInactive=true&kind=All', { code: 'KPNTF', nameAr: 'KPROOF-NTF مخزن', warehouseType: 'Branch', categoryId: category.id, address: null, notes: 'KPROOF-NTF' }, '/api/inventory/warehouses');
  for (const role of ['Admin', 'Storekeeper']) {
    const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
    if (mine.warehouses.find((w) => w.id === store)?.canOperate ?? mine.canOperateAll) continue;
    await must('Admin', 'POST', `/api/inventory/warehouses/${store}/keepers`, { employeeId: await employeeOf(role) });
  }
  const supplier = await same('/api/suppliers', { nameAr: SUPPLIER, supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTF' });
  const { id: item } = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr: `KPROOF-NTF دقيق ${run}`, itemGroupId: group, stockUomId: unit, isTemplate: false, attributeIds: null, description: null });
  return { store, supplier, item };
}

/** «أمين المخزن» makes an order of 10 and «مدير النظام» receives `qty` of it. */
async function received({ store, supplier, item }, qty) {
  const { id } = await must('Storekeeper', 'POST', '/api/inventory/purchase-orders', { warehouseId: store, supplierId: supplier, notes: 'KPROOF-NTF' });
  await must('Storekeeper', 'POST', `/api/inventory/purchase-orders/${id}/lines`, { productId: item, quantity: 10, notes: null });
  await must('Storekeeper', 'PUT', `/api/inventory/purchase-orders/${id}/send`);
  const { number } = await must('Storekeeper', 'GET', `/api/inventory/purchase-orders/${id}`);
  const receipt = await must('Admin', 'POST', '/api/inventory/purchase-receipts', {
    header: {
      postingDate: today, sourceWarehouseId: null, targetWarehouseId: store, receiptKind: 'Purchase', supplierId: supplier, issueTo: null, familyId: null,
      beneficiaryId: null, purchaseOrderId: id, reason: null, referenceNumber: null, notes: 'KPROOF-NTF',
    },
    lines: [{
      itemId: item, uomId: null, qty, rate: 1, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false,
      unitIds: null, notes: null,
    }],
  });
  await must('Admin', 'POST', `/api/inventory/purchase-receipts/${receipt.id}/submit`, {});
  const row = await told('Storekeeper', number);
  return { id, number, notification: row.id };
}
const told = (role, number) => readUntil(async () => list(await must(role, 'GET', '/api/notifications?pageSize=50')).find((n) => n.kind === 16 && n.lineAr.includes(number)), Boolean, 40000);

const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });

async function walk(browser, order, title, options, name) {
  const s = await login(browser, 'Storekeeper', options);
  const { page, net } = s;
  await visit(page, '/home');
  await page.locator('[data-testid="bell"] button').click();
  const row = listWindow(page).locator(`[data-notification="${order.notification}"]`);
  await row.waitFor({ timeout: 20000 });
  await settled(page);
  const text = spaces(await row.innerText());
  proof.check(`${name}: its text, the order and the supplier, and nothing else but the time`, text.startsWith(`${title} ${order.number} · ${SUPPLIER}`) && /^\d\d:\d\d$/.test(text.slice(`${title} ${order.number} · ${SUPPLIER}`.length).trim()), text);
  proof.check(`${name}: no button beside it`, (await row.locator('ams-button').count()) === 0);
  proof.check(`${name}: unread`, (await row.locator('[data-testid="notification-open"]').getAttribute('aria-label')) === `${title}، غير مقروء`);
  const latin = await latinWords(page, '[role="dialog"]');
  proof.check(`${name}: Arabic only`, latin.length === 0, latin.join(' '));
  if (shots) await page.screenshot({ path: `${shots}/ntf-informing-${name}-list.png` });
  await proof.axe(s, `${name}: the list`);

  await listWindow(page).locator('[data-chip="waiting"]').click();
  await settled(page);
  proof.check(`${name}: not in «تنتظر إجراء»`, (await row.count()) === 0);
  await listWindow(page).locator('[data-chip="all"]').click();
  await row.waitFor({ timeout: 20000 });

  const wrote = net.length;
  await row.locator('[data-testid="notification-open"]').click();
  await proof.until(`${name}: its row opens the order's page`, () => page.url().endsWith(`/inventory/purchase-orders/${order.id}`), () => page.url());
  await settled(page);
  proof.check(`${name}: the order is shown`, spaces(await page.locator('body').innerText()).includes(order.number));
  proof.check(`${name}: the list is closed`, (await listWindow(page).count()) === 0);
  const sent = net.slice(wrote).filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`);
  proof.check(`${name}: only the mark is written`, sent.join() === `PUT /api/notifications/${order.notification}/read`, sent.join());
  const guids = await visibleGuids(page);
  proof.check(`${name}: no id is shown`, guids.length === 0, guids.join());
  if (shots) await page.screenshot({ path: `${shots}/ntf-informing-${name}-order.png` });
  await proof.until(`${name}: read, and not «تم»`, async () => {
    const now = await told('Storekeeper', order.number);
    return !now.isUnread && !now.isDone;
  });
  const failed = failedCalls(net);
  proof.check(`${name}: no failed call`, failed.length === 0, JSON.stringify(failed));
  await s.context.close();
}

const browser = await launch();
try {
  const d = await seed();
  await walk(browser, await received(d, 10), 'تم استلام أمر الشراء', {}, 'computer');
  const part = await received(d, 4);
  await walk(browser, part, 'تم استلام جزء من أمر الشراء', { viewport: { width: 390, height: 844 }, touch: true }, 'phone');
  proof.check('«مدير النظام», who received it, is not told', !list(await must('Admin', 'GET', '/api/notifications?pageSize=50')).some((n) => n.kind === 16 && n.lineAr.includes(part.number)));
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
