// INV3-W7 — the acceptance run through the screens (INVENTORY-V3-WORKFLOWS §17), meant for a fresh database (see
// docs/INV3-WEB-RUN-STATE.md §15) but safe on dev: every run makes its own KPROOF-INV3 item and item group, so the §17
// numbers start from zero. Then a rice variant received in another unit, and the per-role sweep of every inventory nav
// page (zero 403/404 on /api/inventory, Arabic only, no GUID). The 12-step wheelchair lending flow is lrz.mjs / inv3w4.mjs,
// run against the same database. Nothing is deleted. Screenshots: docs/inv3-shots/z-*.png.
//
//   AMS_WEB_URL=… AMS_API_URL=… AMS_KPROOF_DB=… node e2e/cloud/inv3-z.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { collectNav, latinWords, launch, log, login, Proof, visibleGuids, visit } from './login.mjs';

const proof = new Proof('inv3-z');
const SHOTS = new URL('../../docs/inv3-shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const seedOut = execFileSync('node', [new URL('./inv3-seed.mjs', import.meta.url).pathname], { env: process.env }).toString().trim().split('\n');
const seed = JSON.parse(seedOut[seedOut.length - 1]);
const DB = process.env.AMS_KPROOF_DB ?? 'ams_modular';
const sql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', DB, '-At', '-c', q], {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
  })
    .toString()
    .trim();
