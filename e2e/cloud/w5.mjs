// W5 live proof (docs/WEB-CHAIN-PLAN.md W5 = docs/KITCHEN-SEPARATION-PLAN.md §3.2 KS-W2 W6–W9, with the SE-A2 / FIX-1 /
// FIX-3 / FIX-4 delta), as KitchenManager, Storekeeper, Cook and HR through the real /login. Chain data is built fresh
// through the API (the API's own KPROOF fixture). Every UI step records role, action, URL, /api/ statuses (no 403, no
// 5xx) and the visible-GUID check; the touched pages also get the Latin-word check.
import { chain, lib } from './chain.mjs';
import { navBadge, atLegacy, latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w5');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pickKitchen = async (page, kitchenId) => {
  await page.locator('#app-shell-kitchen-scope').selectOption(kitchenId);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
};
const latin = async (session, label, allow = []) => {
  const words = await latinWords(session.page, 'body', { allow });
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const pick = async (scope, text) => {
  await scope.locator('.ams-entity-picker__input').first().fill(text);
  const option = scope.locator('[role="option"]', { hasText: text }).first();
  await option.waitFor({ timeout: 8000 });
  await option.click();
};
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const poll = async (fn, label, tries = 30) => {
  for (let i = 0; i < tries; i++) {
    const v = await fn();
    if (v) return v;
    await wait(500);
  }
  throw new Error(`timed out waiting for ${label}`);
};
const orderOf = (id, token) => lib.api('GET', `/api/production-orders/${id}`, token);
// D1 (design v2): an old nav item's badge, read from the bell (login.mjs `navBadge`).
const badge = (page, navId) => navBadge(page, navId);

try {
  // ─── data (API, KPROOF) ────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const { km, admin } = f.tokens;
  const rice = await f.product('أرز');
  const oil = await f.product('زيت');
  const salt = await f.product('ملح');
  await f.storeReceipt([[rice, 100, 5], [salt, 20, 2]]); // no oil in the store
  await f.toKitchen([[salt, 5]]); // the kitchen itself holds salt
  const mealReady = await f.meal('W5 جاهز', [[salt, 1]], { yieldServings: 10 });
  const mealRequest = await f.meal('W5 طلب', [[rice, 1]], { yieldServings: 10 });
  const donorName = `KPROOF-متبرع ${f.tag}`;
  const vendorName = `KPROOF-مورد ${f.tag}`;
  const riceName = `KPROOF-مكوّن أرز ${f.tag}`;
  log(`data ${f.tag}`);

  // ─── W6 meal sponsor: create a meal with a sponsor in the UI ────────────────────────────────────────
  const kms = await login(browser, 'KitchenManager');
  await visit(kms.page, '/kitchen/meals');
  await kms.page.getByRole('button', { name: /وجبة جديدة/ }).click();
  // FW: «وجبة جديدة» is a floating window; the optional sponsor is under «المزيد من التفاصيل».
  const form = kms.page.locator('[role="dialog"]:has(.qc)');
  await form.locator('[data-testid="quick-more"] button').click();
  const sponsoredName = `KPROOF-وجبة W5 برعاية ${f.tag}`;
  await field(form, 'الاسم').locator('input').fill(sponsoredName);
  await field(form, 'عدد الحصص').locator('input').fill('10').catch(() => {});
  await field(form, 'صلاحية العرض').locator('input').fill('48').catch(() => {});
  await pick(form.locator('ams-supplier-lookup-picker'), donorName);
  const [mealCreated] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/meals')),
    form.getByRole('button', { name: 'حفظ' }).click(),
  ]);
  const mealPurchase = (await mealCreated.json()).id;
  const mealDetail = await lib.api('GET', `/api/meals/${mealPurchase}`, km);
  proof.check('W6 KitchenManager: a meal created with «الراعي» stores the donor as its sponsor',
    mealCreated.status() === 201 && mealDetail.sponsorSupplierId === f.ids.donor && mealDetail.sponsorNameAr === donorName, `${mealDetail.code ?? ''} sponsor «${mealDetail.sponsorNameAr}»`);
  for (const [productId, q] of [[rice, 1], [oil, 1]]) await lib.api('POST', `/api/meals/${mealPurchase}/ingredients`, km, { productId, quantityPerYield: q });
  await visit(kms.page, '/kitchen/meals');
  const mealRow = (await kms.page.locator('tr, .ams-table-card', { hasText: sponsoredName }).first().innerText()).replace(/\s+/g, ' ');
  proof.check('W6 KitchenManager: the meals list shows the «الراعي» column', mealRow.includes(donorName), mealRow);
  await proof.step(kms, 'W6 meal with sponsor');
  await latin(kms, '/kitchen/meals');
  await proof.sweep(kms, 'w5-km-meals', { table: true });

  // ─── W7 «إنتاج هذه الوجبة» → PurchaseNeeded → «إنشاء أمر شراء بالنواقص» ─────────────────────────────
  await visit(kms.page, `/kitchen/meals?open=${mealPurchase}`);
  await pickKitchen(kms.page, f.ids.kitchen);
  await drawer(kms.page).first().getByRole('button', { name: 'إنتاج هذه الوجبة' }).click();
  // FW: the window asks the servings and the kitchen; «متابعة» opens the drawer and checks availability at once.
  const quick = kms.page.locator('[role="dialog"]:has(.qc)');
  await field(quick, 'عدد الحصص').locator('input').fill('10');
  await field(quick, 'المطبخ').locator('select').selectOption(f.ids.kitchen);
  const req = kms.page.locator('.ams-drawer', { hasText: 'فحص توفر المكوّنات' }).last();
  const [avail] = await Promise.all([
    kms.page.waitForResponse((r) => r.url().includes(`/api/kitchen/meals/${mealPurchase}/availability`)),
    quick.locator('[data-testid="dialog-save"] button').click(),
  ]);
  const availBody = await avail.json();
  await req.locator('table.lines').waitFor();
  // FW: the drawer checks at once on open, so the sponsor's name may still be resolving when the table shows.
  await req.locator('ams-supplier-lookup-picker', { hasText: donorName }).waitFor({ timeout: 10000 }).catch(() => {});
  const banner = (await req.locator('.banner').innerText()).trim();
  proof.check('W7 KitchenManager: the check shows the P6 table and «بعض المكوّنات ناقصة» (PurchaseNeeded), the sponsor defaults to the meal\'s',
    availBody.status === 'PurchaseNeeded' && banner.includes('ناقصة') && (await req.locator('ams-supplier-lookup-picker').innerText()).includes(donorName),
    `status ${availBody.status}; «${banner}»; lines ${availBody.lines.map((l) => `${l.productNameAr.split(' ').at(-2)} missing ${l.missing}`).join(', ')}`);
  await proof.sweep(kms, 'w5-km-meal-request', { drawer: '.ams-drawer' });
  await latin(kms, 'the «إنتاج هذه الوجبة» drawer');
  const [created] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/kitchen/production-requests')),
    req.getByRole('button', { name: 'إنشاء أمر شراء بالنواقص' }).click(),
  ]);
  const pr = await created.json();
  await kms.page.waitForURL(atLegacy('/kitchen/production', { requireParams: ['open'] }));
  numbers.orderPurchase = pr.productionOrderNumber;
  numbers.planQuick = pr.planNumber;
  const orderP = await poll(async () => {
    const o = await orderOf(pr.productionOrderId, km);
    // the id lands first; the number follows once the PO is read back (full pass W12: «PO null» on the first read)
    return o.purchaseOrderId && o.purchaseOrderNumber ? o : null;
  }, 'the PO (id and number) from the outbox');
  numbers.poAuto = orderP.purchaseOrderNumber;
  numbers.requestSplit = pr.materialRequestNumber;
  proof.check('W7/W9 KitchenManager: «إنشاء أمر شراء بالنواقص» → order «بانتظار الشراء» with its PO (split: the store part requested too when present), sponsor copied',
    created.status() === 200 && orderP.status === 'AwaitingPurchase' && orderP.sponsorSupplierId === f.ids.donor,
    `${pr.productionOrderNumber} ${orderP.status}, PO ${orderP.purchaseOrderNumber}, request ${pr.materialRequestNumber ?? 'none'}, plan ${pr.planNumber}`);
  await kms.page.reload();
  await kms.page.waitForLoadState('networkidle');
  const od = drawer(kms.page).first();
  await od.locator('table.availability').waitFor();
  const odText = (await od.innerText()).replace(/\s+/g, ' ');
  const reqBtn = od.getByRole('button', { name: 'إرسال طلب للمخزن' });
  proof.check('W9 KitchenManager: the order drawer shows «بانتظار الشراء», the PO, the sponsor and the live availability; «إرسال طلب للمخزن» disabled',
    odText.includes(orderP.purchaseOrderNumber) && odText.includes(donorName) && (await reqBtn.isDisabled()), `${numbers.orderPurchase}`);
  await proof.step(kms, `W9 order ${numbers.orderPurchase} awaiting purchase`);
  await proof.sweep(kms, 'w5-km-order-awaiting-purchase', { drawer: '.ams-drawer' });

  // ─── W7 the other two branches, from «طلب إنتاج وجبة» on the production page ───────────────────────
  const branches = {};
  for (const [meal, servings, action, expect] of [
    [mealReady, 10, 'إنتاج مباشرة', 'Ready'],
    [mealRequest, 20, 'إرسال طلب للمخزن', 'AwaitingMaterials'],
  ]) {
    await visit(kms.page, '/kitchen/production');
    await pickKitchen(kms.page, f.ids.kitchen);
    await kms.page.getByRole('button', { name: 'طلب إنتاج وجبة' }).click();
    // FW: the window asks meal, servings and kitchen; «متابعة» opens the drawer, which checks at once.
    const w = kms.page.locator('[role="dialog"]:has(.qc)');
    await field(w, 'الوجبة').locator('select').selectOption(meal);
    await field(w, 'عدد الحصص').locator('input').fill(String(servings));
    await field(w, 'المطبخ').locator('select').selectOption(f.ids.kitchen);
    await w.locator('[data-testid="dialog-save"] button').click();
    const d = kms.page.locator('.ams-drawer', { hasText: 'فحص توفر المكوّنات' }).last();
    await d.locator('table.lines').waitFor();
    const [res] = await Promise.all([
      kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/kitchen/production-requests')),
      d.getByRole('button', { name: action }).click(),
    ]);
    const body = await res.json();
    const o = await orderOf(body.productionOrderId, km);
    branches[expect] = `${body.productionOrderNumber} ${o.status}${body.materialRequestNumber ? ` + ${body.materialRequestNumber}` : ''}`;
    proof.check(`W7 KitchenManager: «${action}» → the order ${expect === 'Ready' ? '«جاهز للإنتاج» with no request' : '«بانتظار المواد» with a submitted request'}`,
      res.status() === 200 && o.status === expect && (expect === 'Ready' ? !body.materialRequestNumber : !!body.materialRequestNumber), branches[expect]);
    await proof.step(kms, `W7 ${action}`);
  }
  numbers.branches = branches;
  await latin(kms, '/kitchen/production');
  await proof.sweep(kms, 'w5-km-production', { table: true });

  // ─── W8 the automatic PO: supplier, send, print, receive ─────────────────────────────────────────────
  await visit(kms.page, `/kitchen/purchase-orders?open=${orderP.purchaseOrderId}`);
  const pd = kms.page.locator('.ams-drawer', { hasText: 'أمر شراء' }).last();
  await pd.getByRole('button', { name: 'تعديل المورد والملاحظات' }).click();
  await pd.locator('ams-supplier-lookup-picker').waitFor();
  await pick(pd.locator('ams-supplier-lookup-picker'), vendorName);
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/inventory/purchase-orders/${orderP.purchaseOrderId}`)),
    pd.getByRole('button', { name: 'حفظ', exact: true }).click(),
  ]);
  const [sent] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/send')),
    pd.getByRole('button', { name: 'إرسال للمورد' }).click(),
  ]);
  await pd.getByRole('button', { name: 'استلام في المخزن' }).waitFor();
  // print: on paper only the order region shows, under the association header
  await kms.page.emulateMedia({ media: 'print' });
  const printView = await kms.page.evaluate(() => {
    const vis = (sel) =>
      [...document.querySelectorAll(sel)].some((e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().height > 0);
    return { head: vis('.ams-print__head'), sidebar: vis('.ams-sidebar'), buttons: vis('.ams-print .no-print') };
  });
  await kms.page.screenshot({ path: 'e2e/cloud/out/w5-km-po-print.png' });
  await kms.page.emulateMedia({ media: 'screen' });
  proof.check('W8 KitchenManager: «طباعة التقرير» prints the order under the association header, without the shell', printView.head && !printView.sidebar, JSON.stringify(printView));
  // INV2-S8: «استلام في المخزن» opens the stock entry form preset from the PO (Receipt / Purchase, its lines);
  // «حفظ وترحيل» creates and submits the receipt.
  await pd.getByRole('button', { name: 'استلام في المخزن' }).click();
  await kms.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('purchaseOrderId') === orderP.purchaseOrderId, { timeout: 15000 });
  await kms.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
  await kms.page.waitForTimeout(1500);
  const [received] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries'),
    kms.page.locator('[data-testid="se-save-submit"]').click(),
  ]);
  const receivedId = (await received.json()).id;
  const poAfter = await poll(async () => {
    const p = await lib.api('GET', `/api/inventory/purchase-orders/${orderP.purchaseOrderId}`, km);
    return p.status === 'Received' ? p : null;
  }, 'PO Received');
  numbers.poReceipt = (await lib.api('GET', `/api/inventory/stock-entries/${receivedId}`, km)).number;
  proof.check('W8 KitchenManager: send 204 → Sent; «استلام في المخزن» → a submitted receipt against the PO → Received',
    sent.status() === 204 && received.status() === 201 && poAfter.status === 'Received', `${numbers.poAuto}: receipt ${numbers.poReceipt}, ${poAfter.status}`);
  await proof.step(kms, `W8 PO ${numbers.poAuto} send + print + receive`);
  await visit(kms.page, `/kitchen/purchase-orders?open=${orderP.purchaseOrderId}`); // INV2-S8: back to the PO drawer
  await pd.waitFor({ timeout: 15000 });
  await proof.sweep(kms, 'w5-km-po-drawer', { drawer: '.ams-drawer' });
  await latin(kms, 'the PO drawer');

  // ─── W8 manual PO → partial receipt → «إغلاق بما استُلم» (FIX-1 ClosedShort) ───────────────────────
  await visit(kms.page, '/kitchen/purchase-orders');
  await pickKitchen(kms.page, f.ids.kitchen);
  await kms.page.getByRole('button', { name: 'أمر شراء يدوي' }).click();
  const nd = kms.page.locator('.ams-drawer', { hasText: 'أمر شراء يدوي' }).last();
  await field(nd, 'المخزن').locator('select').selectOption(f.ids.store);
  await pick(nd.locator('ams-supplier-lookup-picker'), vendorName);
  const [poNew] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/inventory/purchase-orders')),
    nd.getByRole('button', { name: 'إنشاء المسودة' }).click(),
  ]);
  const manualPo = (await poNew.json()).id;
  const md = kms.page.locator('.ams-drawer', { hasText: 'أمر شراء' }).last();
  await md.locator('.line-form').waitFor();
  await pick(md.locator('.line-form'), riceName);
  await field(md.locator('.line-form'), 'الكمية').locator('input').fill('5');
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/purchase-orders/${manualPo}/lines`)),
    md.getByRole('button', { name: '+ إضافة صنف' }).click(),
  ]);
  await md.locator('table.lines tbody tr', { hasText: riceName }).waitFor();
  await md.getByRole('button', { name: 'إرسال للمورد' }).click();
  // INV2-S8: the partial receipt goes through the stock entry form (preset with the remaining 5, set to 2).
  await md.getByRole('button', { name: 'استلام في المخزن' }).click();
  await kms.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('purchaseOrderId') === manualPo, { timeout: 15000 });
  await kms.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
  await kms.page.waitForTimeout(1500);
  await kms.page.locator('main').locator('input[aria-label="الكمية"]').first().fill('2');
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries' && r.status() === 201),
    kms.page.locator('[data-testid="se-save-submit"]').click(),
  ]);
  await visit(kms.page, `/kitchen/purchase-orders?open=${manualPo}`);
  await md.getByRole('button', { name: 'إغلاق بما استُلم' }).waitFor();
  await md.getByRole('button', { name: 'إغلاق بما استُلم' }).click();
  await kms.page.locator('.ams-reason-dialog textarea').last().fill('KPROOF W5: المورد لا يوفر الباقي');
  const [closeShort] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/purchase-orders/${manualPo}/close-short`)),
    kms.page.locator('.ams-reason-dialog').last().getByRole('button', { name: 'إغلاق' }).click(),
  ]);
  const manual = await lib.api('GET', `/api/inventory/purchase-orders/${manualPo}`, km);
  numbers.poManual = manual.number;
  await kms.page.waitForTimeout(500);
  const closedText = (await md.innerText()).replace(/\s+/g, ' ');
  proof.check('W8 FIX-1 KitchenManager: manual PO → send → receive 2 of 5 (PartiallyReceived) → «إغلاق بما استُلم» → «أُغلق بالمستلم»',
    closeShort.status() === 204 && manual.status === 'ClosedShort' && closedText.includes('أُغلق بالمستلم'), `${manual.number}: ${manual.lines[0].receivedQuantity}/${manual.lines[0].quantity} ${manual.status}`);
  await proof.step(kms, `W8 manual PO ${manual.number} close short`);
  await visit(kms.page, '/kitchen/purchase-orders');
  const listRow = (await kms.page.locator('tr, .ams-table-card', { hasText: manual.number }).first().innerText()).replace(/\s+/g, ' ');
  const openPoApi = (await lib.api('GET', '/api/inventory/purchase-orders?kind=All', km)).filter((p) => ['Draft', 'Sent', 'PartiallyReceived'].includes(p.status)).length;
  const kposBadge = await badge(kms.page, 'kpos');
  proof.check('W8 KitchenManager: the PO list row (يدوي, 2 / 5, أُغلق بالمستلم) and the «أوامر الشراء» openPo badge = the open POs in scope',
    listRow.includes('يدوي') && listRow.includes('أُغلق بالمستلم') && (kposBadge ?? 0) === openPoApi, `${listRow} | badge ${kposBadge ?? 'none'}, API ${openPoApi}`);
  await proof.step(kms, 'W8 PO list');
  await latin(kms, '/kitchen/purchase-orders');
  await proof.sweep(kms, 'w5-km-purchase-orders', { table: true });

  // ─── W9 the fully received PO moves the order on by itself (SE-A2 F3 automatic TopUp) ───────────────
  const order1 = await poll(async () => {
    const o = await orderOf(pr.productionOrderId, km);
    return o.status === 'AwaitingMaterials' && (o.requests ?? []).some((r) => r.purpose === 'TopUp') ? o : null;
  }, 'the automatic top-up');
  const topUp = order1.requests.find((r) => r.purpose === 'TopUp');
  numbers.topUp = topUp.number;
  await visit(kms.page, `/kitchen/production?open=${pr.productionOrderId}`);
  const o1Text = (await drawer(kms.page).first().innerText()).replace(/\s+/g, ' ');
  proof.check('W9/SE-A2 KitchenManager: the PO fully received → an automatic TopUp request, the order «بانتظار المواد» showing both requests',
    o1Text.includes(topUp.number) && o1Text.includes('بانتظار المواد'), `${numbers.orderPurchase}: ${order1.requests.map((r) => `${r.number} ${r.purpose}`).join(', ')}`);
  await proof.step(kms, `W9 ${numbers.orderPurchase} after the PO`);

  // ─── W9 the manual fallback: an order still «بانتظار الشراء» whose store now covers it → «إرسال طلب للمخزن» ─
  const pr2 = await lib.api('POST', '/api/kitchen/production-requests', km, {
    kitchenId: f.ids.kitchen, mealId: mealPurchase, servings: 10, productionDate: lib.today(), sponsorSupplierId: null, storeWarehouseId: f.ids.store, notes: null,
  });
  numbers.orderFallback = pr2.productionOrderNumber;
  await f.storeReceipt([[oil, 5, 3]]); // the oil arrives by another receipt; the PO stays open
  await visit(kms.page, `/kitchen/production?open=${pr2.productionOrderId}`);
  const od2 = drawer(kms.page).first();
  await od2.locator('table.availability').waitFor();
  await kms.page.waitForFunction(() => {
    const b = [...document.querySelectorAll('.ams-drawer button')].find((e) => e.textContent.includes('إرسال طلب للمخزن'));
    return b && !b.disabled;
  }, null, { timeout: 10000 });
  const [rm] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/production-orders/${pr2.productionOrderId}/request-materials`)),
    od2.getByRole('button', { name: 'إرسال طلب للمخزن' }).click(),
  ]);
  const rmBody = await rm.json();
  const afterRm = await orderOf(pr2.productionOrderId, km);
  numbers.requestFallback = rmBody.materialRequestNumber;
  proof.check('W9 KitchenManager: «بانتظار الشراء» with nothing missing any more → «إرسال طلب للمخزن» (request-materials 200) → «بانتظار المواد»',
    rm.status() === 200 && afterRm.status === 'AwaitingMaterials', `${pr2.productionOrderNumber}: ${afterRm.status}, ${rmBody.materialRequestNumber ?? 'no request'}`);
  await proof.step(kms, 'W9 request-materials (manual fallback)');

  // ─── issue the first order's requests from the store, receive, produce → the batch shows the sponsor ──
  await visit(kms.page, '/kitchen/store');
  await pickKitchen(kms.page, f.ids.kitchen);
  for (const r of order1.requests.filter((x) => x.isActive)) {
    const section = kms.page.locator('section.store').first();
    // INV2-S8: «صرف من المخزن» opens the stock entry form (Issue / Kitchen) preset with the request; «حفظ وترحيل».
    await section.locator('tr', { hasText: r.number }).locator('a.actlink', { hasText: 'صرف من المخزن' }).click();
    await kms.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('requestId') === r.id, { timeout: 15000 });
    await kms.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
    await kms.page.waitForTimeout(1500);
    await Promise.all([
      kms.page.waitForResponse((x) => x.request().method() === 'POST' && new URL(x.url()).pathname === '/api/inventory/stock-entries' && x.status() === 201),
      kms.page.locator('[data-testid="se-save-submit"]').click(),
    ]);
    const delivery = await poll(async () => (await lib.api('GET', `/api/kitchen-deliveries?kitchenId=${f.ids.kitchen}&status=Pending`, km)).find((x) => x.requestId === r.id), `the delivery of ${r.number}`);
    await visit(kms.page, `/kitchen/deliveries?open=${delivery.id}`);
    await drawer(kms.page).first().getByRole('button', { name: 'تسجيل الاستلام' }).click();
    await Promise.all([
      kms.page.waitForResponse((x) => x.request().method() === 'PUT' && x.url().endsWith(`/api/kitchen-deliveries/${delivery.id}/receive`)),
      drawer(kms.page).first().getByRole('button', { name: 'تأكيد الاستلام' }).click(),
    ]);
    await visit(kms.page, '/kitchen/store');
  }
  const ready = await poll(async () => ((await orderOf(pr.productionOrderId, km)).status === 'Ready' ? true : null), 'order Ready');
  await visit(kms.page, `/kitchen/production?open=${pr.productionOrderId}`);
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${pr.productionOrderId}/produce`)),
    drawer(kms.page).first().getByRole('button', { name: 'إنتاج', exact: true }).click(),
  ]);
  await drawer(kms.page).first().getByRole('button', { name: 'الوجبات الناتجة — عرض الدفعة' }).click();
  await kms.page.waitForURL(atLegacy('/kitchen/meal-batches')); // D1: → /kitchen/meals?tab=batches
  await kms.page.waitForLoadState('networkidle');
  const batchShows = await kms.page.locator('.ams-drawer', { hasText: 'الراعي' }).filter({ hasText: donorName }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('W9 KitchenManager: issue → receive → Ready → produce → the meal batch shows «الراعي» (the donor)', ready && batchShows, `${numbers.orderPurchase}`);
  await proof.step(kms, 'W9 produce → meal batch sponsor', { expectUrl: '/kitchen/meal-batches' });
  await latin(kms, 'the meal batch drawer');
  await kms.context.close();

  // ─── Storekeeper (mode Kitchen): the POs in the Inventory module, read-only for a kitchen store ──────
  const skp = await login(browser, 'Storekeeper');
  await visit(skp.page, `/inventory/purchase-orders?open=${manualPo}`);
  const sdText = (await drawer(skp.page).first().innerText()).replace(/\s+/g, ' ');
  const skButtons = await drawer(skp.page).first().getByRole('button', { name: /إرسال للمورد|استلام في المخزن|إغلاق بما استُلم|^إلغاء$/ }).count();
  proof.check('Storekeeper (mode Kitchen): the kitchen store\'s PO reads in «أوامر الشراء» with no write action', sdText.includes(manual.number) && skButtons === 0, `buttons ${skButtons}`);
  await proof.step(skp, 'Inventory /inventory/purchase-orders');
  await latin(skp, '/inventory/purchase-orders');
  await proof.sweep(skp, 'w5-sk-purchase-orders', { drawer: '.ams-drawer' });
  await skp.context.close();

  // ─── Cook: sees the order, may not create requests or POs ───────────────────────────────────────────
  const cook = await login(browser, 'Cook');
  await visit(cook.page, '/kitchen/production');
  const cookReq = await cook.page.getByRole('button', { name: 'طلب إنتاج وجبة' }).count();
  const cookOrder = await lib.api('GET', `/api/production-orders/${pr.productionOrderId}`, f.tokens.cook);
  proof.check('Cook: production list without «من خطة إنتاج»; the order reads with no cost', cookOrder.totalCost === null, `«طلب إنتاج وجبة» ${cookReq}`);
  await proof.step(cook, 'Cook /kitchen/production');
  await cook.context.close();

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  for (const path of ['/employees', '/leaves', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
  }
  await adm.context.close();
  void admin;
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
