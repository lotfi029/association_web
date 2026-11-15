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
// INV3-W: ported to Inventory V3 - the overview's five stat cards, «مستند جديد» on /inventory/documents (the create
//   window → /inventory/documents/new), the documents (PR / SI / ST) on their V3 page /inventory/documents/:id, the
//   items page's four tabs. Dropped (feature gone in V3): the distribution's stock source (stock is pooled, D1), the
//   kitchen request → issue (kitchen-deferred, WD3), the batch trace (no batches, D12), and the old InvDoc URLs that
//   landed on a record (old ids are gone with INV2's data, WD4 - an old URL lands on a list now).
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';
// INV2-S8: the create actions now come from the IA's stock entries page.
import { IA_PAGES } from '../../src/app/core/nav/ia.ts';
// INV3-W: the V3 document rules - the create window's types and their create gates.
import { DOC_GATES, DOC_TYPES } from '../../src/app/features/inventory/documents/shared/document-rules.ts';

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
  const benName = lib.sql1(`select "NameAr" from ben."Families" where "Id"='${f.ids.beneficiary}'`);
  const product = await f.product('D4');
  const pName = lib.sql1(`select "NameAr" from inv."Items" where "Id"='${product}'`); // INV3-W: Products → Items
  // stock in W for the issue / transfer (a vendor purchase receipt)
  await f.receipt(f.ids.main, [[product, 30, 9.5]], { token: sk });
  // INV3-W: the kitchen-store receipt is gone (kitchen-deferred, WD3).
  log(`data ${f.tag}: ${whName}, ${pName}`);

  const s = await login(browser, 'Storekeeper');
  const claims = await tokenClaims(s.page);
  const has = (p) => claims.permissions.includes(p);

  // INV3-W: the five V3 document types («المستندات» page's actions, each with its create permission).
  const docActions = IA_PAGES.find((p) => p.id === 'docs').actions;
  const kinds = docActions.map((a) => [a.id, a.permission]);
  const wantCreates = DOC_TYPES.filter((t) => has(DOC_GATES[t].create));
  const H = (h) => ({
    postingDate: lib.today(), sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null,
    familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: `KPROOF-D4 ${f.tag}`, ...h,
  });
  const L = (itemId, qty, extra = {}) => ({
    itemId, uomId: null, qty, rate: null, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null,
    autoNumber: false, unitIds: null, notes: null, ...extra,
  });

  // ─── 1. InvOverview (`Inventory.Dashboard.View` — the InventoryManager; the Storekeeper is refused as before) ──────
  proof.check('Storekeeper: no Inventory.Dashboard.View → no «المخزون» overview (refused as its old route)', !has('Inventory.Dashboard.View'));
  const imo = await login(browser, 'InventoryManager');
  const imoClaims = await tokenClaims(imo.page);
  await visit(imo.page, '/inventory');
  await imo.page.locator('[data-testid="inv-stats"] ams-stat-card').first().waitFor({ timeout: 10000 });
  const dash = await lib.api('GET', '/api/inventory/dashboard', f.tokens.im);
  const stats = await imo.page.locator('[data-testid="inv-stats"] ams-stat-card').allInnerTexts();
  const n = (x) => String(x);
  const digits = (t) => t.replace(/[,٬\s]/g, '');
  // INV3-W: five V3 cards (value, kitchen stores value, below minimum, donations this month, in transit); the counts are
  // compared with the dashboard read (the money cards are formatted, the counts are exact).
  proof.check('InventoryManager «المخزون»: five stat cards, the counts = the dashboard read', stats.length === 5 && digits(stats[2]).includes(n(dash.belowMinimum)) && digits(stats[3]).includes(n(dash.donationsThisMonth)) && digits(stats[4]).includes(n(dash.inTransit)),
    stats.map((x) => x.replace(/\s+/g, ' ')).join(' | '));
  const creates = await imo.page.$$eval('[data-create]', (els) => [...new Set(els.map((e) => e.getAttribute('data-create')))]);
  const imCreates = kinds.filter(([, p]) => imoClaims.permissions.includes(p)).map(([id]) => id);
  proof.check('InventoryManager «إنشاء مستند» = the kinds it may create (INV3-W)', JSON.stringify(creates) === JSON.stringify(imCreates), creates.join(','));
  await proof.step(imo, 'inventory overview');
  await latin(imo, '«المخزون»');
  await shoot(imo, 'd4-inventory-overview');
  await imo.context.close();

  // ─── 2. «مستند جديد» (INV3-W: on /inventory/documents; was «حركة جديدة» on the stock entries) ───────────────────────
  await visit(s.page, '/inventory/documents');
  await s.page.locator('[data-testid="document-new"]').click();
  // INV3-W: the list's own menu (the hub header carries the page's IA actions too - a second «مستند جديد», ids ob…sa).
  const listMenu = s.page.locator('ams-menu-button:has([data-testid="document-new"])');
  const menuItems = await listMenu.locator('.ams-menu-button__pop [data-action-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-action-id')));
  proof.check('Storekeeper «مستند جديد» = the kinds it may create', JSON.stringify(menuItems) === JSON.stringify(wantCreates), menuItems.join(','));
  await listMenu.locator('.ams-menu-button__pop [data-action-id="StockTransfer"]').click();
  // FW: the item opens the floating window; pick both warehouses if none is preset, then «متابعة».
  {
    const qs = s.page.locator('[data-testid="document-quick-create"]');
    await qs.waitFor({ timeout: 10000 });
    for (const id of ['dq-source', 'dq-target']) {
      const sel = qs.locator(`[data-testid="${id}"] select`);
      if (!(await sel.inputValue())) await sel.selectOption({ index: 1 });
    }
    await qs.locator('[data-testid="dialog-save"] button').click();
  }
  await s.page.waitForURL((u) => u.pathname === '/inventory/documents/new' && u.searchParams.get('type') === 'StockTransfer', { timeout: 10000 });
  await s.page.locator('[data-testid="doc-source"]').waitFor({ timeout: 10000 });
  proof.check('«مستند جديد › تحويل» opens the document page as a transfer', (await s.page.locator('[data-testid="doc-target"]').count()) === 1, new URL(s.page.url()).pathname + new URL(s.page.url()).search);
  // INV3-W: an old INV2 list URL lands on its V3 tab (no record: old ids are gone, WD4).
  await visit(s.page, '/inventory/stock-entries?type=Receipt');
  await s.page.waitForURL((u) => u.pathname === '/inventory/documents' && u.searchParams.get('tab') === 'pr', { timeout: 10000 });
  const nu = new URL(s.page.url());
  proof.check('/inventory/stock-entries?type=Receipt → /inventory/documents?tab=pr (redirect)', nu.pathname === '/inventory/documents' && nu.searchParams.get('tab') === 'pr' && !nu.searchParams.has('type'), nu.pathname + nu.search);

  // ─── 3a. a purchase receipt → its document page (INV3-W: a submitted PR through the API, its V3 page read in the browser)
  const rcCreated = await lib.api('POST', '/api/inventory/purchase-receipts', sk, {
    header: H({ targetWarehouseId: f.ids.main, receiptKind: 'Purchase', supplierId: f.ids.vendor }),
    lines: [L(product, 4, { rate: 9.5 })],
  });
  const receiptId = rcCreated.id;
  await lib.api('POST', `/api/inventory/purchase-receipts/${receiptId}/submit`, sk, {});
  const rcv = (await lib.api('GET', `/api/inventory/purchase-receipts/${receiptId}`, sk)).header;
  numbers.receipt = rcv.number;
  proof.check(`Storekeeper: receipt ${rcv.number} submitted`, rcv.status === 'Submitted', rcv.status);
  await visit(s.page, `/inventory/documents/${receiptId}`);
  const head = s.page.locator('[data-testid="document-page"]');
  await head.waitFor({ timeout: 15000 });
  await head.getByText(rcv.number).waitFor({ timeout: 10000 });
  const headText = (await head.innerText()).replace(/\s+/g, ' ');
  const target = await s.page.locator('[data-testid="doc-target"] select').inputValue();
  proof.check('document page: «استلام», the number, «معتمد», the warehouse', headText.includes('استلام') && headText.includes(rcv.number) && headText.includes('معتمد') && target === f.ids.main, `${headText} | warehouse ${target === f.ids.main ? whName : target}`);
  proof.check('document page: inline (no scrim)', (await s.page.locator('.ams-scrim').count()) === 0);
  await proof.step(s, `document receipt ${rcv.number}`);
  await latin(s, 'the document page');
  await shoot(s, 'd4-inventory-document');

  // ─── 3b. a family issue (INV3-W: an SI to a family; the INV2 «stock source» supplier is gone - stock is pooled, D1)
  const dstCreated = await lib.api('POST', '/api/inventory/stock-issues', sk, {
    header: H({ sourceWarehouseId: f.ids.main, issueTo: 'Family', familyId: f.ids.beneficiary }),
    lines: [L(product, 1)],
  });
  const dstId = dstCreated.id;
  const dst = (await lib.api('GET', `/api/inventory/stock-issues/${dstId}`, sk)).header;
  numbers.distribution = dst.number;
  proof.check(`Storekeeper: family issue ${dst.number} (Draft) to the fixture family`, dst.issueTo === 'Family' && dst.familyId === f.ids.beneficiary && dst.status === 'Draft', `${dst.issueTo} ${dst.status}`);
  await visit(s.page, `/inventory/documents/${dstId}`);
  await s.page.locator('[data-testid="document-page"]', { hasText: dst.number }).waitFor({ timeout: 10000 });
  await s.page.locator('main').getByText(benName).first().waitFor({ timeout: 10000 }).catch(() => {});
  const dstText = await s.page.locator('main').evaluate((m) => m.innerText + ' ' + [...m.querySelectorAll('input')].map((i) => i.value).join(' '));
  proof.check('document page: the family issue names the family', dstText.includes(benName), dst.number);
  await proof.step(s, `document family issue ${dst.number}`);

  // ─── 3c. a transfer (INV3-W: a Draft ST) ────────────────────────────────────────────────────────────────────────
  // a KPROOF main warehouse the Storekeeper keeps is the destination
  const dest = `KPROOF-مخزن D4 ${f.tag}`;
  const destId = (await lib.api('POST', '/api/inventory/warehouses', admin, { code: `KPR-D4-${f.tag}`, nameAr: dest, warehouseType: 'Main', address: null, notes: 'KPROOF D4' })).id;
  await lib.api('POST', `/api/inventory/warehouses/${destId}/keepers`, admin, { employeeId: f.users.sk.id });
  const tc = await lib.api('POST', '/api/inventory/stock-transfers', sk, {
    header: H({ sourceWarehouseId: f.ids.main, targetWarehouseId: destId }),
    lines: [L(product, 1)],
  });
  const trfId = tc.id;
  const trf = (await lib.api('GET', `/api/inventory/stock-transfers/${trfId}`, sk)).header;
  numbers.transfer = `${trf.number} → ${dest}`;
  proof.check(`Storekeeper: transfer ${trf.number} created (${whName} → ${dest})`, trf.sourceWarehouseId === f.ids.main && trf.targetWarehouseId === destId && trf.docType === 'StockTransfer');
  await visit(s.page, `/inventory/documents/${trfId}`);
  await s.page.locator('[data-testid="document-page"]', { hasText: trf.number }).waitFor({ timeout: 10000 });
  await proof.step(s, `document transfer ${trf.number}`);

  // ─── 3d. INV3-W: the kitchen request → issue step is dropped - an issue to a kitchen is kitchen-deferred (WD3, API
  //     `Issue.KitchenNotAvailable`; the Inventory kitchen-requests screen is gone).

  // ─── 4. INV3-W: the batch trace («مسار الدفعة») is dropped - V3 has no batches (D12). InvProducts → «الأصناف» ──────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, '/inventory/items');
  const pTabs = await im.page.locator('.hub [role="tab"]').allInnerTexts();
  proof.check('InventoryManager «الأصناف»: items + attributes + groups + units tabs (INV3-W)', pTabs.length === 4, pTabs.join(' | '));
  await im.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
  await proof.step(im, 'items');
  await shoot(im, 'd4-products', { table: true });
  await im.page.locator('.hub [role="tab"][data-tab-id="groups"]').click();
  // the tab's screen is lazy-loaded: wait for its content, not just the network
  const shown = await im.page.waitForFunction(() => {
    const t = document.querySelector('.hub__panel')?.textContent ?? '';
    return t.includes('الأقسام') && t.includes('مستويات');
  }, null, { timeout: 10000 }).then(() => true, () => false);
  proof.check('InventoryManager: the item-group tree is shown', shown, '');
  await proof.step(im, 'groups');

  await visit(s.page, '/inventory/documents'); // INV3-W: the documents list
  await s.page.locator('[data-testid="documents-table"]').waitFor({ timeout: 10000 });
  await shoot(s, 'd4-inventory-documents', { table: true });
  await s.context.close();
  await im.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
