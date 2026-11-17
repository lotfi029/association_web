// INV3-UA — the unit attribute and lendable on create, through the screens (API PROGRESS ## INV3-UA). As the
// InventoryManager: «السمات» creates a unit attribute and its values (the unit picker fills «القيمة»); «صنف جديد»
// creates a lendable template with a brand + the unit attribute in one window; the variants preview shows each row's
// unit; the variants are stored in two units (psql); the item page shows lending with no second step and the template's
// balance per unit, never summed (N1); the item list lists the units. Screenshots of the three windows at 390 / 768 / 1440
// with no horizontal page scroll. KPROOF data only; nothing is deleted.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('ua');
const SHOTS = new URL('../../docs/ua-shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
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
const RUN = Date.now().toString(36).toUpperCase();
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const WIDTHS = [390, 768, 1440];

async function api(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const token = JSON.parse(localStorage.getItem('ams.auth.tokens') ?? '{}').accessToken;
      const res = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const t = await res.text();
      return { status: res.status, data: t ? JSON.parse(t) : null };
    },
    { method, path, body },
  );
}

/** Screenshots an open dialog at the three widths and checks the page never scrolls sideways. */
async function shots(s, name) {
  for (const w of WIDTHS) {
    await s.page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await s.page.waitForTimeout(300);
    const overflow = await s.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    proof.check(`${name} @${w}: no horizontal page scroll`, overflow <= 0, `overflow ${overflow}px`);
    await s.page.screenshot({ path: `${SHOTS}${name}-${w}.png` });
  }
  await s.page.setViewportSize({ width: 1440, height: 900 });
}

/** Picks the option whose text is exactly `label` (the dev database has «KPROOF-INV3 كيس» beside «كيس»). */
async function selectByLabel(select, label) {
  const v = await select.evaluate((el, l) => [...el.options].find((o) => o.text.trim() === l)?.value ?? '', label);
  await select.selectOption(v);
}

