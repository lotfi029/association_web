// Linux cloud container only. UIA-P live proof: one numbered pager (ams-pager), page and size in the URL, client
// paging for the whole-array lists. Data: e2e/cloud/uia-seed.mjs (KPROOF-UIA). Real /login per role, zero 403, no GUID.
//   node e2e/cloud/uiap.mjs
import { launch, login, log, Proof, visit } from './login.mjs';
import { must } from './api.mjs';

const proof = new Proof('uiap');
const browser = await launch();
const q = (url) => new URL(url).searchParams;
// A list read, not a nav badge's count (`pageSize=1` / `size=1`).
// INV3-W: the INV2 stock entries metrics read (a dated read) is gone with that list; the V3 documents list has none.
const wire = (page, path) =>
  page.waitForResponse((r) => r.url().includes(path) && !/[?&](pageSize|size)=1(&|$)/.test(r.url()) && r.request().method() === 'GET' && r.status() === 200);
const pager = (page) => page.locator('nav[data-testid="list-pager"]').first();
const current = async (page) => (await pager(page).locator('[aria-current="page"]').textContent())?.trim();
const summary = async (page) => (await pager(page).locator('.ams-pager__summary').textContent())?.trim();

async function pick(page, label, path) {
  const [res] = await Promise.all([wire(page, path), pager(page).locator(`button[aria-label="${label}"]`).click()]);
  await page.waitForTimeout(300);
  return res;
}
async function size(page, n, path) {
  const [res] = await Promise.all([wire(page, path), pager(page).locator('.ams-pager__size select').selectOption(String(n))]);
  await page.waitForTimeout(300);
  return res;
}
async function reload(page, path) {
  const [res] = await Promise.all([wire(page, path), page.reload()]);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  return res;
}
const urlQuery = (page) => new URL(page.url()).search;

