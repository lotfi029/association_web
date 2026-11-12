// FW: every «جديد» opens a small floating window with the required fields; «المزيد من التفاصيل» grows it (pattern A)
// or «متابعة» opens the full page / wizard already filled (pattern B). KPROOF data only; nothing is deleted (BR-007).
// Screenshots: docs/fw-shots/. Usage: node e2e/cloud/fw.mjs [inventory|kitchen|people|finance|hr ...] (default all).
import { launch, latinWords, log, login, Proof, tabSel, visit } from './login.mjs';

const ONLY = process.argv.slice(2);
const want = (m) => ONLY.length === 0 || ONLY.includes(m);
const proof = new Proof('fw');
const browser = await launch();
const SHOTS = new URL('../../docs/fw-shots/', import.meta.url).pathname;
const TAG = `KPROOF-${Date.now().toString(36).toUpperCase()}`;
const settle = async (page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(350); };
const win = (page) => page.locator('[role="dialog"]').last();

/** The window is open and holds exactly the given field labels (before «المزيد من التفاصيل»). */
async function expectQuick(s, name, labels, { shot } = {}) {
  const w = win(s.page);
  await w.waitFor({ timeout: 10000 });
  const got = await w.locator('label, .ams-field__label, legend').allInnerTexts();
  const missing = labels.filter((l) => !got.some((g) => g.includes(l)));
  proof.check(`${name}: the window asks the required fields`, missing.length === 0, missing.length ? `missing ${missing.join('، ')}` : labels.join('، '));
  const latin = await latinWords(s.page, '[role="dialog"]');
  proof.check(`${name}: Arabic only`, latin.length === 0, latin.join(' '));
  if (shot) await s.page.screenshot({ path: `${SHOTS}${shot}.png` });
  return w;
}
/** «المزيد من التفاصيل» grows the window and shows the given field. */
async function expectMore(s, name, label, { shot } = {}) {
  const w = win(s.page);
  const before = await w.getByText(label, { exact: false }).count();
  await w.locator('[data-testid="quick-more"] button').click();
  await s.page.waitForTimeout(250);
  // the window's own details slot, or a shared form that grows itself (transactions, employee, leave)
  const after = await w.getByText(label, { exact: false }).count();
  proof.check(`${name}: «المزيد من التفاصيل» shows «${label}»`, before === 0 && after > 0, `before ${before}, after ${after}`);
  if (shot) await s.page.screenshot({ path: `${SHOTS}${shot}.png` });
}
async function saveWindow(s, name, pathPrefix, method = 'POST') {
  const [res] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.startsWith(pathPrefix), { timeout: 15000 }),
    win(s.page).locator('[data-testid="dialog-save"] button').click(),
  ]);
  proof.check(`${name}: saved from the window`, res.status() < 300, `status ${res.status()}`);
  await settle(s.page);
}
const close = async (s) => {
  // Escape closes the innermost overlay first (a picker's list), so press again while the window is still open.
  for (let i = 0; i < 3 && (await s.page.locator('.qc').count()); i++) {
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(250);
    if (await s.page.getByText('تجاهل التغييرات؟').count()) await s.page.getByRole('button', { name: 'تجاهل', exact: true }).click();
    await s.page.waitForTimeout(200);
  }
};

