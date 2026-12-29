// The whole inventory in a browser (association_docs#250, the spec is #233), through the real /login: Admin, «مدير المخزون» and
// «أمين المخزن», each on a desktop and on a phone, with items and warehouses of their own. Each plays, in this order:
//   receive · issue · a two-step transfer that comes short · count · return · cancel · buy under «حد الطلب» · receive in two parts ·
//   close short · receive devices · lend · extend · take back · retire
// After each step: the balance of the item in each warehouse as the API gives it to that person, no failed call (≥ 400), no visible id,
// no Latin word, no foreign date, nothing wider than the screen. Before a document is finished: what its window says the balance becomes.
// «تسوية» is only for who may count: «أمين المخزن» is not offered it, and after a receipt is finished he sees «—» for its price.
//
// It writes KPROOF- data, and stock documents are never deleted, so it refuses to start unless the web and the API are on this
// computer and the database is named twice (`refusal` in invlib.mjs). On a test stack:
//   scripts/kproof/stack/stack.sh walk <web checkout> inv-walk        (in association_api)
//   … inv-walk --only Storekeeper,phone                               (one person, one screen)
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import {
  addItem, becomes, buy, button, choose, confirmOrder, finishInWindow, finishOnPage, from, giveReason, into, lend, lineOf, loanForm, newDocument, pick, press, priceShown,
  quantityOf, receiveOrder, receiveShort, refusal, save, statusOf, supplierOf, windowOf, words,
} from './invlib.mjs';
import { failedCalls, latinWords, launch, log, login, Proof, readUntil, settled, tokenClaims, visit } from './login.mjs';

const why = refusal();
if (why) {
  console.error(`inv-walk refuses to run: ${why}.`);
  process.exit(2);
}

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : [];
const shots = args[0]?.startsWith('--') ? null : args[0];
if (shots) mkdirSync(shots, { recursive: true });
const ROLES = ['Admin', 'InventoryManager', 'Storekeeper'];
const SCREENS = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const chosen = (all) => (all.some((x) => only.includes(x)) ? all.filter((x) => only.includes(x)) : all);

const proof = new Proof('inv-walk');
const RUN = Date.now().toString(36).toUpperCase();
const MAIN_STOCK = '0193a000-0000-7000-8000-00000000c001'; // the category of the warehouses of the main stock
const PLEDGE = { name: 'KPROOF-pledge.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% KPROOF pledge\n%%EOF\n') };
const admin = (method, path, body) => must('Admin', method, path, body);
const rowsOf = (data) => (Array.isArray(data) ? data : (data.items ?? []));

// ─── the data: what a person finds there, never what is proved ─────────────────────────────────────────────────────────────

/** What all of them share: a unit that takes no fractions, a group, a vendor and a family. */
async function shared() {
  const units = rowsOf(await admin('GET', '/api/inventory/uoms'));
  const unitId = units.find((u) => u.isActive && !u.allowsFractions)?.id ?? (await admin('POST', '/api/inventory/uoms', { nameAr: 'قطعة', symbol: 'pc', allowsFractions: false })).id;
  const groupId = (await admin('POST', '/api/inventory/item-groups', { nameAr: `KPROOF قسم الجولة ${RUN}`, parentId: null })).id;
  const vendor = `KPROOF مورد الجولة ${RUN}`;
  const vendorId = (await admin('POST', '/api/suppliers', { nameAr: vendor, supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: null })).id;
  const family = `KPROOF أسرة الجولة ${RUN}`;
  const statuses = await admin('GET', '/api/families/lookups/social-statuses');
  const types = await admin('GET', '/api/families/lookups/case-types');
  await createFamily(admin, {
    fullNameAr: family, socialStatusId: statuses.find((s) => s.isActive).id, caseTypeIds: [types.find((c) => c.isActive).id], notes: 'KPROOF', head: familyHead(`KPROOF رب أسرة ${RUN}`),
  });
  return { unitId, groupId, vendor, vendorId, family };
}

