// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('kxw1.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// KXW-1 live proof (docs/KITCHEN-EXTRAS-WEB-PLAN.md KXW-1, review W3/W6/W7): «طلب مادة إضافية» opened stacked from the
// production-order drawer, as the KitchenManager through the real /login, on a fresh KPROOF world (the API repo's kproof
// fixture). Checks: an empty submit lists the missing fields and sends nothing; spices 2 kg → Approved at once; ghee
// 2 kg → «بانتظار الاعتماد»; a crafted stale plan id → the `Extra.MealNotInProduction` text. Every step records the /api/
// statuses (no 403, no 5xx) and the visible-GUID check; the form gets the Latin-word check.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('kxw1');
const browser = await launch();
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const form = (page) => page.locator('.ams-drawer', { hasText: 'طلب مادة إضافية' }).last();

try {
  const f = await chain();
  // Recipe: 10 rice per 10 servings at 100 → planned material cost 1000 (10% = 100, limit 300).
  const rice = await f.product('أرز KXW1');
  const spice = await f.product('بهارات KXW1');
  const ghee = await f.product('سمن KXW1');
  await f.storeReceipt([[rice, 10, 100], [spice, 10, 40]]);
  await f.toKitchen([[rice, 10]]);
  await f.receipt(f.ids.main, [[ghee, 1, 260]]);
  const meal = await f.meal('أرز بالدجاج KXW1', [[rice, 10]]);
  const plan = await f.plan([[meal, 10]]);
  await f.release(plan);
  const orderId = lib.sql1(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" l on l."Id"=o."PlanLineId" where l."PlanId"='${plan}'`);
  await f.waitStatus(orderId, lib.ORDER.Ready, 'KXW1 order Ready');
  const otherPlan = await f.plan([[meal, 10]]); // a plan this order is not on (the crafted stale id)
  const name = (id) => lib.sql1(`select "NameAr" from inv."Products" where "Id"='${id}'`);
  log(`fixture ${f.tag}: order ${orderId}, plan ${plan}`);

  const km = await login(browser, 'KitchenManager');
  const { page } = km;
  const posts = () => km.net.filter((c) => c.method === 'POST' && c.path === '/api/kitchen/extras');
  await visit(page, `/kitchen/production?tab=orders&open=${orderId}`);
  await page.locator('[data-testid="order-request-extra"]').click();
  const fm = form(page);
  await fm.locator('[data-testid="extra-meal-fixed"]').waitFor();
  await proof.step(km, 'open the form stacked over the order drawer');

  // 1. empty submit: the button is disabled and names what is missing; nothing is sent
  const missing = (await fm.locator('[data-testid="extra-missing"]').innerText()).trim();
  const disabled = await fm.locator('[data-testid="extra-submit"] button').isDisabled();
  await fm.locator('[data-testid="extra-submit"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(500);
  proof.check('KXW-1 empty submit lists the missing fields and sends no request', disabled && missing.includes('المادة') && missing.includes('الكمية') && missing.includes('السبب') && missing.includes('شرح السبب') && posts().length === 0,
    `«${missing}», disabled ${disabled}, POSTs ${posts().length}`);
  const words = await latinWords(page, '.ams-drawer', { allow: [] });
  proof.check('Arabic-only: no Latin words in the form', words.length === 0, words.join(', ') || 'none');

  const fill = async (productName, quantity, reason, text) => {
    await fm.locator('.ams-entity-picker__input').first().fill(productName);
    const option = fm.locator('[role="option"]', { hasText: productName }).first();
    await option.waitFor({ timeout: 8000 });
    await option.click();
    await field(fm, 'الكمية').locator('input').fill(String(quantity));
    await field(fm, 'السبب').locator('select').selectOption(reason);
    await field(fm, 'شرح السبب').locator('textarea').fill(text);
    await fm.locator('[data-testid="extra-approval"]').waitFor({ timeout: 8000 });
  };
  const submit = async () => {
    const res = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/kitchen/extras');
    await fm.locator('[data-testid="extra-submit"] button').click();
    return res;
  };

  // 2. spices 2 kg: 2 × 40 = 80 ≤ 300 and ≤ 10% of 1000 → Approved at once
  await fill(name(spice), 2, 'SponsorTaste', 'طلب الراعي طعمًا أقوى');
  const spicePreview = (await fm.locator('[data-testid="extra-preview"]').innerText()).replace(/\s+/g, ' ');
  const spiceRes = await (await submit()).json();
  const toast1 = (await page.locator('.ams-toast', { hasText: spiceRes.number }).first().innerText()).trim();
  proof.check('KXW-1 spices 2 → Approved at once (toast names the KXR number and «معتمدة»)', spiceRes.status === 'Approved' && toast1.includes(spiceRes.number) && toast1.includes('معتمدة'),
    `preview «${spicePreview}»; ${spiceRes.number} ${spiceRes.status}; toast «${toast1}»`);
  await proof.step(km, 'spices 2 kg → Approved');

  // 3. ghee 2 kg: 2 × 260 = 520 > 300 → «بانتظار الاعتماد»
  await page.locator('[data-testid="order-request-extra"]').click();
  await fm.locator('[data-testid="extra-meal-fixed"]').waitFor();
  await fill(name(ghee), 2, 'RecipeShortfall', 'نقص في كمية السمن بالوصفة');
  const gheePreview = (await fm.locator('[data-testid="extra-approval"]').innerText()).replace(/\s+/g, ' ');
  const gheeRes = await (await submit()).json();
  const toast2 = (await page.locator('.ams-toast', { hasText: gheeRes.number }).first().innerText()).trim();
  proof.check('KXW-1 ghee 2 → «بانتظار الاعتماد» (preview says «يحتاج اعتماد»)', gheeRes.status === 'PendingApproval' && toast2.includes('بانتظار الاعتماد') && gheePreview.includes('يحتاج اعتماد'),
    `preview «${gheePreview}»; ${gheeRes.number} ${gheeRes.status}; toast «${toast2}»`);
  await proof.step(km, 'ghee 2 kg → PendingApproval');

  // 4. a crafted stale meal: the request names a plan this order is not on → the server's Arabic text
  await page.locator('[data-testid="order-request-extra"]').click();
  await fm.locator('[data-testid="extra-meal-fixed"]').waitFor();
  await fill(name(spice), 1, 'Other', 'طلب تجريبي KPROOF');
  await page.route('**/api/kitchen/extras', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const body = { ...route.request().postDataJSON(), planId: otherPlan };
    await route.continue({ postData: JSON.stringify(body) });
  });
  const staleStatus = (await submit()).status();
  await page.unroute('**/api/kitchen/extras');
  const staleText = (await fm.locator('[data-testid="extra-error"]').innerText()).trim();
  proof.check('KXW-1 crafted stale meal → 409 with «هذه الوجبة ليست ضمن الإنتاج الحالي.»', staleStatus === 409 && staleText === 'هذه الوجبة ليست ضمن الإنتاج الحالي.', `${staleStatus} «${staleText}»`);
  await proof.step(km, 'crafted stale plan → Extra.MealNotInProduction');

  const rows = lib.sql(`select "Number"||' | '||"Status"||' | '||"Quantity" from kit."ProductionExtras" where "ProductionOrderId"='${orderId}' order by "Number"`);
  log(`psql extras on the order: ${rows.replace(/\n/g, ' / ')}`);
  proof.check('KXW-1 exactly two extras saved on the order (the stale one was refused)', rows.split('\n').filter(Boolean).length === 2, rows);
  await km.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