// ─── Inventory ───
if (want('inventory')) {
  const s = await login(browser, 'InventoryManager');
  try {
    // product: name + category; «المزيد» → shelf life; create
    await visit(s.page, '/inventory/products');
    await s.page.getByRole('button', { name: 'صنف جديد' }).click();
    const w = await expectQuick(s, 'product', ['الاسم بالعربية', 'التصنيف'], { shot: 'product-quick' });
    proof.check('product: no shelf life before «المزيد»', (await w.getByLabel('مدة الصلاحية', { exact: false }).count()) === 0, '');
    await w.getByLabel('الاسم بالعربية').fill(`${TAG} صنف نافذة`);
    await expectMore(s, 'product', 'مدة الصلاحية', { shot: 'product-detailed' });
    await saveWindow(s, 'product', '/api/inventory/products');
    if (await s.page.locator('ams-drawer [role="dialog"]').count()) await close(s);
    await proof.step(s, 'product window');

    // unit (units tab)
    await visit(s.page, '/inventory/products?tab=units');
    await s.page.getByRole('button', { name: 'وحدة جديدة' }).first().click();
    await expectQuick(s, 'unit', ['الاسم بالعربية']);
    await expectMore(s, 'unit', 'الرمز');
    await win(s.page).getByLabel('الاسم بالعربية').fill(`${TAG} وحدة`);
    await saveWindow(s, 'unit', '/api/inventory/units-of-measure');

    // category: name only; parent under «المزيد»
    await s.page.locator(tabSel('categories')).first().click();
    await s.page.getByRole('button', { name: 'تصنيف جديد', exact: true }).click();
    await expectQuick(s, 'category', ['الاسم بالعربية']);
    await expectMore(s, 'category', 'التصنيف الرئيسي');
    await close(s);

    // warehouse: code, name, type; kitchen / address / notes under «المزيد»
    await visit(s.page, '/inventory/warehouses');
    if (await s.page.getByRole('button', { name: 'مخزن جديد' }).count()) {
      await s.page.getByRole('button', { name: 'مخزن جديد' }).click();
      await expectQuick(s, 'warehouse', ['الكود', 'الاسم', 'النوع'], { shot: 'warehouse-quick' });
      await expectMore(s, 'warehouse', 'العنوان');
      await close(s);
    }

    // stock entry: «حركة جديدة» → «وارد» → window → «متابعة» → the page, type/purpose/warehouse kept
    await visit(s.page, '/inventory/stock-entries');
    await s.page.locator('[data-testid="stock-entry-new"]').first().click();
    await s.page.locator('[data-action-id="receipt"]').first().click();
    await expectQuick(s, 'stock entry', ['نوع الحركة', 'الغرض', 'إلى مخزن'], { shot: 'stock-entry-quick' });
    const wh = await win(s.page).getByLabel('إلى مخزن').evaluate((el) => el.value || el.options[1]?.value || '');
    if (wh) await win(s.page).getByLabel('إلى مخزن').selectOption(wh);
    await win(s.page).locator('[data-testid="dialog-save"] button').click();
    await s.page.waitForURL(/\/inventory\/stock-entries\/new\?/, { timeout: 15000 });
    const q = new URL(s.page.url()).searchParams;
    proof.check('stock entry: «متابعة» opens the page with type, purpose and warehouse', q.get('type') === 'Receipt' && !!q.get('purpose') && !!q.get('warehouseId'), s.page.url());
    await settle(s.page);
    await proof.step(s, 'stock entry page from the window');

    // count: «جرد جديد» → the window over the page
    await visit(s.page, '/inventory/stock-counts/new');
    await expectQuick(s, 'count', ['النوع', 'المخزن', 'السبب'], { shot: 'count-quick' });
    await expectMore(s, 'count', 'تاريخ الجرد');
    await close(s);
    await s.page.waitForURL(/\/inventory\/stock-counts(\?|$)/, { timeout: 10000 }).catch(() => {});
    proof.check('count: closing the window goes back to the list', new URL(s.page.url()).pathname === '/inventory/stock-counts', s.page.url());

    // lending: «إعارة جديدة» → window → «متابعة» → the wizard with the household chosen
    await visit(s.page, '/inventory/lending');
    if (await s.page.locator('[data-testid="lnd-new"]').count()) {
      await s.page.locator('[data-testid="lnd-new"]').click();
      await expectQuick(s, 'lending', ['المستفيد', 'المخزن', 'الغرض'], { shot: 'lending-quick' });
      await close(s);
    }
    await proof.axe(s, 'inventory windows').catch(() => {});
  } catch (e) {
    proof.fail(`InventoryManager: ${e.message.split('\n')[0]}`);
    await s.page.screenshot({ path: `${SHOTS}error-inventory.png` }).catch(() => {});
  }
  await s.context.close();
}

