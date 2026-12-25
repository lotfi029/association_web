// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('kxw4.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// KXW-4 live proof (docs/KITCHEN-EXTRAS-WEB-PLAN.md KXW-4 + review W8/W11/W13): the «إضافي» pill on Inventory's
// «طلبات المطابخ» and issue drawer (INV3-W: gone until the kitchen plan, WD3) and on Kitchen's requests list and drawer; the two extras settings (a changed limit
// changes the next preview; a percent over 100 never reaches the API); the extras report (totals = psql, the server's
// CSV downloaded); the R1 extras section = R1 JSON. Real /login, fresh KPROOF fixture, every step's /api/ statuses
// recorded (no 403, no 5xx) with the visible-GUID check.
import { readFile } from 'node:fs/promises';
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('kxw4');
const browser = await launch();
const body = (orderId, productId, quantity, planId, reasonCategory = 'RecipeShortfall') => ({
  productionOrderId: orderId, productId, quantity, reasonCategory, reasonText: 'طلب تجريبي KPROOF', charge: 'Production', planId,
});
const LIMIT = 'Kitchen.ExtraApprovalLimit';
const PERCENT = 'Kitchen.ExtraApprovalPercent';

try {
  const f = await chain();
  const { km, admin } = f.tokens;
  const rice = await f.product('أرز KXW4');
  const spice = await f.product('بهارات KXW4');
  // INV3-W: `storeReceipt` posts as the KitchenManager; V3 accepts no Kitchen.Store.* on an inventory document (C3, 403),
  // so the receipt into the kitchen's store is posted by the Admin (the inventory side).
  await f.receipt(f.ids.store, [[rice, 10, 100], [spice, 10, 40]], { token: f.tokens.admin });
  // INV3-W: no `toKitchen` (an issue to a kitchen is refused in V3 until the kitchen plan, WD3), so the released order
  // waits on its store request (AwaitingMaterials) instead of going Ready. An extra may be requested on any open order.
  const meal = await f.meal('أرز بالدجاج KXW4', [[rice, 10]]);
  const mealName = lib.sql1(`select "NameAr" from kit."Meals" where "Id"='${meal}'`);
  const plan = await f.plan([[meal, 10]]);
  await f.release(plan);
  const order = lib.sql1(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" l on l."Id"=o."PlanLineId" where l."PlanId"='${plan}'`);
  // INV3-W: was waitStatus(Ready) - the order is open (AwaitingMaterials, or Ready), which is all the extra needs.
  await lib.waitFor(() => lib.sql1(`select "Status" from kit."ProductionOrders" where "Id"='${order}' and "Status" in (4,5)`), 'KXW4 order open (AwaitingMaterials/Ready)');
  const x = await lib.api('POST', '/api/kitchen/extras', km, body(order, spice, 2, plan), [201]); // 80 → Approved, from the store
  const req = await lib.waitFor(() => lib.sql1(`select "Id"||'|'||"Number" from kit."MaterialRequests" where "SourceExtraId"='${x.id}' and "Status" in (2,3)`), 'extra request');
  const [reqId, reqNo] = req.split('|');
  const want = `إضافي · ${x.number} · ${mealName} · نقص في الوصفة`;
  log(`fixture ${f.tag}: ${x.number} ${x.status}; request ${reqNo}; want «${want}»`);

  // ── Storekeeper: «طلبات المطابخ» and the issue drawer ───────────────────────────────────────────────────────────
  // INV3-W: dropped - Inventory's «طلبات المطابخ» (/inventory/kitchen-requests) and the kitchen issue are gone in V3 until
  // the kitchen plan (WD3: no kitchen issue, `/api/inventory/kitchen-requests` removed). The «إضافي» pill is still proved
  // on Kitchen's own requests list and drawer below.
  void reqId;

  // ── KitchenManager: the Kitchen requests list and drawer ─────────────────────────────────────────────────────────
  const k = await login(browser, 'KitchenManager');
  await visit(k.page, '/kitchen/materials?tab=requests');
  await k.page.locator('#app-shell-kitchen-scope').selectOption(f.ids.kitchen);
  const kRow = k.page.locator('tr', { hasText: reqNo });
  await kRow.waitFor({ timeout: 15000 });
  const kPill = (await kRow.locator('[data-testid="request-extra-pill"]').innerText()).trim();
  await kRow.click();
  await k.page.locator('.ams-drawer [data-testid="request-extra-pill"]').waitFor({ timeout: 10000 });
  const kDrawerPill = (await k.page.locator('.ams-drawer [data-testid="request-extra-pill"]').innerText()).trim();
  proof.check('W8 Kitchen requests: the pill on the list row and in the drawer', kPill === want && kDrawerPill === want, `list «${kPill}», drawer «${kDrawerPill}»`);
  await proof.step(k, 'KitchenManager: requests list + drawer');
  await k.context.close();

  // ── Admin: the two settings (W11) — a changed limit changes the next preview; 101% never reaches the API ───────────
  const a = await login(browser, 'Admin');
  const previewOf = () => lib.api('POST', '/api/kitchen/extras/preview', km, { productionOrderId: order, productId: spice, quantity: 2, charge: 'Production', planId: plan });
  const setting = async (key, value) => {
    await visit(a.page, '/inventory/settings');
    const row = a.page.locator(`[data-setting="${key}"]`);
    await row.waitFor({ timeout: 15000 });
    await row.locator('input').fill(String(value));
    const mark = a.net.length;
    await row.getByRole('button', { name: 'حفظ' }).click();
    await a.page.waitForTimeout(1200);
    const puts = a.net.slice(mark).filter((c) => c.method === 'PUT' && c.path.startsWith('/api/inventory/settings/'));
    const err = await a.page.locator(`[data-setting="${key}"] + .inline-error`).innerText().catch(() => '');
    return { puts, err: err.trim() };
  };
  const original = lib.sql1(`select "Value" from inv."Settings" where "Key"='${LIMIT}'`);
  const before = await previewOf();
  const set50 = await setting(LIMIT, 50);
  const after50 = await previewOf();
  const restore = await setting(LIMIT, original);
  const afterRestore = await previewOf();
  proof.check(`W11 limit 50 → the next preview needs approval (80 > 50); back to ${original} → it does not`,
    !before.approvalRequired && set50.puts.length === 1 && set50.puts[0].status === 204 && after50.approvalRequired && after50.approvalReason === 'OverLimit' && restore.puts[0]?.status === 204 && !afterRestore.approvalRequired,
    `before ${before.approvalRequired}/${before.approvalReason}; PUT ${set50.puts.map((p) => p.status)}; after ${after50.approvalRequired}/${after50.approvalReason}; restored ${restore.puts.map((p) => p.status)} → ${afterRestore.approvalRequired}`);
  const p101 = await setting(PERCENT, 101);
  const labels = (await a.page.locator(`[data-setting="${LIMIT}"], [data-setting="${PERCENT}"]`).allInnerTexts()).join(' / ').replace(/\s+/g, ' ');
  proof.check('W11 percent 101 → «النسبة من 0 إلى 100.» and no PUT; both rows labelled in Arabic under «المطبخ»',
    p101.puts.length === 0 && p101.err === 'النسبة من 0 إلى 100.' && labels.includes('حد اعتماد المادة الإضافية') && labels.includes('نسبة اعتماد المادة الإضافية'),
    `PUTs ${p101.puts.length}, error «${p101.err}»; «${labels.slice(0, 160)}…»`);
  await proof.step(a, 'Admin: extras settings');

  // ── reports hub: the extras report's totals = psql; the CSV is the server's ─────────────────────────────────────
  await visit(a.page, '/reports?m=kitchen&r=extras');
  // A filter chosen in the row applies at once; the summary is read once the address holds it.
  await a.page.locator('[data-filter="kitchenId"] select').selectOption(f.ids.kitchen);
  await a.page.waitForURL((url) => url.searchParams.get('f.kitchenId') === f.ids.kitchen);
  await a.page.waitForLoadState('networkidle');
  await a.page.locator('[data-testid="report-summary"]').waitFor({ timeout: 15000 });
  const summary = (await a.page.locator('[data-testid="report-summary"]').innerText()).trim();
  const sqlRow = lib.sql1(`select count(*)||'|'||coalesce(sum("Quantity"),0) from kit."ProductionExtras" where "KitchenId"='${f.ids.kitchen}' and "Status"=2`);
  const [sqlCount, sqlQty] = sqlRow.split('|');
  proof.check('W13 the report totals (approved extras of the fixture kitchen) = psql', summary.startsWith(`${Number(sqlCount)} مادة إضافية · الكمية ${Number(sqlQty)}`), `UI «${summary}»; psql count ${sqlCount}, quantity ${sqlQty}`);
  const dl = a.page.waitForEvent('download');
  await a.page.getByRole('button', { name: 'تصدير CSV' }).click();
  const file = await (await dl).path();
  const csv = (await readFile(file, 'utf8')).replace(/^﻿/, '');
  const serverCsv = await (await fetch(`${process.env.AMS_API_URL ?? 'http://localhost:5280'}/api/kitchen-reports/extras?kitchenId=${f.ids.kitchen}&format=csv&export=true`, { headers: { Authorization: `Bearer ${admin}` } })).text();
  const head = csv.split(/\r?\n/)[0];
  proof.check('W13 «تصدير CSV» downloads the server\'s CSV (its Arabic header)', head === serverCsv.replace(/^﻿/, '').split(/\r?\n/)[0] && /[؀-ۿ]/.test(head), `«${head.slice(0, 120)}»`);
  const rWords = await latinWords(a.page, 'main', { allow: [] });
  proof.check('Arabic-only on the report', rWords.length === 0, rWords.join(', ') || 'none');
  await proof.step(a, 'Admin: extras report + CSV');

  // ── R1: the extras section = R1 JSON ──────────────────────────────────────────────────────────────────────────
  const r1 = await lib.api('GET', `/api/kitchen/reports/production/${order}`, km);
  await visit(a.page, `/kitchen/production/${order}/report`);
  await a.page.locator('[data-testid="r1-extras"]').waitFor({ timeout: 15000 }).catch(() => {});
  const rows = await a.page.locator('[data-testid="r1-extra-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-number')));
  proof.check('R1 «مواد إضافية» = R1 JSON (numbers)', JSON.stringify(rows) === JSON.stringify((r1.extras ?? []).map((e) => e.number)) && rows.includes(x.number),
    `UI ${rows.join(', ')}; JSON ${(r1.extras ?? []).map((e) => e.number).join(', ')}`);
  await proof.step(a, 'Admin: R1 extras section');
  await a.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
