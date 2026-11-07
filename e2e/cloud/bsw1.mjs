// BS-W1 live proof (Needs removed, catalog 201): against the API in data/reference/bs-baseline.ts (7f2cadd).
// 1. The web's permission catalog (core/permissions/permissions.ts) is exactly the live GET /api/permissions/catalog:
//    201 strings, no `labelEn` key, the per-module split quoted;
// 2. the old /beneficiaries/needs URL lands on the beneficiary list; the profile opens on «البيانات العامة» (FC W3 brings a new «الاحتياجات» tab);
// 3. the Storekeeper confirms a KPROOF distribution from its drawer — the PUT carries no body and the API answers 204;
//    the drawer shows no need column, no need select, no entitlement-override field;
// 4. the inventory dashboard and settings load with no 404 (Proof.step: 0 × 403, 0 × 5xx, no GUID, no foreign date).
// The Storekeeper / InventoryManager nav sweep is `node e2e/cloud/w12.mjs Storekeeper InventoryManager`, run beside this.
import { familyHead } from './famlib.mjs';
import { launch, latinWords, log, login, Proof, visit } from './login.mjs';
import * as catalogModule from '../../src/app/core/permissions/permissions.ts';
import { FC_BASELINE as FAM_BASELINE } from '../../src/app/data/reference/fc-baseline.ts';
// FAM-W1: the API target moved to the families commit (catalog 203); the BS checks below still hold there.
// INV2-S8: −29 old inventory document permissions, + the StockEntries/StockCounts ones → 188.
const BS_BASELINE = { catalog: 188 };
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
proof.check('catalog: no old inventory document permission (INV2-S8)', ![...web, ...liveSet].some((p) => OLD_DOCS.test(p)), [...web, ...liveSet].filter((p) => OLD_DOCS.test(p)).join(', ') || 'none');
const news = ['Inventory.Beneficiaries.Attachments.View', 'Inventory.Beneficiaries.Attachments.Manage', 'Inventory.Beneficiaries.Delete'];
proof.check('catalog: the three BS permissions are in, Needs/OverrideEntitlement out', news.every((p) => liveSet.has(p) && web.has(p)) && ![...web].some((p) => p.startsWith('Inventory.Needs.') || p.endsWith('OverrideEntitlement')),
  news.map((p) => `${p} «${live.find((x) => x.permission === p)?.labelAr}»`).join('; '));

// --- KPROOF data: a beneficiary (caseTypeIds, BS-A2) and a Draft distribution with one FEFO line in the Storekeeper's store
const statuses = await api('GET', '/api/beneficiaries/lookups/social-statuses');
const caseTypes = await api('GET', '/api/beneficiaries/lookups/case-types');
const { id: familyId } = await api('POST', '/api/beneficiaries', {
  fullNameAr: `KPROOF-مستفيد ${tag}`,
  socialStatusId: statuses.find((s) => s.isActive).id,
  caseTypeIds: [caseTypes.find((c) => c.isActive).id],
  notes: 'KPROOF BS-W1',
  head: familyHead(`KPROOF-رب ${tag}`),
});
const mine = await api('GET', '/api/inventory/warehouses?kind=Main');
const wh = mine.find((w) => w.code === 'KPROOF-MAIN') ?? mine[0];
// Stock for the line: a confirmed KPROOF receipt into the Storekeeper's store (an untracked product, a vendor, Goods).
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const products = await api('GET', '/api/inventory/products');
const product = (products.items ?? products).find((p) => p.isActive && !p.isBatchTracked);
const suppliers = await api('GET', '/api/suppliers');
const vendor = (suppliers.items ?? suppliers).find((x) => x.isActive && x.supplierType === 'Vendor');
const kinds = await api('GET', '/api/inventory/contribution-kinds');
const goods = kinds.find((k) => k.isActive && k.routesToInventory);
// INV2-S8: the old receipt / distribution documents are stock entries now — a submitted Purchase receipt for the stock,
// a Draft Issue/Family (one FEFO line) for the Storekeeper to post.
const H = { sourceWarehouseId: null, targetWarehouseId: null, supplierId: null, familyId: null, beneficiaryId: null, kitchenId: null, kitchenRequestId: null, purchaseOrderId: null, sourceEntryId: null, stockSource: null, stockSourceSupplierId: null, reason: null, referenceNumber: null };
await api('POST', '/api/inventory/stock-entries', {
  header: { ...H, entryType: 'Receipt', purpose: 'Purchase', postingDate: today, targetWarehouseId: wh.id, supplierId: vendor.id, notes: `KPROOF BS-W1 ${tag}` },
  lines: [{ productId: product.id, quantity: 5, unitValue: 10 }],
  submit: true,
});
void goods;
const row = { productId: product.id };
const { id: distributionId } = await api('POST', '/api/inventory/stock-entries', {
  header: { ...H, entryType: 'Issue', purpose: 'Family', postingDate: today, sourceWarehouseId: wh.id, familyId, stockSource: 'Any', notes: `KPROOF BS-W1 ${tag}` },
  lines: [{ productId: row.productId, quantity: 1 }],
  submit: false,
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
  proof.check('inventory settings: no «بداية فترة الاستحقاق» row, «إعدادات المخزون» shown', !settingsText.includes('بداية فترة الاستحقاق') && settingsText.includes('أيام التنبيه قبل الانتهاء'), '');
  await ad.context.close();

  // --- 3. the Storekeeper confirms with no body ---------------------------------------------------------------------------
  const sk = await login(browser, 'Storekeeper');
  // INV2-S8: the distribution drawer is gone — the Draft Issue/Family opens on its stock entry page; «ترحيل» posts it.
  await visit(sk.page, `/inventory/stock-entries/${distributionId}`);
  const drawer = sk.page.locator('main');
  await sk.page.locator('[data-testid="se-submit"]').waitFor({ timeout: 10000 });
  const heads = (await drawer.locator('thead th').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  proof.check('stock entry page: no «الاحتياج» column, no override field', !heads.includes('الاحتياج') && (await drawer.getByLabel('سبب تجاوز الاستحقاق (اختياري)').count()) === 0, heads.join(' | '));
  const words = await latinWords(sk.page, 'main');
  proof.check('stock entry page: Arabic only', words.length === 0, words.join(', ') || 'none');
  const [res] = await Promise.all([
    sk.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/stock-entries/${distributionId}/submit`)),
    sk.page.locator('[data-testid="se-submit"]').click(),
  ]);
  const body = res.request().postData();
  const after = await api('GET', `/api/inventory/stock-entries/${distributionId}`);
  proof.check('Storekeeper: «ترحيل» → POST …/submit with no body → 200, Submitted', res.status() === 200 && (body === null || body === '' || body === 'null' || body === '{}') && after.status === 'Submitted',
    `${res.status()} body ${JSON.stringify(body)} → ${after.status} ${after.number}`);
  await proof.step(sk, 'distribution confirmed');
  await sk.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`tag ${tag}`);
  proof.finish();
}