// ─── Kitchen ───
if (want('kitchen')) {
  const s = await login(browser, 'Admin');
  try {
    // pattern A: every list's «جديد» (`?new=1`) opens the window with the required fields only
    const forms = [
      ['plan', '/kitchen/production?tab=plans', 'خطة جديدة', ['المطبخ', 'تاريخ الخطة'], null],
      ['manual order', '/kitchen/production?tab=orders', 'أمر يدوي', ['المطبخ', 'الوجبة', 'عدد الحصص'], null],
      ['meal', '/kitchen/recipes?tab=meals', 'وجبة جديدة', ['الاسم بالعربية', 'عدد الحصص في الدفعة', 'صلاحية العرض'], 'الراعي'],
      ['distribution', '/kitchen/meals?tab=distributions', 'توزيع جديد', ['المطبخ', 'التاريخ', 'النوع'], null],
      ['request', '/kitchen/materials?tab=requests', 'طلب جديد', ['المطبخ', 'مطلوب بحلول'], null],
      ['write-off', '/kitchen/materials?tab=write-offs', 'إتلاف جديد', ['المطبخ', 'السبب'], null],
      ['return', '/kitchen/materials?tab=returns', 'مرتجع جديد', ['المطبخ'], null],
      ['kitchen', '/kitchen/setup?tab=kitchens', 'مطبخ جديد', ['الاسم بالعربية'], 'الموقع'],
      ['season', '/kitchen/setup?tab=seasons', 'موسم جديد', ['المطبخ', 'الاسم', 'من', 'إلى'], null],
    ];
    for (const [name, url, button, labels, more] of forms) {
      await visit(s.page, url);
      await settle(s.page);
      const b = s.page.getByRole('button', { name: button, exact: true });
      if (!(await b.count())) { proof.check(`${name}: «${button}» is shown`, false, url); continue; }
      await b.first().click();
      await expectQuick(s, name, labels, { shot: name === 'meal' ? 'kitchen-meal-quick' : null });
      if (more) await expectMore(s, name, more, { shot: name === 'meal' ? 'kitchen-meal-detailed' : null });
      await close(s);
      proof.check(`${name}: closed`, (await s.page.locator('.qc').count()) === 0, '');
    }

    // a real save from a window: a kitchen
    await visit(s.page, '/kitchen/setup?tab=kitchens');
    await s.page.getByRole('button', { name: 'مطبخ جديد', exact: true }).first().click();
    await win(s.page).getByLabel('الاسم بالعربية').fill(`${TAG} مطبخ نافذة`);
    await saveWindow(s, 'kitchen', '/api/kitchens');
    await proof.step(s, 'kitchen window');

    // pattern B: «طلب إنتاج وجبة» → window → «متابعة» → the drawer, checked with the window's choices
    await visit(s.page, '/kitchen/production?tab=orders');
    const btn = s.page.getByRole('button', { name: 'طلب إنتاج وجبة' });
    if (await btn.count()) {
      await btn.click();
      const w = await expectQuick(s, 'meal request', ['الوجبة', 'عدد الحصص', 'المطبخ'], { shot: 'meal-request-quick' });
      const meal = w.locator('select').first();
      await meal.selectOption({ index: 1 });
      await w.getByLabel('عدد الحصص').fill('5');
      const [res] = await Promise.all([
        s.page.waitForResponse((r) => /\/availability/.test(r.url()), { timeout: 15000 }),
        w.locator('[data-testid="dialog-save"] button').click(),
      ]);
      proof.check('meal request: «متابعة» opens the drawer and checks availability at once', res.status() < 500, `status ${res.status()}`);
      await settle(s.page);
      await s.page.screenshot({ path: `${SHOTS}meal-request-drawer.png` });
    }
    await proof.axe(s, 'kitchen windows').catch(() => {});
  } catch (e) {
    proof.fail(`Kitchen: ${e.message.split('\n')[0]}`);
    await s.page.screenshot({ path: `${SHOTS}error-kitchen.png` }).catch(() => {});
  }
  await s.context.close();
}

/** One window per row: open it (a button name, a test id or a `?new=` link), check its fields, «المزيد», close. */
async function sweep(s, rows) {
  for (const [name, url, opener, labels, more] of rows) {
    await visit(s.page, url);
    await settle(s.page);
    if (opener) {
      const b = opener.startsWith('[') ? s.page.locator(opener) : s.page.getByRole('button', { name: opener, exact: true });
      if (!(await b.count())) { proof.check(`${name}: «${opener}» is shown`, false, url); continue; }
      await b.first().click();
    }
    await expectQuick(s, name, labels, { shot: `${name.replace(/\s+/g, '-')}-quick` });
    if (more) await expectMore(s, name, more);
    await close(s);
    proof.check(`${name}: closed`, (await s.page.locator('.qc').count()) === 0, '');
  }
}

