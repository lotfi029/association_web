// W4 live proof (docs/WEB-CHAIN-PLAN.md W4 = docs/KITCHEN-SEPARATION-PLAN.md §3.1 KS-W1 W1–W5, with the FIX-1 A6 /
// FIX-3 C3 delta), as Admin, KitchenManager, Storekeeper and HR. Chain data is built fresh through the API (the API's
// own KPROOF fixture: a kitchen with its own store kept by the Storekeeper). Every UI step records role, action, URL,
// /api/ statuses (no 403, no 5xx) and the visible-GUID check; touched pages also get the Latin-word check.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w4');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
const MODE_KEY = 'Inventory.KitchenStoreManagedFrom';
const pickKitchen = async (page, kitchenId) => {
  await page.locator('#app-shell-kitchen-scope').selectOption(kitchenId);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
};
const latin = async (session, label, allow = []) => {
  const words = await latinWords(session.page, 'body', { allow });
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const pick = async (page, scope, text) => {
  const input = scope.locator('.ams-entity-picker__input').first();
  await input.fill(text);
  const option = scope.locator('[role="option"]', { hasText: text }).first();
  await option.waitFor({ timeout: 8000 });
  await option.click();
};
const stockOf = async (token, warehouseId, productId) =>
  ((await lib.api('GET', `/api/inventory/stock?warehouseId=${warehouseId}&page=0&pageSize=200`, token)).items ?? [])
    .filter((r) => r.productId === productId)
    .reduce((a, r) => a + r.quantity, 0);
// INV2-S8: the store's write actions are links now (receive / count → the stock entry form / count page; «صرف من
// المخزن» per open request), no longer drawer buttons.
const ACTIONS = /^\s*(استلام في المخزن|جرد|صرف من المخزن)\s*$/;
const actionCount = (section) => section.locator('a.actlink').filter({ hasText: ACTIONS }).count();
const metricsText = async (section) => (await section.locator('.metrics').innerText()).replace(/\s+/g, ' ').trim();

let adminToken;
/** UOM: a line whose product has no default unit asks for one - take the first unit offered. */
async function pickLineUnit(page) {
  const unit = page.locator('main [data-testid="se-line-unit"] select').first();
  await unit.waitFor({ timeout: 5000 }).catch(() => {}); // the select appears once the product is chosen
  if ((await unit.count()) && !(await unit.inputValue())) await unit.selectOption({ index: 1 });
}

try {
  // ─── data (API, KPROOF) ────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const { admin, km } = f.tokens;
  adminToken = admin;
  await lib.api('PUT', `/api/inventory/settings/${MODE_KEY}`, admin, { value: 'Kitchen' }, [204]);
  const rice = await f.product('أرز');
  await f.storeReceipt([[rice, 20, 5]]);
  const request = await f.manualRequest([[rice, 3]]);
  numbers.request = (await lib.api('GET', `/api/material-requests/${request}`, km)).number;
  const kitchenName = `KPROOF-مطبخ ${f.tag}`;
  const storeName = `KPROOF-مخزن المطبخ ${f.tag}`;
  const storeCode = `KPR-S-${f.tag}`;
  const vendorName = `KPROOF-مورد ${f.tag}`;
  const riceName = `KPROOF-مكوّن أرز ${f.tag}`;
  log(`data ${f.tag}: store ${storeCode} (20 rice), request ${numbers.request}`);

  // ─── Admin: settings (W4) + warehouses (W2) + roles (W1) ────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  await visit(adm.page, '/inventory/settings');
  const modeRow = adm.page.locator('[data-setting="Inventory.KitchenStoreManagedFrom"]');
  const radios = (await modeRow.locator('.radio-row').allInnerTexts()).map((t) => t.trim());
  const checked = await modeRow.locator('input[type="radio"]:checked').getAttribute('value');
  proof.check('W4 Admin: «مكان إدارة مخزن المطبخ» is a radio group المطبخ / المخازن / كلاهما (Kitchen selected)',
    radios.join('|') === 'المطبخ|المخازن|كلاهما' && checked === 'Kitchen' && (await modeRow.innerText()).includes('مكان إدارة مخزن المطبخ'), `${radios.join(' / ')}; checked ${checked}`);
  await proof.step(adm, 'W4 settings');
  await latin(adm, '/inventory/settings');
  await proof.sweep(adm, 'w4-admin-settings');

  await visit(adm.page, '/inventory/warehouses');
  const mainText = await adm.page.locator('ams-card').last().innerText();
  await adm.page.locator('.toolbar select').first().selectOption('Kitchen');
  await adm.page.waitForLoadState('networkidle');
  const storeRow = (await adm.page.locator('tr, .ams-table-card', { hasText: storeCode }).first().innerText()).replace(/\s+/g, ' ');
  proof.check('W2 Admin: the main list hides the kitchen store; «مخازن المطابخ» lists it with «المطبخ المرتبط»',
    !mainText.includes(storeCode) && storeRow.includes(kitchenName), storeRow);
  await proof.step(adm, 'W2 warehouses kind=Kitchen');
  await latin(adm, '/inventory/warehouses');
  await proof.sweep(adm, 'w4-admin-warehouses', { table: true });
  // FIX-3: unlinking a store that holds stock → 409 Warehouse.KitchenLinkLocked, shown inline
  await visit(adm.page, `/inventory/warehouses?open=${f.ids.store}`);
  await drawer(adm.page).getByRole('button', { name: 'تعديل' }).click();
  await drawer(adm.page).locator('ams-field', { hasText: 'المطبخ المرتبط' }).locator('select').selectOption('');
  const [unlink] = await Promise.all([
    adm.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/inventory/warehouses/${f.ids.store}`)),
    drawer(adm.page).getByRole('button', { name: 'حفظ' }).click(),
  ]);
  const unlinkBody = await unlink.json().catch(() => ({}));
  await adm.page.waitForTimeout(300);
  const unlinkMsg = (await drawer(adm.page).locator('.inline-error').innerText().catch(() => '')).trim();
  proof.check('FIX-3 Admin: unlinking a store with stock → 409 Warehouse.KitchenLinkLocked, the Arabic message inline',
    unlink.status() === 409 && unlinkBody.title === 'Warehouse.KitchenLinkLocked' && unlinkMsg.length > 0, `${unlink.status()} ${unlinkBody.title}: «${unlinkMsg}»`);
  await proof.step(adm, 'FIX-3 kitchen link locked');
  await proof.sweep(adm, 'w4-admin-warehouse-drawer', { drawer: '.ams-drawer' });

  await visit(adm.page, '/roles');
  const rolesText = await adm.page.locator('main').innerText();
  proof.check('W1 Admin: roles show Arabic names (مدير المطبخ, أمين المخزن), no Latin role names',
    rolesText.includes('مدير المطبخ') && rolesText.includes('أمين المخزن') && !/KitchenManager|Storekeeper/.test(rolesText), 'roles list');
  await proof.step(adm, 'W1 roles');
  await latin(adm, '/roles');
  for (const path of ['/inventory/products', '/suppliers', '/departments', '/beneficiaries', '/kitchen/meals', '/kitchen/kitchens', '/inventory/categories-units']) {
    await visit(adm.page, path);
    await proof.step(adm, `W1 ${path}`);
    await latin(adm, path);
  }

  // ─── mode Kitchen: the store in both modules, same numbers; buttons only on the kitchen side ──────────
  const kms = await login(browser, 'KitchenManager');
  await visit(kms.page, '/kitchen/store');
  await pickKitchen(kms.page, f.ids.kitchen);
  const kSection = kms.page.locator('section.store', { hasText: storeName });
  await kSection.waitFor();
  await kms.page.waitForLoadState('networkidle');
  const kMetrics = await metricsText(kSection);
  const skp = await login(browser, 'Storekeeper');
  await visit(skp.page, '/inventory/kitchen-stores');
  await skp.page.locator('.filters select').first().selectOption(f.ids.kitchen);
  await skp.page.waitForLoadState('networkidle');
  const sSection = skp.page.locator('section.store', { hasText: storeName });
  await sSection.waitFor();
  const sMetrics = await metricsText(sSection);
  proof.check('W2/W3: the kitchen store shows the same six numbers in Kitchen «مخزن المطبخ» and Inventory «مخازن المطابخ»', kMetrics === sMetrics, kMetrics);
  const kButtons = await actionCount(kSection); // INV2-S8
  const sButtons = await actionCount(sSection);
  const sBanner = (await sSection.locator('[data-testid="store-readonly"]').innerText().catch(() => '')).trim();
  proof.check('Mode Kitchen: KitchenManager has the write buttons; the Storekeeper sees «يُدار … من وحدة المطبخ» and none',
    kButtons === 3 && sButtons === 0 && sBanner.includes('من وحدة المطبخ'), `KM ${kButtons}, Storekeeper ${sButtons}, banner «${sBanner}»`);
  await proof.step(kms, 'W3 /kitchen/store (mode Kitchen)');
  await proof.step(skp, 'W2 /inventory/kitchen-stores (mode Kitchen)');
  await latin(kms, '/kitchen/store');
  await latin(skp, '/inventory/kitchen-stores');
  await proof.sweep(kms, 'w4-km-kitchen-store', { table: 'table' });
  await proof.sweep(skp, 'w4-sk-kitchen-stores', { table: 'table' });

  // ─── KitchenManager: receipt into the store, in the UI (INV2-S8: the stock entry form, Receipt / Purchase) ─────
  const before = await stockOf(km, f.ids.store, rice);
  await kSection.locator('[data-testid="store-receive"]').click();
  await kms.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('warehouseId') === f.ids.store, { timeout: 15000 });
  const form = kms.page.locator('main');
  await kms.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
  await form.locator('[data-purpose="Purchase"]').click();
  await form.locator('[data-purpose="Purchase"][aria-checked="true"]').waitFor({ timeout: 10000 });
  await kms.page.waitForTimeout(500);
  await pick(kms.page, form.locator('ams-supplier-lookup-picker'), vendorName);
  await kms.page.getByLabel('إلى مخزن').selectOption(f.ids.store).catch(() => {});
  await form.getByPlaceholder('ابحث عن صنف…').first().fill(riceName);
  await kms.page.getByRole('option', { name: riceName }).first().click();
  await pickLineUnit(kms.page);
  await form.locator('input[aria-label="الكمية"]').first().fill('5');
  const [created] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries'),
    kms.page.locator('[data-testid="se-save-submit"]').click(),
  ]);
  const receiptId = (await created.json()).id;
  await kms.page.waitForURL(new RegExp(`/inventory/stock-entries/${receiptId}$`), { timeout: 15000 });
  const rcv = await lib.api('GET', `/api/inventory/stock-entries/${receiptId}`, km);
  numbers.receipt = rcv.number;
  const afterReceipt = await stockOf(km, f.ids.store, rice);
  proof.check('W3 KitchenManager: «استلام في المخزن» → the form, «حفظ وترحيل» 201 → Submitted, the store balance +5',
    created.status() === 201 && rcv.status === 'Submitted' && afterReceipt === before + 5, `${numbers.receipt}: ${before} → ${afterReceipt}`);
  await proof.step(kms, `W3 receipt ${numbers.receipt}`);
  await proof.sweep(kms, 'w4-km-receipt-drawer');
  await latin(kms, 'the store receipt page');

  // ─── KitchenManager: issue the request from the store (INV2-S8: the form, Issue / Kitchen, preset) ──────────────
  await visit(kms.page, '/kitchen/store');
  await pickKitchen(kms.page, f.ids.kitchen);
  await kSection.waitFor();
  const reqRow = kSection.locator('tr', { hasText: numbers.request });
  await reqRow.locator('a.actlink', { hasText: 'صرف من المخزن' }).click();
  await kms.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('requestId') === request, { timeout: 15000 });
  await kms.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
  await kms.page.waitForTimeout(1500);
  const [issueCreated] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries'),
    kms.page.locator('[data-testid="se-save-submit"]').click(),
  ]);
  const issueId = (await issueCreated.json()).id;
  const issue = await lib.api('GET', `/api/inventory/stock-entries/${issueId}`, km);
  numbers.issue = issue.number;
  // the request's issued quantities follow the issue through an integration event
  let reqAfter = await lib.api('GET', `/api/material-requests/${request}`, km);
  for (let i = 0; i < 20 && reqAfter.status !== 'Issued'; i++) {
    await new Promise((r) => setTimeout(r, 500));
    reqAfter = await lib.api('GET', `/api/material-requests/${request}`, km);
  }
  const afterIssue = await stockOf(km, f.ids.store, rice);
  proof.check('W3 KitchenManager: «صرف من المخزن» → issue from the store, submitted → request Issued, the store balance −3',
    issueCreated.status() === 201 && issue.status === 'Submitted' && reqAfter.status === 'Issued' && afterIssue === afterReceipt - 3, `${numbers.issue} for ${numbers.request} (${reqAfter.status}); ${afterReceipt} → ${afterIssue}`);
  await proof.step(kms, `W3 issue ${numbers.issue}`);
  await proof.sweep(kms, 'w4-km-issue-drawer');

  // ─── KitchenManager: count (INV2-S8: «جرد» → a stock count of the store, one row counted −1, submitted) ──────────
  await visit(kms.page, '/kitchen/store');
  await pickKitchen(kms.page, f.ids.kitchen);
  await kSection.locator('[data-testid="store-count"]').click();
  await kms.page.locator('[data-testid="stock-count-new-form"] [data-testid="dialog-save"] button').click();
  await kms.page.waitForURL(/\/inventory\/stock-counts\/[0-9a-f-]{36}$/, { timeout: 20000 });
  const grid = kms.page.locator('[data-testid="stock-count-grid"]');
  await grid.waitFor({ timeout: 15000 });
  const countRow = grid.locator('tbody tr', { hasText: riceName }).first();
  await countRow.waitFor();
  const system = Number((await countRow.locator('td.n.num').first().innerText()).replace(/[^\d.]/g, ''));
  await countRow.locator('input').fill(String(system - 1));
  const countId = new URL(kms.page.url()).pathname.split('/').at(-1);
  const [cntSubmit] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/stock-counts/${countId}/submit`), { timeout: 20000 }),
    kms.page.locator('[data-testid="sc-submit"]').click(),
  ]);
  numbers.adjustment = (await lib.api('GET', `/api/inventory/stock-counts/${countId}`, km)).number;
  const afterCount = await stockOf(km, f.ids.store, rice);
  proof.check('W3 KitchenManager: «جرد» → one counted row, submitted → the store balance −1',
    cntSubmit.status() === 200 && afterCount === afterIssue - 1, `${numbers.adjustment}: ${afterIssue} → ${afterCount}`);
  await proof.step(kms, `W3 count ${numbers.adjustment}`);
  await visit(kms.page, '/kitchen/store');
  await pickKitchen(kms.page, f.ids.kitchen);

  // ─── Admin switches the mode three times on the dashboard; the buttons follow ───────────────────────
  await visit(adm.page, '/inventory/kitchen-stores');
  const modeFlow = [];
  for (const [label, mode, kmExpect, skExpect] of [
    ['وحدة المخازن', 'Inventory', false, true],
    ['الوحدتين معًا', 'Both', true, true],
    ['وحدة المطبخ', 'Kitchen', true, false],
  ]) {
    const [put] = await Promise.all([
      adm.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/api/inventory/settings/${MODE_KEY}`)),
      adm.page.locator('.mode__buttons').getByRole('button', { name: label }).click(),
    ]);
    await adm.page.waitForLoadState('networkidle');
    for (const s of [kms, skp]) {
      await s.page.reload();
      await s.page.waitForLoadState('networkidle');
      if (s === skp) {
        await skp.page.locator('.filters select').first().selectOption(f.ids.kitchen);
        await skp.page.waitForLoadState('networkidle');
      }
      await s.page.locator('section.store', { hasText: storeName }).waitFor();
    }
    const kCount = await actionCount(kms.page.locator('section.store', { hasText: storeName })); // INV2-S8
    const sCount = await actionCount(skp.page.locator('section.store', { hasText: storeName }));
    const kBanner = (await kms.page.locator('section.store', { hasText: storeName }).locator('[data-testid="store-readonly"]').innerText().catch(() => '')).trim();
    modeFlow.push(`${mode}: PUT ${put.status()}, KM ${kCount}, SK ${sCount}${kBanner ? `, KM banner «${kBanner}»` : ''}`);
    proof.check(`Mode ${mode} (Admin, dashboard): KitchenManager ${kmExpect ? 'operates' : 'reads only'}, Storekeeper ${skExpect ? 'operates' : 'reads only'}`,
      put.status() === 204 && kCount > 0 === kmExpect && sCount > 0 === skExpect && (kmExpect || kBanner.includes('من وحدة المخازن')), modeFlow.at(-1));
  }
  // (the counts differ by role: the Storekeeper's StockEntries / StockCounts permissions, and the request is issued)
  await proof.step(adm, 'mode Inventory → Both → Kitchen');
  await proof.step(kms, 'mode switches (KitchenManager view)');
  await proof.step(skp, 'mode switches (Storekeeper view)');
  await skp.context.close();

  // ─── staff dashboard (W5): HR and Kitchen, the employee drawer «المطابخ» ─────────────────────────────
  const hr = await login(browser, 'HR');
  await visit(hr.page, '/kitchen-staff');
  const hrRows = await hr.page.locator('tr, .ams-table-card', { hasText: kitchenName }).allInnerTexts();
  proof.check('W5 HR «موظفو المطبخ»: the fixture kitchen shows its KitchenManager and Cook', hrRows.length >= 2 && hrRows.some((r) => r.includes('حاضر')),
    `${hrRows.length} rows for ${kitchenName}`);
  await proof.step(hr, 'W5 HR /kitchen-staff');
  await latin(hr, '/kitchen-staff');
  await proof.sweep(hr, 'w4-hr-kitchen-staff', { table: true });
  await visit(hr.page, `/employees?open=${f.users.km.id}`);
  await drawer(hr.page).getByRole('tab', { name: 'المطابخ' }).click();
  await drawer(hr.page).locator('tr', { hasText: kitchenName }).waitFor({ timeout: 10000 }).catch(() => {});
  const kitchensTab = await drawer(hr.page).innerText();
  proof.check('W5 HR: the employee drawer «المطابخ» lists the KitchenManager\'s kitchen', kitchensTab.includes(kitchenName), 'staff/by-employee');
  await proof.step(hr, 'W5 employee drawer «المطابخ»');
  // the seeded KitchenManager's own `notes` is the English «CLOUD-0A test login» (API scripts/cloud-seed-users.sh) — data, not UI
  await latin(hr, 'the employee drawer', ['test', 'login']);
  await proof.sweep(hr, 'w4-hr-employee-kitchens', { drawer: '.ams-drawer' });
  await visit(kms.page, '/kitchen/staff');
  const kmScope = new Set(((await lib.api('GET', '/api/kitchens/mine', km)).kitchens ?? []).map((k) => k.nameAr));
  const kmDash = await lib.api('GET', '/api/kitchen/staff-dashboard', km);
  const outside = kmDash.rows.filter((r) => !kmScope.has(r.kitchenNameAr));
  const kmTable = await kms.page.locator('tr, .ams-table-card', { hasText: kitchenName }).count();
  proof.check('W5 KitchenManager «لوحة طاقم المطبخ»: the same dashboard, only the manager\'s own kitchens', outside.length === 0 && kmTable >= 2,
    `${kmDash.rows.length} rows, ${outside.length} outside the manager's ${kmScope.size} kitchens`);
  await proof.step(kms, 'W5 /kitchen/staff');
  await latin(kms, '/kitchen/staff');
  await proof.sweep(kms, 'w4-km-kitchen-staff', { table: true });
  await kms.context.close();

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────
  for (const path of ['/employees', '/leaves', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
  }
  await adm.context.close();
  await hr.context.close();
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  // leave the shared setting at its default whatever happened above
  if (adminToken) await lib.api('PUT', `/api/inventory/settings/${MODE_KEY}`, adminToken, { value: 'Kitchen' }, [204]).catch(() => {});
  await browser.close();
  proof.finish();
}