const browser = await launch();
const im = await login(browser, 'InventoryManager');
const unitName = `KPROOF العبوة ${RUN}`;
const brandName = `KPROOF الماركة ${RUN}`;
const itemName = `KPROOF أرز إعارة ${RUN}`;
try {
  // whole-number units the values name (find-or-create through the API - setup, not what is proved)
  const units = (await api(im.page, 'GET', '/api/inventory/uoms')).data;
  const unitId = async (nameAr, symbol) =>
    units.find((u) => u.nameAr === nameAr)?.id ??
    (await api(im.page, 'POST', '/api/inventory/uoms', { nameAr, symbol, allowsFractions: false })).data.id;
  await unitId('كيس', 'bag');
  await unitId('كرتونة', 'ctn');
  const brand = (await api(im.page, 'POST', '/api/inventory/item-attributes', { nameAr: brandName })).data.id;
  for (const [value, code] of [
    ['الدوحة', 'DOHA'],
    ['الضحى', 'DUHA'],
  ])
    await api(im.page, 'POST', `/api/inventory/item-attributes/${brand}/values`, { value, code, sortOrder: 0 });

  // 1 — «السمات»: a unit attribute and two unit values
  await visit(im.page, '/inventory/setup?tab=attributes');
  await settle(im.page);
  await im.page.locator('[data-testid="attribute-new"]').click();
  const ad = im.page.locator('[data-testid="attribute-dialog"]');
  await ad.waitFor({ timeout: 8000 });
  await ad.getByLabel('اسم السمة', { exact: true }).fill(unitName);
  await ad.locator('[data-testid="attribute-is-unit"]').check();
  await ad.locator('[data-testid="dialog-save"] button').click();
  await settle(im.page);
  const card = im.page.locator('ams-card', { hasText: unitName });
  proof.check('the new attribute is marked «سمة وحدة قياس»', (await text(card)).includes('سمة وحدة قياس'), '');
  for (const [unit, code] of [
    ['كيس', 'BAG'],
    ['كرتونة', 'CTN'],
  ]) {
    await card.locator('[data-testid="attribute-value-new"]').click();
    const vd = im.page.locator('[data-testid="attribute-value-dialog"]');
    await vd.waitFor({ timeout: 8000 });
    await selectByLabel(vd.locator('[data-testid="attribute-value-uom"] select'), unit);
    const filled = await vd.getByLabel('القيمة', { exact: true }).inputValue();
    proof.check(`picking «${unit}» fills «القيمة»`, filled === unit, filled);
    await vd.getByLabel('الرمز', { exact: true }).fill(code);
    if (unit === 'كيس') await shots(im, 'ua-value-dialog');
    await vd.locator('[data-testid="dialog-save"] button').click();
    await settle(im.page);
  }
  const cardText = await text(card);
  proof.check('the values list shows each value\'s unit', (await card.locator('[data-testid="attribute-value-unit"]').count()) === 2, cardText.slice(0, 160));
  await card.locator('ams-button', { hasText: 'تعديل' }).first().locator('button').click();
  const locked = await im.page.locator('[data-testid="attribute-dialog"] [data-testid="attribute-is-unit"]').isDisabled();
  proof.check('with values, «سمة وحدة قياس» is disabled with its reason', locked && (await im.page.locator('[data-testid="attribute-kind-locked"]').count()) === 1, '');
  await im.page.keyboard.press('Escape');
  await proof.step(im, 'unit attribute + values');

  // 2 — «صنف جديد»: a lendable template with Brand + the unit attribute, in one window
  await visit(im.page, '/inventory/items');
  await settle(im.page);
  await im.page.locator('[data-testid="item-new"]').click();
  const win = im.page.locator('[data-testid="item-create-dialog"]');
  await win.waitFor({ timeout: 8000 });
  await win.locator('[data-testid="item-name"] input').fill(itemName);
  await selectByLabel(win.locator('[data-testid="item-uom"] select'), 'قطعة');
  await win.locator('[data-testid="item-template"]').check();
  await settle(im.page);
  await win.locator('label', { hasText: brandName }).locator('input').check();
  await win.locator('label', { hasText: `${unitName} (وحدة قياس)` }).locator('input').check();
  await win.getByText('الوحدة الافتراضية للقالب', { exact: false }).first().waitFor({ timeout: 5000 }).catch(() => {});
  const hint = await text(win);
  proof.check('the U6 hint replaces the stock-unit hint', hint.includes('الوحدة الافتراضية للقالب — كل متغير يأخذ وحدته من سمة الوحدة'), '');
  await win.locator('[data-testid="item-lendable"]').check();
  await win.locator('[data-testid="item-loan-days"] input').fill('14');
  await shots(im, 'ua-create-dialog');
  const [created] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/items', { timeout: 15000 }),
    win.locator('[data-testid="dialog-save"] button').click(),
  ]);
  const templateId = (await created.json()).id;
  await im.page.waitForURL(new RegExp(`/inventory/items/${templateId}`), { timeout: 15000 });
  await settle(im.page);
  const row = sql(`select "IsTemplate" || '/' || "IsLendable" || '/' || "DefaultLoanDays" from inv."Items" where "Id"='${templateId}'`);
  proof.check('one request: a lendable template, 14 days (psql IsTemplate/IsLendable/DefaultLoanDays)', row === 'true/true/14', row);
  const sections = await text(im.page.locator('[data-testid="item-sections"]'));
  proof.check('the item page shows «العُهدة» with no second step', sections.includes('العُهدة'), sections);
  await proof.step(im, 'lendable template in one window');

  // 3 — the variants preview shows each row's unit; the variants are stored in two units
  await im.page.locator('[data-testid="item-variants-new"]').click();
  const dlg = im.page.locator('[data-testid="variants-dialog"]');
  await dlg.waitFor({ timeout: 8000 });
  await settle(im.page);
  for (const label of ['الدوحة', 'الضحى', 'كيس', 'كرتونة'])
    await dlg.locator('label.chip').filter({ hasText: new RegExp(`^\\s*${label}\\s`) }).first().locator('input').check();
  await settle(im.page);
  const unitsShown = await dlg.locator('[data-testid="variant-unit"]').allInnerTexts();
  proof.check('the preview shows 4 rows with their units', unitsShown.length === 4 && unitsShown.join(',').includes('كيس') && unitsShown.join(',').includes('كرتونة'), unitsShown.join(' | '));
  await shots(im, 'ua-variants-dialog');
  await dlg.locator('[data-testid="dialog-save"] button').click();
  await settle(im.page);
  const stored = sql(`select string_agg(u."NameAr", ',' order by i."Code") from inv."Items" i join inv."UnitsOfMeasure" u on u."Id"=i."StockUomId" where i."VariantOfId"='${templateId}'`);
  proof.check('psql: four variants in two units, all lendable', stored.split(',').length === 4 && new Set(stored.split(',')).size === 2 && sql(`select bool_and("IsLendable") from inv."Items" where "VariantOfId"='${templateId}'`) === 't', stored);
  await proof.step(im, 'variants with their units');

  // 4 — N1: stock in two units → the template's balance and levels per unit, the list never sums them
  const variants = (await api(im.page, 'GET', `/api/inventory/items?templateId=${templateId}`)).data;
  const byUnit = (u) => variants.find((v) => v.nameAr.endsWith(u));
  const wh = (await api(im.page, 'GET', '/api/inventory/warehouses')).data.find((w) => w.isActive && !w.kitchenId);
  const ob = await api(im.page, 'POST', '/api/inventory/opening-balances', {
    header: { postingDate: sql(`select (now() at time zone 'Africa/Cairo')::date`), targetWarehouseId: wh.id, notes: 'KPROOF INV3-UA web' },
    lines: [
      { itemId: byUnit('كيس').id, qty: 10, rate: 50, autoNumber: true },
      { itemId: byUnit('كرتونة').id, qty: 3, rate: 400, autoNumber: true },
    ],
  });
  const submitted = await api(im.page, 'POST', `/api/inventory/opening-balances/${ob.data?.id}/submit`, {});
  proof.check('setup: an opening balance in each variant\'s unit', submitted.status < 300, `${ob.status} ${submitted.status} ${JSON.stringify(submitted.data)?.slice(0, 200)}`);
  await visit(im.page, `/inventory/items/${templateId}?section=balance`);
  await settle(im.page);
  const balUnits = await im.page.locator('[data-testid="item-balance-unit"]').allInnerTexts();
  proof.check('item page «الرصيد»: one row per unit (كيس, كرتونة)', balUnits.length >= 2 && balUnits.includes('كيس') && balUnits.includes('كرتونة'), balUnits.join(' | '));
  const levelUnits = await im.page.locator('[data-testid="stock-level-unit"]').allInnerTexts();
  proof.check('item page levels name each unit', levelUnits.some((t) => t.includes('كيس')) && levelUnits.some((t) => t.includes('كرتونة')), levelUnits.join(' | '));
  await im.page.screenshot({ path: `${SHOTS}ua-item-balance-1440.png`, fullPage: true });
  await visit(im.page, '/inventory/items');
  await settle(im.page);
  await im.page.locator('[data-testid="items-search"] input').fill(itemName);
  await im.page.waitForTimeout(500);
  await settle(im.page);
  const listRow = await text(im.page.locator('tr', { hasText: itemName }).first());
  proof.check('the item list shows «10 كيس · 3 كرتونة», not one sum', listRow.includes('كيس') && listRow.includes('كرتونة') && listRow.includes('·'), listRow);
  await proof.step(im, 'balance per unit (N1)');
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
}

await browser.close();
proof.finish();
log(proof.failures.length ? `FAILED (${proof.failures.length})` : `ua: all checks passed (${proof.rows.length} rows)`);
