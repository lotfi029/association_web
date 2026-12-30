// The files of the inventory's documents and the stock ledger's page, in a browser, through the real /login: «مدير المخزون» (may export
// reports) and «أمين المخزن» (may not), each on a desktop and on a phone. On documents, orders and loans of their own:
//   1  «دفتر حركة المخزون» is opened from the menu, has its title once, its rows, and no way back to «التقارير»
//   2  in each list two are chosen, the bar over them stays in sight, «تصدير» gives one file of both (the PDF starts with %PDF), and the next list drops the choice
//   3  «إكسل» gives a sheet to who may export reports, and is not offered to who may not
//   4  the window of one of them exports that one, a draft too
// After each step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//
// It writes KPROOF- data that is never deleted, so it runs only on this computer against a database named twice:
//   scripts/kproof/stack/stack.sh walk <web checkout> inv-export        (in association_api)
import { mkdirSync, readFileSync } from 'node:fs';
import { must } from './api.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { refusal } from './invlib.mjs';
import { failedCalls, latinWords, launch, login, Proof, settled, visit } from './login.mjs';

const why = refusal();
if (why) {
  console.error(`inv-export refuses to run: ${why}.`);
  process.exit(2);
}

const shots = process.argv[2]?.startsWith('--') ? null : process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const SCREENS = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const PEOPLE = [{ role: 'InventoryManager', sheet: true }, { role: 'Storekeeper', sheet: false }];
const proof = new Proof('inv-export');
const RUN = Date.now().toString(36).toUpperCase();
const admin = (method, path, body) => must('Admin', method, path, body);
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Two of each: draft receipts, draft orders, and draft loans of a device each. */
async function seed() {
  const units = await admin('GET', '/api/inventory/uoms');
  const unitId = units.find((u) => u.isActive && !u.allowsFractions)?.id ?? (await admin('POST', '/api/inventory/uoms', { nameAr: 'قطعة', symbol: 'pc', allowsFractions: false })).id;
  const groupId = (await admin('POST', '/api/inventory/item-groups', { nameAr: `KPROOF قسم التصدير ${RUN}`, parentId: null })).id;
  const warehouseId = (await admin('POST', '/api/inventory/warehouses', {
    code: null, nameAr: `KPROOF مخزن التصدير ${RUN}`, warehouseType: 'Main', categoryId: '0193a000-0000-7000-8000-00000000c001', address: null, notes: 'KPROOF',
  })).id;
  const item = async (name) => (await admin('POST', '/api/inventory/items', { code: null, nameAr: `KPROOF ${name} ${RUN}`, itemGroupId: groupId, stockUomId: unitId, attributeIds: null, description: null })).id;
  const [rice, chair] = [await item('أرز'), await item('كرسي')];
  await admin('PUT', `/api/inventory/items/${chair}/lendable`, { isLendable: true, defaultLoanDays: 30 });
  const vendorId = (await admin('POST', '/api/suppliers', { nameAr: `KPROOF مورد التصدير ${RUN}`, supplierType: 'Vendor', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: null })).id;
  const receipt = async (itemId, qty, serialNumbers = null) => (await admin('POST', '/api/inventory/purchase-receipts', {
    header: { postingDate: day(-1), sourceWarehouseId: null, targetWarehouseId: warehouseId, receiptKind: 'Purchase', supplierId: vendorId, issueTo: null, familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF' },
    lines: [{ itemId, uomId: null, qty, rate: 20, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers, autoNumber: false, unitIds: null, notes: null }],
  })).id;
  const bought = await receipt(chair, 2, [`WC-${RUN}-1`, `WC-${RUN}-2`]);
  await admin('POST', `/api/inventory/purchase-receipts/${bought}/submit`, {});
  const documents = [await receipt(rice, 5), await receipt(rice, 7)];
  const orders = [];
  for (const quantity of [3, 4]) {
    const { id } = await admin('POST', '/api/inventory/purchase-orders', { warehouseId, supplierId: vendorId, notes: 'KPROOF', requestedDeliveryDate: day(9) });
    await admin('POST', `/api/inventory/purchase-orders/${id}/lines`, { productId: rice, quantity, notes: null });
    orders.push(id);
  }
  const statuses = await admin('GET', '/api/families/lookups/social-statuses');
  const types = await admin('GET', '/api/families/lookups/case-types');
  const { id: familyId } = await createFamily(admin, {
    fullNameAr: `KPROOF أسرة التصدير ${RUN}`, socialStatusId: statuses.find((s) => s.isActive).id, caseTypeIds: [types.find((c) => c.isActive).id], notes: 'KPROOF', head: familyHead(`KPROOF رب أسرة ${RUN}`),
  });
  const devices = await admin('GET', `/api/inventory/lendable-units?itemId=${chair}`);
  const loans = [];
  for (const device of devices.slice(0, 2)) {
    loans.push((await admin('POST', '/api/inventory/lendings', {
      familyId, beneficiaryId: null, warehouseId, purpose: 'KPROOF', periodType: 'Fixed', lentOn: null, expectedReturnDate: day(30), receiverName: `KPROOF مستلم ${RUN}`,
      receiverNationalId: null, receiverPhone: null, isHistorical: false, notes: null, unitIds: [device.id],
    })).id);
  }
  // Only what was made here: a stack that other proofs have used has more documents than a page shows.
  return [
    { list: 'documents', path: `/inventory/documents?list=all&warehouseId=${warehouseId}`, ids: documents, menu: 'docs-export', one: 'doc-export', next: 'تنتظر إجراء' },
    { list: 'purchase-orders', path: `/inventory/purchase-orders?list=drafts&warehouseId=${warehouseId}`, ids: orders, menu: 'orders-export', one: 'po-export', next: 'الكل' },
    { list: 'lendings', path: '/inventory/lending?tab=lendings&pageSize=100', ready: 'مسودات', ids: loans, menu: 'lnd-export', one: 'lnd-export', next: 'الكل' },
  ];
}

const visible = (locator) => locator.filter({ visible: true }).first();
const named = (scope, name) => visible(scope.getByRole('button', { name }));

async function clean(s, label) {
  const failed = failedCalls(s.net);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  proof.check(`${label}: nothing scrolls sideways`, wide[0] <= wide[1], wide.join('/'));
  await proof.step(s, label);
  if (shots) await s.page.screenshot({ path: `${shots}/inv-export-${label.replace(/[^A-Za-z-]+/g, '-')}.png` });
}

/** Presses «تصدير» on the page or in a window, then `format`; what was asked and the first bytes of the file that came. */
async function exported(within, testId, format) {
  const page = within.page?.() ?? within;
  await visible(within.locator(`[data-testid="${testId}"]`)).click();
  const [request, download] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/export')), page.waitForEvent('download'), named(within, format).click()]);
  return { body: request.postDataJSON(), name: download.suggestedFilename(), bytes: readFileSync(await download.path()).subarray(0, 4).toString('latin1') };
}

async function walk(browser, { role, sheet }, screen, lists) {
  const s = await login(browser, role, SCREENS[screen]);
  const { page } = s;
  const at = `${role}-${screen}`;
  await visit(page, '/inventory/documents');
  if (screen === 'phone') await visible(page.getByRole('button', { name: 'القائمة', exact: true })).click();
  await visible(page.locator('a[href="/inventory/ledger"]')).click();
  await page.locator('[data-report-view="stock-ledger"]').waitFor();
  await settled(page);
  proof.check(`${at} ledger: its title once, as the page's`, (await page.locator('h1').filter({ visible: true }).allInnerTexts()).join() === 'دفتر حركة المخزون');
  proof.check(`${at} ledger: no way back to «التقارير»`, (await page.locator('main a[href^="/reports"]').count()) === 0);
  proof.check(`${at} ledger: it has rows`, (await page.locator('main [data-report-view] tbody tr, main [data-report-view] .ams-table-card').count()) > 0);
  await clean(s, `${at} ledger`);

  await visit(page, '/inventory/documents?list=all&pageSize=100');
  await settled(page);
  await page.locator('[data-row-id] [role="checkbox"]').filter({ visible: true }).last().click();
  const bar = visible(page.locator('.ams-table-shell__selbar'));
  await bar.waitFor();
  const [box, shown] = [await bar.boundingBox(), await visible(page.locator('.ams-list__rows')).boundingBox()];
  proof.check(`${at}: the bar with «تصدير» stays in sight when the last row is ticked`, box.y >= shown.y - 1 && box.y + box.height <= shown.y + shown.height + 1, JSON.stringify({ box, shown }));

  for (const { list, path, ready, ids, menu, one, next } of lists) {
    const label = `${at} ${list}`;
    await visit(page, path);
    await settled(page);
    if (ready) {
      await named(page, new RegExp(`^${ready}`)).click();
      await settled(page);
    }
    for (const id of ids) {
      await visible(page.locator(`[data-row-id="${id}"] [role="checkbox"]`)).click({ timeout: 8000 }).catch(async (error) => {
        if (shots) await page.screenshot({ path: `${shots}/inv-export-missing.png` });
        throw new Error(`${label}: no tick box on ${id} at ${page.url()}`, { cause: error });
      });
    }
    await clean(s, `${label} chosen`);
    const pdf = await exported(page, menu, /^بي دي إف/);
    proof.check(`${label}: one PDF of both, in the order they were chosen`, pdf.bytes === '%PDF' && JSON.stringify(pdf.body) === JSON.stringify({ ids, format: 'pdf' }), JSON.stringify(pdf));
    await settled(page);
    if (sheet) {
      const xlsx = await exported(page, menu, /^إكسل/);
      proof.check(`${label}: one sheet of both`, xlsx.bytes.startsWith('PK') && xlsx.name.endsWith('.xlsx'), JSON.stringify(xlsx));
      await settled(page);
    } else {
      await visible(page.locator(`[data-testid="${menu}"]`)).click();
      proof.check(`${label}: «إكسل» is not offered`, (await page.getByRole('button', { name: /^إكسل/ }).count()) === 0);
      await page.keyboard.press('Escape');
    }
    await named(page, new RegExp(`^${next}`)).click();
    await settled(page);
    proof.check(`${label}: another list drops the choice`, (await page.locator('.ams-table-shell__selbar').count()) === 0);

    const url = new URL(path, 'http://x');
    url.searchParams.set('open', ids[0]);
    await visit(page, url.pathname + url.search);
    const win = visible(page.getByRole('dialog'));
    await win.waitFor();
    await settled(page);
    await clean(s, `${label} window`);
    const single = await exported(win, one, /^بي دي إف/);
    proof.check(`${label}: its window gives the draft itself`, single.bytes === '%PDF' && single.body.ids.join() === ids[0], JSON.stringify(single));
    await settled(page);
    await clean(s, `${label} done`);
  }
  await s.context.close();
}

const lists = await seed();
const browser = await launch();
try {
  for (const person of PEOPLE) await Promise.all(Object.keys(SCREENS).map((screen) => walk(browser, person, screen, lists)));
} finally {
  await browser.close();
  proof.finish();
}
