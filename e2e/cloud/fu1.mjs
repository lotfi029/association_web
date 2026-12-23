// FU-1 live proof (web follow-up: sponsorship totals, self-hosted fonts, the PO draft-receipt way out), through the real
// /login. Needs the API with CSV-1 (the sponsorship list's `totals`).
//   1. Accountant: a fresh KPROOF sponsor with 3 sponsorships (two active and overdue, one paid and approved by the
//      FinanceManager through the API, one Draft); the list filtered by that sponsor — the 4 tiles equal the psql figures
//      over the filter, and no caption says «في الصفحة المعروضة»; with `totals` removed from the response (page.route),
//      every caption says it.
//   2. Storekeeper: a main-warehouse PO sent, partially received (a confirmed receipt) and with a Draft receipt against it
//      (API); «إغلاق بما استُلم» in the drawer → the Arabic refusal plus a link per Draft receipt of this PO; the link opens
//      /inventory/stock-entries/<draft> (INV2-S8: was /inventory/receipts?open=<draft>).
//      INV3-W: the V3 purchase receipt document - the link opens /inventory/documents/<draft>.
//   3. Offline fonts: a context that aborts fonts.googleapis.com / fonts.gstatic.com — after login the page has loaded
//      «IBM Plex Sans Arabic» from /fonts/…woff2 (document.fonts.check true, a FontFace «loaded»), and nothing asked Google. (DS: Tajawal → Plex.)
// Every UI step records role, action, URL, /api/ statuses (no 403, no 5xx) and the visible-GUID check; the touched pages
// get the Latin-word check.
// SPM (sponsorships by month): RETIRED. This proof drove the list's four installment-total tiles (removed for the monthly list, plan §4.3); the monthly totals are proved by spm-w2 (KPIs = cards = API = SQL).
// Kept for history; it exits at once unless AMS_RUN_RETIRED=1.
if (process.env.AMS_RUN_RETIRED !== '1') {
  console.log(`${new URL(import.meta.url).pathname.split('/').pop()}: retired by SPM (0 steps, 0 failures)`);
  process.exit(0);
}
import { chain, finlib, lib } from './chain.mjs';
import { atLegacy, latinWords, launch, log, login, Proof, signInOnPage, visit, WEB_URL } from './login.mjs';