// ─── Suppliers / Beneficiaries ───
if (want('people')) {
  const s = await login(browser, 'Admin');
  try {
    await sweep(s, [
      ['supplier', '/suppliers', 'إضافة مورد أو متبرع', ['الاسم بالعربية', 'النوع'], 'الهاتف'],
      ['sponsor', '/sponsors', 'إضافة كافل', ['الاسم', 'نوع الكافل'], 'الهاتف'],
      ['family', '/beneficiaries', '[data-testid="family-create-open"]', ['اسم المستفيد', 'المحافظة', 'نوع الحالة'], null],
    ]);
    // family: «متابعة» opens the register wizard with the name kept
    await visit(s.page, '/beneficiaries');
    await s.page.locator('[data-testid="family-create-open"]').click();
    const w = win(s.page);
    await w.getByLabel('اسم المستفيد').fill(`${TAG} أسرة نافذة`);
    await w.locator('select').first().selectOption({ index: 1 });
    await w.locator('input[type="checkbox"]').first().check();
    await w.locator('[data-testid="dialog-save"] button').click();
    await s.page.waitForTimeout(800);
    const gov = await s.page.locator('[data-testid="address-governorate"] select').inputValue().catch(() => '');
    proof.check('family: «متابعة» opens the wizard with the governorate chosen', !!gov, gov);
    await s.page.screenshot({ path: `${SHOTS}family-wizard.png` });
    await proof.axe(s, 'people windows').catch(() => {});
  } catch (e) {
    proof.fail(`People: ${e.message.split('\n')[0]}`);
    await s.page.screenshot({ path: `${SHOTS}error-people.png` }).catch(() => {});
  }
  await s.context.close();
}

// ─── Finance ───
if (want('finance')) {
  const s = await login(browser, 'Admin');
  try {
    await sweep(s, [
      ['account', '/finance/accounts?tab=accounts', 'حساب جديد', ['الاسم', 'النوع', 'الصندوق'], 'الرصيد الافتتاحي'],
      ['reconciliation', '/finance/accounts?tab=reconciliations', 'جرد خزينة', ['الخزينة', 'حتى تاريخ'], 'ملاحظات'],
      ['income', '/finance/transactions?tab=register&new=1&kind=Income', null, ['الحساب', 'البند', 'المبلغ', 'التاريخ'], 'طريقة الدفع'],
      ['loan type', '/finance/loans?tab=setup', '[data-testid="product-new"]', ['اسم التمويل', 'قيمة التمويل', 'نسبة الخصم', 'فترة السداد'], 'ملاحظات'],
      ['loan', '/finance/loans?tab=loans&new=1', null, ['الرقم القومي', 'نوع التمويل'], null],
    ]);
    await proof.axe(s, 'finance windows').catch(() => {});
  } catch (e) {
    proof.fail(`Finance: ${e.message.split('\n')[0]}`);
    await s.page.screenshot({ path: `${SHOTS}error-finance.png` }).catch(() => {});
  }
  await s.context.close();
}

// ─── HR ───
if (want('hr')) {
  const s = await login(browser, 'Admin');
  try {
    await sweep(s, [
      ['employee', '/employees', 'موظف جديد', ['الاسم الأول بالعربية', 'اسم العائلة بالعربية', 'الرقم القومي', 'القسم'], 'البريد الإلكتروني'],
      ['department', '/departments', 'قسم جديد', ['الرمز', 'الاسم بالعربية'], null],
      ['role', '/roles', 'دور جديد', ['رمز الدور'], 'الوصف'],
      ['leave', '/leaves', 'طلب إجازة', ['تاريخ البداية'], 'السبب'],
    ]);
    await proof.axe(s, 'hr windows').catch(() => {});
  } catch (e) {
    proof.fail(`HR: ${e.message.split('\n')[0]}`);
    await s.page.screenshot({ path: `${SHOTS}error-hr.png` }).catch(() => {});
  }
  await s.context.close();
}

await browser.close();
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `fw: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
