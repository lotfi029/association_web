// UIA-R live proof: the Reports catalog and the shared report shell, through the real /login, zero 403, no GUID.
// Data: the ledger needs more than two pages of movements and the balances two accounts to sort. Where there are fewer, one
// KPROOF- donation receipt and two KPROOF- cash accounts are added, once, and stay (BR-007). Otherwise nothing is written.
//   node e2e/cloud/uiar.mjs
import { fileURLToPath } from 'node:url';
import { must } from './api.mjs';
import { latinWords, launch, log, login, Proof, readUntil, settled, visit } from './login.mjs';

const proof = new Proof('uiar');
const browser = await launch();
const out = (name) => fileURLToPath(new URL(`./out/${name}`, import.meta.url));
const catalogReady = (page) => page.locator('.hub--catalog[data-catalog-ready]').waitFor({ timeout: 15000 });
const sections = (page) => page.$$eval('.rcat__section', (els) => els.map((e) => e.getAttribute('data-section')));
/** The module buttons: every module the caller may open; the page shows one module's cards at a time. */
const modules = (page) => page.$$eval('.rcat__mods [data-side-tab]', (els) => els.map((e) => e.getAttribute('data-tab-id')));
const chosen = (page) => page.$$eval('.rcat__mods [aria-current]', (els) => els.map((e) => e.getAttribute('data-tab-id')));
const cards = (page) => page.$$eval('.rcat__card', (els) => els.map((e) => e.getAttribute('data-report')));
const h1Count = (page) => page.locator('h1').count();
const filterText = async (page, id) => (await page.locator(`[data-filter="${id}"] select option:checked`).textContent().catch(() => '') ?? '').trim();
const params = (page) => Object.fromEntries(new URL(page.url()).searchParams);
/** A report's footer: the line, the rows-per-page buttons, the typed number and the two steps. */
const footer = (page) => page.locator('ams-report-shell [data-testid="list-pager"]');
const rowsLine = async (page) => (await footer(page).locator('[role="status"]').innerText()).trim();
const pick = (page, text) => footer(page).getByRole('button', { name: text, exact: true });
const pressed = async (page) => (await footer(page).locator('.ams-pager__picks [aria-pressed="true"]').innerText()).trim();
const fitted = async (page) => Number((await footer(page).locator('.ams-pager__picks button').first().innerText()).match(/\d+/)?.[0]);
const typed = (page) => footer(page).locator('[data-testid="pager-typed"]');
const step = (page, text) => footer(page).getByRole('button', { name: text, exact: true });
/** The titles that sort, and the title a table is sorted by. */
const sorters = (page) => page.locator('[data-testid="report-view"] th button');
const sortedBy = (page) => page.$$eval('[data-testid="report-view"] th[aria-sort="ascending"], [data-testid="report-view"] th[aria-sort="descending"]', (els) => els.map((e) => `${e.getAttribute('aria-sort')} ${e.innerText.replace(/\s+/g, '')}`));
/** The record's side window: opened by a row's name, closed with Escape. */
const nameOpens = async (page) => {
  await page.locator('[data-testid="report-view"] .ams-name__open').first().click();
  const window = page.locator('.ams-drawer [role="dialog"], .ams-drawer[role="dialog"]').first();
  const opened = await window.waitFor({ timeout: 15000 }).then(() => true, () => false);
  await settled(page);
  await page.keyboard.press('Escape');
  const closed = await window.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
  return { opened, closed };
};

const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const list = (data) => (Array.isArray(data) ? data : data.items);

