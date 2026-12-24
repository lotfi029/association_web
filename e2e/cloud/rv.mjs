// RV-WEB live proof: the web follow-ups of the API review fixes (lotfi029/association_api#16, RV1-RV6), through the
// real /login and the real screens. Data is built through the API (the API repo's KPROOF fixture, UTF-8 from node).
//   (INV2-S8: the distributions list and the Draft discards of 3-5 are gone with the old documents — the old URLs are
//   checked to land on the stock entries / counts pages instead.)
//   INV3-W: the old URLs land on their V3 «المستندات» tab (si / sa / pr) - an old id opens no record (WD4).
//   1-2. Server paging (API RV6): an Inventory list (distributions) and a Kitchen list (plans) send page=0&pageSize=50,
//        the pager reads X-Total-Count («عرض 1–n من T» = the header), the next page asks page=1, a size change asks
//        pageSize=20 from page 0.
//   3-5. Discard a Draft (API RV3, INV-F6): an adjustment (no reason), a distribution and a return (reason dialog) →
//        «إلغاء المسودة» → the API says Cancelled.
//   6.   A Draft order from a plan (old generate-orders, API RV4 KIT-L7): «إنتاج» is disabled, the note says to release
//        the plan, «فتح الخطة» opens /kitchen/plans?open=<plan>.
//   7.   Reactivating a kitchen with no season (API RV4 KIT-L1): the drawer says a season is needed and offers the seasons.
//   8.   The finance kitchen report (API RV5 FIN-F4) shows «مصروفات معكوسة» / «تمويل معكوس» = the API's figures.
// Every step records the /api/ statuses (no 403, no 5xx) and the visible-GUID check; touched pages get the Latin check.
//
// LOCAL run (Windows dev box): the signed-in user is the local admin from AMS_ADMIN_USER / AMS_ADMIN_PASSWORD (process
// environment, never printed); the fixture's kproof users use the API repo's LOCAL credentials. AMS_CHROMIUM may name an
// installed Chromium when Playwright's own build is not downloaded. CLOUD: AMS_ADMIN_USER=kproof.admin@local and
// AMS_ADMIN_PASSWORD=$AMS_TEST_PASSWORD.
import { chromium } from 'playwright';
import { chain, lib } from './chain.mjs';
import { latinWords, log, Proof, visit, WEB_URL } from './login.mjs';

const proof = new Proof('rv');
const browser = await chromium.launch({ headless: true, ...(process.env.AMS_CHROMIUM ? { executablePath: process.env.AMS_CHROMIUM } : {}) });
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
/** The first number in a formatted value («1,210.00 ج.م.» → 1210). */
const num = (s) => Number((String(s).match(/-?[\d,]+(?:\.\d+)?/) ?? ['NaN'])[0].replace(/,/g, ''));

async function signIn() {
  const user = process.env.AMS_ADMIN_USER;
  const password = process.env.AMS_ADMIN_PASSWORD;
  if (!user || !password) throw new Error('AMS_ADMIN_USER / AMS_ADMIN_PASSWORD are not set');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const page = await context.newPage();
  const net = [];
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (url.pathname.startsWith('/api/')) net.push({ method: res.request().method(), path: url.pathname + url.search, status: res.status() });
  });
  await page.goto(`${WEB_URL}/login`);
  await page.getByLabel('اسم المستخدم أو البريد الإلكتروني').fill(user);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'دخول' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
  await page.waitForLoadState('networkidle');
  return { context, page, net, role: 'Admin' };
}

const latin = async (s, label, allow = []) => {
  const words = await latinWords(s.page, 'body', { allow });
  proof.check(`Arabic-only: ${label}`, words.length === 0, words.join(', ') || 'none');
};