const bal = (itemId, whId) => {
  const r = sql(`select "ActualQty"::numeric(18,3)||'|'||"StockValue"::numeric(18,2) from inv."StockBalances" where "ItemId"='${itemId}' and "WarehouseId"='${whId}'`);
  const [q, v] = (r || '0|0').split('|');
  return { qty: Number(q), value: Number(v) };
};
const shot = (s, n) => s.page.screenshot({ path: `${SHOTS}z-${n}.png`, fullPage: false });
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
};
const MAIN = 'KPROOF-INV3 المخزن الرئيسي';
const RCV = 'KPROOF-INV3 مخزن يتطلب الاستلام';
const RUN = Date.now().toString(36).toUpperCase();
const pageText = async (s) => (await s.page.locator('main').innerText()).replace(/\s+/g, ' ');
const docId = (s) => new URL(s.page.url()).pathname.split('/').pop();
const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
async function fillLine(s, i, item, { unit, qty, rate } = {}) {
  const rows = s.page.locator('table.lines tbody tr');
  if (i > 0) await s.page.locator('[data-testid="doc-add-line"]').click();
  const row = rows.nth(i);
  await row.locator('input[placeholder^="ابحث عن صنف"]').fill(item);
  await s.page.locator('[role="option"]:not([data-testid="picker-create"])', { hasText: item }).first().click();
  await s.page.waitForTimeout(500);
  if (unit) {
    const select = row.locator('[data-testid="doc-line-unit"] select');
    const value = await select.locator('option', { hasText: unit }).first().getAttribute('value');
    await select.selectOption(value ?? '');
  }
  const nums = row.locator('input[type="number"], input[inputmode="decimal"]');
  if (qty !== undefined) await nums.nth(0).fill(String(qty));
  if (rate !== undefined) await nums.nth(1).fill(String(rate));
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
async function cancelDoc(s, reason) {
  await act(s, 'cancel');
  const d = s.page.getByRole('dialog');
  await d.locator('textarea, input[type="text"]').first().fill(reason);
  await d.getByRole('button', { name: 'إلغاء المستند' }).click();
  await settle(s.page);
}
/** The §17 row: quantity exact, value at 2 dp. */
function expectRow(label, got, qty, value) {
  proof.check(`§17 ${label}: ${qty} / ${money(value)}`, got.qty === qty && Math.abs(got.value - value) < 0.005, `${got.qty} / ${money(got.value)}`);
}

// ─── setup (API, never what is proved): a per-run item group and item, and a variant's sack unit ──────────────────
const group = (await must('Admin', 'POST', '/api/inventory/item-groups', { nameAr: `KPROOF-INV3 قسم القبول ${RUN}`, parentId: null })).id;
const ITEM = `KPROOF-INV3 صنف القبول ${RUN}`;
await must('Admin', 'POST', '/api/inventory/items', {
  code: `KPROOF-INV3-Z-${RUN}`,
  nameAr: ITEM,
  itemGroupId: group,
  stockUomId: seed.uoms.piece,
  isTemplate: false,
  attributeIds: null,
  description: 'KPROOF-INV3 Z',
});
const item = (await must('Admin', 'GET', `/api/inventory/items?search=${encodeURIComponent(`KPROOF-INV3-Z-${RUN}`)}`)).find((i) => i.code === `KPROOF-INV3-Z-${RUN}`);
const variant = (await must('Admin', 'GET', `/api/inventory/items/${seed.variants[0].id}`)).item;
const vUoms = await must('Admin', 'GET', `/api/inventory/items/${variant.id}/uoms`);
if (!vUoms.some((u) => u.uomId === seed.uoms.sack && u.source === 'Item')) {
  await must('Admin', 'POST', `/api/inventory/items/${variant.id}/uoms`, { uomId: seed.uoms.sack, factor: 10 });
}
const family = sql(`select "NameAr" from ben."Families" where "Id"='${seed.families[0]}'`);

const browser = await launch();
const im = await login(browser, 'InventoryManager');
try {
  // 1 — OB 100 @ 20
  await startNew(im, 'ob', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
  });
  await fillLine(im, 0, ITEM, { qty: 100, rate: 20 });
  await saveNew(im, 'opening-balances');
  await act(im, 'submit');
  expectRow('1 OB 100 @ 20', bal(item.id, seed.warehouses.main), 100, 2000);
  await proof.step(im, '§17.1 OB');

  // 2 — PR donation 50 @ 22
  await startNew(im, 'pr', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث عن متبرع…"]').fill('KPROOF-INV3 جمعية');
    await im.page.getByRole('option', { name: 'KPROOF-INV3 جمعية متبرعة' }).first().click();
  });
  await fillLine(im, 0, ITEM, { qty: 50, rate: 22 });
  await saveNew(im, 'purchase-receipts');
  await act(im, 'submit');
  expectRow('2 PR donation 50 @ 22', bal(item.id, seed.warehouses.main), 150, 3100);
  await proof.step(im, '§17.2 PR donation');

  // 3 — SI family 30
  await startNew(im, 'si', async (win) => {
    await win.getByLabel('من مخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث بالاسم أو الرقم…"]').fill(family.slice(0, 14));
    await im.page.getByRole('option', { name: family }).first().click();
  });
  await fillLine(im, 0, ITEM, { qty: 30 });
  await saveNew(im, 'stock-issues');
  await act(im, 'submit');
  const siId = docId(im);
  expectRow('3 SI family 30', bal(item.id, seed.warehouses.main), 120, 2480);
  await proof.step(im, '§17.3 SI');

  // 4 — ST two-step: 20 sent, 18 received (a reason for the shortfall)
  await startNew(im, 'st', async (win) => {
    await win.getByLabel('من مخزن', { exact: true }).selectOption({ label: MAIN });
    const target = win.getByLabel('إلى مخزن', { exact: true });
    await target.selectOption((await target.locator('option', { hasText: RCV }).first().getAttribute('value')) ?? '');
  });
  await fillLine(im, 0, ITEM, { qty: 20 });
  await saveNew(im, 'stock-transfers');
  await act(im, 'dispatch');
  proof.check('ST → «في الطريق»', (await pageText(im)).includes('في الطريق'), '');
  await act(im, 'receive');
  const dlg = im.page.locator('[data-testid="doc-receive-dialog"]');
  await dlg.waitFor({ timeout: 8000 });
  await dlg.locator('input[type="number"], input[inputmode="decimal"]').first().fill('18');
  await dlg.locator('[data-testid="doc-shortfall-reason"] textarea').fill('KPROOF عجز وحدتين في الطريق');
  await dlg.locator('[data-testid="dialog-save"] button').click();
  await settle(im.page);
  expectRow('4 ST main', bal(item.id, seed.warehouses.main), 100, 2066.67);
  expectRow('4 ST receiving', bal(item.id, seed.warehouses.receiving), 18, 372);
  await proof.step(im, '§17.4 ST two-step');
  await shot(im, 'st-received');

  // 5 — SA −3 (count 97 of 100)
  await startNew(im, 'sa', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
  });
  await fillLine(im, 0, ITEM);
  const saRow = im.page.locator('table.lines tbody tr').first();
  await saRow.locator('input[type="number"], input[inputmode="decimal"]').first().fill('97');
  await saveNew(im, 'stock-adjustments');
  await act(im, 'submit');
  expectRow('5 SA −3', bal(item.id, seed.warehouses.main), 97, 2004.67);
  expectRow('5 receiving unchanged', bal(item.id, seed.warehouses.receiving), 18, 372);
  await proof.step(im, '§17.5 SA');

  // 6 — cancel the SI of step 3: +30 at the original rate
  await visit(im.page, `/inventory/documents/${siId}`);
  await settle(im.page);
  await cancelDoc(im, 'KPROOF إلغاء صرف القبول');
  expectRow('6 cancel SI', bal(item.id, seed.warehouses.main), 127, 2624.67);
  await proof.step(im, '§17.6 cancel SI');

  // the same numbers on the screens: the balance tab (filtered to the run's group) and the ledger tab
  await visit(im.page, `/inventory/stock?tab=balance&f.groupId=${group}&f.groupBy=warehouse`);
  await settle(im.page);
  const balText = await pageText(im);
  proof.check('«الأرصدة» shows 127 / 2,624.67 and 18 / 372.00', ['127', '2,624.67', '18', '372.00'].every((t) => balText.includes(t)), balText.slice(0, 300));
  await shot(im, 'balance');
  await visit(im.page, `/inventory/stock?tab=ledger&f.itemId=${item.id}&f.warehouseId=${seed.warehouses.main}`);
  await settle(im.page);
  const ledText = await pageText(im);
  proof.check('«دفتر الحركة» lists the six movements with the closing 2,624.67', ['رصيد أول المدة', 'استلام', 'صرف', 'تحويل', 'تسوية', '2,624.67'].every((t) => ledText.includes(t)), ledText.slice(0, 300));
  await shot(im, 'ledger');

  // amend the cancelled SI → «<number>-1», and a return of the step-2 PR
  await visit(im.page, `/inventory/documents/${siId}`);
  await settle(im.page);
  const siNumber = (await im.page.locator('.ams-top__meta bdi').first().innerText()).trim();
  await act(im, 'amend');
  await im.page.waitForURL((u) => !u.pathname.endsWith(siId), { timeout: 15000 });
  await settle(im.page);
  proof.check('amend opens «<number>-1» as a Draft', (await im.page.locator('.head__number').innerText()).trim() === `${siNumber}-1`, siNumber);
  await proof.step(im, 'amend');

  // a rice variant received in another unit: 1 sack × 10 = +10 bags
  const vBefore = bal(variant.id, seed.warehouses.main).qty;
  await startNew(im, 'pr', async (win) => {
    await win.getByLabel('المخزن', { exact: true }).selectOption({ label: MAIN });
    await win.locator('input[placeholder="ابحث عن متبرع…"]').fill('KPROOF-INV3 جمعية');
    await im.page.getByRole('option', { name: 'KPROOF-INV3 جمعية متبرعة' }).first().click();
  });
  await fillLine(im, 0, variant.nameAr, { unit: 'شوال', qty: 1, rate: 300 });
  await saveNew(im, 'purchase-receipts');
  await act(im, 'submit');
  proof.check('a variant in sacks: +10 bags in the stock unit', bal(variant.id, seed.warehouses.main).qty === vBefore + 10, `${vBefore} → ${bal(variant.id, seed.warehouses.main).qty}`);
  await proof.step(im, 'variant in another unit');
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await shot(im, 'failure').catch(() => undefined);
}

