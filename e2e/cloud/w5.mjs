// W5 live proof (docs/WEB-CHAIN-PLAN.md W5 = docs/KITCHEN-SEPARATION-PLAN.md §3.2 KS-W2 W6–W9, with the SE-A2 / FIX-1 /
// FIX-3 / FIX-4 delta), as KitchenManager, Storekeeper, Cook and HR through the real /login. Chain data is built fresh
// through the API (the API's own KPROOF fixture). Every UI step records role, action, URL, /api/ statuses (no 403, no
// 5xx) and the visible-GUID check; the touched pages also get the Latin-word check.
// INV3-W: trimmed to its purchase-order part (web V3 plan) - the manual PO on a main warehouse in «المخزون ← أوامر
// الشراء» as the Storekeeper: draft → line → send → print → «استلام في المخزن» (the V3 purchase receipt document,
// partial) → «إغلاق بما استُلم» → the list row and the openPo badge. Dropped as kitchen-deferred (WD3): the meal sponsor
// (W6), «إنتاج هذه الوجبة» and its automatic PO (W7, the PO part of W8), the TopUp / request-materials / issue → produce
// chain (W9), the Kitchen-side PO screens (/kitchen/purchase-orders shows «متاح بعد ربط المطبخ»), the Storekeeper's
// read-only view of a kitchen store's PO (no mode in V3: no Inventory route takes a Kitchen.Store.* permission), and
// the Cook; the HR regression went with the trim.
import { chain, lib } from './chain.mjs';
import { navBadge, latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w5');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
// D1 (design v2): an old nav item's badge, read from the bell (login.mjs `navBadge`).
const badge = (page, navId) => navBadge(page, navId);

try {
  // ─── data (API, KPROOF) ────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const sk = f.tokens.sk;
  const rice = await f.product('أرز');
  const vendorName = lib.sql1(`select "NameAr" from sup."Suppliers" where "Id"='${f.ids.vendor}'`);
  const riceName = lib.sql1(`select "NameAr" from inv."Items" where "Id"='${rice}'`); // INV3-W: Products → Items
  const whName = lib.sql1(`select "NameAr" from inv."Warehouses" where "Id"='${f.ids.main}'`);
  log(`data ${f.tag}`);

  // ─── W8 manual PO → partial receipt → «إغلاق بما استُلم» (FIX-1 ClosedShort) ───────────────────────
  // INV3-W: on the Inventory side (/inventory/purchase-orders), a main warehouse, the Storekeeper (was the KitchenManager
  // on /kitchen/purchase-orders with the kitchen store).
  const skp = await login(browser, 'Storekeeper');
  await visit(skp.page, '/inventory/purchase-orders');
  await skp.page.getByRole('button', { name: 'أمر شراء يدوي' }).first().click();
  const nd = skp.page.locator('.ams-drawer', { hasText: 'أمر شراء يدوي' }).last();
  await field(nd, 'المخزن').locator('select').selectOption(f.ids.main);
  await pick(nd.locator('ams-supplier-lookup-picker'), vendorName);
  const [poNew] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/inventory/purchase-orders')),
    nd.getByRole('button', { name: 'إنشاء المسودة' }).click(),
  ]);
  const manualPo = (await poNew.json()).id;
  const md = skp.page.locator('.ams-drawer', { hasText: 'أمر شراء' }).last();
  await md.locator('.line-form').waitFor();
  await pick(md.locator('.line-form'), riceName);
  await field(md.locator('.line-form'), 'الكمية').locator('input').fill('5');
  const [lineAdd] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/purchase-orders/${manualPo}/lines`)),
    md.getByRole('button', { name: '+ إضافة صنف' }).click(),
  ]);
  await md.locator('table.lines tbody tr', { hasText: riceName }).waitFor();
  const [sent] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/inventory/purchase-orders/${manualPo}/send`)),
    md.getByRole('button', { name: 'إرسال للمورد' }).click(),
  ]);
  await md.getByRole('button', { name: 'استلام في المخزن' }).waitFor();
  numbers.poManual = (await lib.api('GET', `/api/inventory/purchase-orders/${manualPo}`, sk)).number;
  proof.check('W8 Storekeeper: «أمر شراء يدوي» → draft (main warehouse, vendor) → a line → «إرسال للمورد» → Sent',
    poNew.status() === 201 && lineAdd.ok() && sent.status() === 204, `${numbers.poManual}: ${poNew.status()} / ${lineAdd.status()} / ${sent.status()}`);
  // print: on paper only the order region shows, under the association header
  await skp.page.emulateMedia({ media: 'print' });
  const printView = await skp.page.evaluate(() => {
    const vis = (sel) =>
      [...document.querySelectorAll(sel)].some((e) => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().height > 0);
    return { head: vis('.ams-print__head'), sidebar: vis('.ams-sidebar'), buttons: vis('.ams-print .no-print') };
  });
  await skp.page.screenshot({ path: 'e2e/cloud/out/w5-sk-po-print.png' });
  await skp.page.emulateMedia({ media: 'screen' });
  proof.check('W8 Storekeeper: «طباعة التقرير» prints the order under the association header, without the shell', printView.head && !printView.sidebar, JSON.stringify(printView));
  await proof.step(skp, `W8 manual PO ${numbers.poManual} sent`);
  await proof.sweep(skp, 'w5-sk-po-drawer', { drawer: '.ams-drawer' });
  await latin(skp, 'the PO drawer');

  // INV3-W: «استلام في المخزن» opens the V3 purchase receipt document preset from the PO (its warehouse, supplier and
  // the remaining quantity); the line is set to 2 of 5 with a unit price, saved («حفظ») and submitted («اعتماد»).
  await md.getByRole('button', { name: 'استلام في المخزن' }).click();
  await skp.page.waitForURL((u) => u.pathname === '/inventory/documents/new' && u.searchParams.get('purchaseOrderId') === manualPo && u.searchParams.get('type') === 'PurchaseReceipt', { timeout: 15000 });
  const main = skp.page.locator('main');
  await skp.page.locator('[data-testid="document-page"]').waitFor({ timeout: 15000 });
  const qty = main.locator('input[aria-label="الكمية"]').first();
  await qty.waitFor({ timeout: 15000 });
  await skp.page.waitForFunction(() => document.querySelector('main input[aria-label="الكمية"]')?.value === '5', null, { timeout: 15000 }).catch(() => {});
  const prefilled = { qty: await qty.inputValue(), target: await skp.page.locator('[data-testid="doc-target"] select').inputValue() };
  proof.check('W8 Storekeeper: the receipt opens preset from the PO (its warehouse, the remaining 5)', prefilled.qty === '5' && prefilled.target === f.ids.main, `${JSON.stringify(prefilled)} (${whName})`);
  await qty.fill('2');
  await main.locator('input[aria-label="سعر الوحدة"]').first().fill('5');
  const [created] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/purchase-receipts'),
    skp.page.locator('[data-testid="doc-save"]').click(),
  ]);
  const receiptId = (await created.json()).id;
  await skp.page.waitForURL(new RegExp(`/inventory/documents/${receiptId}$`), { timeout: 15000 });
  await skp.page.locator('[data-testid="doc-submit"]').waitFor({ timeout: 15000 });
  const [submitted] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/purchase-receipts/${receiptId}/submit`)),
    skp.page.locator('[data-testid="doc-submit"]').click(),
  ]);
  const partial = await poll(async () => {
    const p = await lib.api('GET', `/api/inventory/purchase-orders/${manualPo}`, sk);
    return p.status === 'PartiallyReceived' ? p : null;
  }, 'PO PartiallyReceived');
  numbers.poReceipt = (await lib.api('GET', `/api/inventory/documents/${receiptId}`, sk)).header.number;
  proof.check('W8 Storekeeper: «استلام في المخزن» → a submitted receipt of 2 against the PO → PartiallyReceived',
    created.status() === 201 && submitted.ok() && partial.lines[0].receivedQuantity === 2, `${numbers.poReceipt}: ${partial.lines[0].receivedQuantity}/${partial.lines[0].quantity} ${partial.status}`);
  await proof.step(skp, `W8 receipt ${numbers.poReceipt}`);
  await latin(skp, 'the purchase receipt document', ['PR']);

  await visit(skp.page, `/inventory/purchase-orders?open=${manualPo}`);
  await md.getByRole('button', { name: 'إغلاق بما استُلم' }).waitFor();
  await md.getByRole('button', { name: 'إغلاق بما استُلم' }).click();
  await skp.page.locator('.ams-reason-dialog textarea').last().fill('KPROOF W5: المورد لا يوفر الباقي');
  const [closeShort] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/purchase-orders/${manualPo}/close-short`)),
    skp.page.locator('.ams-reason-dialog').last().getByRole('button', { name: 'إغلاق' }).click(),
  ]);
  const manual = await lib.api('GET', `/api/inventory/purchase-orders/${manualPo}`, sk);
  await skp.page.waitForTimeout(500);
  const closedText = (await md.innerText()).replace(/\s+/g, ' ');
  proof.check('W8 FIX-1 Storekeeper: manual PO → send → receive 2 of 5 (PartiallyReceived) → «إغلاق بما استُلم» → ClosedShort',
    closeShort.status() === 204 && manual.status === 'ClosedShort' && closedText.includes('أُغلق الأمر بما استُلم'), `${manual.number}: ${manual.lines[0].receivedQuantity}/${manual.lines[0].quantity} ${manual.status}`);
  await proof.step(skp, `W8 manual PO ${manual.number} close short`);
  await visit(skp.page, '/inventory/purchase-orders');
  const listRow = (await skp.page.locator('tr, .ams-table-card', { hasText: manual.number }).first().innerText()).replace(/\s+/g, ' ');
  const openPoApi = (await lib.api('GET', '/api/inventory/purchase-orders?kind=All', sk)).filter((p) => ['Draft', 'Sent', 'PartiallyReceived'].includes(p.status)).length;
  const posBadge = await badge(skp.page, 'kpos');
  proof.check('W8 Storekeeper: the PO list row (يدوي, أُغلق بالمستلم) and the «أوامر الشراء» openPo badge = the open POs in scope',
    listRow.includes('يدوي') && listRow.includes('أُغلق بالمستلم') && (posBadge ?? 0) === openPoApi, `${listRow} | badge ${posBadge ?? 'none'}, API ${openPoApi}`);
  await proof.step(skp, 'W8 PO list');
  await latin(skp, '/inventory/purchase-orders');
  await proof.sweep(skp, 'w5-sk-purchase-orders', { table: true });
  await skp.context.close();
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
