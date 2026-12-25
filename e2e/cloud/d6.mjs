// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('d6.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// D6 live proof (design v2: Kitchen — docs/DESIGN-V2-PLAN.md §2 D6, D-4 meal cost), through the real /login; KPROOF data
// through the API (Node fetch, UTF-8).
//   1. KitToday — «المطبخ اليوم»: the header kitchen · date, the season banner, «ما يلزم الآن» (each row linking to a
//      tab the role may open), «الوجبات الجاهزة الآن», «مسار الإنتاج»; «خطة إنتاج جديدة» opens the plan form (`?new=1`).
//   2. The chain on the new pages: a plan → its page /kitchen/plans/:id (the plan drawer inline, «تقرير الخطة»);
//      released → its orders in «بانتظار المواد»; materials issued and received → «جاهز للإنتاج»; the pipeline card
//      opens the order page /kitchen/production/:id → «إنتاج» → Produced (= the API); its «تكلفة الوجبة» tab (D-4);
//      «تقدّم الخطة» (the stepper) at Draft and after production.
//   3. «جديد» header menus on the production and materials pages; a Cook without Plans.Create has no «خطة إنتاج جديدة».
//   4. Sweep 390/768/1440 + axe; 1440 screenshots; zero 403, no GUID, Arabic only.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const proof = new Proof('d6');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
const resp = (page, method, pathPart) =>
  page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.includes(pathPart), { timeout: 20000 });

