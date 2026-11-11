// UOM: the unit is chosen on each stock entry line; a balance is per item AND unit. KPROOF data only, created through the
// UI; nothing is deleted (BR-007). Screenshots: docs/uom-shots/.
import { execFileSync } from 'node:child_process';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('uom');
const browser = await launch();
const SHOTS = new URL('../../docs/uom-shots/', import.meta.url).pathname;
const TAG = `KPROOF-${Date.now().toString(36).toUpperCase()}`;
const shot = (s, n) => s.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: false });
const sql = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-At', '-c', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();
const sql1 = (q) => sql(q).split('\n')[0];
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };

const wh = sql1(`select "NameAr" from inv."Warehouses" where "IsActive" and "KitchenId" is null and "NameAr" like 'KPROOF%' order by "CreatedAtUtc" limit 1`);
const donor = sql1(`select "NameAr" from sup."Suppliers" where "IsActive" and "SupplierType" <> 1 and "NameAr" like 'KPROOF%' order by "CreatedAtUtc" limit 1`);
const [unitA, unitB] = sql(`select "NameAr" from inv."UnitsOfMeasure" where "IsActive" and not "AllowsFractions" order by "CreatedAtUtc" limit 2`).split('\n');
const productName = `${TAG} صنف بوحدتين`;

const im = await login(browser, 'InventoryManager');
try {
  // 1 — a product without a unit, then a receipt of it in two units from the lines
  await visit(im.page, '/inventory/products');
  await im.page.getByRole('button', { name: 'صنف جديد' }).click();
  const card = im.page.locator('[data-testid="product-create-dialog"]');
  await card.waitFor({ timeout: 10000 });
  proof.check('the product form has no «الوحدة»', (await card.getByLabel('الوحدة', { exact: true }).count()) === 0, '');
  await card.getByLabel('الاسم بالعربية').fill(productName);
  await shot(im, 'uom-product-form');
  const [prod] = await Promise.all([
    im.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/inventory/products' && r.request().method() === 'POST', { timeout: 15000 }),
    card.locator('[data-testid="dialog-save"] button').click(),
  ]);
  proof.check('product created with no unit', prod.status() === 201 && sql1(`select coalesce("UnitOfMeasureId"::text,'null') from inv."Products" where "NameAr"='${productName}'`) === 'null', `status ${prod.status()}`);

  await visit(im.page, '/inventory/stock-entries/new?type=Receipt&purpose=Donation');
  await im.page.getByLabel('إلى مخزن').selectOption({ label: wh });
  await im.page.locator('input[placeholder="ابحث عن متبرع…"]').first().fill(donor.slice(0, 12));
  await im.page.getByRole('option', { name: donor }).first().click();
  const lines = im.page.locator('table.lines tbody tr');
  for (const [i, unit, qty] of [[0, unitA, '10'], [1, unitB, '24']]) {
    if (i > 0) await im.page.locator('.lines__toolbar').getByRole('button', { name: 'سطر' }).click();
    const row = lines.nth(i);
    await row.locator('input[placeholder="ابحث عن صنف…"]').fill(productName);
    await im.page.getByRole('option', { name: productName, exact: true }).first().click();
    await row.locator('[data-testid="se-line-unit"] select').selectOption({ label: unit });
    await row.locator('input[type="number"], input[inputmode="decimal"]').first().fill(qty);
  }
  const total = (await im.page.locator('.stickybar__totals').first().innerText()).replace(/\s+/g, ' ');
  proof.check('«الإجمالي» is per unit', total.includes(unitA) && total.includes(unitB), total.slice(0, 120));
  await shot(im, 'uom-receipt-two-units');
  const [saved] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries', { timeout: 20000 }),
    im.page.locator('[data-testid="se-save-submit"]').click(),
  ]);
  proof.check('receipt in two units submitted', saved.status() === 201, `status ${saved.status()}`);
  await settle(im.page);
  const view = (await im.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('the entry view shows each line\'s own unit', view.includes(unitA) && view.includes(unitB), '');
  await shot(im, 'uom-entry-view');
  const balances = sql(`select u."NameAr"||'='||s."Quantity" from inv."Stock" s join inv."ProductBatches" b on b."Id"=s."BatchId" join inv."UnitsOfMeasure" u on u."Id"=b."UnitOfMeasureId" join inv."Products" p on p."Id"=s."ProductId" where p."NameAr"='${productName}' order by 1`);
  proof.check('two balances, one per unit', balances.split('\n').length === 2, balances.replace('\n', ' | '));
  proof.check('the first receipt set the default unit', sql1(`select u."NameAr" from inv."Products" p join inv."UnitsOfMeasure" u on u."Id"=p."UnitOfMeasureId" where p."NameAr"='${productName}'`) === unitA, '');

  // 2 — an issue offers only the units in stock, with their quantity
  await visit(im.page, '/inventory/stock-entries/new?type=Issue&purpose=Loss');
  await im.page.getByLabel('من مخزن').selectOption({ label: wh }).catch(() => {});
  const row = im.page.locator('table.lines tbody tr').first();
  await row.locator('input[placeholder="ابحث عن صنف…"]').fill(productName);
  await im.page.getByRole('option', { name: productName, exact: true }).first().click();
  await settle(im.page);
  const opts = await row.locator('[data-testid="se-line-unit"] select').evaluate((el) => [...el.options].map((o) => o.text).filter((t) => t.trim()));
  proof.check('issue: the unit choices are the units in stock, with «متاح»', opts.length === 2 && opts.every((o) => o.includes('متاح')), opts.join(' | '));
  await shot(im, 'uom-issue-units');

  // 3 — the stock list shows two rows with their units
  await visit(im.page, '/inventory/stock');
  await settle(im.page);
  const stockText = (await im.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('stock list has a «الوحدة» column', stockText.includes('الوحدة'), '');
  await shot(im, 'uom-stock-list');
  const latin = await latinWords(im.page);
  proof.check('Arabic only on the stock list', latin.length === 0, latin.join(' '));
  await proof.step(im, 'stock list');
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await shot(im, 'uom-error').catch(() => {});
}

// Storekeeper: the entry form loads units with zero 403
const sk = await login(browser, 'Storekeeper');
try {
  await visit(sk.page, '/inventory/stock-entries/new?type=Receipt&purpose=Donation');
  await settle(sk.page);
  await proof.step(sk, 'entry form (storekeeper)');
} catch (e) {
  proof.fail(`Storekeeper: ${e.message.split('\n')[0]}`);
}

await browser.close();
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `uom: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
