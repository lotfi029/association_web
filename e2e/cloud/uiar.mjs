// Linux cloud container only. UIA-R live proof: the Reports catalog and the shared report shell, through the real
// /login, zero 403, no GUID. Read-only (reports and their CSV only).
//   node e2e/cloud/uiar.mjs
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('uiar');
const browser = await launch();
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
const catalogReady = (page) => page.locator('.hub--catalog[data-catalog-ready]').waitFor({ timeout: 15000 });
const sections = (page) => page.$$eval('.rcat__section', (els) => els.map((e) => e.getAttribute('data-section')));
/** The module buttons: every module the caller may open; the page shows one module's cards at a time. */
const modules = (page) => page.$$eval('.rcat__mods [data-side-tab]', (els) => els.map((e) => e.getAttribute('data-tab-id')));
const chosen = (page) => page.$$eval('.rcat__mods [aria-current]', (els) => els.map((e) => e.getAttribute('data-tab-id')));
const cards = (page) => page.$$eval('.rcat__card', (els) => els.map((e) => e.getAttribute('data-report')));
const h1Count = (page) => page.locator('h1').count();
const filterText = async (page, id) => (await page.locator(`[data-filter="${id}"] select option:checked`).textContent().catch(() => '') ?? '').trim();
const params = (page) => Object.fromEntries(new URL(page.url()).searchParams);

try {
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

  const s = await login(browser, 'Admin');
  const p = s.page;

  // ─── catalog: search, module buttons, badges, Arabic only, axe ──────────────────────────────────────────────────────
  await visit(p, '/reports');
  await catalogReady(p);
  await p.locator('[data-testid="report-search"]').fill('اصناف');
  await p.waitForTimeout(200);
  const found = await cards(p);
  proof.check('catalog search folds Arabic («اصناف» finds reports about «الأصناف»)', found.length > 0, found.join(','));
  proof.check('the match is highlighted and no module button is the chosen one', (await p.locator('.rcat__card mark').count()) > 0 && (await chosen(p)).length === 0, '');
  await p.locator('[data-testid="report-search"]').fill('حسب');
  await p.waitForTimeout(200);
  const across = await sections(p);
  proof.check('one search covers more than one module', across.length > 1, across.join(','));
  await proof.axe(s, '/reports (search results)');
  await proof.sweep(s, 'uiar-catalog-search', {});
  await p.locator('[data-testid="report-search"]').fill('لا يوجد شيء كهذا');
  await p.locator('.rcat__empty').waitFor();
  await proof.axe(s, '/reports (no match)');
  await p.click('.rcat__empty button');
  proof.check('no match: «مسح البحث» clears the search and the module view is back', (await p.locator('[data-testid="report-search"]').inputValue()) === '' && JSON.stringify(await sections(p)) === '["inventory"]', '');
  await p.click('[data-side-tab][data-tab-id="kitchen"]');
  await p.waitForURL(/m=kitchen/);
  proof.check('a module button keeps `?m=` and shows that module only', JSON.stringify(await sections(p)) === '["kitchen"]', p.url());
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
  proof.check('a card opens its report full width (no side list), exactly one h1, the title as h2', (await p.locator('.hside').count()) === 0 && (await h1Count(p)) === 1 && (await p.locator('.hub--report h2').innerText()) === 'دفتر حركة المخزون', '');
  const reportWords = await latinWords(p, 'main', { allow: ['CSV', 'KPROOF'] });
  proof.check('report view: Arabic only', reportWords.length === 0, reportWords.join(' '));
  await proof.axe(s, 'report view (stock-ledger)');

  // pager: 1-based on screen, 0-based on the wire, size and page kept in the URL and on reload
  await p.locator('.ams-pager__size select').selectOption('20');
  await p.waitForURL(/pageSize=20/);
  const [req] = await Promise.all([
    p.waitForRequest((r) => r.url().includes('/reports/stock-ledger') && r.url().includes('pageSize=20') && r.url().includes('page=1')),
    p.click('.ams-pager__num[aria-label="الصفحة 2"]'),
  ]);
  proof.check('stock-ledger size 20, page 2 → `page=2&pageSize=20` in the URL, `page=1` on the wire (0-based)', params(p).page === '2' && params(p).pageSize === '20', req.url().split('?')[1]);
  await p.reload();
  await p.locator('[data-testid="report-view"]').waitFor();
  proof.check('a reload keeps page 2 and size 20', (await p.locator('.ams-pager__num[aria-current="page"]').innerText()) === '2' && (await p.locator('.ams-pager__size select').inputValue()) === '20', '');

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
  await visit(p, '/reports?m=finance&r=ie');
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
  await p.pdf({ path: out('uiar-print-ie.pdf'), format: 'A4', printBackground: true });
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
