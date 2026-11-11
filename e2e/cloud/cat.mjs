// CAT: the category tree (5 levels), the separate units tab, «+ وحدة جديدة» in the product form and the sub-category
// switch on category filters. KPROOF data only, created through the UI; nothing is deleted (BR-007).
// Screenshots: docs/cat-shots/.
import { launch, latinWords, log, login, Proof, tabSel, visit, WEB_URL } from './login.mjs';

const proof = new Proof('cat');
const browser = await launch();
const SHOTS = new URL('../../docs/cat-shots/', import.meta.url).pathname;
const TAG = `KPROOF-${Date.now().toString(36).toUpperCase()}`;
const name = (n) => `${TAG} تصنيف ${n}`;
const shot = (s, n) => s.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: false });
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };
const row = (page, text) => page.locator('.tree__row', { has: page.locator('.tree__name', { hasText: text }) });

async function saveCategory(page, nameAr, expectStatus = 201) {
  const dialog = page.locator('[data-testid="category-dialog"]');
  await dialog.getByLabel('الاسم بالعربية').fill(nameAr);
  const [res] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname.startsWith('/api/inventory/categories') && r.request().method() !== 'GET', { timeout: 15000 }),
    dialog.locator('[data-testid="dialog-save"] button').click(),
  ]);
  proof.check(`save «${nameAr}»`, res.status() === expectStatus, `status ${res.status()}`);
  await settle(page);
}

