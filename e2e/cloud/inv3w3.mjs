// INV3-W3 — the V3 masters through the screens: «الأصناف» (kinds, a template's variants, balances), the item window (an
// auto code), the item page (units + «جرّب التحويل», the stock-unit lock, reorder level, per-warehouse balance), the
// variants dialog, «السمات», «الأقسام» (5 levels), «الوحدات والتحويل» (a global conversion and the API's refusal of a
// duplicate pair), the INV2 URLs, Arabic only and zero 403 (InventoryManager, Storekeeper). Runs inv3-seed.mjs first
// (WC11). KPROOF-INV3 data only; nothing is deleted.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { latinWords, launch, log, login, Proof, visit, visibleGuids } from './login.mjs';

const proof = new Proof('inv3w3');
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
const shot = (s, n) => s.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: false });
const settle = async (page) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
};
const RUN = Date.now().toString(36).toUpperCase();
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');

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
      const t = await res.text();
      let data = null;
      try {
        data = t ? JSON.parse(t) : null;
      } catch {
        data = t;
      }
      return { status: res.status, data };
    },
    { method, path, body },
  );
}

async function section(s, label) {
  await s.page.locator('[data-testid="item-sections"]').getByRole('radio', { name: label }).click();
  await settle(s.page);
}

const forbidden = (s) => s.net.filter((r) => r.status === 403);

