// W3 live proof (docs/WEB-CHAIN-PLAN.md W3 = docs/KITCHEN-WORKFLOW-PLAN.md §3 KW-W W1–W7 + the FIX-1/FIX-4 delta), as the
// roles named there. Chain data is built fresh through the API (the API's own KPROOF fixture, e2e/cloud/chain.mjs); every
// UI step records role, action, URL, /api/ statuses (no 403, no 5xx) and the visible-GUID check. Document numbers are
// printed for PROGRESS.
import { chain, lib } from './chain.mjs';
import { navBadge, atLegacy, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w3');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
const toastText = async (page, re) => {
  const t = page.locator('.ams-toast', { hasText: re }).first();
  await t.waitFor({ timeout: 8000 });
  return (await t.innerText()).replace(/\s+/g, ' ').trim();
};
// D1 (design v2): an old nav item's badge, read from the bell (login.mjs `navBadge`).
const badge = (page, navId) => navBadge(page, navId);
/** The header kitchen scope (a KPROOF user is staffed in every fixture kitchen; the fresh one is picked). */
const pickKitchen = async (page, kitchenId) => {
  await page.locator('#app-shell-kitchen-scope').selectOption(kitchenId);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
};
const orderOf = (id, token) => lib.api('GET', `/api/production-orders/${id}`, token);

try {
  // ─── data (API, KPROOF): the kitchen's own store holds the materials, the kitchen holds none ─────────────
  const f = await chain();
  const { km } = f.tokens;
  const rice = await f.product('أرز');
  const oil = await f.product('زيت');
  await f.storeReceipt([[rice, 500, 5], [oil, 500, 5]]);
  const mealA = await f.meal('W3 أ', [[rice, 2], [oil, 1]]);
  const mealB = await f.meal('W3 ب', [[rice, 1]]);
  const planA = await f.plan([[mealA, 20], [mealB, 10]]); // Draft with lines → «اعتماد وتحويل إلى أوامر إنتاج»
  const planB = await f.plan([[mealB, 30]]);
  numbers.planA = (await lib.api('GET', `/api/production-plans/${planA}`, km)).number;
  numbers.planB = (await lib.api('GET', `/api/production-plans/${planB}`, km)).number;
  log(`data ${f.tag}: plans ${numbers.planA}, ${numbers.planB}`);

  // ─── KitchenManager: «من خطة إنتاج» → release a Draft plan in the UI ──────────────────────────────────────
  const kms = await login(browser, 'KitchenManager');
  await visit(kms.page, '/kitchen/production');
  await pickKitchen(kms.page, f.ids.kitchen);
  await kms.page.getByRole('button', { name: 'من خطة إنتاج' }).click();
  const section = drawer(kms.page).locator('section.plan', { hasText: numbers.planA });
  await section.waitFor();
  await section.locator('table.lines tbody tr').first().waitFor();
  // the product names resolve through the debounced kitchen products lookup (KitchenManager holds no Products.View)
  await kms.page.waitForFunction((n) => [...document.querySelectorAll('section.plan')].some((el) => el.innerText.includes(n) && [...el.querySelectorAll('table.lines tbody td:first-child')].every((td) => td.innerText.trim() !== '—')), numbers.planA, { timeout: 8000 }).catch(() => {});
  const shortfallRows = await section.locator('table.lines tbody tr').allInnerTexts();
  proof.check('W3 KitchenManager: the release drawer lists the Draft plan with the shortfall it will request',
    shortfallRows.length === 2 && shortfallRows.every((r) => r.includes('KPROOF-مكوّن')), `${numbers.planA}: ${shortfallRows.map((r) => r.replace(/\s+/g, ' ')).join(' | ')}`);
  await proof.sweep(kms, 'w3-km-release-drawer', { drawer: '.ams-drawer' });
  const [relRes] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/production-plans/${planA}/release`)),
    section.getByRole('button', { name: 'اعتماد وتحويل إلى أوامر إنتاج' }).click(),
  ]);
  const rel = await relRes.json();
  const relToast = await toastText(kms.page, /أمر/);
  numbers.requestA = (await lib.api('GET', `/api/material-requests/${rel.materialRequestId}`, km)).number;
  const requestA = await lib.api('GET', `/api/material-requests/${rel.materialRequestId}`, km);
  const ordersA = await Promise.all(rel.orderIds.map((id) => orderOf(id, km)));
  numbers.ordersA = ordersA.map((o) => o.number);
  proof.check('W3 KitchenManager: release 200 → 2 orders «بانتظار المواد», the request Submitted, the toast names the count and the request',
    relRes.status() === 200 && ordersA.length === 2 && ordersA.every((o) => o.status === 'AwaitingMaterials') && requestA.status === 'Submitted' && relToast.includes(numbers.requestA),
    `${numbers.planA} → ${numbers.ordersA.join(', ')} (${ordersA.map((o) => o.status).join(', ')}), ${numbers.requestA} ${requestA.status}; toast «${relToast}»`);
  await proof.step(kms, `W3 release ${numbers.planA}`);
  // the list: plan + request columns, metrics
  await visit(kms.page, '/kitchen/production');
  const rowA = kms.page.locator('tr', { hasText: numbers.ordersA[0] }).first();
  const rowText = (await rowA.innerText()).replace(/\s+/g, ' ');
  proof.check('W2 KitchenManager: the list row shows the plan and the request · status', rowText.includes(numbers.planA) && rowText.includes(numbers.requestA), rowText);
  const metrics = (await kms.page.locator('.metrics, ams-metric').allInnerTexts()).join(' | ').replace(/\s+/g, ' ');
  proof.check('W2 KitchenManager: the three metrics show', /بانتظار المواد/.test(metrics) && /جاهز للإنتاج/.test(metrics) && /المواد مرفوضة/.test(metrics), metrics);
  await proof.step(kms, 'W2 production list');
  await proof.sweep(kms, 'w3-km-production-list', { table: true });
  // the order drawer: «إنتاج» disabled while awaiting materials, with the note
  await visit(kms.page, `/kitchen/production?open=${rel.orderIds[0]}`);
  const produceBtn = drawer(kms.page).getByRole('button', { name: 'إنتاج', exact: true });
  const drawerText = (await drawer(kms.page).innerText()).replace(/\s+/g, ' ');
  proof.check('W4 KitchenManager: «إنتاج» is disabled while «بانتظار المواد», the drawer shows the plan and request rows',
    (await produceBtn.isDisabled()) && drawerText.includes('بانتظار المواد') && drawerText.includes(numbers.planA) && drawerText.includes(numbers.requestA),
    `${numbers.ordersA[0]}: disabled ${await produceBtn.isDisabled()}`);
  await proof.step(kms, `W4 order ${numbers.ordersA[0]} awaiting`);
  await proof.sweep(kms, 'w3-km-order-drawer', { drawer: '.ams-drawer' });

  // ─── issue + confirm from the kitchen's own store (Inventory.KitchenStoreManagedFrom = Kitchen → the kitchen side) ─
  const delivery = await f.issue(rel.materialRequestId);
  numbers.delivery = (await lib.api('GET', `/api/kitchen-deliveries/${delivery}`, km)).number;
  log(`issued ${numbers.requestA} → delivery ${numbers.delivery}`);

  // ─── KitchenManager: receive in the UI → orders Ready, toast, readyPo badge ────────────────────────────────
  const readyBefore = await badge(kms.page, 'kpo');
  await visit(kms.page, `/kitchen/deliveries?open=${delivery}`);
  await drawer(kms.page).getByRole('button', { name: 'تسجيل الاستلام' }).click();
  const [recvRes] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/kitchen-deliveries/${delivery}/receive`)),
    drawer(kms.page).getByRole('button', { name: 'تأكيد الاستلام' }).click(),
  ]);
  const readyToast = await toastText(kms.page, /جاهز للإنتاج/).catch(() => '');
  await kms.page.waitForTimeout(3200); // the interceptor's late second invalidation (2500 ms)
  await kms.page.waitForLoadState('networkidle');
  const readyAfter = await badge(kms.page, 'kpo');
  const afterRecv = await Promise.all(rel.orderIds.map((id) => orderOf(id, km)));
  // the badge counts Ready orders over the user's whole kitchen scope (a KPROOF KitchenManager is staffed in every fixture kitchen)
  const readyApi = await lib.api('GET', '/api/production-orders?status=Ready', km);
  const readyCount = Array.isArray(readyApi) ? readyApi.length : readyApi.totalCount ?? readyApi.items?.length;
  proof.check('W7 KitchenManager: receive 204 → both orders Ready and the toast «أصبحت … «جاهز للإنتاج»»',
    recvRes.status() === 204 && afterRecv.every((o) => o.status === 'Ready') && readyToast.includes('أصبحت'),
    `${numbers.delivery}: ${afterRecv.map((o) => `${o.number} ${o.status}`).join(', ')}; toast «${readyToast}»`);
  proof.check('W6 KitchenManager: the «أوامر الإنتاج» readyPo badge updates to the Ready count', readyAfter === readyCount && readyAfter - (readyBefore ?? 0) === 2,
    `badge ${readyBefore ?? 'none'} → ${readyAfter ?? 'none'}, API Ready ${readyCount}`);
  await proof.step(kms, `W7 receive ${numbers.delivery}`);
  await proof.sweep(kms, 'w3-km-delivery-drawer', { drawer: '.ams-drawer' });

  // ─── KitchenManager: produce order 1 → toast, meal batch link ─────────────────────────────────────────────
  await visit(kms.page, `/kitchen/production?open=${rel.orderIds[0]}`);
  const [prodRes] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${rel.orderIds[0]}/produce`)),
    drawer(kms.page).getByRole('button', { name: 'إنتاج', exact: true }).click(),
  ]);
  const prodToast = await toastText(kms.page, /تم الإنتاج/);
  const batchBtn = drawer(kms.page).getByRole('button', { name: 'الوجبات الناتجة — عرض الدفعة' });
  await batchBtn.waitFor();
  await batchBtn.click();
  await kms.page.waitForURL(atLegacy('/kitchen/meal-batches')); // D1: → /kitchen/meals?tab=batches
  await kms.page.waitForLoadState('networkidle');
  const produced1 = await orderOf(rel.orderIds[0], km);
  const batchDrawer = (await drawer(kms.page).innerText().catch(() => '')).replace(/\s+/g, ' ');
  proof.check('W4 KitchenManager: produce 204 → «تم الإنتاج — انتقلت إلى الوجبات الجاهزة.» and the ready meals show the batch',
    prodRes.status() === 204 && prodToast.includes('انتقلت إلى الوجبات الجاهزة') && produced1.mealBatchId && batchDrawer.length > 0,
    `${produced1.number} ${produced1.status}; toast «${prodToast}»; ${new URL(kms.page.url()).pathname}`);
  await proof.step(kms, `W4 produce ${produced1.number} → meal batch`, { expectUrl: '/kitchen/meal-batches' });
  await kms.context.close();

  // ─── Cook: no «من خطة إنتاج»; produces the Ready order 2 → the plan closes itself ─────────────────────────
  const cook = await login(browser, 'Cook');
  await visit(cook.page, '/kitchen/production');
  await pickKitchen(cook.page, f.ids.kitchen);
  const cookRelease = await cook.page.getByRole('button', { name: 'من خطة إنتاج' }).count();
  proof.check('Cook: no «من خطة إنتاج» button (no Kitchen.Plans.Approve)', cookRelease === 0, `buttons ${cookRelease}`);
  await proof.step(cook, 'Cook production list');
  await visit(cook.page, `/kitchen/production?open=${rel.orderIds[1]}`);
  const [cookProd] = await Promise.all([
    cook.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${rel.orderIds[1]}/produce`)),
    drawer(cook.page).getByRole('button', { name: 'إنتاج', exact: true }).click(),
  ]);
  await toastText(cook.page, /تم الإنتاج/);
  const cookDrawer = (await drawer(cook.page).innerText()).replace(/\s+/g, ' ');
  proof.check('Cook: produces the Ready order (204); the order drawer shows no cost', cookProd.status() === 204 && !cookDrawer.includes('التكلفة المسجلة'),
    `${numbers.ordersA[1]} → ${cookProd.status()}`);
  await proof.step(cook, `Cook produce ${numbers.ordersA[1]}`);
  await cook.context.close();
  let planAStatus = '';
  for (let i = 0; i < 20 && planAStatus !== 'Closed'; i++) {
    planAStatus = (await lib.api('GET', `/api/production-plans/${planA}`, km)).status;
    if (planAStatus !== 'Closed') await new Promise((r) => setTimeout(r, 500));
  }
  proof.check('KitchenManager: the plan is closed automatically once its orders are produced', planAStatus === 'Closed', `${numbers.planA} ${planAStatus}`);

  // ─── reject → MaterialsRejected → re-request ───────────────────────────────────────────────────────────────
  const relB = await f.release(planB);
  const requestB = await lib.api('GET', `/api/material-requests/${relB.materialRequestId}`, km);
  numbers.requestB = requestB.number;
  numbers.orderB = (await orderOf(relB.orderIds[0], km)).number;
  const imp = await login(browser, 'InventoryManager');
  await visit(imp.page, '/inventory/kitchen-requests');
  await imp.page.locator('.filters select').first().selectOption(f.ids.kitchen);
  await imp.page.waitForLoadState('networkidle');
  const reqRow = imp.page.locator('.row', { hasText: numbers.requestB });
  await reqRow.getByRole('button', { name: 'رفض الطلب' }).click();
  await imp.page.locator('.ams-reason-dialog textarea').fill('KPROOF W3: لا يتوفر الصنف حاليًا');
  const [rejRes] = await Promise.all([
    imp.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/material-requests/${relB.materialRequestId}/reject`)),
    imp.page.locator('.ams-reason-dialog').getByRole('button', { name: 'رفض الطلب' }).click(),
  ]);
  await toastText(imp.page, /تم رفض الطلب/);
  const rejected = await orderOf(relB.orderIds[0], km);
  proof.check('InventoryManager: «رفض الطلب» on /inventory/kitchen-requests → 204, the order «المواد مرفوضة»',
    rejRes.status() === 204 && rejected.status === 'MaterialsRejected', `${numbers.requestB} → ${rejRes.status()}; ${numbers.orderB} ${rejected.status}`);
  await proof.step(imp, `reject ${numbers.requestB}`);
  await proof.sweep(imp, 'w3-im-kitchen-requests', { table: '.rows, ams-empty' });
  await imp.context.close();
  const km2 = await login(browser, 'KitchenManager');
  await visit(km2.page, `/kitchen/production?open=${relB.orderIds[0]}`);
  const rejText = (await drawer(km2.page).innerText()).replace(/\s+/g, ' ');
  const [rrRes] = await Promise.all([
    km2.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/production-orders/re-request')),
    drawer(km2.page).getByRole('button', { name: 'إعادة طلب المواد' }).click(),
  ]);
  const rr = await rrRes.json();
  const reRequested = await orderOf(relB.orderIds[0], km);
  numbers.reRequest = rr.materialRequestId ? (await lib.api('GET', `/api/material-requests/${rr.materialRequestId}`, km)).number : null;
  proof.check('KitchenManager: the drawer shows the rejection reason, «إعادة طلب المواد» → a new request, the order back to «بانتظار المواد»',
    rejText.includes('لا يتوفر الصنف حاليًا') && rrRes.status() === 200 && reRequested.status === 'AwaitingMaterials' && numbers.reRequest,
    `${numbers.orderB}: ${reRequested.status}, new request ${numbers.reRequest}`);
  await proof.step(km2, `re-request ${numbers.orderB}`);
  // FIX-1: the plan close button only when canClose; plan B has an open order → no «إغلاق»
  await visit(km2.page, `/kitchen/plans?open=${planB}`);
  const planBd = await lib.api('GET', `/api/production-plans/${planB}`, km);
  const closeBtn = await drawer(km2.page).getByRole('button', { name: 'إغلاق الخطة' }).count();
  proof.check('FIX-1 KitchenManager: «إغلاق» shows only when the plan canClose', (closeBtn > 0) === Boolean(planBd.canClose), `${numbers.planB} canClose ${planBd.canClose}, buttons ${closeBtn}`);
  await proof.step(km2, `plan ${numbers.planB}`);
  await km2.context.close();

  // ─── HR regression ─────────────────────────────────────────────────────────────────────────────────────────
  const hr = await login(browser, 'Admin'); // /roles is Identity.Roles.View, which the HR role doesn't hold
  for (const path of ['/employees', '/leaves', '/roles']) {
    await visit(hr.page, path);
    await proof.step(hr, `HR regression ${path}`, { expectUrl: path });
  }
  await hr.context.close();

  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
