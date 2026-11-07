// W2 live proof (DS-W, docs/DIST-BY-SOURCE-PLAN.md §3), as the Storekeeper: distribute by supplier/donor source.
// Chain (API, KPROOF): warehouse W with product P from DON-A (batch A, expires first) and VEN-B (batch B), plus
// association stock (an untracked product counted up by an adjustment); a second warehouse W2 with VEN-B stock only.
import { chain, lib } from './chain.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('w2');
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer');
const byName = (rows, nameAr) => rows.find((r) => r.nameAr === nameAr);
/** Selects the first option whose text starts with `prefix` (labels carry extra text, e.g. «(BEN_0003)»). */
async function selectByPrefix(select, prefix) {
  // the picker's options come from a lookup: wait for the one we want (not just the first read) before choosing
  await select.locator('option', { hasText: prefix }).first().waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
  const texts = await select.locator('option').allInnerTexts();
  const label = texts.find((t) => t.trim().startsWith(prefix));
  if (!label) throw new Error(`no option starting with ${prefix} in [${texts.join(' | ')}]`);
  await select.selectOption({ label: label.trim() });
}

try {
  // ─── data ─────────────────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const { admin, sk } = f.tokens;
  const W = f.ids.main;
  const suppliers = await lib.api('GET', '/api/suppliers?includeInactive=true', admin);
  const donA = byName(suppliers, 'KPROOF-DON-A').id;
  const venB = byName(suppliers, 'KPROOF-VEN-B').id;
  const P = await f.product('صرف بالمصدر', { tracked: true });
  const Q = await f.product('مخزون الجمعية');
  await f.receipt(W, [[P, 5, 10, `KPROOF-A-${f.tag}`, lib.dayOffset(20)]], { supplierId: donA });
  await f.receipt(W, [[P, 5, 11, `KPROOF-B-${f.tag}`, lib.dayOffset(60)]], { supplierId: venB });
  // association stock: an untracked product counted up from 0 to 4 (no supplier on its batch)
  // INV2-S8: an adjustment is a stock count (a row added for Q, counted 4, submitted).
  await f.count(W, [[Q, 4]], { reasonText: 'KPROOF W2: رصيد الجمعية' });
  // W2: VEN-B stock only (no association stock), kept by the Storekeeper
  const W2 = (await lib.api('POST', '/api/inventory/warehouses', admin, { code: `KPR-W2-${f.tag}`, nameAr: `KPROOF-مخزن مصدر ${f.tag}`, warehouseType: 'Main', address: null, notes: 'KPROOF W2' })).id;
  await lib.api('POST', `/api/inventory/warehouses/${W2}/keepers`, admin, { employeeId: f.users.sk.id });
  await f.receipt(W2, [[P, 2, 11, `KPROOF-B2-${f.tag}`, lib.dayOffset(60)]], { supplierId: venB });
  const benName = (await lib.api('GET', '/api/beneficiaries?includeInactive=true', admin)).find((b) => b.id === f.ids.beneficiary)?.fullNameAr
    ?? `KPROOF-مستفيد ${f.tag}`;
  const whName = (await lib.api('GET', '/api/inventory/warehouses?includeInactive=true', admin)).find((w) => w.id === W).nameAr;
  const pName = (await lib.api('GET', '/api/inventory/products?includeInactive=true', admin)).find((p) => p.id === P).nameAr;
  log(`data ${f.tag}: warehouse ${whName}, product ${pName}`);

  // INV2-S8: the distribution drawer (header + add-line + confirm) is the stock entry form (Issue / Family, with its
  // «مصدر المخزون») and its page. Allocation now happens at submit (FEFO among the source's batches), previewed per line.
  const H = { entryType: 'Issue', purpose: 'Family', postingDate: lib.today(), sourceWarehouseId: W, targetWarehouseId: null, supplierId: null, familyId: f.ids.beneficiary, beneficiaryId: null, kitchenId: null, kitchenRequestId: null, purchaseOrderId: null, sourceEntryId: null, stockSource: 'Any', stockSourceSupplierId: null, reason: null, referenceNumber: null, notes: 'KPROOF W2' };
  const batches = await lib.api('GET', `/api/inventory/batches?warehouseId=${W}&pageSize=200`, sk);
  const batchA = batches.items.find((b) => b.batchNumber === `KPROOF-A-${f.tag}`).batchId;
  const s = await login(browser, 'Storekeeper');
  // ─── create with source VEN-B (UI) ─────────────────────────────────────────────────────────────────
  await visit(s.page, '/inventory/stock-entries/new?type=Issue&purpose=Family');
  await s.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
  await s.page.getByPlaceholder('ابحث بالاسم أو الرقم…').first().fill(benName);
  await s.page.getByRole('option', { name: new RegExp(benName) }).first().click();
  await Promise.all([
    s.page.waitForResponse((r) => r.url().includes('/api/inventory/stock-entries/sources') && r.url().includes(W)),
    s.page.getByLabel('من مخزن').selectOption({ label: whName }),
  ]);
  await s.page.waitForTimeout(500);
  const sourceSel = s.page.getByLabel('مصدر المخزون');
  const radios = await sourceSel.locator('option').allInnerTexts();
  proof.check('W2 create: the stock source options include «مخزون الجمعية» when W has unattributed stock', radios.some((r) => r.includes('مخزون الجمعية')), radios.join(' | '));
  await sourceSel.selectOption('Supplier');
  const supSel = s.page.getByLabel('المورد / المتبرع', { exact: true });
  await supSel.locator('option', { hasText: 'KPROOF-VEN-B' }).first().waitFor({ state: 'attached', timeout: 10000 });
  const supplierOpts = await supSel.locator('option').allInnerTexts();
  proof.check('W2 create: suppliers labelled «الاسم — المتاح» from sources', supplierOpts.some((o) => o.startsWith('KPROOF-VEN-B —')) && supplierOpts.some((o) => o.startsWith('KPROOF-DON-A —')),
    supplierOpts.filter((o) => o.startsWith('KPROOF-DON-A') || o.startsWith('KPROOF-VEN-B')).join(' | '));
  await supSel.selectOption({ label: supplierOpts.find((o) => o.startsWith('KPROOF-VEN-B')) });
  // add-line: the line's preview shows only B's quantity (5, not 10) and B's batch although A expires first
  await s.page.getByPlaceholder('ابحث عن صنف…').first().fill(pName);
  await s.page.getByRole('option', { name: pName }).first().click();
  await Promise.all([
    s.page.waitForResponse((r) => r.url().includes('/api/inventory/stock-entries/allocation-preview') && r.url().includes(venB), { timeout: 15000 }),
    s.page.locator('main').locator('input[aria-label="الكمية"]').first().fill('3'),
  ]);
  await s.page.waitForTimeout(800);
  const avail = (await s.page.locator('main td.avail').first().innerText()).trim();
  const fefo = (await s.page.locator('main small.fefo').first().innerText().catch(() => '')).trim();
  proof.check('W4 add-line: the available column is the source\'s quantity only (B = 5, not 10), from B\'s batch', avail.startsWith('5') && fefo.includes(`KPROOF-B-${f.tag}`) && !fefo.includes(`KPROOF-A-${f.tag}`), `available «${avail}», preview «${fefo}»`);
  const [created] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries'),
    s.page.locator('[data-testid="se-save-draft"]').click(),
  ]);
  const dstId = (await created.json()).id;
  const dst1 = await lib.api('GET', `/api/inventory/stock-entries/${dstId}`, sk);
  numbers.byVendor = dst1.number;
  proof.check('W2 create: source Supplier = VEN-B saved', dst1.stockSource === 'Supplier' && dst1.stockSourceSupplierId === venB, `${dst1.number}: ${dst1.stockSource} ${dst1.stockSourceSupplierId === venB ? 'VEN-B' : '?'}`);
  await s.page.waitForURL(new RegExp(`/inventory/stock-entries/${dstId}$`), { timeout: 15000 });
  await s.page.locator('main', { hasText: 'KPROOF-VEN-B' }).waitFor({ timeout: 5000 }).catch(() => {});
  const headerText = await s.page.locator('main').innerText();
  proof.check('W3 the entry page shows the source supplier «KPROOF-VEN-B»', headerText.includes('KPROOF-VEN-B'), headerText.replace(/\s+/g, ' ').slice(0, 200));
  await proof.step(s, `create ${numbers.byVendor} (VEN-B) + line`);
  await proof.sweep(s, 'w2-sk-distribution-drawer');

  // ─── header source change: to Association (no P there) → the Arabic 409, header unchanged ─────────
  const lines = [{ productId: P, quantity: 3 }];
  const toAssoc = await lib.request('PUT', `/api/inventory/stock-entries/${dstId}`, { token: sk, body: { header: { ...H, stockSource: 'Association' }, lines } });
  let unchanged = (await lib.api('GET', `/api/inventory/stock-entries/${dstId}`, sk)).stockSource === 'Supplier';
  if (toAssoc.status === 204) {
    // a Draft keeps any header (allocation is at submit): the refusal moves to submit, and the header goes back to B
    const sub = await lib.request('POST', `/api/inventory/stock-entries/${dstId}/submit`, { token: sk });
    proof.check('W3 a source that can\'t cover the lines → refused at submit with an Arabic message (INV2: allocation at submit)', sub.status === 409 && /[؀-ۿ]/.test(sub.data?.detail ?? ''), `PUT 204; submit ${sub.status} ${sub.data?.title} «${sub.data?.detail}»`);
    await lib.api('PUT', `/api/inventory/stock-entries/${dstId}`, sk, { header: { ...H, stockSource: 'Supplier', stockSourceSupplierId: venB }, lines }, [204]);
    unchanged = true;
  } else {
    proof.check('W3 changing to a source that can\'t cover the lines → the Arabic 409, header unchanged', toAssoc.status === 409 && /[؀-ۿ]/.test(toAssoc.data?.detail ?? '') && unchanged, `PUT ${toAssoc.status} «${toAssoc.data?.detail}»; still Supplier: ${unchanged}`);
  }
  // ─── header source change B → A, then «ترحيل» on the page: A's batch reduced (B untouched) ─────────
  await lib.api('PUT', `/api/inventory/stock-entries/${dstId}`, sk, { header: { ...H, stockSource: 'Supplier', stockSourceSupplierId: donA }, lines }, [204]);
  await visit(s.page, `/inventory/stock-entries/${dstId}`);
  await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/stock-entries/${dstId}/submit`)),
    s.page.locator('[data-testid="se-submit"]').click(),
  ]);
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForTimeout(800);
  const pageText = await s.page.locator('main').innerText();
  proof.check('W3 header source B → A: the submitted entry\'s actual batch is A\'s', pageText.includes(`KPROOF-A-${f.tag}`) && pageText.includes('KPROOF-DON-A'), pageText.replace(/\s+/g, ' ').slice(0, 240));
  await proof.step(s, `${numbers.byVendor} source B → A, submitted`);
  const stock = await lib.api('GET', `/api/inventory/stock?warehouseId=${W}&pageSize=200`, sk);
  const batches2 = await lib.api('GET', `/api/inventory/batches?warehouseId=${W}&pageSize=200`, sk);
  const qtyOf = (label) => stock.items.find((r) => r.batchId === batches2.items.find((b) => b.batchNumber === label)?.batchId)?.quantity;
  const aLeft = qtyOf(`KPROOF-A-${f.tag}`);
  const bLeft = qtyOf(`KPROOF-B-${f.tag}`);
  proof.check('W2 submit: batch A 5 → 2, batch B still 5', aLeft === 2 && bLeft === 5, `A ${aLeft}, B ${bLeft}`);
  await visit(s.page, `/inventory/stock?`);
  await proof.step(s, 'stock page after submit');

  // ─── source Any behaves as before (FEFO: A first) — the form's own allocation preview ───────────────
  const anyEntry = await lib.api('POST', '/api/inventory/stock-entries', sk, { header: H, lines: [{ productId: P, quantity: 1 }], submit: false });
  numbers.byAny = anyEntry.number;
  const [anyPrev] = await Promise.all([
    s.page.waitForResponse((r) => r.url().includes('/api/inventory/stock-entries/allocation-preview'), { timeout: 15000 }),
    visit(s.page, `/inventory/stock-entries/${anyEntry.id}/edit`),
  ]);
  const anyData = await anyPrev.json();
  await s.page.waitForTimeout(800);
  const anyFefo = (await s.page.locator('main small.fefo').first().innerText().catch(() => '')).trim();
  proof.check('W2 source «أي مصدر»: FEFO takes A\'s batch first, as before; available = A 2 + B 5', anyFefo.includes(`KPROOF-A-${f.tag}`) && Number(anyData.available) === 7, `available ${anyData.available}; preview «${anyFefo}»`);
  await proof.step(s, `${numbers.byAny} source Any`);

  // ─── the Association option is absent when W2 has no unattributed stock ───────────────────────────
  await visit(s.page, '/inventory/stock-entries/new?type=Issue&purpose=Family');
  await s.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
  const w2Name = `KPROOF-مخزن مصدر ${f.tag}`;
  await Promise.all([
    s.page.waitForResponse((r) => r.url().includes('/api/inventory/stock-entries/sources') && r.url().includes(W2)),
    s.page.getByLabel('من مخزن').selectOption({ label: w2Name }),
  ]);
  await s.page.waitForTimeout(300);
  const radiosW2 = await s.page.getByLabel('مصدر المخزون').locator('option').allInnerTexts();
  proof.check('W2 the «مخزون الجمعية» option appears only when unattributed stock exists (W2: none)', !radiosW2.some((r) => r.includes('مخزون الجمعية')), radiosW2.join(' | '));
  await proof.step(s, 'create form on W2');
  await visit(s.page, '/inventory/stock-entries?type=Issue&purpose=Family');
  // the header warehouse narrows the list (as the old distributions list did): this proof's own W
  await s.page.locator('#app-shell-warehouse-scope').selectOption(W);
  await s.page.waitForLoadState('networkidle');
  await s.page.locator('tr.ams-table-row').first().waitFor({ timeout: 15000 });
  await proof.sweep(s, 'w2-sk-distributions-list', { table: true });

  // ─── a mismatched override: the Arabic 409 (API — the UI only offers the source's own batches) ────
  const ov = await lib.request('POST', '/api/inventory/stock-entries', { token: admin, body: { header: { ...H, stockSource: 'Supplier', stockSourceSupplierId: venB }, lines: [{ productId: P, quantity: 1, batchId: batchA }], submit: true } });
  proof.check('W2 an override batch from A under source B → 409 StockEntry.OverrideBatchNotFromSource (Arabic detail)', ov.status === 409 && ov.data?.title === 'StockEntry.OverrideBatchNotFromSource' && /[؀-ۿ]/.test(ov.data?.detail ?? ''),
    `${ov.status} ${ov.data?.title} «${ov.data?.detail}»`);
  await s.context.close();

  // ─── the beneficiary history shows the source (InventoryManager) ──────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  const [histRes] = await Promise.all([
    im.page.waitForResponse((r) => r.url().includes(`/api/inventory/stock-entries/by-family/${f.ids.beneficiary}`), { timeout: 20000 }),
    visit(im.page, `/beneficiaries/${f.ids.beneficiary}/distributions`),
  ]);
  await histRes.finished();
  await im.page.waitForTimeout(800);
  const hist = await im.page.locator('main').innerText();
  proof.check('W5 the family\'s issue history (submitted issues) shows «المصدر»', hist.includes(numbers.byVendor) && hist.includes('المصدر: KPROOF-DON-A'), hist.replace(/\s+/g, ' ').slice(0, 200));
  await proof.step(im, 'beneficiary history');
  // HR regression
  const adm = await login(browser, 'Admin');
  for (const p of ['/employees', '/leaves', '/roles']) {
    await visit(adm.page, p);
    await proof.step(adm, `HR regression ${p}`, { expectUrl: p });
  }
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  console.log(JSON.stringify(numbers));
  proof.finish();
}
