// BS-W1 live proof (Needs removed, catalog 201): against the API in data/reference/bs-baseline.ts (7f2cadd).
// 1. The web's permission catalog (core/permissions/permissions.ts) is exactly the live GET /api/permissions/catalog:
//    201 strings, no `labelEn` key, the per-module split quoted;
// 2. the old /beneficiaries/needs URL lands on the beneficiary list; the profile opens on «البيانات العامة» (FC W3 brings a new «الاحتياجات» tab);
// 3. the Storekeeper confirms a KPROOF distribution from its drawer — the PUT carries no body and the API answers 204;
//    the drawer shows no need column, no need select, no entitlement-override field;
// 4. the inventory dashboard and settings load with no 404 (Proof.step: 0 × 403, 0 × 5xx, no GUID, no foreign date).
// The Storekeeper / InventoryManager nav sweep is `node e2e/cloud/w12.mjs Storekeeper InventoryManager`, run beside this.
import { execFileSync } from 'node:child_process';
import { familyHead, createFamily } from './famlib.mjs';
import { launch, latinWords, log, login, Proof, visit } from './login.mjs';
import * as catalogModule from '../../src/app/core/permissions/permissions.ts';
import { FC_BASELINE as FAM_BASELINE } from '../../src/app/data/reference/fc-baseline.ts';
// FAM-W1: the API target moved to the families commit (catalog 203); the BS checks below still hold there.
// INV2-S8: −29 old inventory document permissions, + the StockEntries/StockCounts ones → 188.
// INV3-W: Inventory V3 (API `## INV3`) → 195 (+ ItemAttributes.*, OpeningBalances.*, Adjustments.Approve, Receipts.OverReceive).
const BS_BASELINE = { catalog: 195 };
void FAM_BASELINE;

