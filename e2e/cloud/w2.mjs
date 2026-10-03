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
  const adj = (await lib.api('POST', '/api/inventory/adjustments', admin, { warehouseId: W, adjustmentDate: lib.today(), reason: 'PhysicalCountDifference', reasonText: 'KPROOF W2: رصيد الجمعية' })).id;
  await lib.api('POST', `/api/inventory/adjustments/${adj}/items`, admin, { productId: Q, batchId: null, countedQuantity: 4 });
  await lib.api('PUT', `/api/inventory/adjustments/${adj}/confirm`, admin, undefined, [204]);
  // W2: VEN-B stock only (no association stock), kept by the Storekeeper
  const W2 = (await lib.api('POST', '/api/inventory/warehouses', admin, { code: `KPR-W2-${f.tag}`, nameAr: `KPROOF-مخزن مصدر ${f.tag}`, nameEn: null, warehouseType: 'Main', address: null, notes: 'KPROOF W2' })).id;
  await lib.api('POST', `/api/inventory/warehouses/${W2}/keepers`, admin, { employeeId: f.users.sk.id });
  await f.receipt(W2, [[P, 2, 11, `KPROOF-B2-${f.tag}`, lib.dayOffset(60)]], { supplierId: venB });
  const benName = (await lib.api('GET', '/api/beneficiaries?includeInactive=true', admin)).find((b) => b.id === f.ids.beneficiary)?.fullNameAr
    ?? `KPROOF-مستفيد ${f.tag}`;
  const whName = (await lib.api('GET', '/api/inventory/warehouses?includeInactive=true', admin)).find((w) => w.id === W).nameAr;
  const pName = (await lib.api('GET', '/api/inventory/products?includeInactive=true', admin)).find((p) => p.id === P).nameAr;
  log(`data ${f.tag}: warehouse ${whName}, product ${pName}`);

  const s = await login(browser, 'Storekeeper');
  // ─── create with source VEN-B (UI) ─────────────────────────────────────────────────────────────────
  await visit(s.page, '/inventory/distributions');
  // D1 run: the header warehouse defaults to the Storekeeper's first kept warehouse, which on a fresh database is another
  // fixture's — pick this proof's own (as w3 picks its kitchen), so the list shows the documents it creates.
  await s.page.locator('#app-shell-warehouse-scope').selectOption(W);
  await s.page.waitForLoadState('networkidle');
  await s.page.getByRole('button', { name: 'صرف جديد' }).click();
  await selectByPrefix(s.page.getByLabel('المستفيد'), benName);
  await s.page.getByLabel('المخزن', { exact: true }).last().selectOption({ label: whName });
  await s.page.waitForResponse((r) => r.url().includes('/distributions/sources'));
  // D2 run: the radios render a tick after the response — wait for the option (≤ 5 s) before reading them.
  await s.page.locator('.source-group .radio-row', { hasText: 'مخزون الجمعية' }).waitFor({ timeout: 5000 }).catch(() => {});
  const radios = await s.page.locator('.source-group .radio-row').allInnerTexts();
  proof.check('W2 create: the source radios include «مخزون الجمعية» when W has unattributed stock', radios.some((r) => r.includes('مخزون الجمعية')), radios.join(' | '));
  await s.page.locator('.source-group').getByLabel('مورد / متبرع').check();
  await s.page.getByLabel('المورد / المتبرع').locator('option', { hasText: 'KPROOF-VEN-B' }).waitFor({ state: 'attached' });
  const supplierOpts = await s.page.getByLabel('المورد / المتبرع').locator('option').allInnerTexts();
  proof.check('W2 create: suppliers labelled «الاسم — النوع (المتاح: N)» from sources', supplierOpts.some((o) => o.startsWith('KPROOF-VEN-B — مورد (المتاح:')) && supplierOpts.some((o) => o.startsWith('KPROOF-DON-A — متبرع مؤسسي (المتاح:')),
    supplierOpts.filter((o) => o.startsWith('KPROOF-DON-A') || o.startsWith('KPROOF-VEN-B')).join(' | '));
  await s.page.getByLabel('المورد / المتبرع').selectOption({ label: supplierOpts.find((o) => o.startsWith('KPROOF-VEN-B')) });
  await Promise.all([s.page.waitForURL(/open=/), s.page.getByRole('button', { name: 'حفظ' }).first().click()]);
  const dstId = new URL(s.page.url()).searchParams.get('open');
  const dst1 = await lib.api('GET', `/api/inventory/distributions/${dstId}`, sk);
  numbers.byVendor = dst1.distributionNumber;
  proof.check('W2 create: source Supplier = VEN-B saved', dst1.source === 'Supplier' && dst1.sourceSupplierId === venB, `${dst1.distributionNumber}: ${dst1.source} ${dst1.sourceSupplierId === venB ? 'VEN-B' : '?'}`);
  await s.page.waitForLoadState('networkidle');
  // the header's names resolve through ReferenceStore after the detail loads (R1) — wait for them (≤ 5 s)
  await drawer(s.page).locator('dl', { hasText: 'KPROOF-VEN-B' }).waitFor({ timeout: 5000 }).catch(() => {});
  const headerText = await drawer(s.page).locator('dl').innerText();
  proof.check('W3 drawer header shows «المصدر: KPROOF-VEN-B»', headerText.includes('KPROOF-VEN-B'), headerText.replace(/\s+/g, ' ').slice(0, 160));

  // ─── add-line: only B's quantity is offered; the line takes B's batch even though A expires first ──
  await drawer(s.page).getByRole('button', { name: '+ إضافة سطر' }).click();
  await s.page.waitForResponse((r) => r.url().includes('/available-stock'));
  await drawer(s.page).getByLabel('الصنف').locator('option', { hasText: pName }).waitFor({ state: 'attached' });
  const productOpts = (await drawer(s.page).getByLabel('الصنف').locator('option').allInnerTexts()).filter((o) => !o.startsWith('—'));
  proof.check('W4 add-line: the product shows the source\'s available quantity only (B = 5, not 10)', productOpts.some((o) => o.startsWith(pName) && o.includes('(المتاح من المصدر: 5')), productOpts.join(' | '));
  await drawer(s.page).getByLabel('الصنف').selectOption({ label: productOpts.find((o) => o.startsWith(pName)) });
  await drawer(s.page).getByLabel('الكمية', { exact: true }).fill('3');
  await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/items')), drawer(s.page).getByRole('button', { name: 'إضافة', exact: true }).click()]);
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForTimeout(800);
  let lineRow = await drawer(s.page).locator('table.lines tbody tr').first().innerText();
  proof.check('W4 the line is allocated from VEN-B\'s batch (B), not A (which expires first)', lineRow.includes(`KPROOF-B-${f.tag}`) && lineRow.includes('KPROOF-VEN-B'), lineRow.replace(/\s+/g, ' '));
  await proof.step(s, `create ${numbers.byVendor} (VEN-B) + line`);
  await proof.sweep(s, 'w2-sk-distribution-drawer', { drawer: '.ams-drawer' });

  // ─── header source change: to Association (no P there) → the Arabic 409, header unchanged ─────────
  await drawer(s.page).getByRole('button', { name: 'تعديل البيانات' }).click();
  await s.page.waitForResponse((r) => r.url().includes('/distributions/sources'));
  await drawer(s.page).locator('.source-group').getByLabel('مخزون الجمعية (بدون مورد)').check();
  const note = await drawer(s.page).locator('.source-group .hint--warn').innerText().catch(() => '');
  const [res409] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/inventory/distributions/${dstId}`)),
    drawer(s.page).getByRole('button', { name: 'حفظ' }).click(),
  ]);
  await s.page.waitForTimeout(400);
  const err409 = await drawer(s.page).locator('.inline-error').innerText().catch(() => '');
  const unchanged = (await lib.api('GET', `/api/inventory/distributions/${dstId}`, sk)).source === 'Supplier';
  proof.check('W3 changing to a source that can\'t cover the lines → the Arabic 409, header unchanged', res409.status() === 409 && /[؀-ۿ]/.test(err409) && unchanged && note.includes('سيُعاد توزيع البنود'),
    `note «${note}»; PUT ${res409.status()} «${err409}»; still Supplier: ${unchanged}`);
  // ─── header source change B → A: the line switches to A's batch at once ──────────────────────────
  await drawer(s.page).locator('.source-group').getByLabel('مورد / متبرع').check();
  await drawer(s.page).getByLabel('المورد / المتبرع').locator('option', { hasText: 'KPROOF-DON-A' }).waitFor({ state: 'attached' });
  const hOpts = await drawer(s.page).getByLabel('المورد / المتبرع').locator('option').allInnerTexts();
  await drawer(s.page).getByLabel('المورد / المتبرع').selectOption({ label: hOpts.find((o) => o.startsWith('KPROOF-DON-A')) });
  await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith(`/api/inventory/distributions/${dstId}`) && r.status() === 204),
    drawer(s.page).getByRole('button', { name: 'حفظ' }).click(),
  ]);
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForTimeout(800);
  lineRow = await drawer(s.page).locator('table.lines tbody tr').first().innerText();
  proof.check('W3 header source B → A re-allocates the line to A\'s batch visibly', lineRow.includes(`KPROOF-A-${f.tag}`) && lineRow.includes('KPROOF-DON-A'), lineRow.replace(/\s+/g, ' '));
  await proof.step(s, `${numbers.byVendor} source B → A`);
  // ─── confirm → A's batch reduced on the stock page (B untouched) ─────────────────────────────────
  await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/confirm')),
    drawer(s.page).getByRole('button', { name: 'تأكيد الصرف' }).click(),
  ]);
  await s.page.waitForLoadState('networkidle');
  const stock = await lib.api('GET', `/api/inventory/stock?warehouseId=${W}&pageSize=200`, sk);
  const batches = await lib.api('GET', `/api/inventory/batches?warehouseId=${W}&pageSize=200`, sk);
  const qtyOf = (label) => stock.items.find((r) => r.batchId === batches.items.find((b) => b.batchNumber === label)?.batchId)?.quantity;
  const aLeft = qtyOf(`KPROOF-A-${f.tag}`);
  const bLeft = qtyOf(`KPROOF-B-${f.tag}`);
  proof.check('W2 confirm: batch A 5 → 2, batch B still 5', aLeft === 2 && bLeft === 5, `A ${aLeft}, B ${bLeft}`);
  await visit(s.page, `/inventory/stock?`);
  await proof.step(s, 'stock page after confirm');

  // ─── source Any behaves as before (FEFO: A first) ─────────────────────────────────────────────────
  await visit(s.page, '/inventory/distributions');
  await s.page.getByRole('button', { name: 'صرف جديد' }).click();
  await selectByPrefix(s.page.getByLabel('المستفيد'), benName);
  await s.page.getByLabel('المخزن', { exact: true }).last().selectOption({ label: whName });
  await Promise.all([s.page.waitForURL(/open=/), s.page.getByRole('button', { name: 'حفظ' }).first().click()]);
  const dst2 = new URL(s.page.url()).searchParams.get('open');
  numbers.byAny = (await lib.api('GET', `/api/inventory/distributions/${dst2}`, sk)).distributionNumber;
  await s.page.waitForLoadState('networkidle');
  await drawer(s.page).getByRole('button', { name: '+ إضافة سطر' }).click();
  await s.page.waitForResponse((r) => r.url().includes('/available-stock'));
  await drawer(s.page).getByLabel('الصنف').locator('option', { hasText: pName }).waitFor({ state: 'attached' });
  const anyOpts = (await drawer(s.page).getByLabel('الصنف').locator('option').allInnerTexts()).filter((o) => o.startsWith(pName));
  await drawer(s.page).getByLabel('الصنف').selectOption({ label: anyOpts[0] });
  await drawer(s.page).getByLabel('الكمية', { exact: true }).fill('1');
  await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/items')), drawer(s.page).getByRole('button', { name: 'إضافة', exact: true }).click()]);
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForTimeout(800);
  const anyRow = await drawer(s.page).locator('table.lines tbody tr').first().innerText();
  proof.check('W2 source «أي مصدر»: FEFO takes A\'s batch first, as before; available = A 2 + B 5', anyRow.includes(`KPROOF-A-${f.tag}`) && anyOpts[0].includes('(المتاح من المصدر: 7'), `${anyOpts[0]} → ${anyRow.replace(/\s+/g, ' ')}`);
  await proof.step(s, `${numbers.byAny} source Any`);

  // ─── the Association option is absent when W2 has no unattributed stock ───────────────────────────
  await visit(s.page, '/inventory/distributions');
  await s.page.getByRole('button', { name: 'صرف جديد' }).click();
  const w2Name = `KPROOF-مخزن مصدر ${f.tag}`;
  await Promise.all([
    s.page.waitForResponse((r) => r.url().includes('/distributions/sources') && r.url().includes(W2)),
    s.page.getByLabel('المخزن', { exact: true }).last().selectOption({ label: w2Name }),
  ]);
  await s.page.waitForTimeout(300);
  const radiosW2 = await s.page.locator('.source-group .radio-row').allInnerTexts();
  proof.check('W2 the «مخزون الجمعية» option appears only when unattributed stock exists (W2: none)', !radiosW2.some((r) => r.includes('مخزون الجمعية')), radiosW2.join(' | '));
  await proof.step(s, 'create form on W2');
  await proof.sweep(s, 'w2-sk-distributions-list', { table: true });

  // ─── a mismatched override: the Arabic 409 (API — the UI only offers the source's own batches) ────
  const dst3 = (await lib.api('POST', '/api/inventory/distributions', sk, { beneficiaryId: f.ids.beneficiary, warehouseId: W, distributionDate: lib.today(), notes: 'KPROOF W2', source: 'Supplier', supplierId: venB })).id;
  const batchA = batches.items.find((b) => b.batchNumber === `KPROOF-A-${f.tag}`).batchId;
  const ov = await lib.request('POST', `/api/inventory/distributions/${dst3}/items`, { token: admin, body: { productId: P, quantity: 1, needId: null, overrideBatchId: batchA } });
  proof.check('W2 an override batch from A under source B → 409 Distribution.OverrideBatchNotFromSource (Arabic detail)', ov.status === 409 && ov.data?.title === 'Distribution.OverrideBatchNotFromSource',
    `${ov.status} ${ov.data?.title} «${ov.data?.detail}»`);
  await s.context.close();

  // ─── the beneficiary history shows the source (InventoryManager) ──────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, `/beneficiaries/list?open=${f.ids.beneficiary}`);
  const tab = drawer(im.page).getByRole('tab', { name: 'ما صُرف له' });
  await tab.waitFor();
  await tab.click();
  const load = drawer(im.page).getByRole('button', { name: 'تحميل السجل' });
  await load.waitFor();
  await Promise.all([im.page.waitForResponse((r) => r.url().includes('/by-beneficiary/')), load.click()]);
  await im.page.waitForTimeout(500);
  const hist = await drawer(im.page).innerText();
  proof.check('W5 beneficiary drawer history (confirmed distributions) shows «المصدر»', hist.includes(numbers.byVendor) && hist.includes('المصدر: KPROOF-DON-A'), hist.replace(/\s+/g, ' ').slice(0, 200));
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
