// D4 live proof (design v2: Inventory — docs/DESIGN-V2-PLAN.md §2 D4), through the real /login; KPROOF data through the UI
// (the browser sends UTF-8) or the API (Node fetch, UTF-8).
//   1. InvOverview — «المخزون»: four stat cards = the dashboard read, «تحتاج انتباهك», the draft counts, «إنشاء مستند».
//   2. InvDocs + InvDocNew — «مستند جديد» lists the kinds the Storekeeper may create; each opens its tab's create form
//      (`?new=1`, dropped after); `/inventory/documents/new?type=` lands there too.
//   3. Storekeeper: a receipt created there → a line → «تأكيد الاستلام» → «فتح كصفحة» → the InvDoc page (kind, number,
//      «مؤكد», warehouse · date; the drawer inline with «أكّده»); a distribution with a source (VEN-B); a transfer;
//      a kitchen request → «صرف من هذا الطلب» → the issue confirmed on its InvDoc page.
//   4. InvStock — a batch row opens «مسار الدفعة» with the receipt's movement; InvProducts — products / categories+units.
//   5. Sweep 390/768/1440 + axe; 1440 screenshots; zero 403, no GUID, Arabic only.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';
// INV2-S8: the create actions now come from the IA's stock entries page.
import { IA_PAGES } from '../../src/app/core/nav/ia.ts';

const proof = new Proof('d4');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
const resp = (page, method, pathPart) =>
  page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.includes(pathPart), { timeout: 20000 });
const drawer = (page) => page.locator('.ams-scrim .ams-drawer').last();