const browser = await launch();
const im = await login(browser, 'InventoryManager');
try {
  // 1 — the list: the rice template narrows to its variants; «أصناف عادية» shows no template
  await visit(im.page, '/inventory/items');
  await settle(im.page);
  await im.page.locator('[data-testid="items-search"] input').fill('KPROOF-INV3-RICE');
  await settle(im.page);
  await im.page.waitForTimeout(500);
  await im.page.locator('[data-testid="items-table"] tbody tr').filter({ hasText: 'KPROOF-INV3 أرز' }).first().locator('[data-testid="item-variants"]').click();
  await settle(im.page);
  const chip = await text(im.page.locator('[data-testid="items-template-chip"]'));
  await im.page.locator('[data-testid="items-search"] input').fill('');
  await settle(im.page);
  await im.page.waitForTimeout(500);
  const variantRows = await im.page.locator('[data-testid="items-table"] tbody tr').count();
  const variantText = await text(im.page.locator('[data-testid="items-table"]'));
  proof.check('a template row lists its variants (chip + ≥ 4 rows, all «متغير»)', chip.includes('KPROOF-INV3 أرز') && variantRows >= 4 && !variantText.includes('قالب'), `${variantRows} rows`);
  await shot(im, 'w3-variants-list');
  await im.page.locator('[data-testid="items-template-chip"]').getByRole('button').click();
  await im.page.locator('[data-testid="items-kind"]').getByRole('radio', { name: 'أصناف عادية' }).click();
  await settle(im.page);
  const plainText = await text(im.page.locator('[data-testid="items-table"]'));
  proof.check('«أصناف عادية» shows no template or variant', !plainText.includes('قالب') && !plainText.includes('متغير'), plainText.slice(0, 120));
  const heads = await text(im.page.locator('[data-testid="items-table"] thead'));
  proof.check('the balance and value columns show (InventoryManager holds Stock.View)', heads.includes('الرصيد') && heads.includes('القيمة'), heads);
  await proof.step(im, 'items list');
  await shot(im, 'w3-items-list');

  // 2 — the item window: no code → ITM-…, then the item page
  await im.page.locator('[data-testid="item-new"]').click();
  const win = im.page.locator('[data-testid="item-create-dialog"]');
  await win.waitFor({ timeout: 8000 });
  const name = `KPROOF-INV3 صنف W3 ${RUN}`;
  await win.locator('[data-testid="item-name"] input').fill(name);
  const groupSel = win.locator('[data-testid="item-group"] select');
  await groupSel.selectOption({ label: 'KPROOF-INV3 مواد غذائية' }).catch(async () => {
    const v = await groupSel.locator('option', { hasText: 'KPROOF-INV3 مواد غذائية' }).first().getAttribute('value');
    await groupSel.selectOption(v ?? '');
  });
  const uomSel = win.locator('[data-testid="item-uom"] select');
  const uomVal = await uomSel.locator('option', { hasText: 'KPROOF-INV3 قطعة' }).first().getAttribute('value');
  await uomSel.selectOption(uomVal ?? '');
  await shot(im, 'w3-item-window');
  const [created] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/items', { timeout: 15000 }),
    win.locator('[data-testid="dialog-save"] button').click(),
  ]);
  const createdId = (await created.json().catch(() => ({}))).id;
  await im.page.waitForURL(new RegExp(`/inventory/items/${createdId}`), { timeout: 15000 });
  await settle(im.page);
  const head = await text(im.page.locator('[data-testid="item-page"]'));
  proof.check('a new item with no code gets ITM-… and its page opens', /ITM-\d{5}/.test(head) && head.includes(name), head.slice(0, 120));
  await proof.step(im, 'item window → page');

  // 3 — oil: «الوحدات» lists carton = 12 «خاصة بالصنف»; «جرّب التحويل» 2 cartons = 24
  await visit(im.page, `/inventory/items/${seed.items.oil}`);
  await settle(im.page);
  await section(im, 'الوحدات');
  const uomsText = await text(im.page.locator('[data-testid="item-uoms"]'));
  proof.check('oil: carton = 12 bottles, «خاصة بالصنف»', uomsText.includes('KPROOF-INV3 كرتونة') && uomsText.includes('12') && uomsText.includes('خاصة بالصنف'), uomsText.slice(0, 160));
  const test = im.page.locator('[data-testid="item-uom-test"]');
  const testSel = test.locator('select').first();
  await testSel.selectOption((await testSel.locator('option', { hasText: 'KPROOF-INV3 كرتونة' }).first().getAttribute('value')) ?? '');
  await test.locator('input[type="number"], input[inputmode="decimal"]').first().fill('2');
  await test.getByRole('button', { name: 'احسب' }).click();
  await settle(im.page);
  const result = await text(im.page.locator('[data-testid="item-uom-test-result"]'));
  const resFrom = await text(im.page.locator('[data-testid="item-uom-test-result"] [data-testid="conversion-from"]'));
  const resTo = await text(im.page.locator('[data-testid="item-uom-test-result"] [data-testid="conversion-to"]'));
  proof.check('«جرّب التحويل»: كل 2 كرتونة يساوي 24 زجاجة', resFrom.trim() === '2 KPROOF-INV3 كرتونة' && resTo.trim() === '24 KPROOF-INV3 زجاجة', result);
  await shot(im, 'w3-item-uoms');

  // 6 — the stock unit of an item with stock is locked
  await section(im, 'البيانات');
  const lockShown = (await im.page.locator('[data-testid="item-uom-locked"]').count()) > 0;
  const uomDisabled = await im.page.locator('[data-testid="item-edit-uom"] select').isDisabled();
  proof.check('oil has stock: the stock unit is locked 🔒 and disabled', lockShown && uomDisabled, `${lockShown} ${uomDisabled}`);
  const forced = await api(im.page, 'PUT', `/api/inventory/items/${seed.items.oil}`, {
    nameAr: 'KPROOF-INV3 زيت',
    itemGroupId: sql(`select "ItemGroupId" from inv."Items" where "Id"='${seed.items.oil}'`),
    stockUomId: seed.uoms.kg,
    description: null,
  });
  proof.check('a forced unit change is refused by the API (Item.UomLocked)', forced.status === 409 && forced.data?.title === 'Item.UomLocked', `${forced.status} ${forced.data?.title}`);

  // 7 — reorder level for the main warehouse
  await section(im, 'حد الطلب');
  const row = im.page.locator(`[data-testid="item-reorder"] tr[data-warehouse-id="${seed.warehouses.main}"]`);
  await row.locator('input').first().fill('7');
  await row.getByRole('button', { name: 'حفظ' }).click();
  await settle(im.page);
  const level = sql(`select "MinQty" from inv."ItemReorderLevels" where "ItemId"='${seed.items.oil}' and "WarehouseId"='${seed.warehouses.main}'`);
  proof.check('reorder level saved: 7', Number(level) === 7, level);

  // AF-10: the per-warehouse balance equals the database
  await section(im, 'الرصيد');
  const balText = await text(im.page.locator('[data-testid="item-balance"]'));
  const dbMain = sql(`select "ActualQty" from inv."StockBalances" where "ItemId"='${seed.items.oil}' and "WarehouseId"='${seed.warehouses.main}'`);
  proof.check('«الرصيد» shows the main warehouse with its database quantity', balText.includes('KPROOF-INV3 المخزن الرئيسي') && balText.includes(String(Number(dbMain))), `db ${dbMain}`);
  await proof.step(im, 'item page: uoms, lock, reorder, balance');
  await shot(im, 'w3-item-balance');

  // 5 — «السمات»: a new size value; the variants dialog previews it and creates the new combinations
  await visit(im.page, '/inventory/items?tab=attributes');
  await settle(im.page);
  const sizeCard = im.page.locator(`[data-attribute-id="${seed.attributes.size}"]`);
  await sizeCard.locator('[data-testid="attribute-value-new"]').click();
  const vd = im.page.locator('[data-testid="attribute-value-dialog"]');
  await vd.waitFor({ timeout: 8000 });
  const newValue = `${RUN.slice(-4)} كجم`;
  await vd.getByLabel('القيمة', { exact: true }).fill(newValue);
  await vd.getByLabel('الرمز', { exact: true }).fill(`K${RUN.slice(-4)}`);
  await vd.locator('[data-testid="dialog-save"] button').click();
  await settle(im.page);
  proof.check('the new value is listed under its attribute', (await text(sizeCard)).includes(newValue), newValue);
  await shot(im, 'w3-attributes');

  const before = Number(sql(`select count(*) from inv."Items" where "VariantOfId"='${seed.items.rice}'`));
  await visit(im.page, `/inventory/items/${seed.items.rice}`);
  await settle(im.page);
  await im.page.locator('[data-testid="item-variants-new"]').click();
  const dlg = im.page.locator('[data-testid="variants-dialog"]');
  await dlg.waitFor({ timeout: 8000 });
  await settle(im.page);
  await dlg.locator('label', { hasText: newValue }).locator('input').check();
  await dlg.locator('label', { hasText: 'الضحى' }).first().locator('input').check();
  await dlg.locator('label', { hasText: '1 كجم' }).first().locator('input').check();
  await settle(im.page);
  const summary = await text(dlg.locator('[data-testid="variants-summary"]'));
  proof.check('the preview counts 2 combinations: 1 existing, 1 new', summary.includes('2 تركيبة') && summary.includes('1 موجودة') && summary.includes('1 جديدة'), summary);
  const existingDisabled = await dlg.locator('li', { hasText: '(موجود)' }).first().locator('input').isDisabled();
  proof.check('the existing combination is disabled', existingDisabled, '');
  await shot(im, 'w3-variants-dialog');
  await dlg.locator('[data-testid="dialog-save"] button').click();
  await settle(im.page);
  const after = Number(sql(`select count(*) from inv."Items" where "VariantOfId"='${seed.items.rice}'`));
  proof.check('creating raises the template variant count by 1', after === before + 1, `${before} → ${after}`);
  await proof.step(im, 'attributes + variants');

  // 4 — «الوحدات والتحويل»: a global conversion; the duplicate pair is refused with the API's text
  await visit(im.page, '/inventory/items?tab=uoms');
  await settle(im.page);
  const addConversion = async () => {
    await im.page.locator('[data-testid="conversion-new"]').click();
    const cd = im.page.locator('[data-testid="conversion-dialog"]');
    await cd.waitFor({ timeout: 8000 });
    const from = cd.getByLabel('من وحدة', { exact: true });
    await from.selectOption((await from.locator('option', { hasText: 'KPROOF-INV3 شوال' }).first().getAttribute('value')) ?? '');
    const to = cd.getByLabel('إلى وحدة', { exact: true });
    await to.selectOption((await to.locator('option', { hasText: 'KPROOF-INV3 كيلو' }).first().getAttribute('value')) ?? '');
    await cd.getByLabel('المعامل', { exact: true }).fill('50');
    const [res] = await Promise.all([
      im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/uom-conversions', { timeout: 15000 }),
      cd.locator('[data-testid="dialog-save"] button').click(),
    ]);
    await settle(im.page);
    return { status: res.status(), dialog: (await cd.isVisible()) ? await text(cd) : '' };
  };
  const first = await addConversion();
  const second = first.status === 201 || first.status === 200 ? await addConversion() : first;
  proof.check('the duplicate pair is refused and the dialog shows the API text', second.status === 409 && second.dialog.length > 0, `${first.status} then ${second.status}`);
  await shot(im, 'w3-conversion-duplicate');
  await im.page.keyboard.press('Escape');
  // design G: «كل 1 [شوال] | يساوي 50 | [كيلو] | والعكس», each unit name its own pill
  const convRow = im.page.locator('[data-testid="conversion-row"]', { hasText: 'KPROOF-INV3 شوال' }).first();
  const conv = {
    from: await text(convRow.locator('[data-testid="conversion-row-from"]')),
    factor: await text(convRow.locator('[data-testid="conversion-row-factor"]')),
    to: await text(convRow.locator('[data-testid="conversion-row-to"]')),
  };
  proof.check('the conversion is listed as «كل 1 شوال يساوي 50 كيلو»', conv.from === 'KPROOF-INV3 شوال' && conv.factor === '50' && conv.to === 'KPROOF-INV3 كيلو', JSON.stringify(conv));
  await proof.step(im, 'units and conversions');

  // 8 — «الأقسام»: a group 5 levels deep; the 5th offers no «+ قسم فرعي»
  let parent = null;
  const chain = [];
  for (let level = 1; level <= 5; level++) {
    const r = await api(im.page, 'POST', '/api/inventory/item-groups', { nameAr: `KPROOF-INV3 مستوى ${level} ${RUN}`, parentId: parent });
    chain.push(r.data?.id);
    parent = r.data?.id;
  }
  const sixth = await api(im.page, 'POST', '/api/inventory/item-groups', { nameAr: `KPROOF-INV3 مستوى 6 ${RUN}`, parentId: parent });
  proof.check('the API refuses a 6th level (Category.TooDeep)', sixth.status === 409 || sixth.status === 400, `${sixth.status} ${sixth.data?.title}`);
  await visit(im.page, '/inventory/items?tab=groups');
  await settle(im.page);
  const lvl4 = im.page.locator(`[data-row-id="${chain[3]}"]`);
  const lvl5 = im.page.locator(`[data-row-id="${chain[4]}"]`);
  const lvl4Add = await lvl4.getByRole('button', { name: '+ قسم فرعي' }).count();
  const lvl5Add = await lvl5.getByRole('button', { name: '+ قسم فرعي' }).count();
  proof.check('level 4 offers «+ قسم فرعي», level 5 does not', lvl4Add === 1 && lvl5Add === 0, `${lvl4Add} / ${lvl5Add}`);
  await shot(im, 'w3-groups');

  // 9 — INV2 URLs
  await visit(im.page, '/inventory/products?tab=units');
  await settle(im.page);
  const u1 = new URL(im.page.url());
  // association_docs#234, #247: the units are a section of the inventory's «الإعدادات».
  proof.check('/inventory/products?tab=units → «الإعدادات», «الوحدات والتحويل»', u1.pathname + u1.search === '/inventory/setup?tab=uoms' && (await im.page.getByTestId('uoms-units').count()) === 1, u1.pathname + u1.search);

  // 10 — Arabic only, no GUID, zero 403
  for (const path of ['/inventory/items', `/inventory/items/${seed.items.rice}`, '/inventory/items?tab=attributes', '/inventory/items?tab=uoms']) {
    await visit(im.page, path);
    await settle(im.page);
    const latin = await latinWords(im.page, 'main');
    const guids = await visibleGuids(im.page);
    proof.check(`${path}: Arabic only, no GUID`, latin.length === 0 && guids.length === 0, [...latin, ...guids].join(', '));
  }
  proof.check('InventoryManager: zero 403', forbidden(im).length === 0, forbidden(im).map((r) => r.path).join(' '));
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await shot(im, 'w3-failure').catch(() => undefined);
}

