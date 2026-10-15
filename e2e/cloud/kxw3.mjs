// KXW-3 live proof (docs/KITCHEN-EXTRAS-WEB-PLAN.md KXW-3 + review W2/W4/W7/W9/W10, K2): the «المواد الإضافية» tab,
// the extra's drawer and its actions, Home's inbox, the dashboard and search, on a fresh KPROOF world, through the real
// /login. The FinanceManager (no KitchenStaff row) approves the ghee from Home; Admin (who holds Create AND Approve)
// sees its own request as «طلبتها أنت»; the KitchenManager reduces after a cancelled purchase. Every step records the
// /api/ statuses (no 403, no 5xx) and the visible-GUID check.
import { chain, lib } from './chain.mjs';
import { hubTabs, latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('kxw3');
const browser = await launch();
const body = (orderId, productId, quantity, planId, reasonCategory = 'RecipeShortfall') => ({
  productionOrderId: orderId, productId, quantity, reasonCategory, reasonText: 'طلب تجريبي KPROOF', charge: 'Production', planId,
});
const drawer = (page) => page.locator('.ams-drawer').last();

try {
  const f = await chain();
  const { km, admin } = f.tokens;
  const fm = await lib.userToken(admin, lib.roleUser('FinanceManager'));
  const fmId = lib.roleUser('FinanceManager').id;
  // rice 10 per 10 servings at 100 → planned 1000: limit 300 / 10% = 100 per extra
  const rice = await f.product('أرز KXW3');
  const ghee = await f.product('سمن KXW3');
  const cardamom = await f.product('هيل KXW3');
  await f.storeReceipt([[rice, 10, 100], [cardamom, 3, 30]]);
  await f.toKitchen([[rice, 10], [cardamom, 1]]); // the kitchen holds 1 cardamom → a reduce minimum of 1
  await f.receipt(f.ids.main, [[ghee, 1, 260]]);
  const meal = await f.meal('أرز بالدجاج KXW3', [[rice, 10]]);
  const plan = await f.plan([[meal, 10]]);
  await f.release(plan);
  const order = lib.sql1(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" l on l."Id"=o."PlanLineId" where l."PlanId"='${plan}'`);
  await f.waitStatus(order, lib.ORDER.Ready, 'KXW3 order Ready');
  const gheeX = await lib.api('POST', '/api/kitchen/extras', km, body(order, ghee, 2, plan), [201]); // 520 → pending
  // the browser's Admin is kproof.admin@local (not the fixture's admin@local): its own request comes from its own token
  const kproofAdmin = await lib.userToken(admin, lib.roleUser('Admin'));
  const adminX = await lib.api('POST', '/api/kitchen/extras', kproofAdmin, body(order, ghee, 1, plan), [201]); // 260 → pending (Admin's own)
  log(`fixture ${f.tag}: order ${order}; ghee ${gheeX.number} ${gheeX.status}; admin's ${adminX.number} ${adminX.status}; FinanceManager staff rows ${lib.sql1(`select count(*) from kit."KitchenStaff" where "EmployeeId"='${fmId}'`)}`);

  // ── FinanceManager: Home inbox (W4), the tab with no kitchen picker, the drawer's value and requester, approve ──────
  const s = await login(browser, 'FinanceManager');
  const { page } = s;
  await visit(page, '/home');
  const row = page.locator(`[data-attention-id="xtr:${gheeX.id}"]`);
  await row.waitFor({ timeout: 15000 });
  const fmBadge0 = await lib.api('GET', '/api/kitchen/extras/badge', fm);
  const fmList = (await lib.api('GET', '/api/kitchen/extras?status=PendingApproval', fm)).filter((x) => x.canApprove);
  const homeRows = await page.locator('[data-attention-id^="xtr:"]').count();
  const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim();
  proof.check('W4 Home lists the approvable extras (canApprove) with «اعتماد»; the count = badge.pendingApproval',
    homeRows === Math.min(5, fmList.length) && fmBadge0.pendingApproval === fmList.length && rowText.includes(gheeX.number) && rowText.includes('اعتماد'),
    `${homeRows} rows (API approvable ${fmList.length}, badge ${fmBadge0.pendingApproval}); «${rowText}»`);
  await proof.step(s, 'FM: Home inbox');

  await visit(page, '/kitchen/production?tab=extras');
  await page.locator('[data-testid="extras-table"]').waitFor();
  const tabs = await hubTabs(page);
  const picker = await page.locator('#app-shell-kitchen-scope').count();
  proof.check('W-D1 «الإنتاج» for the FinanceManager: only «المواد الإضافية», no kitchen picker', picker === 0 && tabs.length <= 1 && (tabs.length === 0 || tabs[0] === 'extras'),
    `tabs ${JSON.stringify(tabs)}, kitchen pickers ${picker}`);
  const requesterCell = await page.locator('[data-testid="extras-table"] tr', { hasText: gheeX.number }).innerText();
  const kmName = lib.sql1(`select "FirstNameAr"||' '||"LastNameAr" from hr."AspNetUsers" where "Id"='${f.users.km.id}'`);
  proof.check('W9 the requester column names the KitchenManager', requesterCell.includes(kmName), `«${requesterCell.replace(/\s+/g, ' ')}»`);
  await page.locator('[data-testid="extras-table"] tr', { hasText: gheeX.number }).click();
  await drawer(page).locator('[data-testid="extra-value"]').waitFor();
  const value = (await drawer(page).locator('[data-testid="extra-value"]').innerText()).trim();
  const requester = (await drawer(page).locator('[data-testid="extra-requester"]').innerText()).trim();
  const words = await latinWords(page, '.ams-drawer', { allow: [] });
  proof.check('The FinanceManager sees the value (no Costing.View — the approver rule) and the requester, in Arabic', value.includes('520') && requester.includes(kmName) && words.length === 0,
    `value «${value}», requester «${requester}», Latin ${words.join(', ') || 'none'}`);
  await proof.step(s, 'FM: the tab and the drawer');

  await visit(page, '/home');
  await row.waitFor();
  const badgeCalls0 = s.net.length;
  await row.getByRole('button', { name: 'اعتماد', exact: true }).click();
  const toast = (await page.locator('.ams-toast', { hasText: gheeX.number }).first().innerText()).trim();
  await row.waitFor({ state: 'detached', timeout: 10000 });
  const fmBadge1 = await lib.api('GET', '/api/kitchen/extras/badge', fm);
  const badgeReads = s.net.slice(badgeCalls0).filter((c) => c.path.startsWith('/api/kitchen/extras/badge')).length;
  const po = await lib.waitFor(() => lib.sql1(`select coalesce(x."PurchaseOrderId"::text,'') from kit."ProductionExtras" x where x."Id"='${gheeX.id}'`), 'ghee PO id');
  const poRow = await lib.waitFor(() => lib.sql1(`select "Number"||' | '||"Source"||' | '||"Status" from inv."PurchaseOrders" where "Id"='${po}'`), 'PO created');
  proof.check('Approve from Home → toast, the row gone, badge.pendingApproval falls by 1 (one /badge read); the PO is created with Source 4 (KitchenExtra)',
    toast.includes(gheeX.number) && fmBadge1.pendingApproval === fmBadge0.pendingApproval - 1 && poRow.split(' | ')[1] === '4' && badgeReads === 1,
    `toast «${toast}»; badge ${fmBadge0.pendingApproval} → ${fmBadge1.pendingApproval}; /badge reads ${badgeReads}; PO ${poRow}`);
  await proof.step(s, 'FM: approve from Home');
  // the PO by its number in the extra's drawer (the FinanceManager holds no Store.View: plain text, never an id)
  await visit(page, `/kitchen/production?tab=extras&open=${gheeX.id}`);
  await drawer(page).locator('[data-testid="extra-po"]').waitFor({ timeout: 10000 });
  const poText = (await drawer(page).locator('[data-testid="extra-po"]').innerText()).trim();
  proof.check('The extra\'s drawer names its PO by number', poText.includes(poRow.split(' | ')[0]), `«${poText}»`);
  await proof.step(s, 'FM: the PO on the drawer');
  await s.context.close();

  // ── Admin: its own pending extra → «طلبتها أنت — يعتمدها شخص آخر», no approve/reject; Home does not list it ─────────
  const a = await login(browser, 'Admin');
  await visit(a.page, `/kitchen/production?tab=extras&open=${adminX.id}`);
  await drawer(a.page).locator('[data-testid="extra-own-request"]').waitFor({ timeout: 10000 });
  const own = (await drawer(a.page).locator('[data-testid="extra-own-request"]').innerText()).trim();
  const approveBtns = await drawer(a.page).locator('[data-testid="extra-approve"], [data-testid="extra-reject"]').count();
  await visit(a.page, '/home');
  await a.page.waitForTimeout(2500);
  const ownOnHome = await a.page.locator(`[data-attention-id="xtr:${adminX.id}"]`).count();
  proof.check('SoD: the requester (Admin, who holds Approve) reads «طلبتها أنت — يعتمدها شخص آخر», no approve/reject, not on its Home',
    own === 'طلبتها أنت — يعتمدها شخص آخر' && approveBtns === 0 && ownOnHome === 0, `«${own}», buttons ${approveBtns}, on Home ${ownOnHome}`);
  await proof.step(a, 'Admin: own request');
  await a.context.close();

  // ── KitchenManager: cardamom 5 = kitchen 1 + store 2 + purchase 2 → approved (FM, API) → its PO cancelled → needs action ──
  const cx = await lib.api('POST', '/api/kitchen/extras', km, body(order, cardamom, 5, plan), [201]);
  await lib.api('PUT', `/api/kitchen/extras/${cx.id}/approve`, fm, { note: null });
  const cpo = await lib.waitFor(() => lib.sql1(`select coalesce("PurchaseOrderId"::text,'') from kit."ProductionExtras" where "Id"='${cx.id}'`), 'cardamom PO');
  await lib.api('PUT', `/api/inventory/purchase-orders/${cpo}/cancel`, km, { reason: 'KPROOF KXW3 إلغاء أمر الشراء' }, [204]);
  await lib.waitFor(() => lib.sql1(`select coalesce("SourceStatus"::text,'') from kit."ProductionExtras" where "Id"='${cx.id}'`) === '1', 'PurchaseCancelled');
  const k = await login(browser, 'KitchenManager');
  const kp = k.page;
  const segmentTotal = async () => {
    const res = kp.waitForResponse((r) => new URL(r.url()).pathname === '/api/kitchen/extras' && new URL(r.url()).searchParams.get('status') === 'needsAction');
    await visit(kp, '/kitchen/production?tab=extras&segment=needsAction');
    const r = await res;
    return Number(r.headers()['x-total-count'] ?? (await r.json()).length);
  };
  const before = { list: await segmentTotal(), badge: (await lib.api('GET', '/api/kitchen/extras/badge', km)).needsAction };
  proof.check('W2 «تحتاج إجراء» total = badge.needsAction after the PO is cancelled', before.list === before.badge && before.list >= 1, `list ${before.list}, badge ${before.badge}`);
  await proof.step(k, 'KM: «تحتاج إجراء»');

  await kp.locator('[data-testid="extras-table"] tr', { hasText: cx.number }).click();
  await drawer(kp).locator('[data-testid="extra-reduce"]').waitFor({ timeout: 10000 });
  const detail = await lib.api('GET', `/api/kitchen/extras/${cx.id}`, km);
  await drawer(kp).locator('[data-testid="extra-reduce"]').click();
  const dlg = kp.locator('[data-testid="extra-reduce-dialog"]');
  await dlg.waitFor();
  const minShown = (await dlg.locator('[data-testid="extra-reduce-min"]').innerText()).trim();
  const qty = dlg.locator('[data-testid="extra-reduce-quantity"] input');
  await dlg.locator('[data-testid="extra-reduce-note"] textarea').fill('أُلغي الشراء؛ نكتفي بالمطبخ والمخزن');
  const sends0 = k.net.length;
  await qty.fill('0.5');
  const clientErr = (await dlg.locator('[data-testid="extra-reduce-client-error"]').innerText()).trim();
  const submitDisabled = await dlg.locator('[data-testid="extra-reduce-submit"] button').isDisabled();
  proof.check('W10 below the minimum → «بين X و Y» before any request (minimum from reduceMinimum)',
    clientErr === `يجب أن تكون الكمية الجديدة بين ${detail.reduceMinimum} و ${Math.round((detail.extra.quantity - 0.001) * 1000) / 1000}.` && submitDisabled && Number(minShown) === detail.reduceMinimum && k.net.slice(sends0).every((c) => c.method !== 'PUT'),
    `«${clientErr}», submit disabled ${submitDisabled}, minimum shown ${minShown} (API ${detail.reduceMinimum})`);
  // 4 passes the client range but not the server's post-cancel cap (kitchen 1 + store 2 = 3): its 409 detail as is (K2)
  await qty.fill('4');
  const r409 = kp.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/kitchen/extras/${cx.id}/reduce`);
  await dlg.locator('[data-testid="extra-reduce-submit"] button').click();
  const res409 = await r409;
  const serverDetail = (await res409.json()).detail;
  const shown = (await dlg.locator('[data-testid="extra-reduce-error"]').innerText()).trim();
  proof.check('K2 the server cap: 409 Extra.ReduceInvalid, its detail shown as is', res409.status() === 409 && shown === serverDetail, `${res409.status()} «${shown}»`);
  await qty.fill('3');
  const r204 = kp.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/kitchen/extras/${cx.id}/reduce`);
  await dlg.locator('[data-testid="extra-reduce-submit"] button').click();
  const status204 = (await r204).status();
  await dlg.waitFor({ state: 'detached' });
  await drawer(kp).locator('[data-testid="extra-quantity-value"]', { hasText: '3' }).waitFor({ timeout: 10000 });
  const uiQty = (await drawer(kp).locator('[data-testid="extra-quantity-value"]').innerText()).trim();
  const apiQty = (await lib.api('GET', `/api/kitchen/extras/${cx.id}`, km)).extra.quantity;
  proof.check('Reduce to 3 → 204; the drawer\'s quantity = API', status204 === 204 && apiQty === 3 && uiQty.startsWith('3'), `${status204}; UI «${uiQty}», API ${apiQty}`);
  await proof.step(k, 'KM: reduce (client range, server cap, success)');
  const after = { list: await segmentTotal(), badge: (await lib.api('GET', '/api/kitchen/extras/badge', km)).needsAction };
  proof.check('W2 after the reduce the extra leaves «تحتاج إجراء»: list = badge, one fewer', after.list === after.badge && after.list === before.list - 1, `list ${after.list}, badge ${after.badge}`);
  const tabWords = await latinWords(kp, 'main', { allow: [] });
  proof.check('Arabic-only on the tab', tabWords.length === 0, tabWords.join(', ') || 'none');
  await proof.step(k, 'KM: needs action resolved');

  // ── search: a KXR number → its drawer ──────────────────────────────────────────────────────────────────────────
  await visit(kp, '/home');
  await kp.keyboard.press('Control+k');
  const sd = kp.locator('[data-testid="search-dialog"]');
  await sd.waitFor();
  await sd.locator('input').fill(cx.number);
  await sd.locator('[data-kind="production-extra"]').first().waitFor({ timeout: 10000 });
  await sd.locator('[data-kind="production-extra"]').first().click();
  await kp.waitForURL(/tab=extras/);
  await drawer(kp).locator('[data-testid="extra-status"]').waitFor({ timeout: 10000 });
  const title = (await drawer(kp).locator('h2').first().innerText()).trim();
  proof.check('Search: the KXR number opens its drawer on «المواد الإضافية»', title === cx.number && new URL(kp.url()).searchParams.get('open') === cx.id, `${new URL(kp.url()).pathname}${new URL(kp.url()).search}; title «${title}»`);
  await proof.step(k, 'KM: search → drawer');

  // ── the dashboard: the extras rows = the dashboard JSON ──────────────────────────────────────────────────────────
  await visit(kp, '/kitchen');
  await kp.locator('#app-shell-kitchen-scope').selectOption(f.ids.kitchen);
  await kp.locator('[data-testid="kt-todo"]').waitFor();
  const dash = await lib.api('GET', `/api/kitchen-dashboard?kitchenId=${f.ids.kitchen}`, km).catch(() => lib.api('GET', `/api/kitchen/dashboard?kitchenId=${f.ids.kitchen}`, km));
  const todo = (await kp.locator('[data-testid="kt-todo"]').innerText()).replace(/\s+/g, ' ');
  const pendOk = (dash.extrasPendingApproval ?? 0) === 0 ? !todo.includes('مواد إضافية بانتظار الاعتماد') : todo.includes(`${dash.extrasPendingApproval} مواد إضافية بانتظار الاعتماد`);
  const cancOk = (dash.extrasPurchaseCancelled ?? 0) === 0 ? !todo.includes('مواد إضافية أُلغي شراؤها') : todo.includes(`${dash.extrasPurchaseCancelled} مواد إضافية أُلغي شراؤها`);
  proof.check('Dashboard «ما يلزم الآن»: the extras counts = the dashboard JSON', pendOk && cancOk,
    `API pending ${dash.extrasPendingApproval}, cancelled ${dash.extrasPurchaseCancelled}, needing action ${(dash.extrasNeedingAction ?? []).length}`);
  await proof.step(k, 'KM: dashboard');
  await k.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