async function latin(session, what) {
  const words = await latinWords(session.page, 'main', { allow: ['KPROOF', 'KPR', 'D4', 'VEN', 'DON'] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}
async function shoot(session, name, opts = {}) {
  await session.page.waitForTimeout(600);
  await session.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
  await proof.axe(session, name);
  await proof.sweep(session, name, opts);
}
const optionByPrefix = async (select, prefix) => {
  const opts = await select.locator('option').allInnerTexts();
  const label = opts.find((o) => o.trim().startsWith(prefix));
  if (!label) throw new Error(`no option starting «${prefix}» in [${opts.join(' | ')}]`);
  await select.selectOption({ label: label.trim() });
};

try {
  const f = await chain();
  const admin = f.tokens.admin;
  const sk = f.tokens.sk;
  const whName = lib.sql1(`select "NameAr" from inv."Warehouses" where "Id"='${f.ids.main}'`);
  const storeName = lib.sql1(`select "NameAr" from inv."Warehouses" where "Id"='${f.ids.store}'`);
  const vendorName = lib.sql1(`select "NameAr" from sup."Suppliers" where "Id"='${f.ids.vendor}'`);
  const benName = lib.sql1(`select "NameAr" from ben."Families" where "Id"='${f.ids.beneficiary}'`);
  const product = await f.product('D4');
  const pName = lib.sql1(`select "NameAr" from inv."Products" where "Id"='${product}'`);
  // stock in W for the distribution / transfer / issue (a vendor receipt — the distribution's source)
  await f.receipt(f.ids.main, [[product, 30, 9.5]], { token: sk });
  // the fixture kitchen has its own store — a kitchen issue must come from it (KitchenIssue.WarehouseNotKitchenStore)
  await f.storeReceipt([[product, 10, 9.5]]);
  log(`data ${f.tag}: ${whName}, ${pName}`);

  const s = await login(browser, 'Storekeeper');
  const claims = await tokenClaims(s.page);
  const has = (p) => claims.permissions.includes(p);

  // INV2-S8: the old five document kinds are the stock entries page's actions (+ a stock count on the overview).
  const entryActions = IA_PAGES.find((p) => p.id === 'stockentries').actions;
  const kinds = [...entryActions.map((a) => [a.id, a.permission]), ['count', 'Inventory.StockCounts.Create']];
  const wantCreates = entryActions.filter((a) => has(a.permission)).map((a) => a.id);
  // a stock entry header with every field of StockEntryHeaderInput
  const H = { postingDate: lib.today(), sourceWarehouseId: null, targetWarehouseId: null, supplierId: null, familyId: null, beneficiaryId: null, kitchenId: null, kitchenRequestId: null, purchaseOrderId: null, sourceEntryId: null, stockSource: null, stockSourceSupplierId: null, reason: null, referenceNumber: null, notes: `KPROOF-D4 ${f.tag}` };

  // ─── 1. InvOverview (`Inventory.Dashboard.View` — the InventoryManager; the Storekeeper is refused as before) ──────
  proof.check('Storekeeper: no Inventory.Dashboard.View → no «المخزون» overview (refused as its old route)', !has('Inventory.Dashboard.View'));
  const imo = await login(browser, 'InventoryManager');
  const imoClaims = await tokenClaims(imo.page);
  await visit(imo.page, '/inventory');
  await imo.page.locator('ams-stat-card').first().waitFor({ timeout: 10000 });
  const dash = await lib.api('GET', '/api/inventory/dashboard', f.tokens.im);
  const stats = await imo.page.locator('ams-stat-card').allInnerTexts();
  proof.check('InventoryManager «المخزون»: four stat cards = the dashboard read', stats.length === 4 && stats[1].includes(String(dash.productsBelowMinimum)) && stats[2].includes(String(dash.batchesExpiringSoon)) && stats[3].includes(String(dash.distributionsThisMonth)),
    stats.map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  const creates = await imo.page.$$eval('[data-create]', (els) => els.map((e) => e.getAttribute('data-create')));
  const imCreates = kinds.filter(([, p]) => imoClaims.permissions.includes(p)).map(([id]) => id);
  proof.check('InventoryManager «إنشاء حركة» = the kinds it may create (INV2-S8)', JSON.stringify(creates) === JSON.stringify(imCreates), creates.join(','));
  await proof.step(imo, 'inventory overview');
  await latin(imo, '«المخزون»');
  await shoot(imo, 'd4-inventory-overview');
  await imo.context.close();

  // ─── 2. «حركة جديدة» (INV2-S8: was «مستند جديد» on /inventory/documents) ──────────────────────────────────────
  await visit(s.page, '/inventory/stock-entries');
  await s.page.locator('[data-testid="stock-entry-new"]').click();
  const menuItems = await s.page.$$eval('.ams-menu-button__pop [data-action-id]', (els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('Storekeeper «حركة جديدة» = the kinds it may create', JSON.stringify(menuItems) === JSON.stringify(wantCreates), menuItems.join(','));
  await s.page.locator('.ams-menu-button__pop [data-action-id="transfer"]').click();
  // FW: the item opens the floating window; pick a warehouse if none is preset, then «متابعة».
  {
    const qs = s.page.locator('[data-testid="stock-entry-quick-start"]');
    await qs.waitFor({ timeout: 10000 });
    const sel = qs.locator('select').nth(2);
    if (!(await sel.inputValue())) await sel.selectOption({ index: 1 });
    await qs.locator('[data-testid="dialog-save"] button').click();
  }
  await s.page.getByLabel('من مخزن').waitFor({ timeout: 10000 });
  await s.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('type') === 'Transfer', { timeout: 10000 });
  proof.check('«حركة جديدة › تحويل» opens the stock entry form as a transfer', true, new URL(s.page.url()).pathname + new URL(s.page.url()).search);
  // INV2-S8: the old «InvDocNew» URL redirects to the stock entry form.
  await visit(s.page, '/inventory/documents/new?type=receipt');
  await s.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 10000 });
  const nu = new URL(s.page.url());
  proof.check('/inventory/documents/new?type=receipt → /inventory/stock-entries/new?type=Receipt (redirect)', nu.pathname === '/inventory/stock-entries/new' && nu.searchParams.get('type') === 'Receipt', nu.pathname + nu.search);

  // ─── 3a. receipt → the stock entry page (INV2-S8: the receipt drawer + «تأكيد الاستلام» are gone; the receipt is a
  //     submitted Receipt/Purchase entry created through the API, its own page read in the browser) ─────────────────
  const rcCreated = await lib.api('POST', '/api/inventory/stock-entries', sk, {
    header: { ...H, entryType: 'Receipt', purpose: 'Purchase', targetWarehouseId: f.ids.main, supplierId: f.ids.vendor },
    lines: [{ productId: product, quantity: 4, unitValue: 9.5 }],
    submit: true,
  });
  const receiptId = rcCreated.id;
  const rcv = await lib.api('GET', `/api/inventory/stock-entries/${receiptId}`, sk);
  numbers.receipt = rcv.number;
  proof.check(`Storekeeper: receipt ${rcv.number} submitted`, rcv.status === 'Submitted', rcv.status);
  // the old InvDoc URL of the same id lands on the stock entry page (D5: same id)
  await visit(s.page, `/inventory/documents/receipt/${receiptId}`);
  await s.page.waitForURL(new RegExp(`/inventory/stock-entries/${receiptId}$`));
  const head = s.page.locator('[data-testid="stock-entry-view"]');
  await head.waitFor();
  const headText = (await head.innerText()).replace(/\s+/g, ' ');
  const mainText = (await s.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('stock entry page: «وارد», the number, the warehouse', headText.includes('وارد') && headText.includes(rcv.number) && mainText.includes(whName), headText);
  proof.check('stock entry page: inline (no scrim)', (await s.page.locator('.ams-scrim').count()) === 0);
  await proof.step(s, `stock entry receipt ${rcv.number}`);
  await latin(s, 'the stock entry page');
  await shoot(s, 'd4-inventory-document');

  // ─── 3b. a family issue with a source (INV2-S8: was the distribution form) ───────────────────────────────────────
  const dstCreated = await lib.api('POST', '/api/inventory/stock-entries', sk, {
    header: { ...H, entryType: 'Issue', purpose: 'Family', sourceWarehouseId: f.ids.main, familyId: f.ids.beneficiary, stockSource: 'Supplier', stockSourceSupplierId: f.ids.vendor },
    lines: [{ productId: product, quantity: 1 }],
    submit: false,
  });
  const dstId = dstCreated.id;
  const dst = await lib.api('GET', `/api/inventory/stock-entries/${dstId}`, sk);
  numbers.distribution = dst.number;
  proof.check(`Storekeeper: family issue ${dst.number} with a source (the vendor)`, dst.stockSource === 'Supplier' && dst.stockSourceSupplierId === f.ids.vendor, `${dst.stockSource}`);
  await visit(s.page, `/inventory/stock-entries/${dstId}`);
  await s.page.locator('[data-testid="stock-entry-view"]', { hasText: dst.number }).waitFor({ timeout: 10000 });
  const dstText = (await s.page.locator('main').innerText()).replace(/\s+/g, ' ');
  proof.check('stock entry page: the family issue names the family and the source supplier', dstText.includes(benName) && dstText.includes(vendorName), dst.number);
  await proof.step(s, `stock entry family issue ${dst.number}`);

  // ─── 3c. a transfer (INV2-S8: a Draft Transfer entry) ───────────────────────────────────────────────────────────
  // the fixture's kitchen store is managed from the Kitchen module (403 from here): a KPROOF main warehouse the
  // Storekeeper keeps is the destination instead
  const dest = `KPROOF-مخزن D4 ${f.tag}`;
  const destId = (await lib.api('POST', '/api/inventory/warehouses', admin, { code: `KPR-D4-${f.tag}`, nameAr: dest, warehouseType: 'Main', address: null, notes: 'KPROOF D4' })).id;
  await lib.api('POST', `/api/inventory/warehouses/${destId}/keepers`, admin, { employeeId: f.users.sk.id });
  const tc = await lib.api('POST', '/api/inventory/stock-entries', sk, {
    header: { ...H, entryType: 'Transfer', purpose: 'Transfer', sourceWarehouseId: f.ids.main, targetWarehouseId: destId },
    lines: [{ productId: product, quantity: 1 }],
    submit: false,
  });
  const trfId = tc.id;
  const trf = await lib.api('GET', `/api/inventory/stock-entries/${trfId}`, sk);
  numbers.transfer = `${trf.number} → ${dest}`;
  proof.check(`Storekeeper: transfer ${trf.number} created (${whName} → ${dest})`, trf.sourceWarehouseId === f.ids.main && trf.entryType === 'Transfer');
  await visit(s.page, `/inventory/documents/transfer/${trfId}`); // the old URL → the stock entry page
  await s.page.locator('[data-testid="stock-entry-view"]', { hasText: trf.number }).waitFor({ timeout: 10000 });
  await proof.step(s, `stock entry transfer ${trf.number}`);

  // ─── 3d. kitchen request → issue ─────────────────────────────────────────────────────────────────────────────────
  // a kitchen WITHOUT its own store (a kitchen with one must be issued from it — KitchenIssue.WarehouseNotKitchenStore —
  // and the inventory issue form offers main warehouses only): KPROOF kitchen, the KitchenManager on staff, a season
  const k2 = (await lib.api('POST', '/api/kitchens', admin, { nameAr: `KPROOF-مطبخ بلا مخزن ${f.tag}`, location: null })).id;
  await lib.api('POST', `/api/kitchens/${k2}/staff`, admin, { employeeId: f.users.km.id });
  const s2 = (await lib.api('POST', '/api/kitchen/seasons', f.tokens.km, { kitchenId: k2, nameAr: `KPROOF-موسم D4 ${f.tag}`, startDate: lib.today(), endDate: lib.dayOffset(60) })).id;
  await lib.api('POST', `/api/kitchen/seasons/${s2}/activate`, f.tokens.km, undefined, [204]);
  const reqId = (await lib.api('POST', '/api/material-requests', f.tokens.km, { kitchenId: k2, neededBy: lib.today() })).id;
  await lib.api('POST', `/api/material-requests/${reqId}/lines`, f.tokens.km, { productId: product, requestedQty: 3 });
  await lib.api('PUT', `/api/material-requests/${reqId}/submit`, f.tokens.km, undefined, [204]);
  const reqNumber = (await lib.api('GET', `/api/material-requests/${reqId}`, f.tokens.km)).number;
  numbers.request = reqNumber;
  await visit(s.page, '/inventory/kitchen-requests');
  // the open queue can hold more than a page (50) of requests: filter to this kitchen, as a storekeeper would
  const k2Name = lib.sql1(`select "NameAr" from kit."Kitchens" where "Id"='${k2}'`);
  const kSel = s.page.getByLabel('المطبخ', { exact: true }).first();
  await kSel.locator('option', { hasText: k2Name }).first().waitFor({ state: 'attached', timeout: 10000 });
  await kSel.selectOption({ label: k2Name });
  const reqRow = s.page.locator('.row, tr', { hasText: reqNumber }).first();
  await reqRow.waitFor({ timeout: 15000 });
  // INV2-S8: «صرف من هذا الطلب» opens the stock entry form as Issue/Kitchen with the request's lines; «حفظ وترحيل».
  await reqRow.getByRole('button', { name: 'صرف من هذا الطلب' }).click();
  await s.page.waitForURL((u) => u.pathname === '/inventory/stock-entries/new' && u.searchParams.get('requestId') === reqId, { timeout: 10000 });
  const whSel = s.page.getByLabel('من مخزن');
  await whSel.waitFor({ timeout: 10000 });
  const whOpts = (await whSel.locator('option').allInnerTexts()).map((o) => o.trim());
  log(`issue form warehouses: ${whOpts.join(' | ')}`);
  await whSel.selectOption({ label: whName });
  await s.page.waitForTimeout(800);
  const [ic] = await Promise.all([resp(s.page, 'POST', '/api/inventory/stock-entries'), s.page.locator('[data-testid="se-save-submit"]').click()]);
  const icBody = await ic.json().catch(() => null);
  proof.check(`Storekeeper: «صرف من هذا الطلب» → the issue saved and submitted (${ic.status()})`, ic.status() === 201 && !!icBody?.id, JSON.stringify(icBody).slice(0, 200));
  const issueId = icBody?.id;
  await s.page.waitForURL(new RegExp(`/inventory/stock-entries/${issueId}$`), { timeout: 15000 });
  const issue = await lib.api('GET', `/api/inventory/stock-entries/${issueId}`, sk);
  numbers.issue = `${issue.number} ← ${reqNumber}`;
  proof.check(`Storekeeper: kitchen request ${reqNumber} → issue ${issue.number} submitted, on its stock entry page`, issue.kitchenRequestId === reqId && issue.status === 'Submitted' && issue.items.some((i) => i.productId === product && Number(i.quantity) === 3), issue.status);
  await proof.step(s, `stock entry kitchen issue ${issue.number}`);

  // ─── 4. InvStock batch trace (a role with Inventory.Reports.View) + InvProducts ──────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  const imClaims = await tokenClaims(im.page);
  const tracer = imClaims.permissions.includes('Inventory.Reports.View') ? im : (await login(browser, 'Admin'));
  await visit(tracer.page, '/inventory/stock?tab=batches');
  await tracer.page.getByLabel('المخزن').first().selectOption({ label: whName }).catch(() => {});
  const bRow = tracer.page.locator('tr.ams-table-row', { hasText: pName }).first();
  await bRow.waitFor({ timeout: 15000 });
  await bRow.click();
  const trace = tracer.page.locator('[data-testid="batch-trace"]');
  await trace.waitFor({ timeout: 15000 });
  const traceText = await trace.innerText();
  proof.check(`${tracer.role} «مسار الدفعة»: the batch's movements (receipts in ${whName})`, (await trace.locator('li').count()) >= 1 && traceText.includes(whName), traceText.split('\n').slice(0, 4).join(' / '));
  await proof.step(tracer, 'batch trace');
  await shoot(tracer, 'd4-batch-trace', { drawer: '.ams-drawer' });
  await tracer.page.keyboard.press('Escape');

  await visit(im.page, '/inventory/products');
  const pTabs = await im.page.locator('.hub [role="tab"]').allInnerTexts();
  proof.check('InventoryManager «الأصناف»: products + categories + units tabs (CAT)', pTabs.length === 3, pTabs.join(' | '));
  await im.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
  await proof.step(im, 'products');
  await shoot(im, 'd4-products', { table: true });
  await im.page.locator('.hub [role="tab"][data-tab-id="categories"]').click();
  // the tab's screen is lazy-loaded: wait for its content, not just the network
  const shown = await im.page.waitForFunction(() => {
    const t = document.querySelector('.hub__panel')?.textContent ?? '';
    return t.includes('التصنيفات') && t.includes('مستويات');
  }, null, { timeout: 10000 }).then(() => true, () => false);
  proof.check('InventoryManager: the category tree is shown', shown, '');
  await proof.step(im, 'categories + units');

  await visit(s.page, '/inventory/stock-entries'); // INV2-S8: the stock entries list
  await shoot(s, 'd4-inventory-documents', { table: true });
  await s.context.close();
  await im.context.close();
  if (tracer !== im) await tracer.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