// Admin (Settings.View): the old contribution-kinds settings link lands on «إعدادات المخزون», and no such section is left
const admin = await login(browser, 'Admin');
try {
  await visit(admin.page, '/settings?s=contribution-kinds');
  await settle(admin.page);
  const settingsText = await text(admin.page.locator('main'));
  proof.check('/settings?s=contribution-kinds → the inventory settings, no «أنواع المساهمات»', settingsText.includes('فحص حد الطلب كل (دقيقة)') && !settingsText.includes('حد اعتماد التسويات') && !settingsText.includes('أنواع المساهمات') && !settingsText.includes('أيام التنبيه قبل الانتهاء'), settingsText.slice(0, 100));
  await admin.page.screenshot({ path: `${SHOTS}w3-settings.png` });
} catch (e) {
  proof.fail(`Admin: ${e.message.split('\n')[0]}`);
}

// Storekeeper: every tab and an item page with zero 403
const sk = await login(browser, 'Storekeeper');
try {
  for (const path of ['/inventory/items', '/inventory/items?tab=attributes', '/inventory/items?tab=groups', '/inventory/items?tab=uoms', `/inventory/items/${seed.items.oil}`]) {
    await visit(sk.page, path);
    await settle(sk.page);
  }
  for (const label of ['الوحدات', 'حد الطلب', 'الرصيد']) {
    await sk.page.locator('[data-testid="item-sections"]').getByRole('radio', { name: label }).click();
    await settle(sk.page);
  }
  await proof.step(sk, 'masters (storekeeper)');
  proof.check('Storekeeper: zero 403 across «الأصناف» and an item page', forbidden(sk).length === 0, forbidden(sk).map((r) => r.path).join(' '));
} catch (e) {
  proof.fail(`Storekeeper: ${e.message.split('\n')[0]}`);
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `inv3w3: all checks passed (${proof.rows.length} rows)`);
