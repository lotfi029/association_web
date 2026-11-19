// W4 live proof (docs/WEB-CHAIN-PLAN.md W4 = docs/KITCHEN-SEPARATION-PLAN.md §3.1 KS-W1 W1–W5, with the FIX-1 A6 /
// FIX-3 C3 delta), as Admin, KitchenManager, Storekeeper and HR. Chain data is built fresh through the API (the API's
// own KPROOF fixture: a kitchen with its own store kept by the Storekeeper). Every UI step records role, action, URL,
// /api/ statuses (no 403, no 5xx) and the visible-GUID check; touched pages also get the Latin-word check.
// INV3-W: trimmed for Inventory V3 - the kitchen-store screens (W2/W3 store sections, the mode switches) and the store's
// receipt / issue / count are kitchen-deferred (WD3) and dropped; the settings radio (W4), the warehouses list's kitchen
// stores and the link lock (W2, FIX-3), the roles (W1) and the staff dashboard (W5) stay (HR-REDESIGN: HR's kitchen-staff tab and the employee drawer are gone;
// HR reads the profile's «المطابخ» card).
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w4');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
const MODE_KEY = 'Inventory.KitchenStoreManagedFrom';
const latin = async (session, label, allow = []) => {
  const words = await latinWords(session.page, 'body', { allow });
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};

let adminToken;
try {
  // ─── data (API, KPROOF) ────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const { admin, km } = f.tokens;
  adminToken = admin;
  await lib.api('PUT', `/api/inventory/settings/${MODE_KEY}`, admin, { value: 'Kitchen' }, [204]);
  const rice = await f.product('أرز');
  // INV3-W: the store's stock comes from an Admin purchase receipt into it (no V3 route takes a Kitchen.Store.* permission
  // in place of the inventory one, so the KitchenManager's own store receipt is gone with the kitchen-store screens, WD3).
  await f.receipt(f.ids.store, [[rice, 20, 5]], { token: admin });
  // INV3-W: the material request (issued from the store below) is dropped - an issue to a kitchen is kitchen-deferred (WD3).
  const kitchenName = `KPROOF-مطبخ ${f.tag}`;
  const storeCode = `KPR-S-${f.tag}`;
  log(`data ${f.tag}: store ${storeCode} (20 rice)`);
  void rice;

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
  // INV3-W: the V3 inventory masters pages (items, item groups) in place of the INV2 products / categories-units.
  for (const path of ['/inventory/items', '/suppliers', '/departments', '/beneficiaries', '/kitchen/meals', '/kitchen/kitchens', '/inventory/items?tab=groups']) {
    await visit(adm.page, path);
    await proof.step(adm, `W1 ${path}`);
    await latin(adm, path);
  }

  // INV3-W: the kitchen-store sections are dropped - «مخزن المطبخ» (Kitchen) and «مخازن المطابخ» (Inventory) show
  // «متاح بعد ربط المطبخ» until the kitchen plan (WD3): the six store metrics, the KitchenManager's receipt / issue /
  // count from the store, and the Admin's three mode switches with the buttons following them all went with them.
  const kms = await login(browser, 'KitchenManager');

  // ─── staff dashboard (W5): Kitchen; HR's kitchen-staff tab and the employee drawer went with HR-REDESIGN ──────
  // HR keeps the employee profile's «المطابخ» card; the old /kitchen-staff URL lands on the kitchen's own tab (or Home
  // for a role without kitchen access).
  const hr = await login(browser, 'HR');
  await visit(hr.page, '/kitchen-staff');
  const hrOld = new URL(hr.page.url());
  proof.check('W5 HR: the old /kitchen-staff URL lands on /kitchen?tab=staff or /home (HR-REDESIGN)',
    (hrOld.pathname === '/kitchen' && hrOld.searchParams.get('tab') === 'staff') || hrOld.pathname === '/home', hrOld.pathname + hrOld.search);
  await proof.step(hr, 'W5 HR old /kitchen-staff');
  await visit(hr.page, `/employees/${f.users.km.id}`);
  const kitchenItems = hr.page.locator('.pb-kitchens li', { hasText: kitchenName });
  await kitchenItems.first().waitFor({ timeout: 10000 }).catch(() => {});
  proof.check('W5 HR: the employee profile «المطابخ» lists the KitchenManager\'s kitchen', (await kitchenItems.count()) >= 1, 'staff/by-employee');
  await proof.step(hr, 'W5 employee profile «المطابخ»');
  // the seeded KitchenManager's own `notes` is the English «CLOUD-0A test login» (API scripts/cloud-seed-users.sh) — data, not UI
  await latin(hr, 'the employee profile', ['test', 'login']);
  await proof.sweep(hr, 'w4-hr-employee-kitchens', {});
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
  for (const path of ['/employees', '/departments', '/roles']) {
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