/** Movements enough for a third page at 20 rows a page: one donation receipt, a line for each. */
async function seedLedger() {
  const wanted = 45;
  const { totalCount } = await must('Admin', 'GET', '/api/inventory/reports/stock-ledger?page=0&pageSize=1');
  if (totalCount >= wanted) return;
  const find = async (path, name, body) => list(await must('Admin', 'GET', path)).find((x) => x.nameAr === name) ?? must('Admin', 'POST', path, { nameAr: name, ...body });
  const unit = await find('/api/inventory/uoms', 'KPROOF-UIAR وحدة', { symbol: null, allowsFractions: true });
  const group = await find('/api/inventory/item-groups', 'KPROOF-UIAR قسم', { parentId: null });
  const item = await find('/api/inventory/items', 'KPROOF-UIAR صنف', { code: null, itemGroupId: group.id, stockUomId: unit.id, attributeIds: null, description: null });
  const donor = await find('/api/suppliers', 'KPROOF-UIAR متبرع', { supplierType: 'DonorOrganisation' });
  const mine = await must('Admin', 'GET', '/api/inventory/warehouses/mine');
  const warehouse = mine.warehouses.find((w) => w.isActive);
  if (!warehouse) throw new Error('no warehouse to receive into');
  const header = {
    postingDate: cairoToday(), sourceWarehouseId: null, targetWarehouseId: warehouse.id, receiptKind: 'Donation', supplierId: donor.id, issueTo: null,
    familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: 'KPROOF-UIAR',
  };
  const lines = Array.from({ length: wanted - totalCount }, (_, i) => ({
    itemId: item.id, uomId: null, qty: i + 1, rate: 10, countedQty: null, returnAgainstLineId: null, purchaseOrderLineId: null,
    serialNumbers: null, autoNumber: false, unitIds: null, notes: null,
  }));
  const receipt = await must('Admin', 'POST', '/api/inventory/purchase-receipts', { header, lines });
  await must('Admin', 'POST', `/api/inventory/purchase-receipts/${receipt.id}/submit`, {});
  log(`the ledger had ${totalCount} movements: a KPROOF- receipt of ${lines.length} lines added`);
}

/** Two accounts with different balances in the first fund the report lists, or there is nothing to sort. */
async function seedBalances() {
  const { funds } = await must('Admin', 'GET', `/api/finance/reports/balances?asOf=${cairoToday()}`);
  if (new Set(funds[0]?.accounts.map((a) => a.balance)).size > 1) return;
  const fundId = funds[0]?.fundId ?? list(await must('Admin', 'GET', '/api/finance/funds'))[0].id;
  // The name order is the opposite of the balance order, so a sort by balance has rows to move.
  for (const [nameAr, openingBalance] of [['KPROOF-UIAR خزنة أ', 900], ['KPROOF-UIAR خزنة ب', 75.5]]) {
    await must('Admin', 'POST', '/api/finance/accounts', {
      nameAr, type: 'Cash', fundId, bankName: null, bankBranch: null, accountNumber: null, iban: null, custodianEmployeeId: null, openingBalance, openingDate: cairoToday(), notes: 'KPROOF-UIAR',
    });
  }
  log('two KPROOF- cash accounts added to the first fund');
}

