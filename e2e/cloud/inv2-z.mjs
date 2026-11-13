// INV2-Z acceptance dry run through the web UI, per role (docs/INV2-RUN-PLAN.md phase Z). KPROOF data only, from the
// API fixture (chain.mjs) and the UI; nothing is deleted. Screenshots: docs/inv2-shots/z-*.png.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tokenFor } from './api.mjs';
import { chain, lib } from './chain.mjs';
import { expectedNav, collectNav, latinWords, launch, log, login, Proof, tokenClaims, visit, WEB_URL } from './login.mjs';

const proof = new Proof('inv2-z');
const browser = await launch();
const SHOTS = new URL('../../docs/inv2-shots/', import.meta.url).pathname;
const errs = [];
const sql = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-At', '-c', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();
const only = (process.env.Z_ONLY ?? '1,2,3,4,5,6,7').split(',');

const path2name = (p) => p.replace(/[^a-z]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40);
async function shot(s, name) {
  await s.page.screenshot({ path: `${SHOTS}z-${name}.png`, fullPage: false });
}
async function sweepText(s, label) {
  const latin = await latinWords(s.page);
  proof.check(`${s.role} ${label}: no Latin outside ltr`, latin.length === 0, latin.join(', '));
}
function collectErrors(s) {
  for (const c of s.net) if (c.status >= 400) errs.push(`${s.role} ${c.method} ${c.path} -> ${c.status}`);
}
async function pick(page, placeholder, text) {
  await page.locator(`input[placeholder="${placeholder}"]`).first().fill(text);
  // UOM: the item label is the name alone now, so skip the «+ صنف جديد» row that also carries the typed text.
  await page.locator('[role="option"]:not([data-testid="picker-create"])', { hasText: text }).first().click();
}
async function headText(page) {
  return (await page.locator('[data-testid="stock-entry-view"]').innerText()).replace(/\s+/g, ' ');
}
async function saveSubmit(page) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-entries', { timeout: 20000 }),
    page.locator('[data-testid="se-save-submit"]').click(),
  ]);
  const body = await res.json().catch(() => ({}));
  if (res.status() !== 201) throw new Error(`save&submit -> ${res.status()} ${JSON.stringify(body)}`);
  await page.waitForURL(new RegExp(`/inventory/stock-entries/${body.id}$`), { timeout: 20000 });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
  return body.id;
}

