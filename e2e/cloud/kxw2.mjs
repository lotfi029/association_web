// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('kxw2.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// KXW-2 live proof (docs/KITCHEN-EXTRAS-WEB-PLAN.md KXW-2 + review K1/K3/K4/K10): where extras appear, scenario H step by
// step on a fresh KPROOF world, as the KitchenManager through the real /login (the FinanceManager approves by API, as in
// KXW-3 it will from Home). After each step the order drawer's «مواد إضافية» rows and lines equal the API JSON; every
// step records the /api/ statuses (no 403, no 5xx) and the visible-GUID check.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('kxw2');
const browser = await launch();
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const form = (page) => page.locator('.ams-drawer', { hasText: 'طلب مادة إضافية' }).last();
const STATUS = { Approved: 'معتمدة', PendingApproval: 'بانتظار الاعتماد', Rejected: 'مرفوض', Cancelled: 'ملغي' };
const body = (orderId, productId, quantity, planId, reasonCategory = 'SponsorTaste') => ({
  productionOrderId: orderId, productId, quantity, reasonCategory, reasonText: 'طلب تجريبي KPROOF', charge: 'Production', planId,
});

try {
  const f = await chain();
  const km = f.tokens.km;
  const fm = await lib.userToken(f.tokens.admin, lib.roleUser('FinanceManager'));
  // Recipe: rice 10 per 10 servings at 100 (planned material 1000 → limit 300 / 10% = 100); salad 5 per 10.
  const rice = await f.product('أرز KXW2');
  const salad = await f.product('خضار KXW2');
  const spice = await f.product('بهارات KXW2');
  const ghee = await f.product('سمن KXW2');
  await f.storeReceipt([[rice, 20, 100], [salad, 20, 20], [spice, 20, 40]]);
  await f.toKitchen([[rice, 10], [salad, 5]]);
  await f.receipt(f.ids.main, [[ghee, 1, 260]]); // a price for the ghee, none in the kitchen's store
  const meal1 = await f.meal('أرز بالدجاج KXW2', [[rice, 10]]);
  const meal2 = await f.meal('سلطة خضراء KXW2', [[salad, 5]]);
  const plan = await f.plan([[meal1, 10], [meal2, 10]]);
  await f.release(plan);
  const orders = lib.sql(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" l on l."Id"=o."PlanLineId" where l."PlanId"='${plan}' order by l."MealId"='${meal1}' desc`).split('\n');
  const [order1, order2] = orders;
  for (const o of orders) await f.waitStatus(o, lib.ORDER.Ready, 'KXW2 order Ready');
  // a second kitchen the KitchenManager staffs, with NO season (K1: the header on it must not hide the order's button)
  const kitchen2 = (await lib.api('POST', '/api/kitchens', f.tokens.admin, { nameAr: `KPROOF-مطبخ بلا موسم ${f.tag}`, location: null })).id;
  await lib.api('POST', `/api/kitchens/${kitchen2}/staff`, f.tokens.admin, { employeeId: f.users.km.id });
  const name = (id) => lib.sql1(`select "NameAr" from inv."Products" where "Id"='${id}'`);
  const extrasOf = (filter) => lib.api('GET', `/api/kitchen/extras?status=all&${filter}`, km);
  log(`fixture ${f.tag}: plan ${plan}, orders ${order1} / ${order2}, kitchen2 ${kitchen2}`);

  const s = await login(browser, 'KitchenManager');
  const { page } = s;
  const since = () => s.net.length;
  const calls = (from, re) => s.net.slice(from).filter((c) => re.test(c.path));

  /** The order drawer's extras rows vs the API list: numbers, status labels and quantities. */
  const compareSection = async (label, orderId) => {
    await page.locator('[data-testid="extras-section"]').waitFor();
    await page.waitForFunction(() => !document.querySelector('[data-testid="extras-section"]')?.textContent?.includes('جارٍ التحميل'));
    const api = await extrasOf(`productionOrderId=${orderId}`);
    const ui = await page.$$eval('[data-testid="extra-row"]', (rows) => rows.map((r) => ({ number: r.dataset.number, text: r.textContent.replace(/\s+/g, ' ').trim() })));
    const mismatch = api.filter((x) => {
      const row = ui.find((u) => u.number === x.number);
      return !row || !row.text.includes(STATUS[x.status]) || !row.text.includes(x.productNameAr) || !row.text.includes(String(Number(x.quantity)));
    });
    proof.check(`${label}: «مواد إضافية» = API (${api.length} rows)`, mismatch.length === 0 && ui.length === api.length,
      `API ${api.map((x) => `${x.number} ${x.status} ${x.quantity}`).join(', ') || 'none'}; UI ${ui.map((u) => u.text).join(' / ') || 'none'}`);
    return api;
  };
  /** The order lines vs the order JSON: «إضافي» on IsExtra lines, the quantities. */
  const compareLines = async (label, orderId) => {
    const detail = await lib.api('GET', `/api/production-orders/${orderId}`, km);
    const rows = await page.locator('[data-testid="order-lines"] tbody tr').allTextContents();
    const extraRows = rows.filter((r) => r.includes('إضافي')).length;
    const expected = detail.lines.filter((l) => l.isExtra).length;
    proof.check(`${label}: order lines = API (${detail.lines.length} lines, ${expected} «إضافي»), status ${detail.status}`,
      rows.length === detail.lines.length && extraRows === expected, rows.map((r) => r.replace(/\s+/g, ' ').trim()).join(' / '));
  };
  const openOrder = async (orderId) => {
    await visit(page, `/kitchen/production?tab=orders&open=${orderId}`);
    await page.locator('.ams-drawer').first().waitFor();
  };

  // ── K1: the header on a second, season-less kitchen; the button follows the ORDER's kitchen ──────────────────────
  await visit(page, '/kitchen/production?tab=orders');
  await page.locator('#app-shell-kitchen-scope').selectOption(kitchen2);
  await page.locator('[data-testid="active-season"]', { hasText: 'لا يوجد موسم نشط' }).waitFor();
  await openOrder(order1);
  const btn = page.locator('[data-testid="order-request-extra"]');
  await btn.waitFor({ timeout: 10000 }).catch(() => {});
  proof.check('K1 header on «KPROOF-مطبخ بلا موسم» (no season): the button follows the order\'s kitchen (active season) → shown', await btn.isVisible(), `visible ${await btn.isVisible()}`);
  await proof.step(s, 'K1: order drawer with the header on another kitchen');

  // K1 negative: the active-season read without the order's kitchen → the button hides even though the header kitchen
  // (here made to look active) has a season. A crafted response — no season can be closed while its orders are open.
  await page.route('**/api/kitchen/seasons?status=Active', async (route) => {
    const res = await route.fetch();
    const rows = (await res.json()).filter((r) => r.kitchenId !== f.ids.kitchen);
    rows.push({ id: '00000000-0000-0000-0000-000000000001', nameAr: 'KPROOF-موسم مصطنع', kitchenId: kitchen2, endDate: '2099-01-01' });
    await route.fulfill({ response: res, json: rows });
  });
  await page.reload();
  await page.locator('[data-testid="active-season"]').waitFor();
  await page.locator('.ams-drawer').first().waitFor();
  await page.waitForTimeout(800);
  const hiddenWhenOrderKitchenHasNoSeason = !(await btn.isVisible());
  const headerText = (await page.locator('[data-testid="active-season"]').innerText()).trim();
  proof.check('K1 crafted: the order\'s kitchen has no Active season, the header kitchen does → the button is hidden', hiddenWhenOrderKitchenHasNoSeason, `header «${headerText}», button visible ${!hiddenWhenOrderKitchenHasNoSeason}`);
  await page.unroute('**/api/kitchen/seasons?status=Active');
  await page.locator('#app-shell-kitchen-scope').selectOption(f.ids.kitchen);
  await openOrder(order1);
  await btn.waitFor();

  // ── K10 + K3 Escape: the meal is fixed to the order; Escape closes the form only, focus back on the button ──────────
  let mark = since();
  await btn.click();
  const fm1 = form(page);
  await fm1.locator('[data-testid="extra-meal-fixed"]').waitFor();
  const mealCalls = calls(mark, /^\/api\/kitchen\/lookups\/production-meals/).map((c) => c.path);
  const fixedText = (await fm1.locator('[data-testid="extra-meal-fixed"]').innerText()).replace(/\s+/g, ' ').trim();
  proof.check('K10 opened from the order: the meal is fixed to it (production-meals?productionOrderId=, not the plan\'s two meals)',
    mealCalls.length === 1 && mealCalls[0].includes(`productionOrderId=${order1}`) && fixedText.includes('أرز بالدجاج KXW2'), `${mealCalls.join(', ')}; «${fixedText}»`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const drawersAfterEsc = await page.locator('.ams-drawer:visible').count();
  const focusTestId = await page.evaluate(() => document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid') ?? document.activeElement?.tagName);
  proof.check('K3 Escape closes the form only — the order drawer stays, focus returns to «+ طلب مادة إضافية»',
    drawersAfterEsc === 1 && (await page.locator('[data-testid="extra-submit"]:visible').count()) === 0 && focusTestId === 'order-request-extra',
    `${drawersAfterEsc} drawer(s) open, focus on ${focusTestId}`);
  await proof.step(s, 'K10/K3: form fixed meal, Escape');

  const fill = async (scope, productName, quantity, reason, text) => {
    await scope.locator('.ams-entity-picker__input').first().fill(productName);
    const option = scope.locator('[role="option"]', { hasText: productName }).first();
    await option.waitFor({ timeout: 8000 });
    await option.click();
    await field(scope, 'الكمية').locator('input').fill(String(quantity));
    await field(scope, 'السبب').locator('select').selectOption(reason);
    await field(scope, 'شرح السبب').locator('textarea').fill(text);
    await scope.locator('[data-testid="extra-approval"]').waitFor({ timeout: 8000 });
  };
  const submit = async (scope) => {
    const res = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/kitchen/extras');
    await scope.locator('[data-testid="extra-submit"] button').click();
    return (await res).json();
  };

  // ── Scenario H 1: spices 2 kg (80 EGP, within the limits) → Approved; drawer stays, lines + section refresh, one /badge ──
  await btn.click();
  await fm1.locator('[data-testid="extra-meal-fixed"]').waitFor();
  await fill(fm1, name(spice), 2, 'SponsorTaste', 'طلب الراعي طعمًا أقوى');
  mark = since();
  const spiceRes = await submit(fm1);
  await page.locator('[data-testid="extra-row"]', { hasText: spiceRes.number }).waitFor();
  await page.waitForTimeout(1500); // let the badge burst settle
  const badgeCalls = calls(mark, /^\/api\/kitchen\/extras\/badge/).length;
  const drawerTitle = (await page.locator('.ams-drawer').first().locator('h2, [id$="-title"]').first().innerText()).trim();
  proof.check('K3 after success: the order drawer stays open with the new row, exactly one /api/kitchen/extras/badge request', badgeCalls === 1 && (await page.locator('.ams-drawer:visible').count()) === 1,
    `${spiceRes.number} ${spiceRes.status}; drawer «${drawerTitle}»; badge calls ${badgeCalls}`);
  await compareSection('H1 spices → Approved', order1);
  await compareLines('H1 spices → Approved', order1);
  await proof.step(s, 'H1: spices 2 kg → Approved, in place');

  // the spices go to the kitchen through an Extra request from the store (issued + received by API) → Ready again
  const spiceRequest = await lib.waitFor(() => lib.sql1(`select "Id" from kit."MaterialRequests" where "SourceExtraId"='${spiceRes.id}' and "Status" in (2,3)`), 'spice extra request');
  await f.receive(await f.issue(spiceRequest));
  await f.waitStatus(order1, lib.ORDER.Ready, 'order1 Ready after the spices arrive');
  await openOrder(order1);
  const reqText = (await page.locator('.req', { hasText: lib.sql1(`select "Number" from kit."MaterialRequests" where "Id"='${spiceRequest}'`) }).innerText()).replace(/\s+/g, ' ');
  proof.check('Linked requests show the Extra purpose', reqText.includes('إضافي'), `«${reqText.trim()}»`);

  // ── Scenario H 2: ghee 2 kg (520 EGP, none in the store) → PendingApproval; produce → ExtrasPending with the KXR link ──
  await btn.click();
  await fm1.locator('[data-testid="extra-meal-fixed"]').waitFor();
  await fill(fm1, name(ghee), 2, 'RecipeShortfall', 'نقص في كمية السمن بالوصفة');
  const gheeRes = await submit(fm1);
  await page.locator('[data-testid="extra-row"]', { hasText: gheeRes.number }).waitFor();
  await compareSection('H2 ghee → PendingApproval', order1);
  await compareLines('H2 ghee → PendingApproval', order1);
  await page.locator('.ams-drawer').first().getByRole('button', { name: 'إنتاج', exact: true }).click();
  await page.locator('[data-testid="order-blocking-extras"]').waitFor();
  const produceErr = (await page.locator('[data-testid="order-action-error"]').innerText()).trim();
  const links = await page.locator('[data-testid="order-blocking-extras"] button').allInnerTexts();
  await page.locator('[data-testid="order-blocking-extras"] button', { hasText: gheeRes.number }).click();
  await page.waitForTimeout(600);
  const highlighted = await page.locator(`[data-testid="extra-row"][data-number="${gheeRes.number}"]`).evaluate((r) => r.classList.contains('hl'));
  proof.check('Produce with the ghee pending → Production.ExtrasPending, its KXR number a link to its row (highlighted)',
    produceErr.includes(gheeRes.number) && links.includes(gheeRes.number) && highlighted, `«${produceErr}»; links ${links.join(', ')}; row highlighted ${highlighted}`);
  await proof.step(s, 'H2: ghee 2 kg → Pending; produce blocked with the link');

  // ── Scenario H 3: the FinanceManager approves the ghee (API) → its PO; the order waits again ──────────────────────
  await lib.api('PUT', `/api/kitchen/extras/${gheeRes.id}/approve`, fm, { note: 'معتمد من المدير المالي' });
  await f.waitStatus(order1, lib.ORDER.AwaitingMaterials, 'order1 waits for the ghee');
  await openOrder(order1);
  const after = await compareSection('H3 ghee approved by the FinanceManager', order1);
  await compareLines('H3 ghee approved by the FinanceManager', order1);
  const gheeRow = after.find((x) => x.id === gheeRes.id);
  proof.check('H3 the ghee goes to purchase in full (2) — «من المخزن / للشراء» 0 / 2', gheeRow?.toPurchaseQty === 2 && gheeRow?.fromStoreQty === 0,
    `${gheeRow?.number} store ${gheeRow?.fromStoreQty} / purchase ${gheeRow?.toPurchaseQty}`);
  await proof.step(s, 'H3: ghee approved → to purchase');

  // ── meal-cost split (W-D5): recipe / charged extras / general extras = the meal-cost JSON ─────────────────────────
  await page.locator('.ams-drawer [role="tab"]', { hasText: 'تكلفة الوجبة' }).click();
  await page.locator('[data-testid="meal-cost-split"]').waitFor();
  const split = (await page.locator('[data-testid="meal-cost-split"]').innerText()).replace(/\s+/g, ' ').trim();
  const cost = await lib.api('GET', `/api/production-orders/${order1}/meal-cost`, km);
  const fmt = (v) => (v ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  proof.check('Meal-cost split = API (recipe / charged / overhead; a missing field is 0)',
    split.includes(fmt(cost.recipeMaterialsCost)) && split.includes(fmt(cost.extrasChargedCost)) && split.includes(fmt(cost.extrasOverheadCost)),
    `API recipe ${cost.recipeMaterialsCost} charged ${cost.extrasChargedCost} overhead ${cost.extrasOverheadCost ?? '(absent)'}; UI «${split}»`);
  await proof.step(s, 'meal-cost split');

  // ── K4 plan drawer: meal column + filter; the form's meal select lists the plan's open orders ─────────────────────
  await lib.api('POST', '/api/kitchen/extras', km, body(order2, spice, 1, plan), [201]);
  const pending2 = await lib.api('POST', '/api/kitchen/extras', km, body(order2, ghee, 2, plan, 'RecipeShortfall'), [201]);
  await visit(page, `/kitchen/production?tab=plans&open=${plan}`);
  const planDrawer = page.locator('.ams-drawer').first();
  await planDrawer.locator('[data-testid="extras-section"] [data-testid="extra-row"]').first().waitFor();
  const planApi = await extrasOf(`planId=${plan}`);
  const planRows = await planDrawer.locator('[data-testid="extra-row"]').count();
  await planDrawer.locator('[data-testid="extras-meal-filter"] select').selectOption(order2);
  const filtered = await planDrawer.locator('[data-testid="extra-row"]').allTextContents();
  proof.check('K4 plan drawer: «مواد إضافية» with the meal column = API; the meal filter narrows to «سلطة خضراء»',
    planRows === planApi.length && filtered.length === planApi.filter((x) => x.productionOrderId === order2).length && filtered.every((t) => t.includes('سلطة خضراء KXW2')),
    `${planRows} rows (API ${planApi.length}); filtered ${filtered.length}`);
  await planDrawer.locator('[data-testid="plan-request-extra"]').click();
  const fm2 = form(page);
  await fm2.locator('[data-testid="extra-meal"] select').waitFor();
  const mealOpts = (await fm2.locator('[data-testid="extra-meal"] select option').allInnerTexts()).filter((t) => !t.includes('اختر'));
  const openOrders = await lib.api('GET', `/api/kitchen/lookups/production-meals?planId=${plan}`, km);
  proof.check('K4 the form from the plan drawer: the meal select lists the plan\'s open orders', mealOpts.length === openOrders.length && openOrders.length === 2,
    `${mealOpts.join(' / ')} (API ${openOrders.length})`);
  const words = await latinWords(page, '.ams-drawer', { allow: [] });
  proof.check('Arabic-only: no Latin words in the plan drawer and the form', words.length === 0, words.join(', ') || 'none');
  await page.keyboard.press('Escape');
  await proof.step(s, 'K4: plan drawer section + form meal select');

  // K4 close with a pending extra. «إغلاق الخطة» shows only on `canClose` (FIX-1), which a pending extra (on an open order)
  // never allows — so the detail is crafted to show the button, and the REAL close call answers Extra.PendingOnPlan.
  await page.route(new RegExp(`/api/production-plans/${plan}$`), async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), canClose: true } });
  });
  await visit(page, `/kitchen/production?tab=plans&open=${plan}`);
  const closeRes = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/production-plans/${plan}/close`);
  await page.locator('.ams-drawer').first().getByRole('button', { name: 'إغلاق الخطة', exact: true }).click();
  const closeStatus = (await closeRes).status();
  await page.locator('[data-testid="plan-blocking-extras"]').waitFor();
  const closeErr = (await page.locator('[data-testid="plan-action-error"]').innerText()).trim();
  const closeLinks = await page.locator('[data-testid="plan-blocking-extras"] button').allInnerTexts();
  const pendingApi = (await lib.api('GET', `/api/kitchen/extras?status=PendingApproval&planId=${plan}`, km)).map((x) => x.number);
  proof.check('K4 close with a pending extra → 409 Extra.PendingOnPlan, the pending KXR numbers as links',
    closeStatus === 409 && closeErr === 'في الخطة مواد إضافية ما زالت بانتظار الاعتماد.' && closeLinks.join() === pendingApi.join() && pendingApi.includes(pending2.number),
    `${closeStatus} «${closeErr}»; links ${closeLinks.join(', ')} (API pending ${pendingApi.join(', ')})`);
  await page.unroute(new RegExp(`/api/production-plans/${plan}$`));
  await proof.step(s, 'K4: close → Extra.PendingOnPlan');

  // K4 no button on a Closed plan (a one-meal plan, its order cancelled, closed by API)
  const plan3 = await f.plan([[meal2, 10]]);
  await f.release(plan3);
  const order3 = lib.sql1(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" l on l."Id"=o."PlanLineId" where l."PlanId"='${plan3}'`);
  await lib.api('PUT', `/api/production-orders/${order3}/cancel`, km, {}, [204]);
  await lib.api('PUT', `/api/production-plans/${plan3}/close`, km, {});
  await visit(page, `/kitchen/production?tab=plans&open=${plan3}`);
  await page.locator('.ams-drawer').first().locator('dd', { hasText: 'مغلق' }).first().waitFor({ timeout: 8000 }).catch(() => {});
  const status3 = (await lib.api('GET', `/api/production-plans/${plan3}`, km)).status;
  const btn3 = await page.locator('[data-testid="plan-request-extra"]').count();
  proof.check('K4 a Closed plan has no «+ طلب مادة إضافية»', status3 === 'Closed' && btn3 === 0, `plan status ${status3}, buttons ${btn3}`);
  await proof.step(s, 'K4: Closed plan, no button');

  // ── meal drawer: three approved spice extras on «أرز بالدجاج» in 30 days → «تُطلب كثيرًا» + «اقتراح تحديث الوصفة» ──
  for (let i = 0; i < 2; i++) await lib.api('POST', '/api/kitchen/extras', km, body(order1, spice, 1, plan), [201]);
  await visit(page, `/kitchen/recipes?tab=meals&open=${meal1}`);
  await page.locator('[data-testid="meal-frequent-extras"]').waitFor({ timeout: 10000 });
  const chips = (await page.locator('[data-testid="meal-frequent-extras"]').innerText()).replace(/\s+/g, ' ').trim();
  const mealApi = await lib.api('GET', `/api/meals/${meal1}`, km);
  proof.check('Meal drawer: frequentExtras as chips + «اقتراح تحديث الوصفة» = API',
    (mealApi.frequentExtras ?? []).every((x) => chips.includes(x.productNameAr) && chips.includes(`× ${x.count}`)) && mealApi.frequentExtras?.length > 0 && chips.includes('اقتراح تحديث الوصفة'),
    `API ${JSON.stringify((mealApi.frequentExtras ?? []).map((x) => `${x.productNameAr} ×${x.count}`))}; UI «${chips}»`);
  await proof.step(s, 'meal drawer frequent extras');
  await s.context.close();

  // ── K1 as Admin: «كل المطابخ» in the header — the button follows the order's kitchen ───────────────────────────
  const a = await login(browser, 'Admin');
  await visit(a.page, '/kitchen/production?tab=orders');
  await a.page.locator('#app-shell-kitchen-scope').selectOption('all');
  await visit(a.page, `/kitchen/production?tab=orders&open=${order2}`);
  const abtn = a.page.locator('[data-testid="order-request-extra"]');
  await abtn.waitFor({ timeout: 10000 }).catch(() => {});
  proof.check('K1 Admin, header «كل المطابخ»: the order\'s kitchen has an Active season → the button is shown', await abtn.isVisible(), `visible ${await abtn.isVisible()}`);
  await proof.step(a, 'K1: Admin with «كل المطابخ»');
  await a.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