try {
  await seedLedger();
  await seedBalances();
  // ─── each role sees only its own modules in the catalog ───────────────────────────────────────────────────────────
  for (const [role, want] of [
    ['InventoryManager', ['inventory']],
    ['KitchenManager', ['kitchen']],
    ['Accountant', ['finance']],
    ['Admin', ['inventory', 'kitchen', 'finance']],
  ]) {
    const s = await login(browser, role);
    await visit(s.page, '/reports');
    await catalogReady(s.page);
    const got = await modules(s.page);
    proof.check(`${role}: the catalog has a button for exactly its modules (${want.join(', ')})`, JSON.stringify(got) === JSON.stringify(want), got.join(','));
    const shown = await sections(s.page);
    proof.check(`${role}: only the first module is shown, and its button is the chosen one`, JSON.stringify(shown) === JSON.stringify([want[0]]) && JSON.stringify(await chosen(s.page)) === JSON.stringify([want[0]]), shown.join(','));
    const buttons = await s.page.$$eval('.rcat__mods [data-side-tab]', (els) => els.map((e) => !!e.querySelector('ams-icon') && Number(e.querySelector('.rcat__count')?.textContent) > 0));
    proof.check(`${role}: every module button carries its icon and its number of reports`, buttons.every(Boolean), String(buttons));
    proof.check(`${role}: exactly one h1`, (await h1Count(s.page)) === 1, String(await h1Count(s.page)));
    await proof.step(s, 'reports catalog', { expectUrl: '/reports' });
    await s.context.close();
  }

  // a role with no report module is refused, as the old report routes were
  {
    const sk = await login(browser, 'Storekeeper');
    await visit(sk.page, '/reports');
    proof.check('Storekeeper (no report module): /reports refused', sk.page.url().includes('/not-authorized'), sk.page.url());
    await sk.context.close();
  }

  // the storekeeper reads the ledger on «الأرصدة والحركة»: the same footer, nothing refused, on a desktop and a phone
  for (const [where, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const sk = await login(browser, 'Storekeeper', { viewport });
    await visit(sk.page, '/inventory/stock?tab=ledger');
    await sk.page.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
    const held = await fitted(sk.page);
    proof.check(`Storekeeper (${where}): the ledger opens with the rows the window holds`, held >= 5 && (await rowsLine(sk.page)).startsWith('يظهر 1 إلى '), await rowsLine(sk.page));
    if (where === 'phone') {
      const low = await footer(sk.page).locator('button, input').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent.trim() || e.tagName));
      proof.check('Storekeeper (phone): every control of the footer is at least 44px tall', low.length === 0, low.join(', '));
    }
    // OP-76: a paged report keeps plain titles (a phone has none), the movement comes first with its number under it, and
    // its name opens the stock document in the side window for the one narrow role that reads it
    proof.check(`Storekeeper (${where}): the ledger, a paged report, has nothing to sort by`, (await sorters(sk.page).count()) === 0 && (await sk.page.locator('th[aria-sort]').count()) === 0, '');
    if (where === 'desktop') {
      const head = (await sk.page.locator('[data-testid="report-view"] th').first().innerText()).trim();
      proof.check('Storekeeper: the movement is the first column, its number under its name, left to right', head === 'الحركة' && (await sk.page.locator('tbody tr td:first-child .ams-name bdi[dir="ltr"]').count()) > 0, head);
    }
    if (await sk.page.locator('[data-testid="report-view"] .ams-name__open').count()) {
      const win = await nameOpens(sk.page);
      proof.check(`Storekeeper (${where}): the name opens the document in the side window, Escape closes it`, win.opened && win.closed, JSON.stringify(win));
    } else log(`Storekeeper (${where}): no stock document on the first page to open`);
    await proof.axe(sk, `/inventory/stock?tab=ledger (${where})`);
    await proof.step(sk, `ledger footer (${where})`, { expectUrl: '/inventory/stock' });
    await sk.context.close();
  }

  const s = await login(browser, 'Admin');
  const p = s.page;

  // the endpoints that refuse more than 200 rows never offer more, and a report that does not page has no footer
  for (const [m, r, largest] of [['inventory', 'low-stock', '500'], ['inventory', 'lendings', '200'], ['inventory', 'retirements', '200'], ['finance', 'register', '200']]) {
    await visit(p, `/reports?m=${m}&r=${r}&pageSize=900`);
    await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
    const last = (await footer(p).count()) ? (await footer(p).locator('.ams-pager__picks button').last().innerText()).trim() : 'no rows';
    proof.check(`${r}: the largest pick is ${largest}`, last === largest || last === 'no rows', last);
  }
  await visit(p, '/reports?m=inventory&r=lending-utilisation');
  await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  proof.check('«استخدام الأجهزة» does not page: no footer', (await footer(p).count()) === 0, '');
  await proof.step(s, 'reports › largest page', { expectUrl: '/reports' });

  // ─── OP-76: a report that does not page sorts by its titles; the name comes first and opens its record ──────────────
  await visit(p, '/reports?m=finance&r=balances');
  await p.locator('[data-testid="report-view"] tbody tr').first().waitFor({ timeout: 20000 });
  const first = p.locator('[data-testid="report-view"] ams-table').first();
  const marks = await first.locator('.ams-sort__mark').allInnerTexts();
  proof.check('every title of the balances shows ↕ and none is announced as sorted', marks.length === (await first.locator('th').count()) && marks.every((m) => m === '↕') && (await sortedBy(p)).length === 0, marks.join(''));
  const contrast = await first.locator('.ams-sort__mark').first().evaluate((mark) => {
    const light = (css) => {
      const [r, g, b] = css.match(/[\d.]+/g).map((n) => Number(n) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [light(getComputedStyle(mark).color), light(getComputedStyle(mark.closest('th')).backgroundColor)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
  proof.check('the mark of a title not in use reads at 4.5:1 or more', contrast >= 4.5, contrast.toFixed(2));
  const figures = async () => (await first.locator('tbody tr td:last-child').allInnerTexts()).map((t) => Number(t.replace(/,/g, '').match(/-?\d+(\.\d+)?/)?.[0]));
  const ordered = (list, turn) => list.every((n, i) => i === 0 || turn * (n - list[i - 1]) >= 0);
  const balance = first.locator('th button', { hasText: 'الرصيد' });
  await balance.click();
  await p.waitForURL(/[?&]sort=balance\b/);
  await readUntil(() => sortedBy(p), (s) => s.join() === 'ascending الرصيد↑');
  const upwards = await figures();
  proof.check('there are different balances to sort', new Set(upwards).size > 1, upwards.join(', '));
  proof.check('«الرصيد» sorts upwards as numbers, says so (↑) and is in the address; the total stays last', ordered(await figures(), 1) && (await sortedBy(p)).join() === 'ascending الرصيد↑' && (await first.locator('tfoot').innerText()).includes('الإجمالي'), (await sortedBy(p)).join());
  await balance.click();
  await p.waitForURL(/[?&]sort=-balance\b/);
  await readUntil(() => sortedBy(p), (s) => s.join() === 'descending الرصيد↓');
  proof.check('pressed again it sorts downwards (↓)', ordered(await figures(), -1) && (await sortedBy(p)).join() === 'descending الرصيد↓', (await sortedBy(p)).join());
  await p.reload();
  await p.locator('[data-testid="report-view"] tbody tr').first().waitFor({ timeout: 20000 });
  proof.check('a reload keeps the sort', ordered(await figures(), -1) && (await sortedBy(p)).join() === 'descending الرصيد↓', p.url());
  proof.check('the account is named first with its number under it, and its state is a pill with words', (await first.locator('tbody tr').first().locator('td:first-child .ams-name bdi[dir="ltr"]').count()) === 1 && (await first.locator('tbody ams-pill').first().innerText()).trim().length > 0, '');
  const account = await nameOpens(p);
  proof.check('the account\'s name opens it in the side window, Escape closes it', account.opened && account.closed, JSON.stringify(account));
  await proof.axe(s, 'report › sorted (balances)');
  await proof.sweep(s, 'uiar-report-sorted', { table: true });
  await visit(p, '/reports?m=finance&r=register&sort=amount');
  await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  proof.check('the register, a paged report, keeps plain titles though the address names a sort', (await sorters(p).count()) === 0 && (await sortedBy(p)).length === 0, '');
  await proof.step(s, 'reports › sort and name', { expectUrl: '/reports' });

  // ─── catalog: search, module buttons, badges, Arabic only, axe ──────────────────────────────────────────────────────
  await visit(p, '/reports');
  await catalogReady(p);
  await p.locator('[data-testid="report-search"]').fill('اصناف');
  await p.locator('.rcat__card mark').first().waitFor();
  const found = await cards(p);
  proof.check('catalog search folds Arabic («اصناف» finds reports about «الأصناف»)', found.length > 0, found.join(','));
  proof.check('the match is highlighted and no module button is the chosen one', (await p.locator('.rcat__card mark').count()) > 0 && (await chosen(p)).length === 0, '');
  await p.locator('[data-testid="report-search"]').fill('حسب');
  const across = await readUntil(() => sections(p), (s) => s.length > 1);
  proof.check('one search covers more than one module', across.length > 1, across.join(','));
  await proof.axe(s, '/reports (search results)');
  await proof.sweep(s, 'uiar-catalog-search', {});
  await p.locator('[data-testid="report-search"]').fill('لا يوجد شيء كهذا');
  await p.locator('.rcat__empty').waitFor();
  await proof.axe(s, '/reports (no match)');
  await p.click('.rcat__empty button');
  await proof.until('no match: «مسح البحث» clears the search and the module view is back', async () => (await p.locator('[data-testid="report-search"]').inputValue()) === '' && JSON.stringify(await sections(p)) === '["inventory"]');
  await p.click('[data-side-tab][data-tab-id="kitchen"]');
  await p.waitForURL(/m=kitchen/);
  await proof.until('a module button keeps `?m=` and shows that module only', async () => JSON.stringify(await sections(p)) === '["kitchen"]', () => p.url());
  await proof.axe(s, '/reports (kitchen)');
  await proof.sweep(s, 'uiar-catalog-kitchen', {});
  const links = await p.$$eval('.rcat__card:has(.rcat__badge--link)', (els) => els.map((e) => e.getAttribute('data-report')));
  proof.check('the line card reads «يُفتح من سجله»', JSON.stringify(links) === '["line-card"]', links.join(','));
  await visit(p, '/reports');
  await catalogReady(p);
  const words = await latinWords(p, 'main', { allow: ['CSV'] });
  proof.check('catalog: Arabic only', words.length === 0, words.join(' '));
  await proof.axe(s, '/reports (catalog)');
  await proof.sweep(s, 'uiar-catalog', {});

  // ─── a card opens the report full width, with a breadcrumb back ───────────────────────────────────────────────────
  await Promise.all([p.waitForURL(/r=stock-ledger/), p.click('[data-report="stock-ledger"]')]);
  await p.locator('.hub--report [data-testid="report-view"]').waitFor({ timeout: 20000 });
  proof.check('a card opens its report full width (no side list), exactly one h1, the title as h2', (await p.locator('.hside').count()) === 0 && (await h1Count(p)) === 1 && (await p.locator('.hub--report h2').filter({ visible: true }).allInnerTexts()).join() === 'دفتر حركة المخزون', '');
  const reportWords = await latinWords(p, 'main', { allow: ['CSV', 'KPROOF'] });
  proof.check('report view: Arabic only', reportWords.length === 0, reportWords.join(' '));
  await proof.axe(s, 'report view (stock-ledger)');

  // rows per page (OP-75): «حسب الشاشة» first, a pick and a typed number in the URL, 1-based on screen and 0-based on the wire
  const held = await fitted(p);
  proof.check('«حسب الشاشة» is on at first, with its number, and the address names no size', held >= 5 && !params(p).pageSize && (await pressed(p)) === `حسب الشاشة (${held})`, await pressed(p));
  proof.check('the line says which rows show out of how many, and «السابق» is disabled on the first page', (await rowsLine(p)).startsWith(`يظهر 1 إلى ${held} من `) && (await step(p, 'السابق').isDisabled()), await rowsLine(p));
  await p.setViewportSize({ width: 1440, height: 1300 });
  const grew = await p.waitForFunction((n) => Number(document.querySelector('.ams-pager__picks button')?.textContent.match(/\d+/)?.[0]) > n, held, { timeout: 10000 }).then(() => true, () => false);
  proof.check('a taller window holds more rows', grew, `${held} → ${await fitted(p)}`);
  await p.setViewportSize({ width: 1440, height: 900 });
  await pick(p, '20').click();
  await p.waitForURL(/pageSize=20/);
  const [req] = await Promise.all([
    p.waitForRequest((r) => r.url().includes('/reports/stock-ledger') && r.url().includes('pageSize=20') && r.url().includes('page=1')),
    step(p, 'التالي').click(),
  ]);
  await p.waitForURL(/[?&]page=2\b/);
  proof.check('stock-ledger size 20, page 2 → `page=2&pageSize=20` in the URL, `page=1` on the wire (0-based)', params(p).page === '2' && params(p).pageSize === '20', req.url().split('?')[1]);
  await p.reload();
  await p.locator('[data-testid="report-view"]').waitFor();
  await proof.until('a reload keeps page 2 and size 20', async () => (await rowsLine(p)).startsWith('يظهر 21 إلى ') && (await pressed(p)) === '20', () => rowsLine(p));
  await typed(p).fill('7');
  await p.waitForURL(/pageSize=7\b/);
  await p.locator('[data-testid="report-view"]').waitFor();
  await proof.until('a typed number is the page size, from page 1', async () => !params(p).page && (await rowsLine(p)).startsWith('يظهر 1 إلى 7 من ') && (await p.locator('[data-testid="report-view"] tbody tr').count()) === 7, () => rowsLine(p));
  await typed(p).fill('');
  await p.waitForURL((url) => !url.searchParams.has('pageSize'));
  await proof.until('clearing the box returns to «حسب الشاشة»', async () => (await pressed(p)).startsWith('حسب الشاشة ('), () => pressed(p));
  await proof.step(s, 'report › rows per page', { expectUrl: '/reports' });
  await step(p, 'التالي').click();
  await p.waitForURL(/[?&]page=2\b/);
  // a filter chosen in the row → the table and the address at once → the link opens with the same filters and page
  proof.check('nothing set yet: no «مسح التصفية», nothing in the URL', (await p.locator('[data-testid="report-clear"]').count()) === 0 && !params(p)['f.voucherType'], '');
  const [applied] = await Promise.all([
    p.waitForRequest((r) => r.url().includes('/reports/stock-ledger') && r.url().includes('voucherType=PurchaseReceipt')),
    p.locator('[data-filter="voucherType"] select').selectOption('PurchaseReceipt'),
  ]);
  proof.check('a choice applies at once: it writes f.voucherType and goes back to page 1', params(p)['f.voucherType'] === 'PurchaseReceipt' && !params(p).page && new URL(applied.url()).searchParams.get('page') === '0', p.url());
  const link = p.url();
  const p2 = await s.context.newPage();
  await p2.goto(link);
  await p2.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  proof.check('the copied link opens with the same filter (a new tab)', (await filterText(p2, 'voucherType')) === 'استلام', await filterText(p2, 'voucherType'));
  await p2.close();
  await p.locator('[data-testid="report-clear"] button').click();
  await p.waitForURL((url) => !url.searchParams.has('f.voucherType'));
  const cleared = await p.locator('[data-testid="report-clear"]').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
  proof.check('«مسح التصفية» clears the filters from the address and goes away', cleared, p.url());
  await p.click('.rshell__crumbs a:has-text("التقارير")');
  await catalogReady(p);
  proof.check('the breadcrumb «التقارير» goes back to the catalog', !params(p).r, p.url());

  // «نسخ الرابط»
  await s.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await visit(p, '/reports?m=inventory&r=stock-balance');
  await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  await p.click('button:has-text("نسخ الرابط")');
  await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText());
  const copied = new URL(clip, p.url()).searchParams;
  const unnamed = await p.locator('[data-filter]').evaluateAll((els) => els.map((e) => `f.${e.dataset.filter}`)).then((names) => names.filter((n) => !copied.has(n)));
  proof.check('«نسخ الرابط» copies the report\'s address naming every filter and says «تم نسخ الرابط»', copied.get('r') === params(p).r && unnamed.length === 0 && (await p.locator('text=تم نسخ الرابط').count()) > 0, clip);

  // CSV as before (UTF-8 Arabic), one per module
  for (const [m, r] of [['inventory', 'stock-balance'], ['kitchen', 'store-stock'], ['finance', 'fund']]) {
    await visit(p, `/reports?m=${m}&r=${r}`);
    await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
    const dl = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('[data-testid="report-csv"]')]).then(([d]) => d, () => null);
    let arabic = false;
    if (dl) arabic = /[؀-ۿ]/.test((await import('node:fs')).readFileSync(await dl.path(), 'utf8'));
    proof.check(`${m}/${r}: CSV exports as before (UTF-8 Arabic)`, !!dl && arabic, dl?.suggestedFilename() ?? 'no download');
  }

  // print: A4, the applied filters and the date printed, the chrome hidden
  await visit(p, '/reports?m=inventory&r=stock-ledger&f.from=2026-01-01'); // a report that has rows (seedLedger)
  await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  await p.evaluate(() => (window.print = () => undefined));
  await p.click('button:has-text("طباعة")');
  await p.waitForTimeout(200);
  await p.emulateMedia({ media: 'print' });
  const printed = await p.evaluate(() => {
    const vis = (sel) => {
      const e = document.querySelector(sel);
      return !!e && getComputedStyle(e).visibility === 'visible' && getComputedStyle(e).display !== 'none';
    };
    return { title: vis('.ams-print__title'), sub: document.querySelector('.ams-print__sub')?.textContent ?? '', head: vis('.rshell__head'), sidebar: vis('app-sidebar'), table: vis('.ams-print table') };
  });
  proof.check('print: the title, the applied filters and the print date (Cairo) on paper; the shell, sidebar and buttons hidden', printed.title && printed.table && !printed.head && !printed.sidebar && printed.sub.includes('الفترة') === false && printed.sub.includes('من تاريخ') && printed.sub.includes('طُبع في'), JSON.stringify(printed));
  await p.pdf({ path: out('uiar-print-ledger.pdf'), format: 'A4', printBackground: true });
  await p.emulateMedia({ media: 'screen' });

  // [V8] an old finance link (bare names) opens with the same filters, rewritten once as f.<param>
  const [legacyCall] = await Promise.all([
    p.waitForRequest((r) => r.url().includes('/api/finance/reports/income-expense') && r.url().includes('from=2026-01-01') && r.url().includes('to=2026-03-31')),
    visit(p, '/finance/reports?r=ie&from=2026-01-01&to=2026-03-31'),
  ]);
  await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  const q = params(p);
  proof.check('[V8] /finance/reports?r=ie&from=…&to=… → /reports with f.from / f.to, the same period sent', q['f.from'] === '2026-01-01' && q['f.to'] === '2026-03-31' && !q.from && !!legacyCall, p.url());

  // a required filter: nothing fetched, the message names it
  const calls = [];
  p.on('request', (r) => r.url().includes('/account-statement') && calls.push(r.url()));
  await visit(p, '/reports?m=finance&r=account');
  await p.locator('[data-testid="report-missing"]').waitFor({ timeout: 15000 });
  proof.check('«كشف حساب» without an account: «اختر الحساب لعرض التقرير.», no request, the filters still shown', (await p.locator('[data-testid="report-missing"]').innerText()).includes('اختر الحساب لعرض التقرير.') && calls.length === 0 && (await p.locator('[data-filter="accountId"] select').isVisible()), '');
  await proof.step(s, 'reports › account (required)', { expectUrl: '/reports' });
  await proof.sweep(s, 'uiar-report-required', {});
  await visit(p, '/reports?m=inventory&r=stock-balance');
  await p.locator('[data-testid="report-view"]').waitFor({ timeout: 20000 });
  await proof.sweep(s, 'uiar-report-inventory', { table: true });
  await p.screenshot({ path: out('uiar-report-1440.png') });
  await s.context.close();
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