// ─── per role: every inventory nav page, zero 403/404 on /api/inventory, Arabic only, no GUID ─────────────────────
for (const role of ['Admin', 'InventoryManager', 'Storekeeper', 'KitchenManager']) {
  const s = role === 'InventoryManager' ? im : await login(browser, role);
  try {
    s.net.length = 0;
    const nav = await collectNav(s.page);
    const pages = Object.values(nav.hrefs).filter((h) => h && h.startsWith('/inventory'));
    for (const href of pages) {
      await visit(s.page, href);
      await settle(s.page);
      const latin = await latinWords(s.page, 'main');
      const guids = await visibleGuids(s.page);
      proof.check(`${role} ${href}: Arabic only, no GUID`, latin.length === 0 && guids.length === 0, [...latin, ...guids].join(', '));
    }
    const bad = s.net.filter((c) => c.path.startsWith('/api/inventory') && (c.status === 403 || c.status === 404 || c.status >= 500));
    proof.check(`${role}: ${pages.length} inventory page(s), zero 403/404/5xx on /api/inventory`, bad.length === 0, bad.map((c) => `${c.method} ${c.path} ${c.status}`).join('; '));
    if (role === 'Storekeeper') await shot(s, 'storekeeper-documents');
  } catch (e) {
    proof.fail(`${role}: ${e.message.split('\n')[0]}`);
  }
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `inv3-z: all checks passed (${proof.rows.length} rows)`);