/** Opens `path`, waits for the paged list request, and checks the pager against X-Total-Count. */
// INV3-W: the default page size has been 20 since RD2 (OptionalPaging.DefaultPageSize); the size is a parameter now.
async function pagingCase(s, label, path, apiPath, size = 20) {
  const first = s.page.waitForResponse((r) => r.url().includes(`${apiPath}?`) && r.url().includes('page=0') && r.request().method() === 'GET');
  await visit(s.page, path);
  const res = await first;
  const q = new URL(res.url()).searchParams;
  const total = Number(res.headers()['x-total-count']);
  proof.check(`${label}: asks page=0&pageSize=${size}`, q.get('page') === '0' && q.get('pageSize') === String(size), res.url());
  proof.check(`${label}: X-Total-Count present`, Number.isFinite(total), String(res.headers()['x-total-count']));
  const rows = (await res.json()).length;
  proof.check(`${label}: one page of rows`, rows === Math.min(size, total), `${rows} rows, total ${total}`);
  // UIA-P: the pager (ams-pager) is hidden while every row fits the smallest size (20).
  if (total > 20) {
    const summary = await text(s.page.locator('.ams-pager__summary'));
    proof.check(`${label}: pager summary = the header`, summary === `عرض 1–${Math.min(size, total)} من ${total}`, summary);
  }
  await proof.step(s, `${label}: page 1`, { expectUrl: path });
  if (total > size) {
    // the aria-label sits on the ams-button host, not on an inner element with that accessible name
    const [r2] = await Promise.all([
      s.page.waitForResponse((r) => r.url().includes(`${apiPath}?`) && r.url().includes('page=1')),
      s.page.locator('.ams-pager__nav button[aria-label="الصفحة التالية"]').click(),
    ]);
    const summary = await text(s.page.locator('.ams-pager__summary'));
    proof.check(`${label}: the next page asks page=1`, new URL(r2.url()).searchParams.get('pageSize') === String(size), r2.url());
    proof.check(`${label}: page 2 summary`, summary === `عرض ${size + 1}–${Math.min(2 * size, total)} من ${total}`, summary);
  }
  if (total > 20) {
    // INV3-W: the default is 20 now, so the size change goes to 50.
    const other = size === 20 ? '50' : '20';
    const [r3] = await Promise.all([
      s.page.waitForResponse((r) => r.url().includes(`${apiPath}?`) && r.url().includes(`pageSize=${other}`)),
      s.page.locator('.ams-pager__size select').selectOption(other),
    ]);
    proof.check(`${label}: a size change asks page=0&pageSize=${other}`, new URL(r3.url()).searchParams.get('page') === '0', r3.url());
    await proof.step(s, `${label}: size ${other}`, { expectUrl: path });
  }
  await latin(s, `${label} list`);
  return total;
}

/** Clicks «إلغاء المسودة» in the open drawer; `reason` fills the reason dialog when the document asks for one. */
async function discard(s, reason, confirmLabel) {
  await s.page.getByRole('button', { name: 'إلغاء المسودة' }).click();
  if (reason) {
    const dialog = s.page.getByRole('dialog');
    await dialog.locator('textarea').fill(reason);
    await dialog.getByRole('button', { name: confirmLabel, exact: true }).click();
  }
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForTimeout(500);
}

