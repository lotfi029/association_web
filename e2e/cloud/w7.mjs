// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('w7.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// W7 live proof (docs/WEB-CHAIN-PLAN.md W7 — meal cost, API FIX-5/FIX-6 web notes), as KitchenManager and Cook through the
// real /login. Chain data is built fresh through the API (the API's own KPROOF fixture). Every UI step records role,
// action, URL, /api/ statuses (no 403, no 5xx) and the visible-GUID check; the touched pages get the Latin-word check.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w7');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer').first();
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const latin = async (session, label) => {
  const words = await latinWords(session.page);
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();

try {
  // ─── data (API, KPROOF): a produced order with priced rice, and an open (Draft) one ────────────────
  const f = await chain();
  const { km } = f.tokens;
  const rice = await f.product('أرز');
  await f.storeReceipt([[rice, 100, 12.5]]);
  await f.toKitchen([[rice, 40]]);
  const meal = await f.meal('W7 تكلفة', [[rice, 2]], { yieldServings: 10 });
  const produced = await f.manualOrder(meal, 30);
  await f.produce(produced);
  const planned = await f.manualOrder(meal, 25); // «طُلب 25 — يُنتج 30» (3 batches of 10)
  numbers.produced = (await lib.api('GET', `/api/production-orders/${produced}`, km)).number;
  numbers.planned = (await lib.api('GET', `/api/production-orders/${planned}`, km)).number;
  const recordedBefore = (await lib.api('GET', `/api/production-orders/${produced}`, km)).totalCost;
  log(`data ${f.tag}: produced ${numbers.produced} (recorded ${recordedBefore}), planned ${numbers.planned}`);

  // ─── KitchenManager: the «تكلفة الوجبة» tab on a produced order ────────────────────────────────────
  const kms = await login(browser, 'KitchenManager');
  await visit(kms.page, `/kitchen/production?open=${produced}`);
  await drawer(kms.page).getByRole('tab', { name: 'تكلفة الوجبة' }).click();
  const perMeal = drawer(kms.page).locator('[data-testid="money-per-meal"]');
  await perMeal.waitFor();
  const panel = await text(drawer(kms.page));
  const api0 = await lib.api('GET', `/api/production-orders/${produced}/meal-cost`, km);
  proof.check('W7 KitchenManager: «تكلفة الوجبة» shows the per-meal cost first, then the batch; basis «منتج فعلاً»; the line «فعلي» with a 4-dp unit value',
    panel.includes('تكلفة الوجبة الواحدة') && panel.includes('منتج فعلاً') && panel.includes('فعلي') && panel.includes('12.5000') && (await text(perMeal)).includes(api0.moneyPerMeal.toFixed(2)),
    `per meal ${api0.moneyPerMeal}, batch ${api0.batchMoney}, basis ${api0.basis}`);
  await proof.step(kms, `W7 meal cost ${numbers.produced}`);
  await latin(kms, 'the «تكلفة الوجبة» tab');
  await proof.sweep(kms, 'w7-km-meal-cost', { drawer: '.ams-drawer' });

  // client rules: 3 decimals, above the cap, no note
  const d = drawer(kms.page);
  await d.getByRole('button', { name: 'تعديل مال الدفعة' }).click();
  const amountInput = field(d, 'مال الدفعة').locator('input');
  const noteInput = field(d, 'ملاحظة').locator('input');
  const errs = [];
  for (const [amount, note] of [['99.999', 'x'], ['20000000', 'x'], ['150', '']]) {
    await amountInput.fill(amount);
    await noteInput.fill(note);
    const before = kms.net.length;
    await d.getByRole('button', { name: 'حفظ', exact: true }).click();
    await kms.page.waitForTimeout(300);
    const puts = kms.net.slice(before).filter((c) => c.method === 'PUT').length;
    errs.push(`${amount}/${note || '∅'} → «${(await d.locator('.inline-error').allInnerTexts()).join(' ')}» (PUT ${puts})`);
  }
  proof.check('W7 KitchenManager: the client refuses 3 decimals, more than 10,000,000 and a missing note — no request sent', errs.every((e) => e.endsWith('(PUT 0)') && !e.includes('«»')), errs.join(' | '));
  await amountInput.fill('150');
  await noteInput.fill('KPROOF W7: تبرع بجزء من المكوّنات');
  const [put] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${produced}/batch-money`)),
    d.getByRole('button', { name: 'حفظ', exact: true }).click(),
  ]);
  await kms.page.waitForTimeout(400);
  const batchBox = await text(d.locator('[data-testid="batch-money"]'));
  const api1 = await lib.api('GET', `/api/production-orders/${produced}/meal-cost`, km);
  const recordedAfter = (await lib.api('GET', `/api/production-orders/${produced}`, km)).totalCost;
  proof.check('W7 KitchenManager: 150 with a note → PUT 200; «مال الدفعة» 150.00 «معدَّل» beside the computed value; the recorded cost unchanged',
    put.status() === 200 && batchBox.includes('150.00') && batchBox.includes('معدَّل') && batchBox.includes(api1.computedBatchMoney.toFixed(2)) && recordedAfter === recordedBefore,
    `${batchBox}; totalCost ${recordedBefore} → ${recordedAfter}`);
  await proof.step(kms, 'W7 batch money edit');
  // the order tab still shows «التكلفة المسجلة» with the recorded value
  await d.getByRole('tab', { name: 'الأمر' }).click();
  await drawer(kms.page).locator('dt', { hasText: 'التكلفة المسجلة' }).waitFor({ timeout: 5000 }).catch(() => {});
  const orderTab = await text(drawer(kms.page));
  proof.check('W7 KitchenManager: the order tab\'s «التكلفة المسجلة» keeps the recorded value', orderTab.includes('التكلفة المسجلة') && orderTab.includes(Number(recordedBefore).toFixed(2)), `${recordedBefore}: ${orderTab.slice(0, 200)}`);
  // server 400 on a 3-decimal amount sent directly (the web never sends it)
  const bad = await lib.api('PUT', `/api/production-orders/${produced}/batch-money`, km, { amount: 1.234, note: 'KPROOF' }, [400]).then(() => 400, (e) => String(e.message));
  proof.check('W7 API: a 3-decimal amount → 400 (the client rule mirrors it)', bad === 400, String(bad));

  // ─── a planned order: estimate before produce, then the override predates the produce ─────────────
  await visit(kms.page, `/kitchen/production?open=${planned}`);
  await drawer(kms.page).getByRole('tab', { name: 'تكلفة الوجبة' }).click();
  await drawer(kms.page).locator('[data-testid="money-per-meal"]').waitFor();
  const plannedText = await text(drawer(kms.page));
  proof.check('W7 KitchenManager: a planned order reads «مخطط — تقديري قبل الإنتاج» and «طُلب 25 — يُنتج 30»',
    plannedText.includes('مخطط — تقديري قبل الإنتاج') && plannedText.includes('طُلب 25 — يُنتج 30'), numbers.planned);
  const d2 = drawer(kms.page);
  await d2.getByRole('button', { name: 'تعديل مال الدفعة' }).click();
  await field(d2, 'مال الدفعة').locator('input').fill('80');
  await field(d2, 'ملاحظة').locator('input').fill('KPROOF W7: قبل الإنتاج');
  await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${planned}/batch-money`)),
    d2.getByRole('button', { name: 'حفظ', exact: true }).click(),
  ]);
  await f.produce(planned);
  await kms.page.reload();
  await kms.page.waitForLoadState('networkidle');
  await drawer(kms.page).getByRole('tab', { name: 'تكلفة الوجبة' }).click();
  await drawer(kms.page).locator('[data-testid="money-per-meal"]').waitFor();
  const afterProduce = await text(drawer(kms.page));
  proof.check('W7 KitchenManager: set before the produce → «عُدّل قبل الإنتاج» after it', afterProduce.includes('عُدّل قبل الإنتاج') && afterProduce.includes('منتج فعلاً'), numbers.planned);
  // clear it
  const [clear] = await Promise.all([
    kms.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/production-orders/${planned}/batch-money`)),
    drawer(kms.page).getByRole('button', { name: 'إزالة التعديل' }).click(),
  ]);
  const cleared = await lib.api('GET', `/api/production-orders/${planned}/meal-cost`, km);
  proof.check('W7 KitchenManager: «إزالة التعديل» → PUT 200, no override, batch money = computed', clear.status() === 200 && cleared.override === null && cleared.batchMoney === cleared.computedBatchMoney, `${cleared.batchMoney} / ${cleared.computedBatchMoney}`);
  await proof.step(kms, `W7 planned ${numbers.planned}`);
  await kms.context.close();

  // ─── Cook: no cost tab, no cost column, no money on the meal batch ──────────────────────────────────
  const cook = await login(browser, 'Cook');
  await visit(cook.page, `/kitchen/production?open=${produced}`);
  const cookTabs = await drawer(cook.page).getByRole('tab', { name: 'تكلفة الوجبة' }).count();
  const cookOrder = await text(drawer(cook.page));
  proof.check('W7 Cook: no «تكلفة الوجبة» tab and no «التكلفة المسجلة» (money null → hidden)', cookTabs === 0 && !cookOrder.includes('التكلفة المسجلة'), `tabs ${cookTabs}`);
  await proof.step(cook, 'W7 Cook order drawer');
  await visit(cook.page, '/kitchen/meal-batches');
  const headers = (await cook.page.locator('th').allInnerTexts()).join('|');
  proof.check('W7 Cook: the meal batches list has no «تكلفة الحصة» column', !headers.includes('تكلفة الحصة'), headers);
  await proof.step(cook, 'W7 Cook meal batches');
  await cook.context.close();

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  for (const path of ['/employees', '/departments', '/roles']) {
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