const proof = new Proof('fu1');
const browser = await launch();
const numbers = {};
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const latin = async (session, label) => {
  const words = await latinWords(session.page);
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const pick = async (scope, search, optionText = search) => {
  await scope.locator('.ams-entity-picker__input').first().fill(search);
  const option = scope.locator('[role="option"]', { hasText: optionText }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
/** «1,234.50 ج.م.» / «3» → 1234.5 / 3. */
const figure = (s) => Number((s.match(/-?[\d,]+(\.\d+)?/)?.[0] ?? 'NaN').replace(/,/g, ''));
const PAGE_ONLY = 'في الصفحة المعروضة';

/** The 4 tiles: { label: { value, detail } }. */
async function tiles(page) {
  const out = {};
  for (const m of await page.locator('[data-testid="spn-metrics"] ams-metric').all()) {
    const label = await text(m.locator('.ams-metric__label'));
    const detailLoc = m.locator('.ams-metric__detail');
    out[label] = { value: await text(m.locator('.ams-metric__value')), detail: (await detailLoc.count()) ? await text(detailLoc) : '' };
  }
  return out;
}

try {
  // ─── data (API, KPROOF) ─────────────────────────────────────────────────────────────────────────────────────
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const fm = ff.tokens.financemanager;
  const acc = ff.tokens.accountant;
  const tag = f.tag;
  const sponsorName = `KPROOF-كافل FU1 ${tag}`;
  const sponsor = (await lib.api('POST', '/api/suppliers', f.tokens.admin, {
    nameAr: sponsorName, supplierType: 'DonorIndividual', phone: null, email: null, address: null,
    contactPerson: null, taxNumber: null, notes: 'KPROOF FU-1' })).id;
  const box = await fin.createAccount(fm, { nameAr: `KPROOF-FU1 خزينة الكفالات ${tag}`, fundId: fin.FUND.general(), opening: 0 });
  let n = 0;
  const create = async (amount, start, end) => (await lib.api('POST', '/api/finance/sponsorships', acc, {
    sponsorSupplierId: sponsor, familyId: f.ids.beneficiary, fundId: null, categoryId: null, amount, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: start, endDate: end, purpose: `KPROOF FU1 ${tag}-${++n}`, notes: null }, [201])).id;
  const activate = (id) => lib.api('POST', `/api/finance/sponsorships/${id}/activate`, acc, undefined, [204]);
  const s1 = await create(100, lib.dayOffset(-70), lib.dayOffset(60));
  await activate(s1);
  const pay = (await lib.api('POST', `/api/finance/sponsorships/${s1}/payments`, acc, { amount: 150, date: lib.today(), accountId: box, paymentMethod: null, reference: null, notes: null }, [201])).id;
  await fin.approve(fm, pay);
  const s2 = await create(50, lib.dayOffset(-40), lib.dayOffset(30));
  await activate(s2);
  await create(80, lib.today(), lib.dayOffset(30)); // stays a Draft

  const of = `from fin."SponsorshipInstallments" i join fin."Sponsorships" s on s."Id" = i."SponsorshipId" where s."SponsorSupplierId" = '${sponsor}'`;
  const grace = Number(lib.sql1(`select coalesce((select "GraceDays" from fin."SponsorSettings" where "SupplierId" = '${sponsor}'), (select "Value"::int from fin."Settings" where "Key" = 'Finance.SponsorshipGraceDays'))`));
  const overdueWhere = `and i."State" = 1 and i."PaidAmount" < i."ExpectedAmount" and i."DueDate" + ${grace} < '${lib.today()}'::date`;
  const psql = {
    count: Number(lib.sql1(`select count(*) from fin."Sponsorships" where "SponsorSupplierId" = '${sponsor}'`)),
    active: Number(lib.sql1(`select count(*) from fin."Sponsorships" where "SponsorSupplierId" = '${sponsor}' and "Status" = 2`)),
    received: Number(lib.sql1(`select coalesce(sum(i."PaidAmount"), 0) ${of}`)),
    remaining: Number(lib.sql1(`select coalesce(sum(case when i."State" = 1 then i."ExpectedAmount" else i."PaidAmount" end - i."PaidAmount"), 0) ${of}`)),
    overdue: Number(lib.sql1(`select coalesce(sum(i."ExpectedAmount" - i."PaidAmount"), 0) ${of} ${overdueWhere}`)),
    overdueCount: Number(lib.sql1(`select count(distinct i."SponsorshipId") ${of} ${overdueWhere}`)),
  };
  numbers.psql = psql;
  log(`data ${tag}: sponsor ${sponsorName}; psql ${JSON.stringify(psql)} (grace ${grace})`);

  // Storekeeper's PO: main warehouse, vendor, 10 units; sent; 4 received (confirmed); 2 more on a Draft receipt.
  const sk = f.tokens.sk;
  const product = await f.product('FU1');
  const po = (await lib.api('POST', '/api/inventory/purchase-orders', sk, { warehouseId: f.ids.main, supplierId: f.ids.vendor, notes: 'KPROOF FU-1' }, [201])).id;
  await lib.api('POST', `/api/inventory/purchase-orders/${po}/lines`, sk, { productId: product, quantity: 10, notes: null }, [200, 201]);
  await lib.api('PUT', `/api/inventory/purchase-orders/${po}/send`, sk, undefined, [204]);
  await f.receipt(f.ids.main, [[product, 4]], { purchaseOrderId: po, token: sk });
  const draft = await f.receipt(f.ids.main, [[product, 2]], { purchaseOrderId: po, token: sk, confirm: false });
  const poDetail = await lib.api('GET', `/api/inventory/purchase-orders/${po}`, sk);
  // INV3-W: a receipt is a V3 purchase receipt document (`header.number`).
  const draftDetail = (await lib.api('GET', `/api/inventory/documents/${draft}`, sk)).header;
  draftDetail.receiptNumber = draftDetail.number;
  numbers.po = poDetail.number;
  numbers.draftReceipt = draftDetail.receiptNumber;
  log(`data: ${poDetail.number} ${poDetail.status}, Draft receipt ${draftDetail.receiptNumber} (${draftDetail.status})`);

  // ─── 1. Accountant: the tiles = psql over the sponsor filter ─────────────────────────────────────────────────
  const acs = await login(browser, 'Accountant');
  await visit(acs.page, '/finance/sponsorships?tab=sponsorships');
  await acs.page.locator('h1', { hasText: 'الكفالات' }).first().waitFor({ timeout: 10000 });
  await acs.page.locator('[data-testid="sponsorship-filters"] ams-supplier-lookup-picker .ams-entity-picker__input').waitFor();
  const [listed] = await Promise.all([
    acs.page.waitForResponse((r) => r.url().includes('/api/finance/sponsorships?') && r.url().includes(`sponsorId=${sponsor}`)),
    pick(acs.page.locator('[data-testid="sponsorship-filters"] ams-supplier-lookup-picker'), sponsorName),
  ]);
  await acs.page.waitForLoadState('networkidle');
  await acs.page.waitForTimeout(300);
  const body = await listed.json();
  proof.check('FU-1 Accountant: the filtered list carries `totals` over the filter', !!body.totals && body.totalCount === 3, JSON.stringify(body.totals));
  await proof.step(acs, 'FU-1 sponsorships filtered by the sponsor', { expectUrl: '/finance/sponsorships' });
  const t = await tiles(acs.page);
  numbers.tiles = t;
  log(`tiles: ${JSON.stringify(t)}`);
  const active = t['كفالات نشطة'];
  const received = t['المحصَّل'];
  const remaining = t['المتبقي'];
  const overdue = t['المتأخر'];
  proof.check('FU-1 tile «كفالات نشطة» = psql active, «من N» = psql count', figure(active.value) === psql.active && active.detail === `من ${psql.count}`, `${active.value} / ${active.detail}`);
  proof.check('FU-1 tile «المحصَّل» = psql Σ PaidAmount', figure(received.value) === psql.received, `${received.value} vs ${psql.received}`);
  proof.check('FU-1 tile «المتبقي» = psql', figure(remaining.value) === psql.remaining, `${remaining.value} vs ${psql.remaining}`);
  proof.check('FU-1 tile «المتأخر» = psql, its caption counts the overdue sponsorships',
    figure(overdue.value) === psql.overdue && overdue.detail.startsWith(`${psql.overdueCount} كفالة متأخرة`), `${overdue.value} / ${overdue.detail} vs ${psql.overdue} / ${psql.overdueCount}`);
  proof.check('FU-1 with totals no caption says «في الصفحة المعروضة»', Object.values(t).every((x) => !x.detail.includes(PAGE_ONLY)), Object.values(t).map((x) => x.detail).join(' | '));
  await latin(acs, '/finance/sponsorships (sponsor filter)');

  // Without `totals` (an older API): the page sums, and every caption says so.
  await acs.page.route('**/api/finance/sponsorships?**', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.totals;
    await route.fulfill({ response, json });
  });
  await visit(acs.page, '/finance/sponsorships?tab=sponsorships');
  await acs.page.locator('[data-testid="spn-metrics"] ams-metric').first().waitFor();
  const t2 = await tiles(acs.page);
  numbers.tilesWithoutTotals = t2;
  proof.check('FU-1 without totals every caption says «في الصفحة المعروضة»', Object.values(t2).length === 4 && Object.values(t2).every((x) => x.detail.includes(PAGE_ONLY)),
    Object.values(t2).map((x) => x.detail).join(' | '));
  await acs.page.unroute('**/api/finance/sponsorships?**');
  await latin(acs, '/finance/sponsorships (no totals)');
  await proof.step(acs, 'FU-1 sponsorships without totals', { expectUrl: '/finance/sponsorships' });

  // ─── 2. Storekeeper: close-short refused on a Draft receipt → links to this PO's Draft receipts ──────────────
  const skp = await login(browser, 'Storekeeper');
  await visit(skp.page, `/inventory/purchase-orders?open=${po}`);
  const drawer = skp.page.locator('.ams-drawer').first();
  await drawer.getByRole('button', { name: 'إغلاق بما استُلم' }).waitFor({ timeout: 15000 });
  await proof.step(skp, 'FU-1 PO drawer', { expectUrl: '/inventory/purchase-orders' });
  await drawer.getByRole('button', { name: 'إغلاق بما استُلم' }).click();
  const dialog = skp.page.locator('.ams-reason-dialog').first();
  await dialog.locator('textarea').fill('KPROOF FU-1: إغلاق بما استُلم');
  const [closeShort] = await Promise.all([
    skp.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/inventory/purchase-orders/${po}/close-short`)),
    dialog.getByRole('button', { name: 'إغلاق', exact: true }).click(),
  ]);
  const listBox = skp.page.locator('[data-testid="po-draft-receipts"]');
  await listBox.waitFor({ timeout: 15000 });
  const refusal = await text(drawer.locator('.inline-error'));
  const boxText = await text(listBox);
  const links = listBox.locator('a');
  const linkTexts = await links.allInnerTexts();
  numbers.refusal = refusal;
  numbers.links = linkTexts;
  proof.check('FU-1 close-short answers 409 PurchaseOrder.HasDraftReceipts', closeShort.status() === 409 && (await closeShort.json()).title === 'PurchaseOrder.HasDraftReceipts', `${closeShort.status()}`);
  proof.check('FU-1 the Arabic refusal is shown', /مسودة/.test(refusal), refusal);
  proof.check('FU-1 the way out lists exactly this PO\'s Draft receipt as a link', linkTexts.length === 1 && linkTexts[0].trim() === draftDetail.receiptNumber, `${boxText} / links ${linkTexts.join(', ')}`);
  await proof.step(skp, 'FU-1 close-short refused → Draft receipt links', { expectUrl: '/inventory/purchase-orders' });
  await latin(skp, 'the PO drawer with the Draft receipt links');
  // INV3-W: the link opens the Draft receipt's V3 document page (/inventory/documents/<id>).
  await Promise.all([skp.page.waitForURL(new RegExp(`/inventory/documents/${draft}$`)), links.first().click()]);
  await skp.page.waitForLoadState('networkidle');
  await skp.page.waitForTimeout(400);
  const url = new URL(skp.page.url());
  const receiptView = skp.page.locator('[data-testid="document-page"]').first();
  await receiptView.waitFor({ timeout: 10000 });
  const receiptText = await text(receiptView);
  proof.check('FU-1 the link opens /inventory/documents/<the Draft receipt>', url.pathname.endsWith(draft) && receiptText.includes(draftDetail.receiptNumber), `${url.pathname} ; page shows ${draftDetail.receiptNumber}: ${receiptText.includes(draftDetail.receiptNumber)}`);
  await proof.step(skp, 'FU-1 the Draft receipt page', { expectUrl: '/inventory/documents' });
  await latin(skp, '/inventory/documents/<id> (the Draft receipt)');

  // ─── 3. Offline fonts: Google blocked; the app's own woff2 load ──────────────────────────────────────────────
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const google = [];
  const fonts = [];
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => { google.push(route.request().url()); return route.abort(); });
  const page = await context.newPage();
  page.on('response', (r) => { if (new URL(r.url()).pathname.startsWith('/fonts/')) fonts.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  await page.goto(`${WEB_URL}/login`);
  await signInOnPage(page, 'Accountant');
  await visit(page, '/finance/sponsorships');
  const state = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      check: document.fonts.check('16px "IBM Plex Sans Arabic"'),
      loaded: [...document.fonts].filter((f) => f.family.replace(/"/g, '') === 'IBM Plex Sans Arabic' && f.status === 'loaded').map((f) => `${f.weight}`),
      body: getComputedStyle(document.body).fontFamily,
      googleLinks: document.querySelectorAll('link[href*="fonts.googleapis.com"]').length,
    };
  });
  numbers.fonts = { ...state, requests: fonts, google };
  log(`fonts: ${JSON.stringify(numbers.fonts)}`);
  proof.check('FU-1 offline: document.fonts.check(\'16px "IBM Plex Sans Arabic"\') is true', state.check === true, JSON.stringify(state));
  proof.check('FU-1 offline: a Plex FontFace is loaded', state.loaded.length > 0, state.loaded.join(', '));
  proof.check('FU-1 offline: the woff2 came from /fonts/ (200) and nothing asked Google',
    fonts.length > 0 && fonts.every((x) => x.startsWith('200 ') && x.endsWith('.woff2')) && google.length === 0 && state.googleLinks === 0, `${fonts.join(', ')} ; google ${google.length}`);
  await context.close();
} catch (error) {
  proof.fail(`aborted: ${error.stack ?? error.message}`);
} finally {
  log(`numbers ${JSON.stringify(numbers)}`);
  await browser.close();
  proof.finish();
}
