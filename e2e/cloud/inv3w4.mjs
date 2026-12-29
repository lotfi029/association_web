// RETIRED (NOAPP, review 2026-12-16): this proof drove the retirement approve route (NOAPP: one-step retirement); those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('inv3w4.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// INV3-W4 — lending on V3 through the screens: the register dialog (no batch; AF-6: a second register of the same item and
// warehouse works), a unit's source document link (the OB), a retirement quantity line read from the item balances, the
// item page's «العُهدة» (KPIs equal the units, every sub-tab loads), the old «سجل إعارات الصنف» link, the D18 reconcile
// card (InventoryManager sees it, the Storekeeper does not), Arabic only, no GUID and zero 403.
// Uses the API's lending world (`tools/proofs/lending/lrlib.mjs`, ported to V3 in this phase). KPROOF-LR data only.
// Run: source the API env (AMS_KPROOF_DB, AMS_TEST_PASSWORD), then `node e2e/cloud/inv3w4.mjs`.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { latinWords, launch, log, login, Proof, visit, visibleGuids } from './login.mjs';

const API_DIR = process.env.AMS_API_DIR ?? join(process.cwd(), '..', 'association_api');
const lr = await import(pathToFileURL(join(API_DIR, 'tools/proofs/lending/lrlib.mjs')).href);
const proof = new Proof('inv3w4');
const SHOTS = new URL('../../docs/inv3-shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const q = (s) => lr.sql1(s);
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
};
const forbidden = (s) => s.net.filter((r) => r.status === 403 || r.status >= 500);

const w = await lr.world();
const { ids } = w;
await w.lendable(ids.bed);
await w.receipt(ids.w1, ids.d1, [[ids.blanket, 10, 50]]);
const units = () => Number(q(`select count(*) from inv."LendableUnits" where "ItemId"='${ids.bed}' and "WarehouseId"='${ids.w1}'`));