const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
const proof = new Proof('bsw1');
const token = await loginAdmin();
const api = async (method, path, body) => {
  const r = await fetch(API_URL + path, {
    method,
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 200)}`);
  return data;
};
const tag = `BS1${Date.now().toString(36).slice(-4).toUpperCase()}`;

// --- 1. the catalog ---------------------------------------------------------------------------------------------------------
const flat = (o) => (typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(flat) : []);
const web = new Set(Object.values(catalogModule).flatMap(flat).filter((p) => /^[A-Z][A-Za-z]+\.[A-Za-z.]+$/.test(p)));
const live = await api('GET', '/api/permissions/catalog');
const liveSet = new Set(live.map((p) => p.permission));
const onlyWeb = [...web].filter((p) => !liveSet.has(p));
const onlyApi = [...liveSet].filter((p) => !web.has(p));
const labelEnKeys = live.filter((p) => 'labelEn' in p).length;
const split = {};
for (const p of live) split[p.module] = (split[p.module] ?? 0) + 1;
proof.check(
  `catalog: web = API = ${BS_BASELINE.catalog}, labelEn keys 0`,
  web.size === BS_BASELINE.catalog && liveSet.size === BS_BASELINE.catalog && onlyWeb.length === 0 && onlyApi.length === 0 && labelEnKeys === 0,
  `web ${web.size}, API ${liveSet.size}, only web [${onlyWeb.join(', ')}], only API [${onlyApi.join(', ')}], labelEn ${labelEnKeys}; ${JSON.stringify(split)}`,
);
// INV2-S8: none of the removed document permissions is left, on either side.
const OLD_DOCS = /^Inventory\.(Receipts|Distributions|Returns|Transfers|Adjustments|KitchenIssues|KitchenReturns)\./;
// INV3-W: V3 brings back two strings under these names with a new meaning (API `## INV3`): `Inventory.Adjustments.Approve`
// (an SA above the threshold) and `Inventory.Receipts.OverReceive` (a PR over its PO line). Every other old one stays gone.
const V3_KEPT = new Set(['Inventory.Adjustments.Approve', 'Inventory.Receipts.OverReceive']);
const oldDoc = (p) => OLD_DOCS.test(p) && !V3_KEPT.has(p);
proof.check('catalog: no old inventory document permission (INV2-S8)', ![...web, ...liveSet].some(oldDoc), [...web, ...liveSet].filter(oldDoc).join(', ') || 'none');
const news = ['Inventory.Beneficiaries.Attachments.View', 'Inventory.Beneficiaries.Attachments.Manage', 'Inventory.Beneficiaries.Delete'];
proof.check('catalog: the three BS permissions are in, Needs/OverrideEntitlement out', news.every((p) => liveSet.has(p) && web.has(p)) && ![...web].some((p) => p.startsWith('Inventory.Needs.') || p.endsWith('OverrideEntitlement')),
  news.map((p) => `${p} «${live.find((x) => x.permission === p)?.labelAr}»`).join('; '));

// --- KPROOF data: a beneficiary (caseTypeIds, BS-A2) and a Draft distribution with one FEFO line in the Storekeeper's store
const statuses = await api('GET', '/api/families/lookups/social-statuses');
const caseTypes = await api('GET', '/api/families/lookups/case-types');
const { id: familyId } = await createFamily(api, {
  fullNameAr: `KPROOF-مستفيد ${tag}`,
  socialStatusId: statuses.find((s) => s.isActive).id,
  caseTypeIds: [caseTypes.find((c) => c.isActive).id],
  notes: 'KPROOF BS-W1',
  head: familyHead(`KPROOF-رب ${tag}`),
});
// INV3-W: the V3 fixture (inv3-seed.mjs, idempotent): its main warehouse is kept by the Storekeeper, a plain item, a vendor.
const seedOut = execFileSync('node', [new URL('./inv3-seed.mjs', import.meta.url).pathname], { env: process.env }).toString().trim().split('\n');
const seed = JSON.parse(seedOut[seedOut.length - 1]);
const wh = { id: seed.warehouses.main, code: 'KPROOF-INV3-MAIN' };
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
// INV3-W: stock for the line is a submitted Purchase receipt (PR) of the plain oil item from the KPROOF vendor; the
// distribution is a Draft stock issue (SI) to the family. No contribution kinds and no batches in V3.
const header = (h) => ({ postingDate: today, sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null,
  familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: `KPROOF BS-W1 ${tag}`, ...h });
const line = (itemId, qty, extra = {}) => ({ itemId, uomId: null, qty, rate: null, countedQty: null, returnAgainstLineId: null,
  purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null, ...extra });
const itemId = seed.items.oil;
const pr = await api('POST', '/api/inventory/purchase-receipts', {
  header: header({ targetWarehouseId: wh.id, receiptKind: 'Purchase', supplierId: seed.suppliers.vendor }),
  lines: [line(itemId, 5, { rate: 10 })],
});
await api('POST', `/api/inventory/purchase-receipts/${pr.id}/submit`, {});
const { id: distributionId } = await api('POST', '/api/inventory/stock-issues', {
  header: header({ sourceWarehouseId: wh.id, issueTo: 'Family', familyId }),
  lines: [line(itemId, 1)],
});
log(`data: beneficiary ${familyId}, distribution ${distributionId} in ${wh.code}`);

const browser = await launch();
try {
  // --- 2. the old URL and the profile ---------------------------------------------------------------------------------------
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, '/beneficiaries/needs');
  const landed = new URL(im.page.url());
  // RD2: the household list is /beneficiaries again.
  proof.check('`/beneficiaries/needs` lands on the beneficiary list', landed.pathname === '/beneficiaries' && !landed.searchParams.has('tab'), landed.pathname + landed.search);
  await proof.step(im, 'old needs URL');
  // RD2: the household is a page (`ams-tabs`), no longer a drawer-page; it opens on /beneficiaries/<id>/general.
  await visit(im.page, `/families/${familyId}`);
  await im.page.locator('ams-tabs [role="tab"]').first().waitFor({ timeout: 10000 });
  const tabs = (await im.page.locator('ams-tabs [role="tab"]').allInnerTexts()).map((t) => t.trim());
  // FC W3: «الاحتياجات» is back as Needs v2 (the tree, NED_ needs); the BS-era needs screen is still gone.
  proof.check('the family opens on «البيانات العامة»; «الاحتياجات» is the FC W3 tab', tabs[0] === 'البيانات العامة' && tabs.includes('الاحتياجات') && (await im.page.locator('section.ptab[data-tab="general"]').count()) === 1, tabs.join(' | '));
  await proof.step(im, 'beneficiary profile');
  await im.context.close();
  // The settings page needs Settings.View (Admin); the dashboard is read as Admin too (every tile's permission).
  const ad = await login(browser, 'Admin');
  for (const [name, path] of [['inventory dashboard', '/inventory'], ['inventory settings', '/settings?s=inventory']]) {
    await visit(ad.page, path);
    const before = ad.net.length;
    await ad.page.reload();
    await ad.page.waitForLoadState('networkidle');
    const r404 = ad.net.slice(before).filter((c) => c.status === 404);
    const at = new URL(ad.page.url()).pathname;
    proof.check(`${name}: opens (${at}), no 404 (no needs read)`, !at.startsWith('/not-authorized') && r404.length === 0, r404.map((c) => c.path).join(', ') || 'none');
    await proof.step(ad, name);
  }
  const settingsText = await ad.page.locator('body').innerText();
  // INV3-W: V3 retired `Inventory.ExpiryWarningDays` (no expiry, D12), so «أيام التنبيه قبل الانتهاء» is gone too; the page
  // is proved by a V3 setting that stays («فحص حد الطلب كل (دقيقة)»), and by both retired rows being absent.
  proof.check('inventory settings: no «بداية فترة الاستحقاق» / «أيام التنبيه قبل الانتهاء» row, «فحص حد الطلب كل (دقيقة)» shown',
    !settingsText.includes('بداية فترة الاستحقاق') && !settingsText.includes('أيام التنبيه قبل الانتهاء') && settingsText.includes('فحص حد الطلب كل (دقيقة)'), '');
  await ad.context.close();

  // --- 3. the Storekeeper confirms with no body ---------------------------------------------------------------------------
  const sk = await login(browser, 'Storekeeper');
  // INV2-S8: the distribution drawer is gone — the Draft Issue/Family opens on its stock entry page; «ترحيل» posts it.
  // INV3-W: V3 — the Draft stock issue opens on its document page (`/inventory/documents/:id`); «اعتماد» (doc-submit) posts
  // it: POST /api/inventory/stock-issues/{id}/submit with `{}` (the API's empty submit body) → Submitted.
  await visit(sk.page, `/inventory/documents/${distributionId}`);
  const drawer = sk.page.locator('main');
  await sk.page.locator('[data-testid="doc-submit"]').waitFor({ timeout: 10000 });
  const heads = (await drawer.locator('thead th').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  proof.check('stock issue page: no «الاحتياج» column, no override field', !heads.includes('الاحتياج') && (await drawer.getByLabel('سبب تجاوز الاستحقاق (اختياري)').count()) === 0, heads.join(' | '));
  const words = await latinWords(sk.page, 'main');
  proof.check('stock issue page: Arabic only', words.length === 0, words.join(', ') || 'none');
  const [res] = await Promise.all([
    sk.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/stock-issues/${distributionId}/submit`)),
    sk.page.locator('[data-testid="doc-submit"]').click(),
  ]);
  const body = res.request().postData();
  const after = await api('GET', `/api/inventory/stock-issues/${distributionId}`);
  const afterStatus = after.header?.status ?? after.status;
  proof.check('Storekeeper: «اعتماد» → POST …/submit with no data (`{}`) → 200, Submitted', res.status() === 200 && (body === null || body === '' || body === 'null' || body === '{}') && afterStatus === 'Submitted',
    `${res.status()} body ${JSON.stringify(body)} → ${afterStatus} ${after.header?.number ?? after.number}`);
  await proof.step(sk, 'distribution confirmed');
  await sk.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`tag ${tag}`);
  proof.finish();
}