const im = await login(browser, 'InventoryManager');
try {
  // 1 — three tabs
  await visit(im.page, '/inventory/products');
  const tabs = await im.page.locator('.hub [role="tab"]').allInnerTexts();
  proof.check('«الأصناف»: products, categories and units tabs', tabs.length === 3 && tabs.some((t) => t.includes('التصنيفات')) && tabs.some((t) => t.includes('وحدات القياس')), tabs.join(' | '));

  // 2 — a 5-level chain through the UI
  await im.page.locator(tabSel('categories')).first().click();
  await im.page.locator('.tree').waitFor({ timeout: 15000 });
  await im.page.getByRole('button', { name: 'تصنيف جديد', exact: true }).click();
  await saveCategory(im.page, name(1));
  for (let level = 2; level <= 5; level++) {
    await row(im.page, name(level - 1)).getByRole('button', { name: '+ تصنيف فرعي' }).click();
    const parent = await im.page.locator('[data-testid="category-dialog"] select').evaluate((el) => el.options[el.selectedIndex].text);
    proof.check(`level ${level}: the parent is preselected by its path`, parent.endsWith(name(level - 1)) && parent.split(' / ').length === level - 1, parent);
    await saveCategory(im.page, name(level));
  }
  for (let level = 1; level <= 5; level++) {
    const got = await row(im.page, name(level)).getAttribute('data-level');
    proof.check(`«${name(level)}» sits on level ${level}`, got === String(level), `data-level ${got}`);
  }
  proof.check('no «+ تصنيف فرعي» on level 5', (await row(im.page, name(5)).getByRole('button', { name: '+ تصنيف فرعي' }).count()) === 0, '');
  await proof.step(im, 'category tree built');
  await shot(im, 'cat-tree');

  // 3 — edit: the parent picker leaves out the category's own subtree and anything too deep
  await row(im.page, name(2)).getByRole('button', { name: 'تعديل' }).click();
  await im.page.locator('[data-testid="category-dialog"] select').waitFor({ timeout: 10000 });
  const options = await im.page.locator('[data-testid="category-dialog"] select').evaluate((el) => [...el.options].map((o) => o.text));
  proof.check('edit level 2: its own subtree is not offered as a parent', !options.some((o) => o.includes(name(2))), `${options.length} options`);
  proof.check('edit level 2: «بدون (تصنيف رئيسي)» is offered', options.some((o) => o.includes('بدون')), '');
  await shot(im, 'cat-edit-dialog');
  await im.page.locator('[data-testid="category-dialog"] [data-testid="dialog-cancel"] button').click();
  await im.page.locator('[data-testid="category-dialog"]').waitFor({ state: 'detached', timeout: 10000 });

  // 4 — collapse / expand
  await row(im.page, name(1)).locator('button.tree__toggle').click();
  await im.page.waitForTimeout(300);
  proof.check('collapse hides the sub-categories', (await row(im.page, name(3)).count()) === 0, '');
  await shot(im, 'cat-collapsed');
  await row(im.page, name(1)).locator('button.tree__toggle').click();
  await im.page.waitForTimeout(300);
  proof.check('expand shows them again', (await row(im.page, name(3)).count()) === 1, '');

  // 5 — a parent with active sub-categories can't be deactivated: the server's sentence is shown
  const [res] = await Promise.all([
    im.page.waitForResponse((r) => r.url().includes('/active') && r.request().method() === 'PUT', { timeout: 15000 }),
    row(im.page, name(1)).getByRole('button', { name: 'إلغاء التفعيل' }).click(),
  ]);
  const body = await res.json().catch(() => ({}));
  proof.check('deactivate with active sub-categories → 409 Category.HasActiveChildren', res.status() === 409 && body.title === 'Category.HasActiveChildren', `${res.status()} ${body.title}`);
  await im.page.getByText('أوقف التصنيفات الفرعية أولًا.').first().waitFor({ timeout: 8000 }).then(
    () => proof.check('the refusal is shown in Arabic', true, 'أوقف التصنيفات الفرعية أولًا.'),
    () => proof.check('the refusal is shown in Arabic', false, 'toast not found'),
  );
  const latin = await latinWords(im.page);
  proof.check('categories tab: no Latin outside ltr', latin.length === 0, latin.join(', '));
  await proof.axe(im, 'categories');

  // 6 — units tab
  await im.page.locator(tabSel('units')).first().click();
  await im.page.getByRole('heading', { name: 'وحدات القياس', level: 1 }).waitFor({ timeout: 15000 });
  await settle(im.page);
  await proof.step(im, 'units tab');
  await shot(im, 'cat-units');
  await proof.axe(im, 'units');

  // 7 — product form: path labels and «+ وحدة جديدة»
  await im.page.locator(tabSel('products')).first().click();
  await im.page.getByRole('button', { name: 'صنف جديد' }).click();
  const card = im.page.locator('ams-card', { hasText: 'صنف جديد' }).first();
  const productName = `${TAG} صنف`;
  await card.getByLabel('الاسم بالعربية').fill(productName);
  const leafPath = [1, 2, 3, 4, 5].map(name).join(' / ');
  await card.getByLabel('التصنيف').selectOption({ label: leafPath });
  await card.getByRole('button', { name: '+ وحدة جديدة' }).click();
  const unitDialog = im.page.locator('[data-testid="unit-create-dialog"]');
  const unitName = `${TAG} وحدة`;
  await unitDialog.getByLabel('الاسم بالعربية').fill(unitName);
  await shot(im, 'cat-unit-dialog');
  const [unitRes] = await Promise.all([
    im.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/inventory/units-of-measure' && r.request().method() === 'POST', { timeout: 15000 }),
    unitDialog.locator('[data-testid="dialog-save"] button').click(),
  ]);
  proof.check('unit created from the product form', unitRes.status() === 201, `status ${unitRes.status()}`);
  await settle(im.page);
  const picked = await card.getByLabel('الوحدة').evaluate((el) => el.options[el.selectedIndex]?.text ?? '');
  proof.check('the new unit is selected in the product form', picked === unitName, picked);
  const [prodRes] = await Promise.all([
    im.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/inventory/products' && r.request().method() === 'POST', { timeout: 15000 }),
    card.getByRole('button', { name: 'حفظ' }).click(),
  ]);
  proof.check('product created on the level-5 category', prodRes.status() === 201, `status ${prodRes.status()}`);
  await settle(im.page);
  // the list opens the new product's drawer: close it before using the toolbar
  if (await im.page.locator('ams-drawer [role="dialog"], [role="dialog"]').count()) {
    await im.page.keyboard.press('Escape');
    await im.page.waitForTimeout(500);
  }

  // 8 — list filter: sub-categories on by default, the switch narrows to the exact category
  const filter = im.page.locator('.toolbar');
  await filter.getByLabel('التصنيف').selectOption({ label: name(1) });
  await settle(im.page);
  const sub = filter.getByLabel('يشمل التصنيفات الفرعية');
  proof.check('«يشمل التصنيفات الفرعية» is on by default', await sub.isChecked(), '');
  proof.check('filter on level 1 shows the level-5 product', (await im.page.getByText(productName).count()) > 0, '');
  await shot(im, 'cat-products-filter');
  await sub.uncheck();
  await settle(im.page);
  proof.check('switch off: only the exact category (the product is gone)', (await im.page.getByText(productName).count()) === 0, '');
  await proof.step(im, 'products filter');

  // 9 — old links
  await visit(im.page, '/inventory/categories-units');
  await im.page.locator('.tree').waitFor({ timeout: 15000 });
  proof.check('/inventory/categories-units lands on the category tree', new URL(im.page.url()).search.includes('tab=categories'), im.page.url().replace(WEB_URL, ''));
  await visit(im.page, '/inventory/products?tab=categories-units');
  const alias = await im.page.locator('.tree').waitFor({ timeout: 15000 }).then(() => true, () => false);
  proof.check('?tab=categories-units still opens the categories', alias, '');

  // 10 — a report: the switch is on by default and sent explicitly when off
  await visit(im.page, '/reports?m=inventory&r=current-stock');
  await settle(im.page);
  const chip = im.page.locator('button, span, div', { hasText: /^\s*يشمل التصنيفات الفرعية:\s*نعم/ }).last();
  proof.check('current-stock report: «يشمل التصنيفات الفرعية: نعم» is applied by default', (await chip.count()) > 0, '');
  const sent = im.net.filter((c) => c.path.startsWith('/api/inventory/reports/current-stock')).length;
  proof.check('the report was fetched', sent > 0, `${sent} calls`);
  await shot(im, 'cat-report-filter');
  // turning it off sends includeSubcategories=false explicitly
  const [off] = await Promise.all([
    im.page.waitForRequest((r) => r.url().includes('/api/inventory/reports/current-stock') && r.url().includes('includeSubcategories=false'), { timeout: 15000 }),
    im.page.goto(`${WEB_URL}/reports?m=inventory&r=current-stock&f.includeSubcategories=`),
  ]).then((x) => x, () => [null]);
  proof.check('switch off: the request carries includeSubcategories=false', !!off, off ? new URL(off.url()).search : 'no such request');
  await settle(im.page);
  await proof.step(im, 'current-stock report');
} catch (e) {
  proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
  await shot(im, 'cat-error').catch(() => {});
}

// Storekeeper: reads only what the role may read; zero 403
const sk = await login(browser, 'Storekeeper');
try {
  await visit(sk.page, '/inventory/products');
  await settle(sk.page);
  const tabs = await sk.page.locator('.hub [role="tab"]').allInnerTexts();
  log(`Storekeeper tabs: ${tabs.join(' | ')}`);
  for (const id of ['categories', 'units']) {
    const t = sk.page.locator(tabSel(id)).first();
    if (await t.count()) { await t.click(); await settle(sk.page); }
  }
  const writes = await sk.page.getByRole('button', { name: /تصنيف جديد|وحدة جديدة|تعديل|إلغاء التفعيل/ }).count();
  proof.check('Storekeeper sees no write button on categories / units', writes === 0, `${writes} buttons`);
  await proof.step(sk, 'products page tabs');
} catch (e) {
  proof.fail(`Storekeeper: ${e.message.split('\n')[0]}`);
}

await browser.close();

log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `cat: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
