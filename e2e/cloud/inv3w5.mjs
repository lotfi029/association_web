// INV3-W5 — reports, dashboard and the cross-module screens on V3:
//   1. the five V3 reports in the hub (balance with its total-value tile, ledger with the opening tile, low stock, issues by
//      family, receipts by supplier), the server CSV, the INV2 report keys redirected;
//   2. «الأرصدة والحركة»: the balance and ledger tabs embed the same reports (no hub breadcrumb); the old tab ids land;
//   3. the dashboard's V3 cards, the below-minimum list and «بانتظار الإجراء» from the API's drafts per type;
//   4. the supplier drawer's receipts (purchase receipts) and the family «التوزيعات» tab (AF-4) linking to documents;
//   5. a purchase-order line in another unit (AF-9) and the Kitchen side's placeholder;
//   6. the Finance receipt link opens the purchase receipt;
//   7. Arabic only, no GUID, zero 403 for InventoryManager and Storekeeper; the KitchenManager's PO page calls nothing.
// Runs inv3-seed.mjs first (WC11). KPROOF-INV3 data only; nothing is deleted.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { latinWords, launch, log, login, Proof, visit, visibleGuids } from './login.mjs';

const proof = new Proof('inv3w5');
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
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
};
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const forbidden = (s) => s.net.filter((r) => r.status === 403 || r.status >= 500);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

async function api(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const token = (await window.__amsAccessToken());
      const res = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const t = await res.text();
      let data = null;
      try {
        data = t ? JSON.parse(t) : null;
      } catch {
        data = t;
      }
      return { status: res.status, data, total: res.headers.get('x-total-count') };
    },
    { method, path, body },
  );
}
const line = (itemId, qty, extra = {}) => ({
  itemId, uomId: null, qty, rate: null, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null,
  serialNumbers: null, autoNumber: false, unitIds: null, notes: null, ...extra,
});
const header = (h) => ({
  postingDate: today, sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null, familyId: null,
  beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF-INV3 W5', ...h,
});
async function submitDoc(page, route, body) {
  const created = await api(page, 'POST', `/api/inventory/${route}`, body);
  if (created.status >= 300) throw new Error(`create ${route}: ${created.status} ${JSON.stringify(created.data)}`);
  const sub = await api(page, 'POST', `/api/inventory/${route}/${created.data.id}/submit`, {});
  if (sub.status >= 300) throw new Error(`submit ${route}: ${sub.status} ${JSON.stringify(sub.data)}`);
  return created.data;
}

