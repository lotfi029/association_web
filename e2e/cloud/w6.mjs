// W6 live proof (docs/WEB-CHAIN-PLAN.md W6 = docs/KITCHEN-SEASONS-PLAN.md §7 SE-W W1–W5, with the FIX-1/2/4 delta), as
// KitchenManager and Cook through the real /login: the full season life on its own KPROOF kitchen — no season (banner,
// no create buttons) → create → activate (header) → sponsors → plan → split release → PO → receive → top-up → produce →
// R1 → close check → resolve → close (inactive kitchen) → R2 frozen + letters. Every UI step records role, action, URL,
// /api/ statuses (no 403, no 5xx) and the visible-GUID check; the touched pages get the Latin-word check.
import { chain, lib } from './chain.mjs';
import { atLegacy, latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w6');
const browser = await launch();
const numbers = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const drawer = (page) => page.locator('.ams-drawer').first();
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const pickKitchen = async (page, kitchenId) => {
  await page.locator('#app-shell-kitchen-scope').selectOption(kitchenId);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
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
const poll = async (fn, label, tries = 40) => {
  for (let i = 0; i < tries; i++) {
    const v = await fn();
    if (v) return v;
    await wait(500);
  }
  throw new Error(`timed out waiting for ${label}`);
};
const headerSeason = async (page) => (await page.locator('[data-testid="active-season"]').innerText().catch(() => '')).trim();

try {
  // ─── data (API, KPROOF): a kitchen of its own with its store, staffed, with NO season ──────────────
  const f = await chain();
  const { admin } = f.tokens;
  const tag = f.tag;
  const K = (await lib.api('POST', '/api/kitchens', admin, { nameAr: `KPROOF-مطبخ W6 ${tag}`, nameEn: null, location: null })).id;
  for (const u of [f.users.km, f.users.cook]) await lib.api('POST', `/api/kitchens/${K}/staff`, admin, { employeeId: u.id });
  const W = (await lib.api('POST', '/api/inventory/warehouses', admin, { code: `KPR-W6-${tag}`, nameAr: `KPROOF-مخزن W6 ${tag}`, nameEn: null, warehouseType: 'Main', address: null, notes: 'KPROOF W6', kitchenId: K })).id;
  const km = await lib.userToken(admin, f.users.km);
  const kitchenName = `KPROOF-مطبخ W6 ${tag}`;
  const seasonName = `KPROOF-موسم W6 ${tag}`;
  const donorName = `KPROOF-متبرع ${tag}`;
  log(`data ${tag}: kitchen ${kitchenName}, store KPR-W6-${tag}`);

  // ─── W1: no season → the banner, no create buttons, the header says so ─────────────────────────────
  const kms = await login(browser, 'KitchenManager');
  await visit(kms.page, '/kitchen/plans');
  await pickKitchen(kms.page, K);
  const banner0 = (await kms.page.locator('[data-testid="season-banner"]').innerText().catch(() => '')).trim();
  const newPlanBtn0 = await kms.page.getByRole('button', { name: 'خطة جديدة' }).count();
  const header0 = await headerSeason(kms.page);
  proof.check('W1 KitchenManager: no Active season → «لا يوجد موسم نشط — أنشئ موسمًا أو فعّله», no «خطة جديدة», the header says «لا يوجد موسم نشط»',
    banner0.includes('لا يوجد موسم نشط') && newPlanBtn0 === 0 && header0 === 'لا يوجد موسم نشط', `banner «${banner0}», buttons ${newPlanBtn0}, header «${header0}»`);
  await proof.step(kms, 'W1 plans without a season');

  // ─── W1: create → activate in the UI ────────────────────────────────────────────────────────────────
  await visit(kms.page, '/kitchen/seasons');
  await kms.page.getByRole('button', { name: 'موسم جديد' }).click();
  const form = kms.page.locator('ams-card', { hasText: 'موسم جديد' }).first();
  await field(form, 'المطبخ').locator('select').selectOption(K);
  await field(form, 'الاسم').locator('input').fill(seasonName);
  await field(form, 'من').locator('input').fill(lib.today());
  await field(form, 'إلى').locator('input').fill(lib.dayOffset(45));
  const [created] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/kitchen/seasons')),
    form.getByRole('button', { name: 'إنشاء الموسم' }).click(),
  ]);
  const S = (await created.json()).id;
  const sd = drawer(kms.page);
  await sd.getByRole('button', { name: 'تفعيل الموسم' }).waitFor();
  await latin(kms, 'the season drawer (Planned)');
  const [activated] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/kitchen/seasons/${S}/activate`)),
    sd.getByRole('button', { name: 'تفعيل الموسم' }).click(),
  ]);
  const seasonAfter = await lib.api('GET', `/api/kitchen/seasons/${S}`, km);
  numbers.season = seasonAfter.code;
  await kms.page.waitForTimeout(800);
  const header1 = await headerSeason(kms.page);
  proof.check('W1 KitchenManager: «موسم جديد» 201 (مخطط) → «تفعيل الموسم» 204 → Active; the header shows «الموسم: …»',
    created.status() === 201 && activated.status() === 204 && seasonAfter.status === 'Active' && header1.includes(seasonName), `${seasonAfter.code} ${seasonAfter.status}; header «${header1}»`);
  await proof.step(kms, `W1 season ${seasonAfter.code} create + activate`);
  await proof.sweep(kms, 'w6-km-season-drawer', { drawer: '.ams-drawer' });

  // ─── W2: sponsors tab ───────────────────────────────────────────────────────────────────────────────
  await sd.getByRole('tab', { name: 'الرعاة' }).click();
  const lf = sd.locator('.line-form');
  await lf.waitFor();
  await pick(lf.locator('ams-supplier-lookup-picker'), donorName);
  await field(lf, 'الدور').locator('select').selectOption('Main');
  await field(lf, 'المساهمة').locator('input').fill('دعم وجبات الموسم');
  await field(lf, 'التعهد').locator('input').fill('1500');
  const [spAdd] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/kitchen/seasons/${S}/sponsors`)),
    lf.getByRole('button', { name: 'إضافة راعٍ' }).click(),
  ]);
  const spRow = sd.locator('tbody tr', { hasText: donorName });
  await spRow.waitFor();
  const spText = (await spRow.innerText()).replace(/\s+/g, ' ');
  proof.check('W2 KitchenManager: «إضافة راعٍ» → the sponsor row with role «راعٍ رئيسي» and pledge 1,500.00', spAdd.status() === 201 && spText.includes('راعٍ رئيسي') && /1,?500\.00/.test(spText), spText);
  await proof.step(kms, 'W2 season sponsor');
  await latin(kms, 'the season sponsors tab');
  await visit(kms.page, '/kitchen/plans');
  const banner1 = await kms.page.locator('[data-testid="season-banner"]').count();
  const newPlanBtn1 = await kms.page.getByRole('button', { name: 'خطة جديدة' }).count();
  proof.check('W1 KitchenManager: with the season Active the banner is gone and «خطة جديدة» is back', banner1 === 0 && newPlanBtn1 === 1, `banner ${banner1}, buttons ${newPlanBtn1}`);
  await proof.step(kms, 'W1 plans with a season');

  // ─── the chain on this kitchen (API): donated goods in the store, a meal with a sponsor, a plan ───────
  const D = await f.product('تبرع W6');
  const E = await f.product('زيت W6');
  const rc = (await lib.api('POST', '/api/inventory/receipts', km, { supplierId: f.ids.donor, warehouseId: W, contributionKindId: f.ids.goods, receiptDate: lib.today(), referenceNumber: `KPROOF-${tag}`, notes: 'KPROOF W6' })).id;
  await lib.api('POST', `/api/inventory/receipts/${rc}/items`, km, { productId: D, quantity: 10, batchNumber: null, expiryDate: null, unitValue: null, notes: null });
  await lib.api('POST', `/api/inventory/receipts/${rc}/items`, km, { productId: E, quantity: 2, batchNumber: null, expiryDate: null, unitValue: 4, notes: null });
  await lib.api('PUT', `/api/inventory/receipts/${rc}/confirm`, km, undefined, [204]);
  const M = (await lib.api('POST', '/api/meals', km, { nameAr: `KPROOF-وجبة W6 ${tag}`, nameEn: null, yieldServings: 10, shelfLifeHours: 48, sponsorSupplierId: f.ids.donor })).id;
  await lib.api('POST', `/api/meals/${M}/ingredients`, km, { productId: D, quantityPerYield: 1 });
  await lib.api('POST', `/api/meals/${M}/ingredients`, km, { productId: E, quantityPerYield: 0.4 });
  const P = (await lib.api('POST', '/api/production-plans', km, { kitchenId: K, planDate: lib.today() })).id;
  await lib.api('POST', `/api/production-plans/${P}/lines`, km, { mealId: M, plannedServings: 100 });
  numbers.plan = (await lib.api('GET', `/api/production-plans/${P}`, km)).number;

  // ─── W3: the release preview shows the split, the release does both ───────────────────────────────
  await visit(kms.page, '/kitchen/production');
  await kms.page.getByRole('button', { name: 'من خطة إنتاج' }).click();
  const rel = drawer(kms.page).locator('section.plan', { hasText: numbers.plan });
  await rel.locator('th', { hasText: 'يُشترى (أمر شراء)' }).waitFor({ timeout: 10000 });
  const eRow = (await rel.locator('tbody tr', { hasText: 'زيت W6' }).innerText()).replace(/\s+/g, ' ');
  proof.check('W3 KitchenManager: the release preview splits the shortfall into «يُطلب من مخزن المطبخ الآن» and «يُشترى (أمر شراء)»', /\b4\b.*\b2\b.*\b2\b/.test(eRow), eRow);
  await proof.sweep(kms, 'w6-km-release-split', { drawer: '.ams-drawer' });
  const [relRes] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/production-plans/${P}/release`)),
    rel.getByRole('button', { name: 'اعتماد وتحويل إلى أوامر إنتاج' }).click(),
  ]);
  const relBody = await relRes.json();
  const relToast = (await kms.page.locator('.ams-toast', { hasText: 'أمر إنتاج' }).first().innerText()).replace(/\s+/g, ' ');
  numbers.request = relBody.materialRequestNumber;
  proof.check('W3 KitchenManager: release 200 → a request for what the store holds AND a purchase order for the rest; the toast names both',
    relRes.status() === 200 && relBody.materialRequestId && relBody.purchaseOrderId && relToast.includes(relBody.materialRequestNumber) && relToast.includes('أمر شراء'), `«${relToast}»`);
  await proof.step(kms, `W3 split release ${numbers.plan}`);
  const orderId = relBody.orderIds[0];

  // ─── PO → receive → the automatic top-up; issue + receive (API) ─────────────────────────────────────
  const PO = relBody.purchaseOrderId;
  await poll(async () => (await lib.api('GET', `/api/inventory/purchase-orders/${PO}`, km).catch(() => null)) ?? null, 'the PO');
  await lib.api('PUT', `/api/inventory/purchase-orders/${PO}`, km, { warehouseId: W, supplierId: f.ids.vendor, notes: 'KPROOF W6' }, [204]);
  await lib.api('PUT', `/api/inventory/purchase-orders/${PO}/send`, km, undefined, [204]);
  const poRc = (await lib.api('POST', '/api/inventory/receipts', km, { supplierId: f.ids.vendor, warehouseId: W, contributionKindId: f.ids.goods, receiptDate: lib.today(), referenceNumber: null, notes: null, purchaseOrderId: PO })).id;
  await lib.api('POST', `/api/inventory/receipts/${poRc}/items`, km, { productId: E, quantity: 2, batchNumber: null, expiryDate: null, unitValue: 5, notes: null });
  await lib.api('PUT', `/api/inventory/receipts/${poRc}/confirm`, km, undefined, [204]);
  numbers.po = (await lib.api('GET', `/api/inventory/purchase-orders/${PO}`, km)).number;
  const withTopUp = await poll(async () => {
    const o = await lib.api('GET', `/api/production-orders/${orderId}`, km);
    return (o.requests ?? []).some((r) => r.purpose === 'TopUp') ? o : null;
  }, 'the top-up');
  numbers.order = withTopUp.number;
  numbers.topUp = withTopUp.requests.find((r) => r.purpose === 'TopUp').number;
  for (const r of withTopUp.requests.filter((x) => x.isActive)) {
    const lines = (await lib.api('GET', `/api/material-requests/${r.id}`, km)).lines;
    const iss = (await lib.api('POST', '/api/inventory/kitchen-issues', km, { warehouseId: W, kitchenId: K, requestId: r.id })).id;
    for (const l of lines) if (l.requestedQty - l.issuedQty > 0) await lib.api('POST', `/api/inventory/kitchen-issues/${iss}/items`, km, { productId: l.productId, quantity: l.requestedQty - l.issuedQty, overrideBatchId: null });
    await lib.api('PUT', `/api/inventory/kitchen-issues/${iss}/confirm`, km, undefined, [204]);
    const del = await poll(async () => (await lib.api('GET', `/api/kitchen-deliveries?kitchenId=${K}&status=Pending`, km)).find((x) => x.requestId === r.id), 'delivery');
    await lib.api('PUT', `/api/kitchen-deliveries/${del.id}/receive`, km, { lines: null, discrepancyReason: null }, [204]);
  }
  await poll(async () => ((await lib.api('GET', `/api/production-orders/${orderId}`, km)).status === 'Ready' ? true : null), 'order Ready');

  // ─── W3 order drawer: every linked request with its purpose; produce ──────────────────────────────
  await visit(kms.page, `/kitchen/production?open=${orderId}`);
  const od = drawer(kms.page);
  const odText = (await od.innerText()).replace(/\s+/g, ' ');
  proof.check('W3 KitchenManager: the order drawer lists every linked request (أولي / تكميلي) and the PO',
    odText.includes(numbers.request) && odText.includes(numbers.topUp) && odText.includes('أولي') && odText.includes('تكميلي') && odText.includes(numbers.po), `${numbers.order}: ${numbers.request}, ${numbers.topUp}, ${numbers.po}`);
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${orderId}/produce`)),
    od.getByRole('button', { name: 'إنتاج', exact: true }).click(),
  ]);
  await proof.step(kms, `W3 order ${numbers.order} produced`);

  // ─── W4: R1 from the order drawer; CSV ──────────────────────────────────────────────────────────────
  await od.getByRole('button', { name: 'تقرير الإنتاج' }).click();
  await kms.page.waitForURL(`**/kitchen/production/${orderId}/report`);
  await kms.page.locator('main', { hasText: numbers.order }).waitFor({ timeout: 15000 }).catch(() => {});
  const r1 = (await kms.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('W4 KitchenManager: «تقرير الإنتاج» opens R1 for the order (header, quantities, ingredients, timeline)',
    r1.includes('تقرير الإنتاج') && r1.includes(numbers.order) && r1.includes(`KPROOF-وجبة W6 ${tag}`), r1.slice(0, 160));
  await proof.step(kms, 'W4 R1', { expectUrl: `/kitchen/production/${orderId}/report` });
  await latin(kms, 'R1 «تقرير الإنتاج»');
  await proof.sweep(kms, 'w6-km-r1');
  const csvBtn = kms.page.getByRole('button', { name: /CSV|تصدير/ }).first();
  if (await csvBtn.count()) {
    const [download] = await Promise.all([kms.page.waitForEvent('download', { timeout: 15000 }), csvBtn.click()]);
    proof.check('W4 KitchenManager: R1 CSV downloads', (await download.suggestedFilename()).length > 0, await download.suggestedFilename());
  } else {
    proof.check('W4 KitchenManager: R1 offers the CSV export', false, 'no CSV button');
  }
  await visit(kms.page, `/kitchen/plans/${P}/report`);
  const pr = (await kms.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('W4 KitchenManager: the plan-level R1 lists the plan\'s order', pr.includes(numbers.plan) && pr.includes(numbers.order), pr.slice(0, 120));
  await proof.step(kms, 'W4 plan R1');
  await latin(kms, 'the plan R1');

  // ─── W1 close check → resolve → close ───────────────────────────────────────────────────────────────
  await visit(kms.page, `/kitchen/seasons?open=${S}`);
  await drawer(kms.page).getByRole('tab', { name: 'فحص الإغلاق' }).click();
  const chk = drawer(kms.page);
  await chk.locator('tbody tr').first().waitFor({ timeout: 10000 });
  const blockers = (await chk.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
  const closeBtn = chk.getByRole('button', { name: 'إغلاق الموسم وتجميد التقرير' });
  proof.check('W1 KitchenManager: the close check lists the blockers, each with its way out; close disabled',
    blockers.some((b) => b.includes('وجبات جاهزة متبقية') && b.includes('صرف أو هدر')) && (await closeBtn.isDisabled()), blockers.join(' | '));
  await proof.step(kms, 'W1 close check');
  await latin(kms, 'the close check');
  await proof.sweep(kms, 'w6-km-close-check', { drawer: '.ams-drawer' });
  // «صرف أو هدر» opens the meal batch; the leftovers are wasted (API) and the check is re-run
  await chk.locator('tbody tr', { hasText: 'وجبات جاهزة متبقية' }).getByRole('button', { name: 'صرف أو هدر' }).click();
  await kms.page.waitForURL(atLegacy('/kitchen/meal-batches', { requireParams: ['open'] })); // D1: → /kitchen/meals?tab=batches
  const batchId = new URL(kms.page.url()).searchParams.get('open');
  const batch = await lib.api('GET', `/api/meal-batches/${batchId}`, km);
  await lib.api('POST', '/api/meal-waste', km, { mealBatchId: batchId, quantity: batch.remainingQty, reason: 'Leftover', notes: 'KPROOF W6' }, [200, 201]);
  await visit(kms.page, `/kitchen/seasons?open=${S}`);
  await drawer(kms.page).getByRole('tab', { name: 'فحص الإغلاق' }).click();
  const chk2 = drawer(kms.page);
  let remaining = [];
  await chk2.getByRole('button', { name: 'إغلاق الموسم وتجميد التقرير' }).waitFor();
  const check2 = await lib.api('GET', `/api/kitchen/seasons/${S}/close-check`, km);
  remaining = check2.blockers.map((b) => b.kind);
  await field(chk2, 'ملاحظات الإغلاق').locator('input').fill('KPROOF W6: نهاية الموسم');
  const [closed] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/kitchen/seasons/${S}/close`)),
    chk2.getByRole('button', { name: 'إغلاق الموسم وتجميد التقرير' }).click(),
  ]);
  proof.check('W1 KitchenManager: after «صرف أو هدر» the check is clear and «إغلاق الموسم وتجميد التقرير» → 204',
    remaining.length === 0 && closed.status() === 204, `blockers ${remaining.join(',') || 'none'}; close ${closed.status()}`);
  await proof.step(kms, `W1 close ${numbers.season}`);
  await kms.page.waitForTimeout(800);
  await visit(kms.page, '/kitchen/plans');
  const banner2 = (await kms.page.locator('[data-testid="season-banner"]').innerText().catch(() => '')).trim();
  proof.check('FIX-2 KitchenManager: the closed season leaves the kitchen inactive — «المطبخ غير نشط» and no create buttons',
    banner2.includes('المطبخ غير نشط') && (await kms.page.getByRole('button', { name: 'خطة جديدة' }).count()) === 0, `«${banner2}»`);
  await proof.step(kms, 'FIX-2 inactive kitchen');

  // ─── W5: R2 frozen, the donor's letter printed ──────────────────────────────────────────────────────
  await visit(kms.page, `/kitchen/seasons/${S}/report`);
  const r2 = (await kms.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('W5 KitchenManager: R2 «تقرير الموسم للرعاة» is «مجمَّد» after close and has the donor\'s section',
    r2.includes('مجمَّد') && r2.includes(donorName), r2.slice(0, 160));
  await proof.step(kms, 'W5 R2', { expectUrl: `/kitchen/seasons/${S}/report` });
  await latin(kms, 'R2 «تقرير الموسم للرعاة»');
  await proof.sweep(kms, 'w6-km-r2');
  const letterBtn = kms.page.getByRole('button', { name: 'طباعة خطاب الشكر' }).first();
  // print() is stubbed: it records, at the moment it is called, whether the letters' print region holds the letter
  await kms.page.evaluate(() => {
    window.__printed = 0;
    window.__letter = false;
    window.print = () => {
      window.__printed += 1;
      window.__letter = [...document.querySelectorAll('.ams-print')].some((e) => e.textContent.includes('شكر'));
    };
  });
  await letterBtn.click();
  await kms.page.waitForTimeout(800);
  const printedLetter = await kms.page.evaluate(() => window.__letter);
  proof.check('W5 KitchenManager: «طباعة خطاب الشكر» prints the donor\'s thank-you letter', (await kms.page.evaluate(() => window.__printed)) >= 1 && printedLetter, `print() ${await kms.page.evaluate(() => window.__printed)}`);
  await kms.context.close();

  // ─── Cook: R1 without money ─────────────────────────────────────────────────────────────────────────
  const cook = await login(browser, 'Cook');
  const cookR1 = await lib.api('GET', `/api/kitchen/reports/production/${orderId}`, f.tokens.cook).catch(() => null);
  await visit(cook.page, `/kitchen/production/${orderId}/report`);
  const cookText = (await cook.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('FIX-2 Cook: R1 reads with every money field null and none shown', cookR1 && cookR1.cost.valuedCost === null && !/\d+\.\d{2}/.test(cookText.replace(/\d{2}\/\d{2}\/\d{4}/g, '')),
    `valuedCost ${cookR1?.cost.valuedCost}`);
  await proof.step(cook, 'Cook R1');
  await cook.context.close();

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  for (const path of ['/employees', '/leaves', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
  }
  await adm.context.close();
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