async function latin(session, what) {
  const words = await latinWords(session.page, 'main', { allow: ['KPROOF', 'D6'] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}
async function shoot(session, name, opts = {}) {
  await session.page.waitForTimeout(600);
  await session.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
  await proof.axe(session, name);
  await proof.sweep(session, name, opts);
}
async function progress(page) {
  const box = page.locator('.ams-drawer--page [data-testid="plan-progress"]');
  await box.waitFor({ timeout: 10000 });
  return box.locator('.ams-stepper__step').evaluateAll((els) => els.map((e) => `${e.querySelector('.ams-stepper__label').textContent.trim()}:${[...e.classList].find((c) => c.startsWith('ams-stepper__step--')).slice(19)}`));
}
async function pickKitchen(page, id) {
  const sel = page.locator('#app-shell-kitchen-scope');
  if (await sel.count()) {
    await sel.selectOption(id).catch(() => {});
    await page.waitForLoadState('networkidle');
  }
}

try {
  const f = await chain();
  const km = f.tokens.km;
  const rice = await f.product('D6');
  await f.storeReceipt([[rice, 40, 8.5]]);
  const meal = await f.meal('D6', [[rice, 2]], { yieldServings: 10 });
  const mealName = lib.sql1(`select "NameAr" from kit."Meals" where "Id"='${meal}'`);
  const planId = await f.plan([[meal, 10]]);
  numbers.plan = (await lib.api('GET', `/api/production-plans/${planId}`, km)).number;
  log(`data ${f.tag}: plan ${numbers.plan}, meal ${mealName}`);

  const s = await login(browser, 'KitchenManager');
  const claims = await tokenClaims(s.page);
  const has = (p) => claims.permissions.includes(p);

  // ─── 1. KitToday ─────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(s.page, '/kitchen');
  await pickKitchen(s.page, f.ids.kitchen);
  await s.page.locator('[data-testid="kt-todo"]').waitFor({ timeout: 10000 });
  const headText = (await s.page.locator('.pagehead').innerText()).replace(/\s+/g, ' ');
  const kitchenName = lib.sql1(`select "NameAr" from kit."Kitchens" where "Id"='${f.ids.kitchen}'`);
  proof.check('KitchenManager «المطبخ اليوم»: the header kitchen · today', headText.includes('المطبخ اليوم') && headText.includes(kitchenName), headText);
  const banner = await s.page.locator('[data-testid="season-banner"]').innerText().catch(() => '');
  proof.check('KitToday: the season banner names the active season', banner.includes('الموسم النشط'), banner.replace(/\s+/g, ' ').slice(0, 80));
  const todoLinks = await s.page.$$eval('[data-testid="kt-todo"] a', (els) => els.map((e) => e.getAttribute('href')));
  proof.check('KitToday «ما يلزم الآن»: every row links into the kitchen pages', todoLinks.every((h) => /^\/kitchen\/(materials|meals)\?tab=/.test(h)), todoLinks.join(' '));
  await proof.step(s, 'KitToday');
  await latin(s, '«المطبخ اليوم»');

  if (has('Kitchen.Plans.Create')) {
    await s.page.locator('[data-testid="kt-new-plan"]').click();
    await s.page.waitForURL((u) => u.pathname === '/kitchen/production' && u.searchParams.get('tab') === 'plans' && !u.searchParams.has('new'), { timeout: 15000 });
    await s.page.getByLabel('تاريخ الخطة').first().waitFor({ timeout: 10000 }).catch(() => {});
    const formOpen = await s.page.locator('.hub__panel').getByRole('button', { name: 'حفظ', exact: true }).count();
    proof.check('«خطة إنتاج جديدة» opens the plan form (`new` dropped)', formOpen > 0);
  }

  // ─── 2. the plan page → release → the pipeline → the order page ──────────────────────────────────────────────────
  await visit(s.page, `/kitchen/plans/${planId}`);
  const planPage = s.page.locator('.ams-drawer--page');
  await planPage.waitFor({ timeout: 10000 });
  await s.page.locator('[data-testid="detail-page"]', { hasText: numbers.plan }).waitFor({ timeout: 10000 });
  // a Draft plan offers «اعتماد» (Plans.Approve), never «تقرير الخطة» (the report is for a plan past Draft — checked below)
  proof.check(`the plan page /kitchen/plans/:id: «خطة إنتاج» ${numbers.plan}, the plan drawer inline (no scrim), Draft → «اعتماد», no report yet`,
    (await s.page.locator('.ams-scrim').count()) === 0 && (await planPage.getByRole('button', { name: 'اعتماد', exact: true }).count()) === (has('Kitchen.Plans.Approve') ? 1 : 0)
      && (await planPage.getByRole('button', { name: 'تقرير الخطة' }).count()) === 0);
  const p0 = await progress(s.page);
  proof.check('«تقدّم الخطة» on a Draft: «اعتماد الخطة» is the current step, nothing done', p0[0] === 'اعتماد الخطة:current' && p0.slice(1).every((x) => x.endsWith(':todo')) && p0.length === 5, p0.join(' | '));
  await proof.step(s, `plan page ${numbers.plan}`);
  await latin(s, 'the plan page');
  await shoot(s, 'd6-plan-page');

  const rel = await f.release(planId);
  const orderId = rel.orderIds[0];
  numbers.order = (await lib.api('GET', `/api/production-orders/${orderId}`, km)).number;
  if (has('Kitchen.Reports.View')) {
    await visit(s.page, `/kitchen/plans/${planId}`);
    const report = s.page.locator('.ams-drawer--page').getByRole('button', { name: 'تقرير الخطة' });
    proof.check('the released plan\'s page offers «تقرير الخطة» (Kitchen.Reports.View)', await report.waitFor({ timeout: 10000 }).then(() => true, () => false));
    await report.click();
    proof.check('«تقرير الخطة» opens the plan report', await s.page.waitForURL(new RegExp(`/kitchen/plans/${planId}/report`), { timeout: 10000 }).then(() => true, () => false), s.page.url());
    await proof.step(s, 'plan report from the page');
  }
  await visit(s.page, '/kitchen');
  const waiting = s.page.locator('[data-stage="waiting"]');
  const inWaiting = await waiting.getByText(numbers.order).waitFor({ timeout: 10000 }).then(() => true, () => false);
  const readyNow = !inWaiting && (await s.page.locator('[data-stage="ready"]').getByText(numbers.order).count()) > 0;
  proof.check(`released: ${numbers.order} in «مسار الإنتاج» (awaiting materials, or ready when the store covered it)`, inWaiting || readyNow);
  if (rel.materialRequestId) await f.issueAndReceive(rel.materialRequestId);
  await f.waitStatus(orderId, 5, 'order Ready');
  await visit(s.page, '/kitchen');
  const readyCard = s.page.locator('[data-stage="ready"] a', { hasText: numbers.order });
  await readyCard.waitFor({ timeout: 10000 });
  proof.check(`materials received: ${numbers.order} in «جاهز للإنتاج»`, true);
  await shoot(s, 'd6-kitchen-today');
  await readyCard.click();
  await s.page.waitForURL(new RegExp(`/kitchen/production/${orderId}$`));
  const orderPage = s.page.locator('.ams-drawer--page');
  await orderPage.waitFor({ timeout: 10000 });
  const tabs = (await orderPage.locator('[role="tab"]').allInnerTexts()).map((t) => t.trim());
  proof.check('the order page: «الأمر» + «تكلفة الوجبة» tabs inline (D-4)', tabs.includes('الأمر') && tabs.includes('تكلفة الوجبة'), tabs.join(' | '));
  const [pr] = await Promise.all([resp(s.page, 'PUT', `/api/production-orders/${orderId}/produce`), orderPage.getByRole('button', { name: 'إنتاج', exact: true }).click()]);
  await s.page.waitForTimeout(600);
  proof.check(`«إنتاج» on the order page → ${numbers.order} Produced (= the API)`, pr.status() === 204 && f.status(orderId) === 2, `${pr.status()} status ${f.status(orderId)}`);
  await orderPage.locator('[role="tab"]', { hasText: 'تكلفة الوجبة' }).click();
  await s.page.waitForLoadState('networkidle');
  const costText = await orderPage.innerText();
  proof.check('«تكلفة الوجبة» on the order page shows the cost', /ج\.م|تكلفة/.test(costText), costText.replace(/\s+/g, ' ').slice(0, 120));
  await proof.step(s, `order page ${numbers.order}`);
  await visit(s.page, `/kitchen/plans/${planId}`);
  const p1 = await progress(s.page);
  // the API closes a plan once its last order is produced (FIX-1): the last step follows the plan's own status
  const planStatus = (await lib.api('GET', `/api/production-plans/${planId}`, km)).status;
  proof.check(`«تقدّم الخطة» after production: approved, orders, materials, production done; «إغلاق الخطة» ${planStatus === 'Closed' ? 'done' : 'current'} (the API: ${planStatus})`,
    p1.slice(0, 4).every((x) => x.endsWith(':done')) && p1[4] === `إغلاق الخطة:${planStatus === 'Closed' ? 'done' : 'current'}`, p1.join(' | '));
  await proof.step(s, 'plan progress after production');
  await shoot(s, 'd6-order-page');

  // ─── 3. «جديد» menus ─────────────────────────────────────────────────────────────────────────────────────────────
  await visit(s.page, '/kitchen/production?tab=orders');
  await s.page.locator('.hub ams-menu-button').first().waitFor({ timeout: 10000 });
  const btn = s.page.locator('.hub ams-menu-button button');
  if (await btn.count()) await btn.click();
  const prodActions = await s.page.$$eval('.hub ams-menu-button [data-action-id]', (els) => els.map((e) => e.getAttribute('data-action-id')));
  const want = [['order', 'Kitchen.Production.Create'], ['plan', 'Kitchen.Plans.Create']].filter(([, p]) => has(p)).map(([id]) => id);
  proof.check('«جديد» on «الإنتاج» = the kinds it may create', JSON.stringify(prodActions) === JSON.stringify(want), prodActions.join(','));
  await visit(s.page, '/kitchen/materials?tab=requests');
  const matActions = await s.page.$$eval('.hub ams-menu-button [data-action-id]', (els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('«جديد» on «مواد المطبخ» = «طلب مواد»', JSON.stringify(matActions) === JSON.stringify(has('Kitchen.MaterialRequests.Create') ? ['request'] : []), matActions.join(','));
  await proof.step(s, 'new menus');
  await s.context.close();

  const cook = await login(browser, 'Cook');
  const cc = await tokenClaims(cook.page);
  await visit(cook.page, '/kitchen');
  await pickKitchen(cook.page, f.ids.kitchen);
  await cook.page.locator('[data-testid="kt-todo"]').waitFor({ timeout: 10000 });
  proof.check(`Cook: «خطة إنتاج جديدة» ${cc.permissions.includes('Kitchen.Plans.Create') ? 'shown' : 'hidden'} as its permission`,
    ((await cook.page.locator('[data-testid="kt-new-plan"]').count()) > 0) === cc.permissions.includes('Kitchen.Plans.Create'));
  await proof.step(cook, 'KitToday (Cook)');
  await cook.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