const browser = await launch();
const admin = await login(browser, 'Admin');
let pr;
let si;
try {
  // ─── setup (Admin, through the API) ───
  pr = await submitDoc(admin.page, 'purchase-receipts', {
    header: header({ targetWarehouseId: seed.warehouses.main, receiptKind: 'Purchase', supplierId: seed.suppliers.vendor }),
    lines: [line(seed.items.oil, 24, { rate: 5 })],
  });
  si = await submitDoc(admin.page, 'stock-issues', {
    header: header({ sourceWarehouseId: seed.warehouses.main, issueTo: 'Family', familyId: seed.families[0] }),
    lines: [line(seed.items.oil, 2)],
  });
  await api(admin.page, 'PUT', `/api/inventory/items/${seed.items.oil}/reorder-levels`, { warehouseId: seed.warehouses.main, minQty: 100000 });
  log(`setup: PR ${pr.number}, SI ${si.number}, oil minimum 100000 in main`);

  // 1 — the V3 reports in the hub
  await visit(admin.page, `/reports?m=inventory&r=stock-balance&f.warehouseId=${seed.warehouses.main}&pageSize=100`);
  await settle(admin.page);
  const bal = await text(admin.page.locator('main'));
  const apiBal = await api(admin.page, 'GET', `/api/inventory/reports/stock-balance?warehouseId=${seed.warehouses.main}&page=0&pageSize=1`);
  const totalTile = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(apiBal.data.totalValue);
  proof.check('stock-balance: the total-value tile is the API\'s totalValue, oil listed', bal.includes('إجمالي القيمة') && bal.includes(totalTile) && bal.includes('KPROOF-INV3 زيت'), `${totalTile}`);
  await admin.page.screenshot({ path: `${SHOTS}w5-report-balance.png` });
  // The ledger pages oldest first; earlier runs today fill the first page, so ask for the last one.
  const ledgerApi = await api(admin.page, 'GET', `/api/inventory/reports/stock-ledger?itemId=${seed.items.oil}&warehouseId=${seed.warehouses.main}&from=${today}&page=0&pageSize=1`);
  const lastPage = Math.max(1, Math.ceil(ledgerApi.data.totalCount / 20));
  await visit(admin.page, `/reports?m=inventory&r=stock-ledger&f.itemId=${seed.items.oil}&f.warehouseId=${seed.warehouses.main}&f.from=${today}&page=${lastPage}&pageSize=20`);
  await settle(admin.page);
  const led = await text(admin.page.locator('main'));
  proof.check('stock-ledger: the opening tiles and the voucher words (استلام / صرف) with the numbers', led.includes('الرصيد الافتتاحي') && led.includes(`استلام ${pr.number}`) && led.includes(`صرف ${si.number}`), `page ${lastPage}`);
  const [dl] = await Promise.all([admin.page.waitForEvent('download', { timeout: 20000 }), admin.page.getByRole('button', { name: /تصدير/ }).first().click()]);
  const csvPath = await dl.path();
  const csv = readFileSync(csvPath, 'utf8');
  proof.check('the ledger CSV is the server\'s (Arabic header, the PR number)', dl.suggestedFilename().endsWith('.csv') && /[؀-ۿ]/.test(csv.split('\n')[0]) && csv.includes(pr.number), dl.suggestedFilename());
  for (const [r, words] of [
    ['low-stock', ['KPROOF-INV3 زيت', 'العجز', 'الحالة']],
    ['issues-by-family', ['KPROOF-INV3 أسرة أولى']],
    ['receipts-by-supplier', ['KPROOF-INV3 شركة توريدات', 'شراء']],
  ]) {
    const narrow = r === 'receipts-by-supplier' ? `&f.supplierId=${seed.suppliers.vendor}` : r === 'issues-by-family' ? `&f.familyId=${seed.families[0]}` : '';
    await visit(admin.page, `/reports?m=inventory&r=${r}${narrow}`);
    await settle(admin.page);
    const t = await text(admin.page.locator('main'));
    proof.check(`${r}: rows from V3 (${words.join(' · ')})`, words.every((w) => t.includes(w)), '');
  }
  await visit(admin.page, '/reports?m=inventory&r=current-stock');
  await settle(admin.page);
  proof.check('the INV2 key current-stock lands on stock-balance', new URL(admin.page.url()).searchParams.get('r') === 'stock-balance', admin.page.url());
  await visit(admin.page, '/reports?m=inventory&r=transfers');
  await settle(admin.page);
  const tr = new URL(admin.page.url()).searchParams;
  proof.check('the INV2 key transfers lands on the ledger filtered to transfers', tr.get('r') === 'stock-ledger' && tr.get('f.voucherType') === 'StockTransfer', admin.page.url());

  // 2 — «الأرصدة والحركة» is two reports now (association_docs#234)
  await visit(admin.page, '/inventory/stock?tab=transactions');
  await settle(admin.page);
  const reportAt = () => new URL(admin.page.url()).searchParams.get('r');
  proof.check('/inventory/stock?tab=transactions → the ledger report', reportAt() === 'stock-ledger' && (await text(admin.page.locator('main'))).includes('دفتر حركة المخزون'), admin.page.url());
  await visit(admin.page, '/inventory/stock');
  await settle(admin.page);
  proof.check('/inventory/stock → the balance report', reportAt() === 'stock-balance' && (await text(admin.page.locator('main'))).includes('أرصدة المخزون'), admin.page.url());
  await admin.page.screenshot({ path: `${SHOTS}w5-stock-tabs.png` });

  // 3 — the dashboard
  await visit(admin.page, '/inventory');
  await settle(admin.page);
  const dash = await text(admin.page.locator('main'));
  const apiDash = await api(admin.page, 'GET', '/api/inventory/dashboard');
  const drafts = Object.values(apiDash.data.draftsByType).reduce((a, b) => a + b, 0) + apiDash.data.inTransit;
  const shown = await admin.page.locator('[data-testid="inv-drafts"] .ov-count').innerText().catch(() => '0');
  proof.check('the dashboard shows the V3 cards (kitchen-store value, donations, in transit)', ['قيمة مخازن المطابخ', 'تبرعات هذا الشهر', 'تحويلات في الطريق', 'تحت الحد الأدنى'].every((w) => dash.includes(w)), '');
  proof.check('«بانتظار الإجراء» totals the API\'s drafts per type + in transit', Number(shown.replace(/\D/g, '') || '0') === drafts, `${shown} vs ${drafts}`);
  proof.check('the below-minimum list names oil in the main warehouse', (await text(admin.page.getByTestId('inv-low-stock'))).includes('KPROOF-INV3 زيت'), '');
  await admin.page.screenshot({ path: `${SHOTS}w5-dashboard.png`, fullPage: true });

  // 4 — supplier receipts and the family tab
  await visit(admin.page, `/suppliers?open=${seed.suppliers.vendor}`);
  await settle(admin.page);
  await admin.page.getByRole('tab', { name: 'الاستلامات' }).click();
  await settle(admin.page);
  const rcv = admin.page.locator(`[data-receipt="${pr.number}"]`);
  await rcv.waitFor({ timeout: 15000 });
  await rcv.click();
  await admin.page.waitForURL(/\/inventory\/documents\//, { timeout: 15000 });
  await settle(admin.page);
  proof.check('the supplier drawer lists the purchase receipt and opens its document page', (await text(admin.page.locator('main'))).includes(pr.number), '');
  await visit(admin.page, `/beneficiaries/${seed.families[0]}/distributions`);
  await settle(admin.page);
  const fam = await text(admin.page.getByTestId('ben-issue-rows'));
  proof.check('the family «التوزيعات» lists the issue (AF-4) with its warehouse and quantity', fam.includes(si.number) && fam.includes('KPROOF-INV3 المخزن الرئيسي') && fam.includes('الكمية 2'), '');
  await admin.page.screenshot({ path: `${SHOTS}w5-family-issues.png` });

  // 5 — a PO line in another unit (AF-9), through the drawer
  const po = await api(admin.page, 'POST', '/api/inventory/purchase-orders', { warehouseId: seed.warehouses.main, supplierId: seed.suppliers.vendor, notes: 'KPROOF-INV3 W5' });
  await visit(admin.page, `/inventory/purchase-orders?open=${po.data.id}`);
  await settle(admin.page);
  const drawer = admin.page.getByRole('dialog');
  await drawer.getByLabel('الصنف').pressSequentially('KPROOF-INV3 زيت', { delay: 20 });
  const oilOption = admin.page.getByRole('option', { name: /KPROOF-INV3 زيت/ }).first();
  await oilOption.waitFor({ timeout: 15000 });
  await oilOption.click();
  await drawer.getByTestId('po-line-uom').locator('select').waitFor({ timeout: 10000 });
  const uomSelect = drawer.getByTestId('po-line-uom').locator('select');
  await uomSelect.locator('option', { hasText: 'كرتونة' }).first().waitFor({ state: 'attached', timeout: 10000 });
  const cartonLabel = (await uomSelect.locator('option', { hasText: 'كرتونة' }).first().innerText()).trim();
  await uomSelect.selectOption({ label: cartonLabel });
  await drawer.getByLabel('الكمية').fill('3');
  await drawer.getByRole('button', { name: '+ إضافة صنف' }).click();
  await settle(admin.page);
  const pod = await api(admin.page, 'GET', `/api/inventory/purchase-orders/${po.data.id}`);
  const pl = pod.data.lines[0];
  proof.check('the PO line keeps the carton and its factor 12 (AF-9)', pl && pl.uomId === seed.uoms.carton && pl.conversionFactor === 12, JSON.stringify(pl ?? {}));
  proof.check('the drawer shows the unit with its factor', (await text(drawer)).includes('× 12'), '');

  // 6 — the Finance receipt link
  const txId = sql(`select "Id" from fin."FinancialTransactions" where "SourceReceiptId"='${pr.id}' limit 1`);
  if (txId) {
    await visit(admin.page, `/finance/transactions?open=${txId}`);
    await settle(admin.page);
    const link = admin.page.getByTestId('tx-receipt-link').first();
    await link.waitFor({ timeout: 15000 });
    await link.click();
    await admin.page.waitForURL(new RegExp(`/inventory/documents/${pr.id}`), { timeout: 15000 });
    proof.check('the Finance «إيصال الاستلام» opens the purchase receipt', true, '');
  } else {
    proof.fail('no Finance draft for the vendor receipt (VendorReceiptConfirmed)');
  }
  proof.check('Admin: zero 403 / 5xx', forbidden(admin).length === 0, forbidden(admin).map((r) => `${r.status} ${r.path}`).join(' '));
} catch (e) {
  proof.fail(`Admin: ${e.message.split('\n')[0]}`);
  await admin.page.screenshot({ path: `${SHOTS}w5-failure.png` }).catch(() => undefined);
}

// 7 — roles: Arabic only, no GUID, zero 403
for (const role of ['InventoryManager', 'Storekeeper']) {
  const s = await login(browser, role);
  try {
    for (const path of ['/inventory', '/inventory/stock', '/inventory/stock?tab=ledger', '/reports?m=inventory', `/beneficiaries/${seed.families[0]}/distributions`]) {
      await visit(s.page, path);
      await settle(s.page);
      const latin = await latinWords(s.page, 'main');
      const guids = await visibleGuids(s.page);
      proof.check(`${role} ${path}: Arabic only, no GUID`, latin.length === 0 && guids.length === 0, [...latin, ...guids].join(', '));
    }
    proof.check(`${role}: zero 403 / 5xx`, forbidden(s).length === 0, forbidden(s).map((r) => `${r.status} ${r.path}`).join(' '));
  } catch (e) {
    proof.fail(`${role}: ${e.message.split('\n')[0]}`);
  }
}
const km = await login(browser, 'KitchenManager');
try {
  await visit(km.page, '/kitchen/supply?tab=purchase-orders');
  await settle(km.page);
  proof.check('KitchenManager: the PO tab shows «متاح بعد ربط المطبخ» and calls no inventory route', (await km.page.getByTestId('po-kitchen-deferred').count()) === 1 && !km.net.some((r) => r.path.startsWith('/api/inventory/purchase-orders') || r.path.includes('kitchen-stores')), km.net.map((r) => r.path).filter((p) => p.startsWith('/api/inventory')).join(' '));
} catch (e) {
  proof.fail(`KitchenManager: ${e.message.split('\n')[0]}`);
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `inv3w5: all checks passed (${proof.rows.length} rows)`);