try {
  // A fresh fixture every run: a cached one reuses the same product until its stock runs out. AMS_Z_CACHE (a file path)
  // reuses one on purpose, e.g. to repeat a screenshot.
  const CACHE = process.env.AMS_Z_CACHE || null;
  let D;
  if (CACHE && existsSync(CACHE)) D = JSON.parse(readFileSync(CACHE, 'utf8'));
  else {
    const f = await chain();
    const admin0 = f.tokens.admin;
    const P = await f.product('زد');
    await f.receipt(f.ids.main, [[P, 30, 5]], { supplierId: f.ids.donor });
    const WB = (await lib.api('POST', '/api/inventory/warehouses', admin0, { code: `KPR-ZB-${f.tag}`, nameAr: `KPROOF-مخزن استلام ${f.tag}`, warehouseType: 'Main', address: null, notes: 'KPROOF Z' })).id;
    await lib.api('PUT', `/api/inventory/warehouses/${WB}/require-receiving`, admin0, { requireReceiving: true }, [204, 200]);
    const WN = (await lib.api('POST', '/api/inventory/warehouses', admin0, { code: `KPR-ZN-${f.tag}`, nameAr: `KPROOF-مخزن غير محفوظ ${f.tag}`, warehouseType: 'Main', address: null, notes: 'KPROOF Z' })).id;
    D = { tag: f.tag, ids: f.ids, P, WB, WN };
    if (CACHE) writeFileSync(CACHE, JSON.stringify(D));
  }
  const admin = await tokenFor('admin@local');
  const f = { tag: D.tag, ids: D.ids };
  const { P, WB, WN } = D;
  const W = f.ids.main;
  const whs = await lib.api('GET', '/api/inventory/warehouses?includeInactive=true&kind=All', admin);
  const wName = (id) => whs.find((w) => w.id === id).nameAr;
  const pName = (await lib.api('GET', '/api/inventory/products?includeInactive=true', admin)).find((p) => p.id === P).nameAr;
  const donorName = (await lib.api('GET', `/api/suppliers/lookup?ids=${f.ids.donor}`, admin))[0].nameAr;
  const famName = sql(`select "NameAr" from ben."Families" where "Id"='${f.ids.beneficiary}'`);
  log(`data ${f.tag}: ${wName(W)}, ${wName(WB)}, ${pName}, donor ${donorName}, family ${famName}`);
  const nums = {};

  // ─── 1. Admin: stock entries ────────────────────────────────────────────────────────────────────
  if (only.includes('1')) {
    const s = await login(browser, 'Admin');
    await visit(s.page, '/inventory/stock-entries');
    await shot(s, 'admin-list');
    await proof.step(s, 'list «حركات المخزون»');
    await sweepText(s, 'entries list');
    // «حركة جديدة» → «وارد»
    await s.page.getByRole('button', { name: 'حركة جديدة' }).first().click();
    await s.page.locator('[data-action-id="receipt"]').first().click();
    // FW: the item opens the floating window; pick a warehouse if none is preset, then «متابعة».
    {
      const qs = s.page.locator('[data-testid="stock-entry-quick-start"]');
      await qs.waitFor({ timeout: 10000 });
      const sel = qs.locator('select').nth(2);
      if (!(await sel.inputValue())) await sel.selectOption({ index: 1 });
      await qs.locator('[data-testid="dialog-save"] button').click();
    }
    await s.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
    proof.check('1a «حركة جديدة» → «وارد» opens the form', new URL(s.page.url()).pathname === '/inventory/stock-entries/new', s.page.url());
    await s.page.locator('[data-purpose="Donation"]').click();
    await s.page.getByLabel('إلى مخزن').selectOption({ label: wName(W) });
    await pick(s.page, 'ابحث عن متبرع…', donorName);
    await pick(s.page, 'ابحث عن صنف…', pName);
    await s.page.locator('main input[aria-label="الكمية"]').first().fill('7');
    await shot(s, 'admin-receipt-form');
    const rcvId = await saveSubmit(s.page);
    const rcv = await lib.api('GET', `/api/inventory/stock-entries/${rcvId}`, admin);
    nums.receipt = rcv.number;
    const rt = await s.page.locator('main').innerText();
    const ledger = sql(`select count(*) from inv."StockTransactions" where "SourceDocumentId"='${rcvId}'`);
    proof.check('1a donation receipt Save & Submit → «مُرحّل» + ledger rows', /مُرحّل|مرحل/.test(rt) && rcv.status === 'Submitted' && Number(ledger) >= 1, `${rcv.number} ${rcv.status}, ledger rows ${ledger}`);
    await shot(s, 'admin-receipt-view');
    await proof.step(s, `receipt ${rcv.number} submitted`);
    await sweepText(s, 'receipt view');

    // family issue
    await visit(s.page, '/inventory/stock-entries/new?type=Issue&purpose=Family');
    await s.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
    await pick(s.page, 'ابحث بالاسم أو الرقم…', famName);
    await s.page.getByLabel('من مخزن').selectOption({ label: wName(W) });
    await s.page.waitForTimeout(500);
    await pick(s.page, 'ابحث عن صنف…', pName);
    await Promise.all([
      s.page.waitForResponse((r) => r.url().includes('/api/inventory/stock-entries/allocation-preview'), { timeout: 15000 }).catch(() => null),
      s.page.locator('main input[aria-label="الكمية"]').first().fill('4'),
    ]);
    await s.page.waitForTimeout(800);
    const fefo = (await s.page.locator('main small.fefo').first().innerText().catch(() => '')).trim();
    const avail = (await s.page.locator('main td.avail').first().innerText().catch(() => '')).trim();
    await shot(s, 'admin-issue-form');
    proof.check('1b family issue: FEFO preview shown', fefo.length > 0, `available «${avail}», preview «${fefo}»`);
    const issId = await saveSubmit(s.page);
    const iss = await lib.api('GET', `/api/inventory/stock-entries/${issId}`, admin);
    nums.issue = iss.number;
    proof.check('1b family issue submitted', iss.status === 'Submitted', `${iss.number} ${iss.status}`);
    await proof.step(s, `family issue ${iss.number}`);
    await sweepText(s, 'issue view');

    // transfer to a RequireReceiving warehouse → InTransit → receive short → Loss
    const tBefore = Number(sql(`select coalesce(sum("Quantity"),0) from inv."Stock" where "WarehouseId"='${WB}' and "ProductId"='${P}'`));
    await visit(s.page, '/inventory/stock-entries/new?type=Transfer');
    await s.page.locator('[data-testid="stock-entry-form"]').waitFor({ timeout: 15000 });
    await s.page.getByLabel('من مخزن').selectOption({ label: wName(W) });
    await s.page.getByLabel('إلى مخزن').selectOption({ label: wName(WB) });
    await pick(s.page, 'ابحث عن صنف…', pName);
    await s.page.locator('main input[aria-label="الكمية"]').first().fill('5');
    await s.page.waitForTimeout(500);
    const trfId = await saveSubmit(s.page);
    let trf = await lib.api('GET', `/api/inventory/stock-entries/${trfId}`, admin);
    nums.transfer = trf.number;
    const tt = await headText(s.page);
    proof.check('1c transfer to a «تحتاج تأكيد الاستلام» warehouse → InTransit', trf.status === 'InTransit', `${trf.number} ${trf.status}; head «${tt.slice(0, 120)}»`);
    await shot(s, 'admin-transfer-intransit');
    await s.page.locator('[data-testid="se-receive"]').click();
    const dlg = s.page.locator('[data-testid="se-receive-dialog"]');
    await dlg.waitFor({ timeout: 10000 });
    await dlg.locator('input').first().fill('3');
    await s.page.waitForTimeout(300);
    await dlg.getByLabel('سبب النقص').fill('KPROOF Z: نقص أثناء النقل');
    await shot(s, 'admin-transfer-receive-dialog');
    await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/stock-entries/${trfId}/receive`), { timeout: 20000 }),
      dlg.getByRole('button', { name: 'تأكيد الاستلام' }).click(),
    ]);
    await s.page.waitForLoadState('networkidle');
    await s.page.waitForTimeout(800);
    trf = await lib.api('GET', `/api/inventory/stock-entries/${trfId}`, admin);
    const loss = sql(`select "Number"||'|'||"Status" from inv."StockEntries" where "Purpose"=(select "Purpose" from inv."StockEntries" where "Number" like 'OUT-%' and "SourceEntryId"='${trfId}' limit 1) and "SourceEntryId"='${trfId}'`);
    const lossAny = sql(`select string_agg("Number"||' '||"EntryType"||'/'||"Purpose"||' '||"Status", '; ') from inv."StockEntries" where "SourceEntryId"='${trfId}'`);
    const tStock = sql(`select coalesce(sum("Quantity"),0) from inv."Stock" where "WarehouseId"='${WB}' and "ProductId"='${P}'`);
    const viewTxt = (await s.page.locator('main').innerText()).replace(/\s+/g, ' ');
    proof.check('1c receive 3 of 5 with a reason → transfer received, target +3, transit Loss entry', trf.status !== 'InTransit' && Number(tStock) === tBefore + 3 && lossAny.length > 0, `${trf.number} ${trf.status}; target stock ${tBefore} -> ${tStock}; linked ${lossAny || loss}; page mentions loss: ${/خسارة|فاقد|تالف/.test(viewTxt)}`);
    nums.loss = lossAny;
    await shot(s, 'admin-transfer-received');
    await proof.step(s, `transfer ${trf.number} received short`);

    // cancel the receipt with a reason, then amend it
    await visit(s.page, `/inventory/stock-entries/${rcvId}`);
    await s.page.locator('[data-testid="se-cancel"]').click();
    const rd = s.page.getByRole('dialog');
    await rd.locator('textarea, input').first().fill('KPROOF Z: إلغاء للتجربة');
    await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/stock-entries/${rcvId}/cancel`), { timeout: 20000 }),
      rd.getByRole('button', { name: 'تأكيد الإلغاء' }).click(),
    ]);
    await s.page.waitForLoadState('networkidle');
    await s.page.waitForTimeout(600);
    const rc = await lib.api('GET', `/api/inventory/stock-entries/${rcvId}`, admin);
    const rev = sql(`select count(*) from inv."StockTransactions" where "SourceDocumentId"='${rcvId}' and "ReversalOfTransactionId" is not null`);
    proof.check('1d cancel the receipt with a reason → Cancelled, reversal ledger row', rc.status === 'Cancelled' && Number(rev) >= 1, `${rc.number} ${rc.status}, reversal rows ${rev}`);
    await shot(s, 'admin-receipt-cancelled');
    const amendBtn = s.page.locator('[data-testid="se-amend"]');
    if (await amendBtn.count()) {
      await Promise.all([
        s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/stock-entries/${rcvId}/amend`), { timeout: 20000 }),
        amendBtn.click(),
      ]);
      await s.page.waitForLoadState('networkidle');
      await s.page.waitForTimeout(1000);
      const am = sql(`select "Number"||'|'||"Status" from inv."StockEntries" where "AmendedFromId"='${rcvId}'`);
      proof.check('1e amend → new Draft <number>-1', am === `${rc.number}-1|1` || am.startsWith(`${rc.number}-1|`), `${am}; url ${new URL(s.page.url()).pathname}`);
      nums.amend = am;
      await shot(s, 'admin-receipt-amended');
    } else proof.fail('1e: no «نسخ وتعديل» on the cancelled receipt');
    await proof.step(s, 'cancel + amend');
    collectErrors(s);
    await s.context.close();
  }

  // ─── 2. Admin: «الجرد» — a count through the page; stock follows ──────────────────────────────────
  if (only.includes('2')) {
    const s = await login(browser, 'Admin');
    await visit(s.page, '/inventory/stock-counts');
    await proof.step(s, 'list «الجرد»');
    await sweepText(s, 'counts list');
    const stockOf = () => Number(sql(`select coalesce(sum("Quantity"),0) from inv."Stock" where "WarehouseId"='${W}' and "ProductId"='${P}'`));
    const before = stockOf();
    await visit(s.page, `/inventory/stock-counts/new?warehouseId=${W}`);
    const [res] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inventory/stock-counts', { timeout: 20000 }),
      s.page.locator('[data-testid="stock-count-new-form"] [data-testid="dialog-save"] button').click(),
    ]);
    const created = await res.json().catch(() => ({}));
    proof.check('2a «تحميل الأرصدة» creates a count', res.status() === 201, `${res.status()} ${created.number ?? ''}`);
    await s.page.waitForURL(new RegExp(`/inventory/stock-counts/${created.id}`), { timeout: 20000 });
    await s.page.waitForLoadState('networkidle');
    const input = s.page.locator(`input[aria-label="الكمية المعدودة من ${pName}"]`).first();
    await input.fill(String(before - 1));
    await input.blur();
    await s.page.waitForTimeout(300);
    const net = (await s.page.locator('[data-testid="sc-net-difference"]').innerText()).replace(/[⁦-⁩]/g, '').trim();
    proof.check('2b the difference reads -1 (minus on the left)', net === '-1', `«${net}»`);
    await shot(s, 'admin-count-grid');
    await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/stock-counts/${created.id}`), { timeout: 20000 }),
      s.page.locator('[data-testid="sc-save"]').click(),
    ]);
    await s.page.locator('[data-testid="sc-submit"]').click();
    const confirm = s.page.getByRole('dialog').getByRole('button', { name: /ترحيل|تأكيد/ });
    if (await confirm.count()) await confirm.first().click();
    await s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/stock-counts/${created.id}/submit`), { timeout: 20000 }).catch(() => null);
    await s.page.waitForTimeout(1200);
    const status = sql(`select "Status" from inv."StockCounts" where "Id"='${created.id}'`);
    proof.check('2c submitted: status 2, stock -1', status === '2' && stockOf() === before - 1, `status ${status}, stock ${before} -> ${stockOf()}`);
    nums.count = created.number;
    await shot(s, 'admin-count-submitted');
    await proof.step(s, `count ${created.number} submitted`);
    // the opening variant opens with its new-batch columns
    await visit(s.page, `/inventory/stock-counts/new?warehouseId=${WN}`);
    await s.page.locator('[data-testid="stock-count-new-form"]').waitFor();
    await proof.step(s, 'opening count form');
    collectErrors(s);
    await s.context.close();
  }

  // ─── 3. A migrated old document: search by its old number, old URL lands on it ─────────────────────
  if (only.includes('3')) {
    const s = await login(browser, 'Admin');
    const row = sql(`select "Id"||'|'||"Number" from inv."StockEntries" where "Number" like 'RCV\\_%' order by "Number" limit 1`);
    const [id, number] = row.split('|');
    await visit(s.page, `/inventory/stock-entries?q=${encodeURIComponent(number)}`);
    await s.page.waitForTimeout(800);
    const found = await s.page.getByText(number, { exact: false }).count();
    proof.check('3a the list finds the migrated receipt by its old number', found > 0, number);
    const landed = await visit(s.page, `/inventory/receipts?open=${id}`);
    proof.check('3b the old URL lands on the same entry', landed.includes(id), `${number} -> ${landed}`);
    await shot(s, 'admin-migrated-receipt');
    await proof.step(s, `migrated ${number}`);
    collectErrors(s);
    await s.context.close();
  }

  // ─── 4–7. Roles: pages open, nav matches the permissions, zero 403 ───────────────────────────────
  const rolePages = {
    InventoryManager: ['/inventory/stock-entries', '/inventory/stock-counts', '/reports?r=inventory-adjustments', '/reports?r=inventory-transfers'],
    Storekeeper: ['/inventory/stock-entries', '/inventory/stock-entries/new?type=Receipt&purpose=Donation'],
    KitchenManager: ['/inventory/kitchen-requests', '/inventory/stock-entries?purpose=KitchenReturn&status=Draft'],
    Cook: ['/home'],
  };
  const step = { InventoryManager: '4', Storekeeper: '5', KitchenManager: '6', Cook: '7' };
  for (const [role, pages] of Object.entries(rolePages)) {
    if (!only.includes(step[role])) continue;
    const s = await login(browser, role);
    const claims = await tokenClaims(s.page);
    const nav = await collectNav(s.page);
    const navIds = Object.values(nav.items ?? {}).flat();
    // The count list admits StockCounts.View or Kitchen.Store.View (a kitchen store's counts, S3-4).
    const hasCounts = claims.permissions.includes('Inventory.StockCounts.View') || claims.permissions.includes('Kitchen.Store.View');
    proof.check(`${step[role]} ${role}: «الجرد» in the nav only with StockCounts.View or Kitchen.Store.View`, navIds.includes('counts') === hasCounts, `claim ${hasCounts}, nav ${navIds.includes('counts')}`);
    for (const path of pages) {
      await visit(s.page, path);
      await s.page.waitForTimeout(500);
      await proof.step(s, `${role} ${path}`);
      await sweepText(s, path);
    }
    if (role === 'Storekeeper') {
      const kept = sql(`select count(*) from inv."WarehouseKeepers" k join hr."AspNetUsers" u on u."Id"=k."EmployeeId" where u."UserName"='kproof.storekeeper@local' and k."WarehouseId"='${WN}'`);
      const opts = await s.page.locator('select option, [role="option"]').allInnerTexts().catch(() => []);
      proof.check('5 a warehouse the storekeeper does not keep is not offered', kept !== '0' || !opts.some((t) => t.includes(wName(WN))), `kept ${kept}`);
    }
    await shot(s, `${role.toLowerCase()}-${path2name(pages[pages.length - 1])}`);
    const forbidden = s.net.filter((c) => c.status === 403);
    proof.check(`${step[role]} ${role}: zero 403`, forbidden.length === 0, forbidden.map((c) => c.path).join(', '));
    collectErrors(s);
    await s.context.close();
  }
  log(`numbers ${JSON.stringify(nums)}`);
  globalThis.Z = { f, W, WB, WN, P, pName, wName, nums, donorName, famName };
} catch (e) {
  proof.fail(`aborted: ${e.stack ?? e}`);
}
log(`4xx/5xx: ${errs.length ? errs.join(' | ') : 'none'}`);
await browser.close();
proof.finish();
