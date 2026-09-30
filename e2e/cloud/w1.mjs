// W1 live proof (docs/WEB-CHAIN-PLAN.md W1 = docs/M9.5-PLAN.md §2 G1–G13), as the roles named there. Chain data is built
// fresh through the API (the API's own KPROOF fixture, e2e/cloud/chain.mjs); every UI step records role, action, URL,
// /api/ statuses (no 403, no 5xx) and the visible-GUID check. Document numbers are printed for PROGRESS.
import { chain, lib } from './chain.mjs';
import { navBadge, atLegacy, launch, log, login, Proof, signInOnPage, visit } from './login.mjs';

const proof = new Proof('w1');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
// D1 (design v2): an old nav item's badge, read from the bell (login.mjs `navBadge`).
const badge = (page, navId) => navBadge(page, navId);

try {
  // ─── data (API, KPROOF) ────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const { admin, km, sk } = f.tokens;
  const units = await lib.api('GET', '/api/inventory/units-of-measure?includeInactive=true', admin);
  const piece = units.find((u) => !u.allowsFractions && u.isActive);
  const wholeProduct = (await lib.api('POST', '/api/inventory/products', admin, {
    sku: null, nameAr: `KPROOF-صنف بالقطعة ${f.tag}`, nameEn: null, categoryId: f.ids.category, unitOfMeasureId: piece.id,
    isBatchTracked: false, shelfLifeDays: null, description: null,
  })).id;
  const rice = await f.product('أرز');
  await f.receipt(f.ids.main, [[rice, 50, 12.5]]);
  await f.storeReceipt([[rice, 40, 12.5]]);
  await f.toKitchen([[rice, 30]]);
  // G1: two batches of one meal, 7 then 10 servings (FEFO: the first expires first)
  const meal = await f.meal('كشري W1', [[rice, 0.2]], { yieldServings: 1 });
  const o1 = await f.manualOrder(meal, 7);
  await f.produce(o1);
  const o2 = await f.manualOrder(meal, 10);
  await f.produce(o2);
  numbers.orders = [await (async () => (await lib.api('GET', `/api/production-orders/${o1}`, km)).number)(), (await lib.api('GET', `/api/production-orders/${o2}`, km)).number];
  // 3 lines × 5 = 15: b1 (7) gives 5 + 2, b2 (10) gives 3 + 5 → 4 allocation rows
  const dist = (await lib.api('POST', '/api/meal-distributions', km, { kitchenId: f.ids.kitchen, date: lib.today(), mode: 'Bulk', recipientNote: `KPROOF W1 ${f.tag}` })).id;
  for (let i = 0; i < 3; i++) await lib.api('POST', `/api/meal-distributions/${dist}/lines`, km, { mealId: meal, qty: 5, beneficiaryId: null });
  numbers.distribution = (await lib.api('GET', `/api/meal-distributions/${dist}`, km)).number;
  // G2/G3/G5: a Draft receipt at the fixture's main warehouse, as the Storekeeper
  const draftReceipt = await f.receipt(f.ids.main, [[rice, 3, 12.5]], { token: sk, confirm: false });
  numbers.draftReceipt = (await lib.api('GET', `/api/inventory/receipts/${draftReceipt}`, sk)).receiptNumber;
  // G2: a Draft receipt the Storekeeper can't see (a warehouse it doesn't keep) — Admin's dRcv is then higher
  const otherWh = (await lib.api('POST', '/api/inventory/warehouses', admin, { code: `KPR-W1-${f.tag}`, nameAr: `KPROOF-مخزن W1 ${f.tag}`, nameEn: null, warehouseType: 'Main', address: null, notes: 'KPROOF W1' })).id;
  await f.receipt(otherWh, [[rice, 1, 12.5]], { confirm: false });
  // G4: a submitted material request from the kitchen
  const request = await f.manualRequest([[rice, 4]]);
  numbers.request = (await lib.api('GET', `/api/material-requests/${request}`, km)).number;
  // G9: a Draft plan with one line
  const plan = await f.plan([[meal, 12]]);
  numbers.plan = (await lib.api('GET', `/api/production-plans/${plan}`, km)).number;
  log(`data ${f.tag}: ${JSON.stringify(numbers)}`);

  // ─── G1: the Cook confirms the distribution in the UI → 4 allocation rows (batch dates, no ids) ─────
  const cook = await login(browser, 'Cook');
  await visit(cook.page, `/kitchen/distributions?open=${dist}`);
  await drawer(cook.page).getByRole('button', { name: 'تأكيد الصرف' }).click();
  await cook.page.waitForSelector('.ams-drawer table.allocations tbody tr td:not(.empty)');
  await cook.page.waitForLoadState('networkidle');
  const allocRows = await drawer(cook.page).locator('table.allocations tbody tr').allInnerTexts();
  proof.check('G1 Cook: confirmed distribution shows its FEFO allocation table (3 lines × 5 over batches of 7 and 10 → 4 rows)',
    allocRows.length === 4 && allocRows.every((r) => r.includes('صالحة حتى')), `${numbers.distribution}: ${allocRows.map((r) => r.replace(/\s+/g, ' ')).join(' | ')}`);
  await proof.step(cook, `G1 confirm ${numbers.distribution} + allocations`);
  await proof.sweep(cook, 'w1-cook-distribution-drawer', { drawer: '.ams-drawer' });
  // G13: expMeals = dashboard expiredMealsNotWrittenOff
  const dash = await lib.api('GET', '/api/kitchen-dashboard', f.tokens.cook);
  const kmb = await badge(cook.page, 'kmb');
  proof.check('G13 expMeals badge = dashboard.expiredMealsNotWrittenOff (not mealsExpiringSoon)', (kmb ?? 0) === dash.expiredMealsNotWrittenOff,
    `badge ${kmb ?? 'none'}, expiredMealsNotWrittenOff ${dash.expiredMealsNotWrittenOff}, mealsExpiringSoon ${dash.mealsExpiringSoon}`);
  await cook.context.close();

  // ─── G2: Admin's counts never show for the Storekeeper; a confirm drops dRcv at once ───────────────
  const adm = await login(browser, 'Admin');
  await visit(adm.page, '/inventory/receipts');
  const adminCounts = { dRcv: await badge(adm.page, 'rcv'), dAdj: await badge(adm.page, 'adjs') };
  await adm.page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await adm.page.waitForURL('**/login');
  // same browser context = same tab state; sign in as the Storekeeper and sample the badges at once and after settling
  await signInOnPage(adm.page, 'Storekeeper');
  const early = await adm.page.evaluate(() => ({
    rcv: document.querySelector('.hub [role="tab"][data-tab-id="receipts"] .ams-tabs__count')?.textContent?.trim() ?? null,
  }));
  await adm.page.waitForLoadState('networkidle');
  const skSession = { ...adm, role: 'Storekeeper' };
  await visit(adm.page, '/inventory/receipts');
  const skBefore = await badge(adm.page, 'rcv');
  const skDrafts = (await lib.api('GET', `/api/inventory/receipts?status=Draft`, sk)).length;
  proof.check('G2 after Admin → sign out → Storekeeper: dRcv is the Storekeeper\'s own count, never Admin\'s', skBefore === skDrafts && adminCounts.dRcv > skDrafts && early.rcv !== String(adminCounts.dRcv),
    `Admin dRcv ${adminCounts.dRcv}, Storekeeper dRcv ${skBefore} (its drafts ${skDrafts}); first-paint rcv badge ${early.rcv ?? 'none'}`);
  // G3: header edit offers only operable warehouses
  await visit(adm.page, `/inventory/receipts?open=${draftReceipt}`);
  await drawer(adm.page).getByRole('button', { name: 'تعديل البيانات' }).click();
  const whOptions = (await drawer(adm.page).getByLabel('المخزن').locator('option').allInnerTexts()).filter((o) => !o.startsWith('—'));
  const mine = await lib.api('GET', '/api/inventory/warehouses/mine', sk);
  const operable = mine.warehouses.filter((w) => w.isActive && w.canOperate).map((w) => w.nameAr);
  proof.check('G3 Storekeeper: receipt header edit offers only operable warehouses', whOptions.length > 0 && whOptions.every((o) => operable.includes(o)) && whOptions.length === operable.length,
    `options [${whOptions.join('، ')}] = operable [${operable.join('، ')}]`);
  await drawer(adm.page).getByRole('button', { name: 'إلغاء' }).first().click();
  // G5: a fraction on a whole unit is refused before any request
  await drawer(adm.page).getByRole('button', { name: '+ إضافة سطر' }).click();
  await drawer(adm.page).getByLabel('الصنف').selectOption({ label: `KPROOF-صنف بالقطعة ${f.tag}` });
  await drawer(adm.page).getByLabel('الكمية', { exact: true }).fill('2.5');
  const before = skSession.net.length;
  await drawer(adm.page).getByRole('button', { name: 'إضافة', exact: true }).click();
  await adm.page.waitForTimeout(400);
  const posted = skSession.net.slice(before).filter((c) => c.method === 'POST');
  const g5msg = await drawer(adm.page).locator('.inline-error').innerText().catch(() => '');
  const step = await drawer(adm.page).getByLabel('الكمية', { exact: true }).getAttribute('step');
  proof.check('G5 Storekeeper: 2.5 of a whole-unit product is refused client-side (step 1, no POST)', posted.length === 0 && g5msg.includes('لا تقبل الكسور') && step === '1',
    `step=${step}; «${g5msg}»; POSTs ${posted.length}`);
  await drawer(adm.page).getByLabel('الكمية', { exact: true }).fill('2');
  await drawer(adm.page).getByRole('button', { name: 'إضافة', exact: true }).click();
  await adm.page.waitForLoadState('networkidle');
  // G2: confirming the Draft receipt drops dRcv without a navigation
  await drawer(adm.page).getByRole('button', { name: 'تأكيد الاستلام' }).click();
  await adm.page.waitForLoadState('networkidle');
  await adm.page.waitForTimeout(600);
  const skAfter = await badge(adm.page, 'rcv');
  proof.check('G2 Storekeeper confirms a Draft receipt → dRcv drops at once', (skAfter ?? 0) === (skBefore ?? 0) - 1, `${numbers.draftReceipt}: dRcv ${skBefore} → ${skAfter ?? 0}`);
  await proof.step(skSession, `G2/G3/G5 receipt ${numbers.draftReceipt}`);
  // G7: stock page — every batch column resolves (no «—» for a real batch), rows keyed by warehouse
  await visit(adm.page, '/inventory/stock');
  await proof.step(skSession, 'G7 stock page');
  await proof.sweep(skSession, 'w1-sk-stock', { table: true });
  // G4: issue from the request — the kitchen is locked from the URL, no request-list fetch on the issue page
  await visit(adm.page, '/inventory/kitchen-requests');
  await proof.sweep(skSession, 'w1-sk-kitchen-requests');
  // the open queue can hold more than a page (50): filter to the fixture kitchen, as w3 does
  await Promise.all([
    adm.page.waitForResponse((r) => r.url().includes('/api/inventory/kitchen-requests?') && r.url().includes(`kitchenId=${f.ids.kitchen}`)),
    adm.page.locator('.filters select').first().selectOption(f.ids.kitchen),
  ]);
  const row = adm.page.locator('.row', { hasText: numbers.request });
  await row.waitFor({ timeout: 10000 });
  const mark = skSession.net.length;
  await row.getByRole('button', { name: 'صرف من هذا الطلب' }).click();
  await adm.page.waitForURL(atLegacy('/inventory/kitchen-issues')); // D1: → /inventory/kitchen-requests?tab=issues
  await adm.page.getByText(`مرتبط بالطلب`, { exact: false }).first().waitFor({ timeout: 5000 }).catch(() => undefined);
  const kitchenSelect = adm.page.locator('app-kitchen-issues-list-page, body').getByLabel('المطبخ').first();
  const locked = await kitchenSelect.isDisabled().catch(() => false);
  const reqFetches = skSession.net.slice(mark).filter((c) => c.path.startsWith('/api/inventory/kitchen-requests'));
  const pageText = await adm.page.locator('main').innerText();
  proof.check('G4 Storekeeper: issue form opens with the kitchen locked to the request, without fetching the request list',
    locked && reqFetches.length === 0 && pageText.includes(numbers.request), `kitchen disabled=${locked}, request-list fetches ${reqFetches.length} ${reqFetches.map((c) => c.path).join(" ")}, shows ${numbers.request}: ${pageText.includes(numbers.request)}`);
  await proof.step(skSession, `G4 issue from ${numbers.request}`);
  await adm.context.close();

  // ─── G8: the kitchen-issue override options (InventoryManager, main warehouse stock) ──────────────────
  const im = await login(browser, 'InventoryManager');
  // The fixture's kitchen has its own store (issued from there, and that store is managed from the Kitchen module here),
  // so the Inventory override is proved on the seeded KPROOF kitchen, which has none: KPROOF-MAIN → «KPROOF-مطبخ».
  const seededMain = (await lib.api('GET', '/api/inventory/warehouses?includeInactive=true', admin)).find((w) => w.code === 'KPROOF-MAIN');
  const seededKitchen = (await lib.api('GET', '/api/kitchens?includeInactive=true', admin)).find((k) => k.nameAr === 'KPROOF-مطبخ');
  await f.receipt(seededMain.id, [[rice, 6, 12.5, null, null]]);
  const issue = (await lib.api('POST', '/api/inventory/kitchen-issues', f.tokens.im, { warehouseId: seededMain.id, kitchenId: seededKitchen.id, requestId: null })).id;
  numbers.issue = (await lib.api('GET', `/api/inventory/kitchen-issues/${issue}`, f.tokens.im)).number;
  await visit(im.page, `/inventory/kitchen-issues?open=${issue}`);
  const canOverride = await drawer(im.page).getByRole('button', { name: '+ إضافة سطر' }).count();
  let overrideOptions = [];
  if (canOverride) {
    await drawer(im.page).getByRole('button', { name: '+ إضافة سطر' }).click();
    await drawer(im.page).getByLabel('الصنف').selectOption({ label: (await lib.api('GET', '/api/inventory/products?includeInactive=true', admin)).find((p) => p.id === rice).nameAr });
    const toggle = drawer(im.page).getByLabel(/تجاوز/);
    if (await toggle.count()) await toggle.first().check();
    await im.page.waitForTimeout(1500);
    const batchSelect = drawer(im.page).getByLabel('الدفعة');
    overrideOptions = (await batchSelect.count()) ? (await batchSelect.locator('option').allInnerTexts()).filter((o) => !o.startsWith('—')) : [];
  }
  proof.check('G8 InventoryManager: override batches = stock rows with qty > 0, labelled with number, quantity and expiry',
    overrideOptions.length > 0 && overrideOptions.every((o) => o.includes('متاح')), `${numbers.issue}: [${overrideOptions.join(' | ')}]`);
  await proof.step(im, `G8 issue ${numbers.issue} override options`);
  // G11: the supplier catalogue — pick a product, its suppliers list
  await visit(im.page, '/suppliers/catalogue');
  await proof.step(im, 'G11 catalogue overview');
  await proof.sweep(im, 'w1-im-catalogue');
  await im.context.close();

  // ─── G9/G10 as the KitchenManager ─────────────────────────────────────────────────────────────────────
  const kms = await login(browser, 'KitchenManager');
  await visit(kms.page, `/kitchen/plans?open=${plan}`);
  const m1 = kms.net.length;
  await kms.page.waitForTimeout(800);
  const eager = kms.net.slice(m1).filter((c) => /\/api\/(material-requests|production-orders)(\?|$)/.test(c.path));
  await Promise.all([
    kms.page.waitForResponse((r) => /\/api\/material-requests\?/.test(r.url())), // W3: orders now come from the plan lines
    drawer(kms.page).getByRole('tab', { name: 'المخرجات' }).click(),
  ]);
  await kms.page.waitForLoadState('networkidle');
  const lazy = kms.net.slice(m1).filter((c) => /\/api\/(material-requests|production-orders)(\?|$)/.test(c.path));
  proof.check('G9 KitchenManager: the plan outputs load only when «المخرجات» opens', eager.length === 0 && lazy.length > 0, `before the tab ${eager.length} calls, after ${lazy.length}`);
  await drawer(kms.page).getByRole('tab', { name: 'الخطة' }).click();
  await drawer(kms.page).getByRole('button', { name: 'تعديل' }).first().click();
  const newDate = lib.dayOffset(3);
  await drawer(kms.page).locator('input[type="date"]').fill(newDate);
  const m2 = kms.net.length;
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-plans/${plan}`)),
    drawer(kms.page).getByRole('button', { name: 'حفظ' }).click(),
  ]);
  await kms.page.waitForTimeout(300);
  const put = kms.net.slice(m2).find((c) => c.method === 'PUT' && c.path === `/api/production-plans/${plan}`);
  const saved = (await lib.api('GET', `/api/production-plans/${plan}`, km)).planDate;
  proof.check('G9 KitchenManager: a Draft plan date is edited in the drawer', put?.status === 204 && saved === newDate, `${numbers.plan}: PUT ${put?.status}, planDate ${saved}`);
  await proof.step(kms, `G9 plan ${numbers.plan}`);
  await proof.sweep(kms, 'w1-km-plan-drawer', { drawer: '.ams-drawer' });
  // G10: ingredient quantity edit
  await visit(kms.page, `/kitchen/meals?open=${meal}`);
  await drawer(kms.page).locator('tbody tr', { hasText: 'KPROOF-مكوّن أرز' }).getByRole('button', { name: 'تعديل' }).click();
  await drawer(kms.page).locator('tbody input[type="number"]').fill('0.25');
  const m3 = kms.net.length;
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/meals/ingredients/')),
    drawer(kms.page).getByRole('button', { name: 'حفظ' }).click(),
  ]);
  await kms.page.waitForTimeout(300);
  const ingPut = kms.net.slice(m3).find((c) => c.method === 'PUT' && c.path.startsWith('/api/meals/ingredients/'));
  const ing = (await lib.api('GET', `/api/meals/${meal}`, km)).ingredients[0];
  proof.check('G10 KitchenManager: an ingredient quantity is edited (PUT /api/meals/ingredients/{id})', ingPut?.status === 204 && ing.quantityPerYield === 0.25, `PUT ${ingPut?.status}, quantityPerYield ${ing.quantityPerYield}`);
  await proof.step(kms, 'G10 ingredient edit');
  // G10: a kitchen drawer opened with an unknown id says «غير موجود»
  await visit(kms.page, '/kitchen/kitchens?open=00000000-0000-4000-8000-000000000000');
  await kms.page.waitForTimeout(800);
  const missing = await drawer(kms.page).innerText().catch(() => '');
  proof.check('G10 KitchenManager: /kitchen/kitchens?open=<unknown id> shows «غير موجود»', missing.includes('غير موجود'), missing.replace(/\s+/g, ' ').slice(0, 80));
  // G10: waste form on a batch (the expired default is code-level: no batch expires during a run)
  await visit(kms.page, '/kitchen/meal-batches');
  await proof.step(kms, 'G10 meal batches');
  await kms.context.close();

  // ─── HR regression (Admin) ─────────────────────────────────────────────────────────────────────────
  const hr = await login(browser, 'Admin');
  for (const p of ['/employees', '/leaves', '/roles']) {
    await visit(hr.page, p);
    await proof.step(hr, `HR regression ${p}`, { expectUrl: p });
  }
  await hr.context.close();
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  console.log(JSON.stringify(numbers));
  proof.finish();
}