try {
  const f = await chain();
  const admin = f.tokens.admin;
  const { api } = lib;
  log(`fixture ${f.tag}`);
  const s = await signIn();
  await proof.step(s, 'login');

  // 1-2. paging
  // INV3-W: the distributions list is gone - the old URL lands on the V3 «المستندات» issues tab (`?tab=si`), which reads
  // `/api/inventory/stock-issues` as a bare array + X-Total-Count (the same RV6 paging contract).
  const [siRead] = await Promise.all([
    s.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/inventory/stock-issues' && r.request().method() === 'GET', { timeout: 20000 }),
    visit(s.page, '/inventory/distributions'),
  ]);
  const du = new URL(s.page.url());
  proof.check('distributions: the old URL → /inventory/documents?tab=si', du.pathname === '/inventory/documents' && du.searchParams.get('tab') === 'si', du.pathname + du.search);
  const distTotal = Number(siRead.headers()['x-total-count']);
  const siQ = new URL(siRead.url()).searchParams;
  proof.check('issues tab: a paged read (page=0) with X-Total-Count', siQ.get('page') === '0' && siQ.has('pageSize') && Number.isFinite(distTotal), siRead.url());
  const planTotal = await pagingCase(s, 'kitchen plans', '/kitchen/plans', '/api/production-plans');
  log(`totals: issues ${distTotal}, plans ${planTotal}`);

  // INV2-S8: 3-5 discarded a Draft adjustment / distribution / return to Cancelled from their drawers. Those drawers are
  // gone. INV3-W: the INV2 documents are gone with their data (WD4), so an old deep link of each kind lands on its V3
  // tab of «المستندات» (an old id finds nothing - no record is opened). V3 drafts of each kind are made for the run.
  const product = await f.product('RV-WEB');
  const rcv = await f.receipt(f.ids.main, [[product, 5, 10]]);
  async function oldLink(label, oldPath, id, tab) {
    await visit(s.page, `${oldPath}?open=${id}`);
    const landed = await s.page.waitForURL((u) => u.pathname === '/inventory/documents' && u.searchParams.get('tab') === tab, { timeout: 15000 }).then(() => true, () => false);
    const shown = landed && (await s.page.locator('[data-testid="documents-table"], ams-empty').first().waitFor({ timeout: 15000 }).then(() => true, () => false));
    proof.check(`${label}: ${oldPath}?open=<id> → /inventory/documents?tab=${tab}`, shown, s.page.url());
    await latin(s, `${label} page`);
    await proof.step(s, `${label}: old link`, { expectUrl: '/inventory/documents' });
  }
  // 3. an adjustment is a stock adjustment (SA)
  const adj = (await api('POST', '/api/inventory/stock-adjustments', admin, {
    header: { postingDate: lib.today(), sourceWarehouseId: null, targetWarehouseId: f.ids.main, receiptKind: null, supplierId: null, issueTo: null, familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: 'جرد دوري', referenceNumber: null, notes: 'KPROOF RV-WEB' },
    lines: [{ itemId: product, uomId: null, qty: 0, rate: null, countedQty: 5, returnAgainstLineId: null, purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null }],
  })).id;
  await oldLink('adjustment', '/inventory/adjustments', adj, 'sa');
  // 4. a distribution is a family stock issue (SI)
  const dist = (await f.entry({ entryType: 'Issue', purpose: 'Family', sourceWarehouseId: f.ids.main, familyId: f.ids.beneficiary }, [[product, 1]], { submit: false })).id;
  await oldLink('distribution', '/inventory/distributions', dist, 'si');
  // 5. a return to a supplier is a purchase receipt return (PR)
  await oldLink('return', '/inventory/returns', rcv, 'pr');

  // 6. a Draft order from a plan
  const km = f.tokens.km;
  const meal = await f.meal('RV-WEB', [[product, 1]], { yieldServings: 10 });
  const plan = await f.plan([[meal, 10]]);
  await api('PUT', `/api/production-plans/${plan}/approve`, km, undefined, [204]);
  await api('POST', `/api/production-plans/${plan}/generate-orders`, km);
  const order = lib.sql1(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" pl on pl."Id"=o."PlanLineId" where pl."PlanId"='${plan}' and o."Status" = 1`);
  const planNumber = (await api('GET', `/api/production-plans/${plan}`, admin)).number;
  // the header kitchen narrows the plan index to this kitchen (the index keeps the newest 60 plans of its scope)
  await visit(s.page, '/kitchen/production');
  await s.page.locator('#app-shell-kitchen-scope').selectOption(f.ids.kitchen);
  await s.page.waitForLoadState('networkidle');
  await visit(s.page, `/kitchen/production?open=${order}`);
  const produceBtn = s.page.getByRole('button', { name: 'إنتاج', exact: true });
  await produceBtn.waitFor();
  proof.check('plan Draft order: «إنتاج» disabled', await produceBtn.isDisabled());
  const drawerText = await text(s.page.locator('app-production-drawer'));
  proof.check('plan Draft order: the note says release the plan', drawerText.includes('أطلق الخطة أولًا'), drawerText.slice(0, 120));
  await proof.step(s, 'plan Draft order drawer', { expectUrl: '/kitchen/production' });
  await latin(s, 'production drawer');
  await s.page.getByRole('button', { name: 'إطلاق الخطة', exact: true }).click();
  // the list's release drawer lists the plan (its only line holds a leftover Draft order) and releases it
  const section = s.page.locator('section.plan', { hasText: planNumber });
  await section.waitFor({ timeout: 15000 });
  proof.check('release drawer: offers the plan whose line holds only a Draft order', await section.isVisible(), planNumber);
  await latin(s, 'release drawer');
  const [released] = await Promise.all([
    s.page.waitForResponse((r) => r.url().endsWith(`/api/production-plans/${plan}/release`) && r.request().method() === 'POST'),
    section.getByRole('button', { name: 'تحويل إلى أوامر إنتاج' }).click(),
  ]);
  proof.check('release: 200', released.status() === 200, String(released.status()));
  const after = (await api('GET', `/api/production-orders/${order}`, admin)).status;
  proof.check('release: the Draft order was adopted (no longer Draft)', after !== 'Draft', after);
  await proof.step(s, 'plan released from the order', { expectUrl: '/kitchen/production' });
  await api('PUT', `/api/production-orders/${order}/cancel`, km, undefined, [204, 409]);
  await api('PUT', `/api/production-plans/${plan}/close`, km, undefined, [200, 204, 409]);
  await s.page.locator('#app-shell-kitchen-scope').selectOption('all');

  // 7. reactivating a kitchen with no season
  const kitchen = (await api('POST', '/api/kitchens', admin, { nameAr: `KPROOF-مطبخ بلا موسم ${f.tag}`, location: null })).id;
  await api('PUT', `/api/kitchens/${kitchen}/active`, admin, { isActive: false }, [204]);
  await visit(s.page, `/kitchen/kitchens?open=${kitchen}`);
  const activate = s.page.getByRole('button', { name: 'تفعيل', exact: true });
  await activate.waitFor();
  const refused = s.page.waitForResponse((r) => r.url().endsWith(`/api/kitchens/${kitchen}/active`));
  await activate.click();
  const r409 = await refused;
  proof.check('kitchen: activate → 409 Season.NoActiveSeason', r409.status() === 409 && (await r409.json()).title === 'Season.NoActiveSeason', String(r409.status()));
  const note = s.page.getByText('لا يُعاد تفعيل المطبخ إلا بموسم');
  await note.waitFor();
  proof.check('kitchen: the season note is shown', await note.isVisible());
  await proof.step(s, 'kitchen: activate refused, season note', { expectUrl: '/kitchen/kitchens' });
  // «Main Site» is the stored location of two older KPROOF kitchens in the list behind the drawer (named stored data)
  await latin(s, 'kitchen drawer', ['Main', 'Site']);
  await s.page.getByRole('button', { name: 'فتح المواسم' }).click();
  // design v2: /kitchen/seasons redirects to its hub tab (/kitchen/setup?tab=seasons, core/router/legacy-routes.ts)
  await s.page.waitForURL((u) => u.pathname === '/kitchen/seasons' || (u.pathname === '/kitchen/setup' && u.searchParams.get('tab') === 'seasons'), { timeout: 15000 });
  await proof.step(s, '«فتح المواسم»', { expectUrl: '/kitchen/seasons' });

  // 8. the finance kitchen report
  const from = lib.dayOffset(-60);
  const to = lib.today();
  const report = await api('GET', `/api/finance/reports/kitchen?from=${from}&to=${to}`, admin);
  await visit(s.page, `/finance/reports?r=kitchen&from=${from}&to=${to}`);
  const metric = async (label) => {
    const card = s.page.locator('ams-metric', { has: s.page.locator('.ams-metric__label', { hasText: label }) }).first();
    await card.waitFor();
    return num(await text(card.locator('.ams-metric__value')));
  };
  const expRev = await metric('مصروفات معكوسة');
  const fundRev = await metric('تمويل معكوس');
  proof.check('kitchen report: «مصروفات معكوسة» = API expenseReversed', expRev === Number(report.expenseReversed), `${expRev} / ${report.expenseReversed}`);
  proof.check('kitchen report: «تمويل معكوس» = API fundingReversed', fundRev === Number(report.fundingReversed), `${fundRev} / ${report.fundingReversed}`);
  await proof.step(s, 'finance kitchen report', { expectUrl: '/finance/reports' });
  await latin(s, 'finance kitchen report');

  await s.context.close();
} catch (error) {
  proof.fail(`unexpected: ${error instanceof Error ? error.stack : error}`);
} finally {
  await browser.close();
  proof.finish();
}