const browser = await launch();
const im = await login(browser, 'InventoryManager');
const page = im.page;
try {
  // 1 — register 2, then 1, through the dialog (AF-6)
  const register = async (count) => {
    await visit(page, '/inventory/lending?tab=units');
    await page.getByTestId('lnd-register').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('الصنف').selectOption({ label: `KPROOF-LR سرير طبي ${w.tag}` });
    await dlg.getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
    await dlg.getByLabel('عدد الوحدات').fill(String(count));
    await dlg.getByRole('button', { name: 'حفظ' }).click();
    await dlg.waitFor({ state: 'hidden', timeout: 15000 });
    await settle(page);
  };
  await visit(page, '/inventory/lending?tab=units');
  await page.getByTestId('lnd-register').click();
  const dlg0 = page.getByRole('dialog');
  const note = await text(dlg0.getByTestId('lnd-register-note'));
  proof.check('the register window has no batch field and says it posts an OB', (await dlg0.getByLabel('الدفعة').count()) === 0 && note.includes('رصيد أول المدة'), note);
  await page.screenshot({ path: `${SHOTS}w4-register.png` });
  await dlg0.getByRole('button', { name: 'إلغاء' }).click();
  await register(2);
  const after1 = units();
  await register(1);
  const after2 = units();
  proof.check('register 2 then 1 of the same item and warehouse → 3 units (AF-6)', after1 === 2 && after2 === 3, `${after1} → ${after2}`);
  proof.check('the balance follows the units (3) and D18 holds', w.stock(ids.bed, ids.w1) === 3 && lr.invariantD7() === '', `balance ${w.stock(ids.bed, ids.w1)}`);

  // 2 — a unit's source document opens the OB page
  const unitId = q(`select "Id" from inv."LendableUnits" where "ItemId"='${ids.bed}' order by "UnitNumber" limit 1`);
  await visit(page, `/inventory/lending?tab=units&open=${unitId}`);
  await page.getByTestId('lnd-unit-source').waitFor({ timeout: 15000 });
  const srcText = await text(page.getByTestId('lnd-unit-source'));
  await page.getByTestId('lnd-unit-source').click();
  await page.waitForURL(/\/inventory\/documents\//, { timeout: 15000 });
  await settle(page);
  const docHead = await text(page.locator('main'));
  proof.check('«المستند المصدر» names the OB and opens its page', /^OB-\d{4}-\d{4}$/.test(srcText.trim()) && docHead.includes(srcText.trim()), srcText);
  await page.screenshot({ path: `${SHOTS}w4-unit-source.png` });

  // 3 — a retirement quantity line from the item balances; approved by the API, the blanket balance drops
  const before = w.stock(ids.blanket, ids.w1);
  await visit(page, '/inventory/lending?tab=retirement');
  await page.getByTestId('rtr-new').click();
  const rdlg = page.getByRole('dialog');
  await rdlg.getByLabel('المخزن').selectOption({ label: `KPROOF-LR مخزن 1 ${w.tag}` });
  await rdlg.getByLabel('السبب').selectOption('Expired');
  await rdlg.getByTestId('rtr-add-line').click();
  const opt = rdlg.getByLabel('الصنف', { exact: true }).locator('option', { hasText: `بطانية ${w.tag}` }).first();
  await opt.waitFor({ state: 'attached', timeout: 15000 });
  const optText = (await opt.innerText()).trim();
  const bedOffered = await rdlg.getByLabel('الصنف', { exact: true }).locator('option', { hasText: `سرير طبي ${w.tag}` }).count();
  proof.check('a quantity line offers the blanket with its balance, never the lending bed', optText.includes('الرصيد 10') && bedOffered === 0, optText);
  await rdlg.getByLabel('الصنف', { exact: true }).selectOption({ label: optText });
  await rdlg.getByLabel('الكمية').fill('4');
  await page.screenshot({ path: `${SHOTS}w4-retirement-line.png` });
  await rdlg.getByRole('button', { name: 'إرسال للاعتماد' }).click();
  await page.getByTestId('rtr-page').waitFor({ timeout: 15000 });
  const rqId = new URL(page.url()).searchParams.get('open');
  await lr.api('PUT', `/api/inventory/retirement-requests/${rqId}/approve`, w.tokens.admin, { note: null, disposalMethod: 'Scrap' }, [204]);
  proof.check('approving the request drops the blanket balance by 4', w.stock(ids.blanket, ids.w1) === before - 4, `${before} → ${w.stock(ids.blanket, ids.w1)}`);

  // 4 — the item page's «العُهدة»
  await visit(page, `/inventory/items/${ids.bed}?section=lending`);
  await page.getByTestId('item-lending').waitFor({ timeout: 15000 });
  await settle(page);
  const kpiText = await text(page.getByTestId('item-lending'));
  proof.check('«العُهدة» opens from ?section=lending and counts 3 units, 3 available', /كل الوحدات\s*3/.test(kpiText) && /متاحة\s*3/.test(kpiText), kpiText.slice(0, 160));
  const unitRows = await page.locator('[data-testid="item-lending-list"] tbody tr').count();
  proof.check('the units sub-tab lists the 3 units', unitRows === 3, `${unitRows} rows`);
  await page.screenshot({ path: `${SHOTS}w4-item-lending.png`, fullPage: true });
  for (const label of ['الإعارات', 'سجل الإعارات', 'الأحداث']) {
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/lending/')),
      page.getByTestId('item-lending-subs').getByRole('radio', { name: label, exact: true }).click(),
    ]);
    await settle(page);
    const t = await text(page.getByTestId('item-lending'));
    proof.check(`«${label}» loads (no error)`, !t.includes('تعذّر تحميل'), '');
  }
  const eventsRows = await page.locator('[data-testid="item-lending-list"] tbody tr').count();
  proof.check('«الأحداث» lists the registration events', eventsRows === 3, `${eventsRows} rows`);
  const guids = await visibleGuids(page);
  const latin = await latinWords(page, 'main');
  proof.check('the item page: Arabic only, no GUID', latin.length === 0 && guids.length === 0, [...latin, ...guids].join(', '));

  // 5 — the old «سجل إعارات الصنف» report link
  await visit(page, `/reports?m=inventory&r=product-lending-history&f.productId=${ids.bed}`);
  await settle(page);
  const u = new URL(page.url());
  proof.check('the old report link lands on the item page\'s «العُهدة»', u.pathname === `/inventory/items/${ids.bed}` && u.searchParams.get('section') === 'lending', u.pathname + u.search);

  // 6 — the reconcile card (InventoryManager holds Stock.ViewAllWarehouses)
  await visit(page, '/inventory/lending?tab=dash');
  // association_docs#243: a button of «المطلوب الآن» opens the check in the side window.
  await page.getByTestId('lnd-reconcile-open').locator('button').click();
  await page.getByTestId('lnd-reconcile').waitFor({ timeout: 15000 });
  await settle(page);
  proof.check('the reconcile card says the balances match the units', (await page.getByTestId('lnd-reconcile-ok').count()) === 1);
  await page.screenshot({ path: `${SHOTS}w4-reconcile.png` });

  proof.check('InventoryManager: zero 403 / 5xx', forbidden(im).length === 0, forbidden(im).map((r) => `${r.status} ${r.path}`).join(' '));
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await page.screenshot({ path: `${SHOTS}w4-failure.png` }).catch(() => undefined);
}

// Storekeeper: no reconcile card, every lending tab and the item page's «العُهدة» with zero 403
const sk = await login(browser, 'Storekeeper');
try {
  await visit(sk.page, '/inventory/lending?tab=dash');
  await settle(sk.page);
  proof.check('Storekeeper: no reconcile button (no Stock.ViewAllWarehouses)', (await sk.page.getByTestId('lnd-reconcile-open').count()) === 0);
  for (const path of ['/inventory/lending?tab=units', '/inventory/lending?tab=lendings', '/inventory/lending?tab=retirement', `/inventory/items/${ids.bed}?section=lending`]) {
    await visit(sk.page, path);
    await settle(sk.page);
  }
  proof.check('Storekeeper: zero 403 / 5xx', forbidden(sk).length === 0, forbidden(sk).map((r) => `${r.status} ${r.path}`).join(' '));
} catch (e) {
  proof.fail(`Storekeeper: ${e.message.split('\n')[0]}`);
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `inv3w4: all checks passed (${proof.rows.length} rows)`);
