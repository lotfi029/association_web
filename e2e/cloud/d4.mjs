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
  const benName = lib.sql1(`select "FullNameAr" from ben."Beneficiaries" where "Id"='${f.ids.beneficiary}'`);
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

  const kinds = [['receipt', 'Inventory.Receipts.Create'], ['distribution', 'Inventory.Distributions.Create'], ['transfer', 'Inventory.Transfers.Create'], ['adjustment', 'Inventory.Adjustments.Create'], ['return', 'Inventory.Returns.Create']];
  const wantCreates = kinds.filter(([, p]) => has(p)).map(([id]) => id);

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
  proof.check('InventoryManager «إنشاء مستند» = the kinds it may create', JSON.stringify(creates) === JSON.stringify(imCreates), creates.join(','));
  await proof.step(imo, 'inventory overview');
  await latin(imo, '«المخزون»');
  await shoot(imo, 'd4-inventory-overview');
  await imo.context.close();

  // ─── 2. «مستند جديد» ─────────────────────────────────────────────────────────────────────────────────────────────
  await visit(s.page, '/inventory/documents?tab=receipts');
  const menuBtn = s.page.locator('.hub ams-menu-button button');
  await menuBtn.click();
  const menuItems = await s.page.$$eval('.hub ams-menu-button [data-action-id]', (els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('Storekeeper «مستند جديد» = the kinds it may create', JSON.stringify(menuItems) === JSON.stringify(wantCreates), menuItems.join(','));
  await s.page.locator('.hub ams-menu-button [data-action-id="transfer"]').click();
  await s.page.getByLabel('من مخزن').waitFor({ timeout: 10000 });
  await s.page.waitForURL((u) => !u.searchParams.has('new') && u.searchParams.get('tab') === 'transfers', { timeout: 10000 });
  proof.check('«مستند جديد › تحويل» opens the transfer form; `new` dropped from the URL', true, new URL(s.page.url()).search);
  await visit(s.page, '/inventory/documents/new?type=receipt');
  await s.page.getByLabel('المورد / المتبرع').first().waitFor({ timeout: 10000 });
  proof.check('/inventory/documents/new?type=receipt → the receipt form open (InvDocNew)', new URL(s.page.url()).searchParams.get('tab') === 'receipts');

  // ─── 3a. receipt → line → confirm → the InvDoc page ───────────────────────────────────────────────────────────────
  await optionByPrefix(s.page.getByLabel('المورد / المتبرع').first(), vendorName);
  await s.page.getByLabel('المخزن', { exact: true }).first().selectOption({ label: whName });
  const [rc] = await Promise.all([resp(s.page, 'POST', '/api/inventory/receipts'), s.page.getByRole('button', { name: 'حفظ', exact: true }).first().click()]);
  const receiptId = (await rc.json()).id;
  await drawer(s.page).waitFor();
  await drawer(s.page).getByRole('button', { name: '+ إضافة سطر' }).click();
  await drawer(s.page).getByLabel('الصنف').selectOption({ label: pName });
  await drawer(s.page).getByLabel('الكمية', { exact: true }).fill('4');
  await Promise.all([resp(s.page, 'POST', `/api/inventory/receipts/${receiptId}/items`), drawer(s.page).getByRole('button', { name: 'إضافة', exact: true }).click()]);
  await s.page.waitForLoadState('networkidle');
  const [cf] = await Promise.all([resp(s.page, 'PUT', `/api/inventory/receipts/${receiptId}/confirm`), drawer(s.page).getByRole('button', { name: 'تأكيد الاستلام' }).click()]);
  const rcv = await lib.api('GET', `/api/inventory/receipts/${receiptId}`, sk);
  numbers.receipt = rcv.receiptNumber;
  proof.check(`Storekeeper: receipt ${rcv.receiptNumber} created from «مستند جديد», a line, confirmed`, cf.status() === 204 && rcv.status === 'Confirmed', rcv.status);
  await drawer(s.page).locator('[data-testid="drawer-page-link"]').click();
  await s.page.waitForURL(new RegExp(`/inventory/documents/receipt/${receiptId}$`));
  const head = s.page.locator('[data-testid="inventory-document"]');
  await head.waitFor();
  await s.page.locator('[data-testid="receipt-confirmed-by"]').waitFor({ timeout: 10000 });
  const headText = (await head.innerText()).replace(/\s+/g, ' ');
  const confirmedBy = await s.page.locator('[data-testid="receipt-confirmed-by"]').innerText();
  proof.check('InvDoc page: «إذن استلام», the number, «مؤكد», warehouse · date', headText.includes('إذن استلام') && headText.includes(rcv.receiptNumber) && headText.includes('مؤكد') && headText.includes(whName), headText);
  proof.check('InvDoc page: the drawer inline (no scrim), its history — «أكّده» the Storekeeper', (await s.page.locator('.ams-scrim').count()) === 0 && confirmedBy.trim().length > 0 && confirmedBy.trim() !== '—', confirmedBy);
  await proof.step(s, `InvDoc receipt ${rcv.receiptNumber}`);
  await latin(s, 'the InvDoc page');
  await shoot(s, 'd4-inventory-document');

  // ─── 3b. a distribution with a source ─────────────────────────────────────────────────────────────────────────────
  await visit(s.page, '/inventory/documents?tab=distributions&new=1');
  await s.page.locator('#app-shell-warehouse-scope').selectOption(f.ids.main).catch(() => {});
  await s.page.getByLabel('المستفيد').waitFor({ timeout: 10000 });
  await optionByPrefix(s.page.getByLabel('المستفيد'), benName);
  await s.page.getByLabel('المخزن', { exact: true }).last().selectOption({ label: whName });
  await s.page.waitForResponse((r) => r.url().includes('/distributions/sources'));
  await s.page.locator('.source-group').getByLabel('مورد / متبرع').check();
  await s.page.getByLabel('المورد / المتبرع').locator('option', { hasText: vendorName }).waitFor({ state: 'attached' });
  await optionByPrefix(s.page.getByLabel('المورد / المتبرع'), vendorName);
  await Promise.all([s.page.waitForURL(/open=/), s.page.getByRole('button', { name: 'حفظ' }).first().click()]);
  const dstId = new URL(s.page.url()).searchParams.get('open');
  const dst = await lib.api('GET', `/api/inventory/distributions/${dstId}`, sk);
  numbers.distribution = dst.distributionNumber;
  proof.check(`Storekeeper: distribution ${dst.distributionNumber} with a source (the vendor)`, dst.source === 'Supplier' && dst.sourceSupplierId === f.ids.vendor, `${dst.source}`);
  await proof.step(s, `distribution ${dst.distributionNumber}`);
  await visit(s.page, `/inventory/documents/distribution/${dstId}`);
  await s.page.locator('[data-testid="inventory-document"]', { hasText: dst.distributionNumber }).waitFor({ timeout: 10000 });
  proof.check('InvDoc page: the distribution', true, dst.distributionNumber);
  await proof.step(s, `InvDoc distribution ${dst.distributionNumber}`);

  // ─── 3c. a transfer ─────────────────────────────────────────────────────────────────────────────────────────────
  await visit(s.page, '/inventory/documents?tab=transfers&new=1');
  await s.page.getByLabel('من مخزن').waitFor({ timeout: 10000 });
  await s.page.getByLabel('من مخزن').selectOption({ label: whName });
  const destOpts = await s.page.getByLabel('إلى مخزن').locator('option').allInnerTexts();
  const dest = destOpts.map((o) => o.trim()).find((o) => o && !o.startsWith('—') && !o.startsWith('اختر') && o !== whName);
  await s.page.getByLabel('إلى مخزن').selectOption({ label: dest });
  const [tc] = await Promise.all([resp(s.page, 'POST', '/api/inventory/transfers'), s.page.getByRole('button', { name: 'حفظ', exact: true }).first().click()]);
  const trfId = (await tc.json()).id;
  const trf = await lib.api('GET', `/api/inventory/transfers/${trfId}`, sk);
  numbers.transfer = `${trf.transferNumber} → ${dest}`;
  proof.check(`Storekeeper: transfer ${trf.transferNumber} created (${whName} → ${dest})`, tc.status() === 201 && trf.sourceWarehouseId === f.ids.main);
  await proof.step(s, `transfer ${trf.transferNumber}`);
  await visit(s.page, `/inventory/documents/transfer/${trfId}`);
  await s.page.locator('[data-testid="inventory-document"]', { hasText: trf.transferNumber }).waitFor({ timeout: 10000 });
  await proof.step(s, `InvDoc transfer ${trf.transferNumber}`);

  // ─── 3d. kitchen request → issue ─────────────────────────────────────────────────────────────────────────────────
  // a kitchen WITHOUT its own store (a kitchen with one must be issued from it — KitchenIssue.WarehouseNotKitchenStore —
  // and the inventory issue form offers main warehouses only): KPROOF kitchen, the KitchenManager on staff, a season
  const k2 = (await lib.api('POST', '/api/kitchens', admin, { nameAr: `KPROOF-مطبخ بلا مخزن ${f.tag}`, nameEn: null, location: null })).id;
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
  await reqRow.getByRole('button', { name: 'صرف من هذا الطلب' }).click();
  await s.page.waitForURL(/tab=issues/);
  await s.page.getByLabel('المخزن', { exact: true }).first().waitFor({ timeout: 10000 });
  const whSel = s.page.getByLabel('المخزن', { exact: true }).first();
  const whOpts = (await whSel.locator('option').allInnerTexts()).map((o) => o.trim());
  log(`issue form warehouses: ${whOpts.join(' | ')}; selected ${await whSel.evaluate((e) => e.selectedOptions[0]?.textContent?.trim())}`);
  await whSel.selectOption({ label: whName });
  const [ic] = await Promise.all([resp(s.page, 'POST', '/api/inventory/kitchen-issues'), s.page.getByRole('button', { name: 'حفظ', exact: true }).first().click()]);
  const icBody = await ic.json().catch(() => null);
  proof.check(`Storekeeper: «صرف من هذا الطلب» → the issue saved (${ic.status()})`, ic.status() === 201 && !!icBody?.id, JSON.stringify(icBody).slice(0, 200));
  const issueId = icBody?.id;
  await visit(s.page, `/inventory/documents/kitchen-issue/${issueId}`);
  const page = s.page.locator('.ams-drawer--page');
  await page.waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: '+ إضافة سطر' }).click();
  await page.getByLabel('الصنف').selectOption({ label: pName });
  await page.getByLabel('الكمية', { exact: true }).fill('3');
  await Promise.all([resp(s.page, 'POST', `/api/inventory/kitchen-issues/${issueId}/items`), page.getByRole('button', { name: 'إضافة', exact: true }).click()]);
  await s.page.waitForLoadState('networkidle');
  const [icf] = await Promise.all([resp(s.page, 'PUT', `/api/inventory/kitchen-issues/${issueId}/confirm`), page.getByRole('button', { name: 'تأكيد الصرف' }).click()]);
  const issue = await lib.api('GET', `/api/inventory/kitchen-issues/${issueId}`, sk);
  numbers.issue = `${issue.number} ← ${reqNumber}`;
  proof.check(`Storekeeper: kitchen request ${reqNumber} → issue ${issue.number} confirmed on its InvDoc page`, icf.status() === 204 && issue.requestId === reqId && issue.status !== 'Draft', issue.status);
  await proof.step(s, `InvDoc kitchen issue ${issue.number}`);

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
  proof.check('InventoryManager «الأصناف»: products + categories/units tabs', pTabs.length === 2, pTabs.join(' | '));
  await im.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
  await proof.step(im, 'products');
  await shoot(im, 'd4-products', { table: true });
  await im.page.locator('.hub [role="tab"][data-tab-id="categories-units"]').click();
  // the tab's screen is lazy-loaded: wait for its content, not just the network
  const shown = await im.page.waitForFunction(() => {
    const t = document.querySelector('.hub__panel')?.textContent ?? '';
    return t.includes('التصنيفات') && t.includes('الوحدات');
  }, null, { timeout: 10000 }).then(() => true, () => false);
  proof.check('InventoryManager: categories and units shown', shown, '');
  await proof.step(im, 'categories + units');

  await visit(s.page, '/inventory/documents?tab=receipts');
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