try {
  // ─── Storekeeper: documents (INV3-W: was the INV2 stock entries list — V3's «المستندات» reads `/api/inventory/documents`,
  //     a bare array + X-Total-Count, 0-based `page` + `pageSize` on the wire, 1-based `?page=` in the URL, default 20) ───
  {
    const s = await login(browser, 'Storekeeper');
    const docs = '/api/inventory/documents?';
    const plain = (x) => (x ?? '').replace(/[,٬]/g, '');
    const wp = (r) => Number(q(r.url()).get('page')) + 1; // INV3-W: the wire page, 1-based (the URL's numbering)
    const totalOf = (r) => Number(r.headers()['x-total-count']); // INV3-W: V3 lists carry their total in the header
    // the header warehouse narrows the list: pick KPROOF-UIA-MAIN, where uia-seed.mjs keeps its 200 draft receipts
    // INV3-W: was KPROOF-MAIN (deleted with the INV2 data, D11).
    const kmain = (await must('Storekeeper', 'GET', '/api/inventory/warehouses/mine')).warehouses.find((w) => w.code === 'KPROOF-UIA-MAIN');
    await visit(s.page, '/inventory/documents');
    const [first] = await Promise.all([wire(s.page, docs), s.page.locator('#app-shell-warehouse-scope').selectOption(kmain.id)]);
    const T = totalOf(first);
    await pager(s.page).waitFor({ timeout: 15000 });
    await s.page.waitForLoadState('networkidle');
    await s.page.waitForTimeout(800);
    const last20 = Math.ceil(T / 20);
    const last50 = Math.ceil(T / 50);
    log(`documents: ${T} in the Storekeeper's KPROOF-UIA store`);
    proof.check('documents: opens on page 1 of 20 (wire page=0&pageSize=20)', q(first.url()).get('page') === '0' && q(first.url()).get('pageSize') === '20', first.url());
    proof.check(`documents: enough rows for the pager proof (${T} > 150, uia-seed.mjs)`, T > 150, `${T}`);
    // the strip shows 1 2 … 11 at this size (no «الصفحة 3» button): «اذهب إلى» 3
    const jump3 = pager(s.page).locator('.ams-pager__jump input');
    await jump3.fill('3');
    const [p3] = await Promise.all([wire(s.page, docs), jump3.press('Enter')]);
    await s.page.waitForTimeout(300);
    proof.check('documents: «اذهب إلى» 3 asks page=2&pageSize=20 (0-based) and writes ?page=3', wp(p3) === 3 && /[?&]page=3\b/.test(urlQuery(s.page)), `${p3.url()} | ${urlQuery(s.page)}`);
    proof.check('documents: page 3 shows rows 41–60', plain(await summary(s.page)) === `عرض 41–60 من ${T}`, await summary(s.page));
    const r1 = await reload(s.page, docs);
    proof.check('documents: reload keeps page 3 of 20 (wire and pager)', wp(r1) === 3 && q(r1.url()).get('pageSize') === '20' && (await current(s.page)) === '3', `${r1.url()} current ${await current(s.page)}`);
    await proof.step(s, 'documents › page 3 of 20, reloaded', { expectUrl: '/inventory/documents' });
    const z = await size(s.page, 50, docs);
    proof.check('documents: a size change goes back to page 1 (wire page=0&pageSize=50)', wp(z) === 1 && q(z.url()).get('pageSize') === '50', z.url());
    const go = pager(s.page).locator('.ams-pager__jump input');
    await go.fill('3');
    const [g3] = await Promise.all([wire(s.page, docs), go.press('Enter')]);
    proof.check('documents: «اذهب إلى» 3 → page=2&pageSize=50', wp(g3) === 3 && q(g3.url()).get('pageSize') === '50', g3.url());
    const r2 = await reload(s.page, docs);
    proof.check('documents: page 3 of 50 survives a reload (?page=3&pageSize=50)', wp(r2) === 3 && q(r2.url()).get('pageSize') === '50' && /pageSize=50/.test(urlQuery(s.page)), `${r2.url()} | ${urlQuery(s.page)}`);
    const last = await pick(s.page, 'الصفحة الأخيرة', docs);
    proof.check(`documents: «الصفحة الأخيرة» = page ${last50} of 50`, wp(last) === last50 && plain(await summary(s.page)) === `عرض ${(last50 - 1) * 50 + 1}–${T} من ${T}`, `${last.url()} ${await summary(s.page)}`);
    const jump = pager(s.page).locator('.ams-pager__jump input');
    await pick(s.page, 'الصفحة الأولى', docs);
    await jump.fill('9999');
    const [j] = await Promise.all([wire(s.page, docs), jump.press('Enter')]);
    proof.check('documents: «اذهب إلى» 9999 is clamped to the last page', wp(j) === last50 && (await jump.inputValue()) === String(last50), `${j.url()} input ${await jump.inputValue()}`);
    const [out] = await Promise.all([wire(s.page, docs), visit(s.page, '/inventory/documents?page=9999&pageSize=20')]);
    await s.page.waitForTimeout(800);
    proof.check('documents: an out-of-range ?page=9999 is brought back to the last page', (await current(s.page)) === String(last20) && new RegExp(`[?&]page=${last20}\\b`).test(urlQuery(s.page)), `first wire ${q(out.url()).get('page')}, now ${urlQuery(s.page)}`);
    await visit(s.page, '/inventory/documents');
    await proof.sweep(s, 'uiap-documents', { table: true });
    await proof.axe(s, '/inventory/documents');
    await proof.step(s, 'documents › sweep + axe', { expectUrl: '/inventory/documents' });

    // ─── Storekeeper: beneficiaries (the API answers the whole list; paged on the client) ───────────────────────────────
    const [bl] = await Promise.all([wire(s.page, '/api/beneficiaries?'), visit(s.page, '/families')]);
    const all = await bl.json();
    proof.check(`beneficiaries: the API answers the whole list (${all.length}) and the pager shows 1–${Math.min(50, all.length)}`, (await summary(s.page)) === `عرض 1–${Math.min(50, all.length)} من ${all.length}`, await summary(s.page));
    await s.page.locator('.ams-pager__size select').first().selectOption('20');
    await s.page.waitForTimeout(300);
    await s.page.locator('nav[data-testid="list-pager"] button[aria-label="الصفحة 2"]').click();
    await s.page.waitForTimeout(400);
    const rowsP2 = await s.page.locator('tr.ams-table-row').allInnerTexts();
    proof.check('beneficiaries: size 20, page 2 shows rows 21–40', (await summary(s.page)) === `عرض 21–40 من ${all.length}` && rowsP2.length === 20 && /[?&]page=2\b/.test(urlQuery(s.page)), `${await summary(s.page)}; ${rowsP2.length} rows; ${urlQuery(s.page)}`);
    const onP2 = rowsP2[7].split('\n').map((x) => x.trim()).find((x) => x.includes('KPROOF-UIA مستفيد')) ?? '';
    const name = onP2.match(/KPROOF-UIA مستفيد \d+/)?.[0] ?? '';
    const search = s.page.getByPlaceholder('بحث…');
    const [sr] = await Promise.all([wire(s.page, '/api/beneficiaries?'), search.fill(name)]);
    await s.page.waitForTimeout(600);
    const found = await s.page.locator('tr.ams-table-row').allInnerTexts();
    proof.check(`beneficiaries: searching «${name}» (row 8 of page 2) finds it, back on page 1`, name !== '' && found.some((t) => t.includes(name)) && !/[?&]page=/.test(urlQuery(s.page)), `${found.length} rows; wire ${q(sr.url()).get('searchText')}; ${urlQuery(s.page)}`);
    await search.fill('');
    await s.page.waitForTimeout(600);
    await s.page.locator('.ams-pager__size select').first().selectOption('100');
    await s.page.waitForTimeout(400);
    proof.check(`beneficiaries: ${all.length} rows at size 100 — the pager stays (it hides only at ≤ 20) [V5]`, (await pager(s.page).count()) === 1 && (await summary(s.page)) === `عرض 1–${all.length} من ${all.length}`, await summary(s.page));
    await s.page.reload();
    await s.page.waitForLoadState('networkidle');
    proof.check('beneficiaries: reload keeps size 100', /pageSize=100/.test(urlQuery(s.page)) && (await summary(s.page)) === `عرض 1–${all.length} من ${all.length}`, `${urlQuery(s.page)} ${await summary(s.page)}`);
    await proof.sweep(s, 'uiap-beneficiaries', { table: true });
    await proof.axe(s, '/beneficiaries');
    await proof.step(s, 'beneficiaries › client paging, search, size 100', { expectUrl: '/beneficiaries' });
    await s.context.close();
  }

  // ─── HR: employees (1-based in the URL, 0-based on the wire) and leaves ─────────────────────────────────────────────
  {
    const s = await login(browser, 'HR');
    const emp = '/api/employees?';
    const [e0] = await Promise.all([wire(s.page, emp), visit(s.page, '/employees')]);
    proof.check('employees: page 1 is page=0 on the wire', q(e0.url()).get('page') === '0', e0.url());
    await size(s.page, 20, emp);
    const e2 = await pick(s.page, 'الصفحة التالية', emp);
    proof.check('employees: page 2 → ?page=2 in the URL, page=1 on the wire', /[?&]page=2\b/.test(urlQuery(s.page)) && q(e2.url()).get('page') === '1' && q(e2.url()).get('pageSize') === '20', `${urlQuery(s.page)} | ${e2.url()}`);
    const er = await reload(s.page, emp);
    proof.check('employees: reload keeps page 2 of 20', q(er.url()).get('page') === '1' && (await current(s.page)) === '2' && (await summary(s.page)).startsWith('عرض 21–'), `${er.url()} ${await summary(s.page)}`);
    await proof.sweep(s, 'uiap-employees', { table: true });
    await proof.step(s, 'employees › page 2 of 20, reloaded', { expectUrl: '/employees' });
    const [lv] = await Promise.all([wire(s.page, '/api/leaves/requests?'), visit(s.page, '/leaves?page=2')]);
    proof.check('leaves: ?page=2 reads page=1 on the wire (0-based), or the last page when there is only one', ['0', '1'].includes(q(lv.url()).get('page')), lv.url());
    await proof.step(s, 'leaves › ?page=2', { expectUrl: '/leaves' });
    await s.context.close();
  }

  // ─── Accountant: finance transactions (ams-paged-table, 1-based `page` + `size`) ────────────────────────────────────
  {
    const s = await login(browser, 'Accountant');
    const tx = '/api/finance/transactions?';
    const isList = (r) => r.url().includes(tx) && !r.url().includes('needsReview=true');
    const [t0] = await Promise.all([s.page.waitForResponse(isList), visit(s.page, '/finance/transactions')]);
    proof.check('transactions: page=1&size=50 on the wire', q(t0.url()).get('page') === '1' && q(t0.url()).get('size') === '50', t0.url());
    proof.check('transactions: ams-pager (the old app-list-pager is gone)', (await s.page.locator('app-list-pager').count()) === 0 && (await pager(s.page).count()) === 1, await summary(s.page));
    const [t1] = await Promise.all([s.page.waitForResponse(isList), pager(s.page).locator('.ams-pager__size select').selectOption('20')]);
    const [t2] = await Promise.all([s.page.waitForResponse(isList), pager(s.page).locator('button[aria-label="الصفحة 2"]').click()]);
    proof.check('transactions: size 20, page 2 → page=2&size=20', q(t1.url()).get('size') === '20' && q(t2.url()).get('page') === '2' && q(t2.url()).get('size') === '20', t2.url());
    const [t3] = await Promise.all([s.page.waitForResponse(isList), s.page.reload()]);
    proof.check('transactions: reload keeps page 2 of 20', q(t3.url()).get('page') === '2' && q(t3.url()).get('size') === '20', t3.url());
    await s.page.waitForLoadState('networkidle');
    await proof.sweep(s, 'uiap-transactions', { table: true });
    await proof.axe(s, '/finance/transactions');
    await proof.step(s, 'transactions › page 2 of 20, reloaded', { expectUrl: '/finance/transactions' });
    await s.context.close();
  }

  // ─── FinanceManager: the approval queue (the Accountant has no Approve) ─────────────────────────────────────────────
  {
    const s = await login(browser, 'FinanceManager');
    const ap = '/api/finance/approvals?';
    const [a0] = await Promise.all([wire(s.page, ap), visit(s.page, '/finance/transactions?tab=approvals')]);
    const total = (await a0.json()).totalCount;
    await size(s.page, 20, ap);
    const a2 = await pick(s.page, 'الصفحة التالية', ap);
    proof.check(`approvals: ${total} pending; page 2 of 20 → page=2&size=20, ams-pager`, q(a2.url()).get('page') === '2' && q(a2.url()).get('size') === '20' && (await summary(s.page)) === `عرض 21–${Math.min(40, total)} من ${total}`, `${a2.url()} ${await summary(s.page)}`);
    await proof.step(s, 'approvals › page 2 of 20', { expectUrl: '/finance/transactions' });
    await s.context.close();
  }

  // ─── Admin: the other migrated lists — the first wire page for ?page=2 (0-based → 1, or the last page) ──────────────
  {
    const s = await login(browser, 'Admin');
    const lists = [
      // INV3-W: stock / transactions are the V3 balance and ledger reports; batches are gone (D12); «طلبات المطابخ» is
      // gone until the kitchen plan (WD3).
      ['stock balance', '/inventory/stock?tab=balance&page=2', '/api/inventory/reports/stock-balance?'],
      ['stock ledger', '/inventory/stock?tab=ledger&page=2', '/api/inventory/reports/stock-ledger?'],
      ['meal batches', '/kitchen/meals?tab=batches&page=2', '/api/meal-batches?'],
      ['reconciliations', '/finance/accounts?tab=reconciliations&page=2', '/api/finance/reconciliations?'],
    ];
    for (const [label, path, api] of lists) {
      const [r] = await Promise.all([wire(s.page, api), visit(s.page, path)]);
      const body = await r.json().catch(() => null);
      const total = body?.totalCount ?? r.headers()['x-total-count'] ?? '?'; // INV3-W: or the X-Total-Count header
      log(`  ${label}: ?page=2 → wire page=${q(r.url()).get('page')} (total ${total})`);
      proof.check(`${label}: ?page=2 → wire page=${q(r.url()).get('page')}, total ${total}`, ['0', '1', '2'].includes(q(r.url()).get('page')), r.url());
      await proof.step(s, `${label} › ?page=2`);
    }
    await s.context.close();
  }
} finally {
  await browser.close();
  proof.finish();
}
