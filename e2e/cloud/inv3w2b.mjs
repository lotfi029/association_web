// INV3-W2b — the rest of the documents' flows through the screens: an ST two-step with a short receive (reason
// required), SA «تحميل البنود» + submit, a PR return, amend after cancel, attachments (upload, list, remove), the
// purchase-order prefill, lending serials (PR) and picked units (ST), the `warehouseId` prefill, and AF-8 in the
// browser (two tabs on one draft: the second save reloads with «تم تعديل المستند من مستخدم آخر»). Runs inv3-seed.mjs
// first (WC11). KPROOF-INV3 data only; nothing is deleted except Drafts through «حذف المسودة» (soft). Screenshots:
// docs/inv3-shots/.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('inv3w2b');
const SHOTS = new URL('../../docs/inv3-shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const seedOut = execFileSync('node', [new URL('./inv3-seed.mjs', import.meta.url).pathname], { env: process.env }).toString().trim().split('\n');
const seed = JSON.parse(seedOut[seedOut.length - 1]);
const sql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-c', q], {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
  })
    .toString()
    .trim();
const balance = (itemId, whId) => Number(sql(`select coalesce((select "ActualQty" from inv."StockBalances" where "ItemId"='${itemId}' and "WarehouseId"='${whId}'),0)`));
const shot = (s, n) => s.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: false });
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
};
const MAIN = 'KPROOF-INV3 المخزن الرئيسي';
const RCV = 'KPROOF-INV3 مخزن يتطلب الاستلام';
const BRANCH = 'KPROOF-INV3 مخزن الفرع';
const RUN = Date.now().toString(36).toUpperCase();

/** A JSON call through the dev server's /api proxy with the page's own token (setup only - never what is proved). */
async function api(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const token = (await window.__amsAccessToken());
      const res = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
      return { status: res.status, data };
    },
    { method, path, body },
  );
}

async function startNew(s, tab, fill) {
  await visit(s.page, `/inventory/documents?tab=${tab}`);
  await s.page.locator('.ams-menu-button__btn').first().click();
  await s.page.locator(`[data-action-id="${tab}"]`).first().click();
  const win = s.page.locator('[data-testid="document-quick-create"]');
  await win.waitFor({ timeout: 10000 });
  await fill(win);
  await win.locator('[data-testid="dialog-save"] button').click();
  await s.page.waitForURL(/\/inventory\/documents\/new/, { timeout: 15000 });
  await settle(s.page);
}

async function pickItem(s, row, item) {
  await row.locator('input[placeholder^="ابحث عن صنف"]').fill(item);
  await s.page.getByRole('option', { name: item }).first().click();
  await s.page.waitForTimeout(500);
}

async function fillLine(s, i, item, { qty, rate } = {}) {
  const rows = s.page.locator('table.lines tbody tr');
  if (i > 0) await s.page.locator('[data-testid="doc-add-line"]').click();
  const row = rows.nth(i);
  await pickItem(s, row, item);
  const nums = row.locator('input[type="number"], input[inputmode="decimal"]');
  if (qty !== undefined) await nums.nth(0).fill(String(qty));
  if (rate !== undefined) await nums.nth(1).fill(String(rate));
  return row;
}