/** The two warehouses, the item and the device of one person on one screen. The second warehouse confirms what is sent to it. */
async function world({ unitId, groupId, vendorId }, name) {
  const named = (what) => `KPROOF ${what} ${name} ${RUN}`;
  const warehouse = async (nameAr) =>
    ({ nameAr, id: (await admin('POST', '/api/inventory/warehouses', { code: null, nameAr, warehouseType: 'Main', categoryId: MAIN_STOCK, address: null, notes: 'KPROOF' })).id });
  const item = async (nameAr) =>
    ({ nameAr, id: (await admin('POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: groupId, stockUomId: unitId, attributeIds: null, description: null })).id });
  const [store, branch] = [await warehouse(named('مخزن')), await warehouse(named('فرع'))];
  await admin('PUT', `/api/inventory/warehouses/${branch.id}/require-receiving`, { requireReceiving: true });
  const [rice, chair] = [await item(named('أرز')), await item(named('كرسي'))];
  const link = await admin('POST', '/api/supplier-products', { supplierId: vendorId, productId: rice.id, supplierSku: null, lastKnownUnitValue: null, notes: 'KPROOF' });
  await admin('PUT', `/api/supplier-products/${link.id}/preferred`);
  await admin('PUT', `/api/inventory/items/${rice.id}/reorder-levels`, { warehouseId: store.id, minQty: 30 });
  await admin('PUT', `/api/inventory/items/${chair.id}/lendable`, { isLendable: true, defaultLoanDays: 30 });
  return { store, branch, rice, chair };
}

// ─── one person on one screen ───────────────────────────────────────────────────────────────────────────────────────────

async function walk(browser, common, role, screen) {
  const who = `${role} ${screen}`;
  const { store, branch, rice, chair } = await world(common, `${ROLES.indexOf(role) + 1}${screen === 'phone' ? 'هاتف' : 'مكتب'}`);
  const s = await login(browser, role, SCREENS[screen]);
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  const has = (p) => permissions.includes(p);
  const check = (what, ok, detail = '') => proof.check(`${who}: ${what}`, ok, detail);
  let failed = failedCalls(s.net).length;

  /** A read as this person, by the token of the page: `null` when it is refused. */
  const read = (path) =>
    page.evaluate(async (url) => {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
      return res.ok ? res.json() : null;
    }, path);
  const levels = async (item) => {
    const all = (await read(`/api/inventory/items/${item.id}/stock-levels`)) ?? [];
    return (warehouse) => all.find((l) => l.warehouseId === warehouse.id) ?? { onHand: 0, onOrder: 0 };
  };

  /** After a step: `[item, in the store, in the branch]`, then everything on the screen and every call behind it. */
  async function after(step, ...balances) {
    await settled(page);
    for (const [item, inStore, inBranch] of balances) {
      const wanted = `${inStore}/${inBranch}`;
      const now = await readUntil(async () => {
        const at = await levels(item);
        return `${at(store).onHand}/${at(branch).onHand}`;
      }, (v) => v === wanted);
      check(`${step}: the balance is ${wanted}`, now === wanted, now);
    }
    const bad = failedCalls(s.net).slice(failed);
    failed += bad.length;
    check(`${step}: no refused call`, !bad.length, bad.join(', '));
    const latin = await latinWords(page);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${step}: Arabic only, and inside the screen`, !latin.length && wide <= 0, [...latin, ...(wide > 0 ? [`${wide}px too wide`] : [])].join(', '));
    await proof.step(s, `${screen}: ${step}`);
    if (shots) await page.screenshot({ path: `${shots}/inv-walk-${role}-${screen}-${step.replace(/[^\p{L}\p{N}]+/gu, '-')}.png` });
  }
  const effect = async (scope, warehouse, wanted) => {
    const said = await becomes(scope, warehouse.nameAr, wanted);
    check(`the window says the balance becomes ${wanted}`, said === String(wanted), said);
  };

  try {
    // ─── the stock documents ──────────────────────────────────────────────────────────────────────────────────────
    await visit(page, '/inventory/documents?tab=pr');
    let win = await newDocument(page, 'pr');
    await into(win, store.nameAr);
    await pick(win, 'المورد', common.vendor);
    await addItem(win, rice.nameAr, { الكمية: 20, 'سعر الوحدة': 4 });
    await effect(win, store, 20);
    await finishInWindow(page, win);
    check('the receipt is «منفَّذ»', (await statusOf(page)) === 'منفَّذ', await statusOf(page));
    const price = await priceShown(page);
    check(has('Inventory.Reports.View') ? 'its price is shown' : 'its price is «—», never 0', has('Inventory.Reports.View') ? /4/.test(price) : price === '—', price);
    await after('receive', [rice, 20, 0]);

    await visit(page, '/inventory/documents?tab=si');
    win = await newDocument(page, 'si');
    await win.getByRole('radio').last().click();
    await from(win, store.nameAr);
    await win.getByLabel('سبب الصرف').fill('KPROOF استخدام داخلي');
    await addItem(win, rice.nameAr, { الكمية: 4 });
    await effect(win, store, 16);
    const issue = await finishInWindow(page, win);
    await after('issue', [rice, 16, 0]);

    await visit(page, '/inventory/documents?tab=st');
    win = await newDocument(page, 'st');
    await from(win, store.nameAr);
    await into(win, branch.nameAr);
    await addItem(win, rice.nameAr, { الكمية: 5 });
    await win.getByTestId('draft-two-step').waitFor({ timeout: 10000 });
    await finishInWindow(page, win);
    check('a transfer to a warehouse that confirms is on its way', (await statusOf(page)) === 'في الطريق', await statusOf(page));
    await after('send a transfer', [rice, 11, 0]);
    const said = await receiveShort(page, rice.nameAr, 3, 'KPROOF تلف في الطريق');
    check('less than was sent asks for its reason', said.includes('سبب'), said);
    await proof.until(`${who}: the transfer is «منفَّذ»`, async () => (await statusOf(page)) === 'منفَّذ', () => statusOf(page));
    await after('receive it short', [rice, 11, 3]);

    let inStore = 11;
    if (has('Inventory.StockCounts.Create') && has('Inventory.StockCounts.Submit')) {
      await visit(page, '/inventory/documents?tab=sa');
      win = await newDocument(page, 'sa');
      await into(win, store.nameAr);
      await win.getByLabel('السبب', { exact: true }).selectOption({ index: 1 });
      const line = await addItem(win, rice.nameAr, { المعدود: 10 });
      await effect(win, store, 10);
      check('the count says the balance, and the difference', /الرصيد 11/.test(await words(line)) && /[-−]1\b/.test(await words(line)), await words(line));
      await finishInWindow(page, win);
      inStore = 10;
      await after('count', [rice, inStore, 3]);
    } else {
      await visit(page, '/inventory/documents');
      check('no «تسوية» for who may not count', (await page.locator('[data-action-id="sa"], .hub [role="tab"][data-tab-id="sa"]').count()) === 0);
    }

    await visit(page, `/inventory/documents/${issue}`);
    await press(page, 'doc-return');
    await page.getByTestId('draft-return-of').waitFor({ timeout: 15000 });
    await lineOf(page, rice.nameAr).getByLabel('الكمية', { exact: true }).fill('1');
    inStore += 1;
    await effect(page, store, inStore);
    await finishOnPage(page);
    await after('return', [rice, inStore, 3]);

    await visit(page, '/inventory/documents?tab=si');
    win = await newDocument(page, 'si');
    await win.getByRole('radio').last().click();
    await from(win, store.nameAr);
    await win.getByLabel('سبب الصرف').fill('KPROOF كُتب خطأ');
    await addItem(win, rice.nameAr, { الكمية: 2 });
    await finishInWindow(page, win);
    await after('issue by mistake', [rice, inStore - 2, 3]);
    await press(page, 'doc-cancel');
    await giveReason(page, 'KPROOF كُتب خطأ', 'إلغاء المستند');
    await proof.until(`${who}: the document is «ملغى»`, async () => (await statusOf(page)) === 'ملغى', () => statusOf(page));
    await after('cancel', [rice, inStore, 3]);

    // ─── the purchase ─────────────────────────────────────────────────────────────────────────────────────────────
    const orders = () => read(`/api/inventory/purchase-orders?kind=All&itemId=${rice.id}`);
    const short = 30 - inStore;
    await visit(page, `/inventory/items/${rice.id}`);
    win = await buy(page);
    const quantity = await readUntil(() => quantityOf(win, rice.nameAr), (v) => v === String(short));
    check('«شراء» asks for what is short', quantity === String(short), quantity);
    const supplier = await readUntil(() => supplierOf(win).catch(() => ''), (v) => v.includes(common.vendor));
    check('from the preferred supplier', supplier.includes(common.vendor), supplier);
    check('and nothing is saved by looking', (await orders()).length === 0);
    await confirmOrder(page, win);
    const [order] = await orders();
    check('the order is confirmed', order?.status === 'InProgress', order?.status);
    check('and is on order in the store', (await levels(rice))(store).onOrder === short, String((await levels(rice))(store).onOrder));
    await after('buy', [rice, inStore, 3]);

    for (const [part, left] of [[5, short], [3, short - 5]]) {
      const line = await receiveOrder(page, rice.nameAr);
      const asked = await readUntil(() => line.getByLabel('الكمية', { exact: true }).inputValue(), (v) => v === String(left));
      check(`the receipt starts with the ${left} that are left`, asked === String(left), asked);
      await line.getByLabel('الكمية', { exact: true }).fill(String(part));
      await line.getByLabel('سعر الوحدة', { exact: true }).fill('4');
      inStore += part;
      await effect(page, store, inStore);
      await finishOnPage(page);
      await after(`receive ${part} of the order`, [rice, inStore, 3]);
      await visit(page, `/inventory/purchase-orders/${order.id}`);
      await button(page, 'po-receive').waitFor({ timeout: 15000 });
    }
    check('the order lists its two receipts', (await page.locator('[data-testid="po-receipts"] a').count()) === 2);
    await page.getByRole('button', { name: 'إغلاق بما استُلم' }).filter({ visible: true }).first().click();
    await giveReason(page, 'KPROOF لن يصل الباقي', 'إغلاق');
    await button(page, 'po-receive').waitFor({ state: 'detached', timeout: 15000 });
    check('the order is closed with what arrived', (await orders())[0].status === 'ClosedShort', (await orders())[0].status);
    check('and nothing is on order', (await levels(rice))(store).onOrder === 0, String((await levels(rice))(store).onOrder));
    await after('close short', [rice, inStore, 3]);

    // ─── the loan ─────────────────────────────────────────────────────────────────────────────────────────────────
    await visit(page, '/inventory/documents?tab=pr');
    win = await newDocument(page, 'pr');
    await into(win, store.nameAr);
    await pick(win, 'المورد', common.vendor);
    const devices = await addItem(win, chair.nameAr, { الكمية: 2, 'سعر الوحدة': 100 });
    await devices.getByLabel('ترقيم تلقائي للأجهزة').check();
    await finishInWindow(page, win);
    await after('receive two devices', [chair, 2, 0]);

    const [device] = await read(`/api/inventory/lendable-units?productId=${chair.id}&status=Available`);
    await visit(page, '/inventory/lending?tab=lendings');
    await page.locator('[data-action-id="lending"]').filter({ visible: true }).first().click();
    const loan = await lend(page, { family: common.family, warehouse: store.nameAr, device: device.unitNumber, purpose: 'KPROOF تنقل بعد عملية', pledge: PLEDGE });
    const loanNow = () => read(`/api/inventory/lendings/${loan}`);
    check('the device is with the family', (await loanNow()).lending.status === 'Active', (await loanNow()).lending.status);
    await after('lend', [chair, 1, 0]);

    const due = (await loanNow()).lending.expectedReturnDate;
    const later = new Date(Date.parse(`${due}T00:00:00Z`) + 30 * 86400000).toISOString().slice(0, 10);
    win = await loanForm(page, 'period');
    await save(win);
    const extended = await readUntil(async () => (await loanNow()).lending.expectedReturnDate, (v) => v === later);
    check('«تمديد» adds 30 days with no typing', extended === later, `${due} → ${extended}`);
    await after('extend', [chair, 1, 0]);

    win = await loanForm(page, 'return');
    await choose(win.getByLabel('الحالة عند الإرجاع'), 'تالف');
    await choose(win.getByLabel('إلى أين'), 'للتكهين');
    await win.getByLabel('اسم من أعاد الأجهزة').fill('KPROOF');
    await choose(win.getByLabel('إلى مخزن'), store.nameAr);
    await save(win);
    const over = await readUntil(async () => (await loanNow()).lending.status, (v) => v === 'Returned');
    check('the loan is over', over === 'Returned', over);
    await after('take back', [chair, 2, 0]);

    await visit(page, '/inventory/lending?tab=retirement');
    await page.getByTestId('rtr-search').fill(device.unitNumber);
    const request = page.locator('[data-row-id], .ams-table-card').filter({ hasText: chair.nameAr }).first();
    await request.waitFor({ timeout: 15000 });
    await press(request, 'rtr-row-retire');
    await save(await windowOf(page, 'rtr-form'));
    const retired = await readUntil(async () => (await read(`/api/inventory/lendable-units/${device.id}`))?.unit.status, (v) => v === 'Retired');
    check('the return made its request by itself, and one press retires the device', retired === 'Retired', String(retired));
    await after('retire', [chair, 1, 0]);

    // ─── what is left to look at: the item says the same balance, and the first page opens ─────────────────────────────
    await visit(page, `/inventory/items/${rice.id}`);
    const total = await words(page.getByTestId('item-total'));
    check('the item says its balance', total.includes(String(inStore + 3)), total);
    await after('the item', [rice, inStore, 3]);
    if (has('Inventory.Dashboard.View')) {
      await visit(page, '/inventory');
      await page.getByTestId('ov-figures').waitFor({ timeout: 15000 });
      await after('«نظرة عامة»');
    }
  } catch (e) {
    proof.fail(`${who}: aborted at ${new URL(page.url()).pathname}: ${e.message.split('\n').slice(0, 3).join(' ')}`);
    if (shots) await page.screenshot({ path: `${shots}/inv-walk-${role}-${screen}-aborted.png` }).catch(() => undefined);
  }
  await s.context.close();
}

const browser = await launch();
try {
  const common = await shared();
  // The three people side by side; each on one screen after the other.
  await Promise.all(
    chosen(ROLES).map(async (role) => {
      for (const screen of chosen(Object.keys(SCREENS))) {
        await walk(browser, common, role, screen).catch((e) => proof.fail(`${role} ${screen}: ${e.message.split('\n')[0]}`));
      }
    }),
  );
} catch (e) {
  proof.fail(`the data: ${e.message.split('\n')[0]}`);
} finally {
  await browser.close();
  proof.finish();
  log(proof.failures.length ? 'inv-walk: FAILED' : 'inv-walk: all of it holds');
}