async function saveNew(s, route) {
  const [res] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inventory/${route}`, { timeout: 20000 }),
    s.page.locator('[data-testid="doc-save"]').click(),
  ]);
  const body = await res.json().catch(() => ({}));
  if (res.status() !== 201) throw new Error(`create ${route} -> ${res.status()} ${body.title ?? ''} ${body.detail ?? ''}`);
  await s.page.waitForURL(new RegExp(`/inventory/documents/${body.id}`), { timeout: 15000 });
  await settle(s.page);
  return body.id;
}

async function act(s, action) {
  await s.page.locator(`[data-testid="doc-${action}"]`).click();
  await settle(s.page);
}

const pageText = async (s) => (await s.page.locator('main').innerText()).replace(/\s+/g, ' ');
const docId = (s) => new URL(s.page.url()).pathname.split('/').pop();

const browser = await launch();
const im = await login(browser, 'InventoryManager');
try {
  // 1 — ST into the receiving warehouse: two-step; receive 8 of 10, a reason is required for the shortfall
  const mainBefore = balance(seed.items.oil, seed.warehouses.main);
  if (mainBefore < 10) throw new Error(`oil in the main warehouse is ${mainBefore}; run inv3w2 first`);
  const rcvBefore = balance(seed.items.oil, seed.warehouses.receiving);
  await startNew(im, 'st', async (win) => {
    await win.getByLabel('من مخزن', { exact: true }).selectOption({ label: MAIN });
    const target = win.getByLabel('إلى مخزن', { exact: true });
    const value = await target.locator('option', { hasText: RCV }).first().getAttribute('value');
    await target.selectOption(value ?? '');
  });
  await fillLine(im, 0, 'KPROOF-INV3 زيت', { qty: 10 });
  await saveNew(im, 'stock-transfers');
  const stDispatch = (await im.page.locator('[data-testid="doc-dispatch"]').count()) > 0 ? 'dispatch' : 'submit';
  await act(im, stDispatch);
  proof.check('ST to a RequireReceiving warehouse → «في الطريق»', (await pageText(im)).includes('في الطريق'), stDispatch);
  proof.check('dispatch takes 10 from the source only', balance(seed.items.oil, seed.warehouses.main) === mainBefore - 10 && balance(seed.items.oil, seed.warehouses.receiving) === rcvBefore,
    `${mainBefore}→${balance(seed.items.oil, seed.warehouses.main)}; ${rcvBefore}→${balance(seed.items.oil, seed.warehouses.receiving)}`);
  await shot(im, 'w2b-st-in-transit');
  await act(im, 'receive');
  const dlg = im.page.locator('[data-testid="doc-receive-dialog"]');
  await dlg.waitFor({ timeout: 8000 });
  await dlg.locator('input[type="number"], input[inputmode="decimal"]').first().fill('8');
  await dlg.locator('[data-testid="dialog-save"] button').click();
  await dlg.getByText('اذكر سبب العجز').waitFor({ timeout: 5000 }).catch(() => undefined);
  const recvError = (await dlg.innerText()).replace(/\s+/g, ' ');
  proof.check('a short receive with no reason is refused in the dialog', recvError.includes('اذكر سبب العجز'), recvError.slice(-60));
  await dlg.locator('[data-testid="doc-shortfall-reason"] textarea').fill('KPROOF كسر زجاجتين في الطريق');
  await shot(im, 'w2b-st-receive-dialog');
  await dlg.locator('[data-testid="dialog-save"] button').click();
  await settle(im.page);
  const afterReceive = await pageText(im);
  proof.check('received → «منفَّذ» with the shortfall reason shown', afterReceive.includes('منفَّذ') && afterReceive.includes('استُلم أقل مما أُرسل'), afterReceive.slice(0, 160));
  proof.check('the target gets 8, not 10', balance(seed.items.oil, seed.warehouses.receiving) === rcvBefore + 8, `${rcvBefore} → ${balance(seed.items.oil, seed.warehouses.receiving)}`);
  await proof.step(im, 'ST two-step received short');
  await shot(im, 'w2b-st-received');

  // 2 — SA: «تحميل البنود» for the oil only (a picked item), count one less, submit → −1
  const oilMain = balance(seed.items.oil, seed.warehouses.main);
  await startNew(im, 'sa', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
  });
  await act(im, 'load-lines');
  const ld = im.page.locator('[data-testid="doc-load-dialog"]');
  await ld.waitFor({ timeout: 8000 });
  await ld.getByLabel('ما الذي يُحمَّل', { exact: true }).selectOption('items');
  await ld.locator('input[type="search"], input[placeholder]').first().fill('KPROOF-INV3 زيت').catch(() => undefined);
  await ld.getByLabel(/KPROOF-INV3 زيت/).first().check();
  await ld.locator('[data-testid="dialog-save"] button').click();
  await im.page.waitForURL(/\/inventory\/documents\/[0-9a-f-]{36}/, { timeout: 15000 });
  await settle(im.page);
  const saRow = im.page.locator('table.lines tbody tr').first();
  const saText = (await saRow.innerText()).replace(/\s+/g, ' ');
  proof.check('load-lines brings the oil with its system quantity', saText.includes('زيت') && saText.includes(String(oilMain)), saText.slice(0, 120));
  await saRow.locator('input[type="number"], input[inputmode="decimal"]').first().fill(String(oilMain - 1));
  await im.page.locator('[data-testid="doc-save"]').click();
  await settle(im.page);
  const saEffect = (await im.page.locator('[data-testid="doc-effect"]').innerText().catch(() => '')).replace(/\s+/g, ' ');
  proof.check('the SA effect shows −1', saEffect.includes('-1') || saEffect.includes('−1'), saEffect.slice(0, 160));
  await shot(im, 'w2b-sa-loaded');
  await act(im, 'submit');
  proof.check('SA submitted: oil −1', balance(seed.items.oil, seed.warehouses.main) === oilMain - 1, `${oilMain} → ${balance(seed.items.oil, seed.warehouses.main)}`);
  await proof.step(im, 'SA load-lines + submit');

  // 3 — PR → return 1 of 3 → submit
  await startNew(im, 'pr', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث عن متبرع…"]').fill('KPROOF-INV3 جمعية');
    await im.page.getByRole('option', { name: 'KPROOF-INV3 جمعية متبرعة' }).first().click();
  });
  await fillLine(im, 0, 'KPROOF-INV3 زيت', { qty: 3, rate: 11 });
  await saveNew(im, 'purchase-receipts');
  await act(im, 'submit');
  const beforeReturn = balance(seed.items.oil, seed.warehouses.main);
  const prId = docId(im);
  await act(im, 'return');
  await im.page.waitForURL((u) => !u.pathname.endsWith(prId), { timeout: 15000 });
  await settle(im.page);
  const retText = await pageText(im);
  proof.check('«إنشاء مرتجع» opens a return Draft «مرتجع للمورد»', retText.includes('مرتجع للمورد') && retText.includes('مسودة'), retText.slice(0, 140));
  await im.page.locator('table.lines tbody tr').first().locator('input[type="number"], input[inputmode="decimal"]').first().fill('1');
  await im.page.locator('[data-testid="doc-save"]').click();
  await settle(im.page);
  await act(im, 'submit');
  proof.check('the return takes 1 back out', balance(seed.items.oil, seed.warehouses.main) === beforeReturn - 1, `${beforeReturn} → ${balance(seed.items.oil, seed.warehouses.main)}`);
  await proof.step(im, 'PR return');

  // 4 — cancel the original PR? it has a return - cancel the return, then amend the cancelled return
  await act(im, 'cancel');
  const cd = im.page.getByRole('dialog');
  await cd.locator('textarea, input[type="text"]').first().fill('KPROOF إلغاء المرتجع');
  await cd.getByRole('button', { name: 'إلغاء المستند' }).click();
  await settle(im.page);
  const cancelledNumber = (await im.page.locator('.ams-top__meta bdi').first().innerText()).trim();
  await act(im, 'amend');
  await im.page.waitForURL(/\/inventory\/documents\/[0-9a-f-]{36}/, { timeout: 15000 });
  await settle(im.page);
  const amendedNumber = (await im.page.locator('.head__number').innerText()).trim();
  proof.check('amend opens «<number>-1» as a Draft', amendedNumber === `${cancelledNumber}-1` && (await pageText(im)).includes('مسودة'), `${cancelledNumber} → ${amendedNumber}`);
  await proof.step(im, 'amend');
  await act(im, 'delete');
  await im.page.getByRole('dialog').getByRole('button', { name: 'حذف المسودة' }).click();
  await im.page.waitForURL(/\/inventory\/documents(\?|$)/, { timeout: 15000 });

  // 5 — attachments on a Draft SI to a family (kind «إثبات استلام»): upload, listed, removed
  const family = sql(`select "NameAr" from ben."Families" where "Id"='${seed.families[0]}'`);
  await startNew(im, 'si', async (win) => {
    await win.getByLabel('من مخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث بالاسم أو الرقم…"]').fill(family.slice(0, 14));
    await im.page.getByRole('option', { name: family }).first().click();
  });
  await fillLine(im, 0, 'KPROOF-INV3 زيت', { qty: 1 });
  await saveNew(im, 'stock-issues');
  const png = join(tmpdir(), `kproof-proof-${RUN}.png`);
  writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  const att = im.page.locator('[data-testid="doc-attachments"]');
  const kindValue = await att.getByLabel('نوع المرفق', { exact: true }).inputValue();
  proof.check('an SI to a family defaults to «إثبات استلام»', kindValue === 'Proof', kindValue);
  await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/attachments'), { timeout: 15000 }),
    att.locator('input[type="file"]').setInputFiles(png),
  ]);
  await settle(im.page);
  const attText = (await att.innerText()).replace(/\s+/g, ' ');
  proof.check('the upload is listed', attText.includes('إثبات استلام') && attText.includes('.png'), attText.slice(0, 120));
  await shot(im, 'w2b-attachments');
  await att.locator('[data-testid="doc-attachment-remove"]').first().click();
  await settle(im.page);
  await im.page.locator('[data-testid="doc-attachment-remove"]').waitFor({ state: 'detached', timeout: 8000 }).catch(() => undefined);
  const afterRemove = (await im.page.locator('[data-testid="doc-attachments"]').innerText()).replace(/\s+/g, ' ');
  // (the drop zone's hint lists the allowed extensions, «.png» among them - so the check reads the list, not the text)
  proof.check('remove takes it off the list', !afterRemove.includes('kproof-proof-'), afterRemove.slice(0, 100));
  await proof.step(im, 'attachments');

  // 6 — AF-8 in the browser: two tabs on this draft; the second save reloads with the stale message
  const draftUrl = im.page.url();
  const tab2 = await im.context.newPage();
  await tab2.goto(draftUrl);
  await settle(tab2);
  await im.page.locator('table.lines tbody tr').first().locator('input[type="number"], input[inputmode="decimal"]').first().fill('2');
  await im.page.locator('[data-testid="doc-save"]').click();
  await settle(im.page);
  await tab2.locator('table.lines tbody tr').first().locator('input[type="number"], input[inputmode="decimal"]').first().fill('3');
  const [stale] = await Promise.all([
    tab2.waitForResponse((r) => r.request().method() === 'PUT' && /\/stock-issues\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname), { timeout: 15000 }),
    tab2.locator('[data-testid="doc-save"]').click(),
  ]);
  const staleBody = await stale.json().catch(() => ({}));
  await settle(tab2);
  const toast = (await tab2.locator('body').innerText()).replace(/\s+/g, ' ');
  const tab2Qty = await tab2.locator('table.lines tbody tr').first().locator('input[type="number"], input[inputmode="decimal"]').first().inputValue();
  proof.check('the second tab gets 409 Doc.Stale', stale.status() === 409 && staleBody.title === 'Doc.Stale', `${stale.status()} ${staleBody.title}`);
  proof.check('…and reloads with «تم تعديل المستند من مستخدم آخر» showing the first tab\'s 2', toast.includes('تم تعديل المستند من مستخدم آخر') && tab2Qty === '2', `qty ${tab2Qty}`);
  await tab2.screenshot({ path: `${SHOTS}w2b-stale-reload.png` });
  await tab2.close();
  await proof.step(im, 'AF-8: stale second tab reloads');
  await act(im, 'delete');
  await im.page.getByRole('dialog').getByRole('button', { name: 'حذف المسودة' }).click();
  await im.page.waitForURL(/\/inventory\/documents(\?|$)/, { timeout: 15000 });

  // 7 — PO prefill: a sent PO for 6 oil → «استلام» link fills vendor, warehouse and the line (purchaseOrderLineId)
  const po = await api(im.page, 'POST', '/api/inventory/purchase-orders', { warehouseId: seed.warehouses.main, supplierId: seed.suppliers.vendor, notes: `KPROOF INV3 W2b ${RUN}` });
  if (po.status !== 201 && po.status !== 200) throw new Error(`PO create ${po.status} ${JSON.stringify(po.data)}`);
  const poId = po.data?.id ?? po.data;
  const ln = await api(im.page, 'POST', `/api/inventory/purchase-orders/${poId}/lines`, { productId: seed.items.oil, quantity: 6, notes: null });
  if (ln.status >= 300) throw new Error(`PO line ${ln.status} ${JSON.stringify(ln.data)}`);
  const sent = await api(im.page, 'PUT', `/api/inventory/purchase-orders/${poId}/send`);
  if (sent.status >= 300) throw new Error(`PO send ${sent.status} ${JSON.stringify(sent.data)}`);
  await visit(im.page, `/inventory/documents/new?type=PurchaseReceipt&receiptKind=Purchase&purchaseOrderId=${poId}`);
  await settle(im.page);
  const poRow = im.page.locator('table.lines tbody tr').first();
  const poQty = await poRow.locator('input[type="number"], input[inputmode="decimal"]').first().inputValue();
  const poText = (await im.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('PO prefill: the vendor and the remaining 6', poQty === '6' && poText.includes('KPROOF-INV3 شركة توريدات'), `qty ${poQty}`);
  await shot(im, 'w2b-po-prefill');
  await saveNew(im, 'purchase-receipts');
  const poLine = sql(`select count(*) from inv."StockDocumentItems" i join inv."StockDocuments" d on d."Id"=i."DocumentId" where d."PurchaseOrderId"='${poId}' and i."PurchaseOrderLineId" is not null`);
  proof.check('the saved receipt line carries purchaseOrderLineId', poLine === '1', poLine);
  await act(im, 'submit');
  proof.check('PO receipt submitted → the PO is Received (4)', sql(`select "Status" from inv."PurchaseOrders" where "Id"='${poId}'`) === '4', sql(`select "Status" from inv."PurchaseOrders" where "Id"='${poId}'`));
  await proof.step(im, 'PO prefill + submit');

  // 8 — lending: PR of 2 wheelchairs with typed serials, then ST of one picked unit to the branch (one step)
  await startNew(im, 'pr', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث عن متبرع…"]').fill('KPROOF-INV3 جمعية');
    await im.page.getByRole('option', { name: 'KPROOF-INV3 جمعية متبرعة' }).first().click();
  });
  const wRow = await fillLine(im, 0, 'KPROOF-INV3 كرسي متحرك', { qty: 2, rate: 1500 });
  await wRow.locator('[data-testid="doc-line-auto"]').uncheck();
  const serials = [`KP-W2B-${RUN}-1`, `KP-W2B-${RUN}-2`];
  await wRow.locator('[data-testid="doc-line-serials"] textarea').fill(serials[0]);
  await wRow.locator('[data-testid="doc-line-serials"] textarea').blur();
  const serialErr = (await wRow.innerText()).replace(/\s+/g, ' ');
  proof.check('one serial for two units is flagged on the line', serialErr.includes('لا يساوي الكمية'), serialErr.slice(0, 120));
  await wRow.locator('[data-testid="doc-line-serials"] textarea').fill(serials.join('\n'));
  await shot(im, 'w2b-lending-serials');
  await saveNew(im, 'purchase-receipts');
  await act(im, 'submit');
  const units = sql(`select string_agg("SerialNumber", ',' order by "SerialNumber") from inv."LendableUnits" where "SerialNumber" in ('${serials[0]}','${serials[1]}')`);
  proof.check('two lendable units with the typed serials', units === serials.join(','), units);
  await proof.step(im, 'lending PR with serials');

  await startNew(im, 'st', async (win) => {
    await win.getByLabel('من مخزن', { exact: true }).selectOption({ label: MAIN });
    const target = win.getByLabel('إلى مخزن', { exact: true });
    const value = await target.locator('option', { hasText: BRANCH }).first().getAttribute('value');
    await target.selectOption(value ?? '');
  });
  const stRow = im.page.locator('table.lines tbody tr').first();
  await pickItem(im, stRow, 'KPROOF-INV3 كرسي متحرك');
  await stRow.locator('[data-testid="doc-line-pick-units"]').click();
  const ud = im.page.locator('[data-testid="doc-units-dialog"]');
  await ud.waitFor({ timeout: 8000 });
  await settle(im.page);
  await ud.getByLabel(new RegExp(serials[0])).check();
  await shot(im, 'w2b-st-pick-units');
  await ud.locator('[data-testid="dialog-save"] button').click();
  await stRow.getByText('اختيار الأجهزة (1)').waitFor({ timeout: 5000 }).catch(() => undefined);
  const pickText = (await stRow.innerText()).replace(/\s+/g, ' ');
  proof.check('picking one unit: «اختيار الأجهزة (1)» on the line', pickText.includes('اختيار الأجهزة (1)'), pickText.slice(0, 140));
  await saveNew(im, 'stock-transfers');
  await act(im, 'submit');
  const stLine = sql(`select i."Qty" || '/' || coalesce(jsonb_array_length(i."UnitIds"), 0) from inv."StockDocumentItems" i where i."DocumentId"='${docId(im)}'`);
  proof.check('the saved ST line: quantity 1 with one unit id', stLine === '1.000/1', stLine);
  const moved = sql(`select w."NameAr" from inv."LendableUnits" u join inv."Warehouses" w on w."Id"=u."WarehouseId" where u."SerialNumber"='${serials[0]}'`);
  proof.check('the picked unit is now in the branch', moved === BRANCH, moved);
  await proof.step(im, 'lending ST with a picked unit');

  // 9 — `warehouseId` prefill lands on an SI's source
  await visit(im.page, `/inventory/documents/new?type=StockIssue&warehouseId=${seed.warehouses.main}`);
  await settle(im.page);
  const src = await im.page.locator('[data-testid="doc-source"] select').inputValue();
  proof.check('?warehouseId= fills the SI source', src === seed.warehouses.main, src);

  // 10 — Arabic only on a submitted ST page with its shortfall
  const latin = await latinWords(im.page, 'main');
  proof.check('the new-document page has no Latin words outside dir=ltr', latin.length === 0, latin.join(', '));
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await shot(im, 'w2b-failure').catch(() => undefined);
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `inv3w2b: all checks passed (${proof.rows.length} rows)`);
