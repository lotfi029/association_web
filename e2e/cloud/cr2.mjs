// CR-WEB-2 proof — stores and data (WEB-5 / LW-3, WEBF-2, WEBF-3). Run before the fix (failures quoted in PROGRESS)
// and after it. Env as cr1, plus the admin login the API's kproof fixture reads (LOCAL: AMS_ADMIN_USER/PASSWORD;
// AMS_KPROOF_CONFIRM). Writes only KPROOF data: one kitchen + store + season (the API's own kproof fixture), 210
// products and one confirmed receipt into that store, and one LoansOfficer login without fund access
// (kproof.cr.lo@local, reused across runs). Nothing is deleted. `Inventory.KitchenStoreManagedFrom` is put back.
//
// 1  WEB-5a: Admin opens «القرض الحسن» (loan setup lists load), signs out, FinanceManager signs in on the same tab →
//    the lists are fetched again for them.
// 2  WEB-5b: Admin (loan setup complete) then a LoansOfficer without fund access, same tab → from the first render the
//    loan dashboard shows the access message, never Admin's panel or dashboard.
// 3  WEBF-3: a kitchen store with 210 stock rows → the store section counts 210 (= psql).
// 4  WEBF-2: «تسوية جرد» on that store → 210 count lines (= psql).

import { ROLES, WEB_URL, Proof, launch, log, signInOnPage } from './login.mjs';
import { API_DIR, client, must, tokenFor } from './api.mjs';
import { sleep, sql1 } from './crlib.mjs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const proof = new Proof('cr2');
const browser = await launch();
const LO_EMAIL = 'kproof.cr.lo@local';
ROLES.LoansOfficerNoFund = LO_EMAIL;

async function signOutOnPage(page) {
  await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
}

/** A LoansOfficer with no FundAccess row on any fund (created once; never given access). */
async function ensureNoFundOfficer() {
  let id = sql1(`select "Id" from hr."AspNetUsers" where lower("Email") = '${LO_EMAIL}'`);
  const admin = await tokenFor('Admin');
  if (!id) {
    const dep = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    const job = (await must('Admin', 'GET', '/api/job-titles')).find((j) => j.isActive);
    const contract = (await must('Admin', 'GET', '/api/contract-types')).find((c) => c.isActive);
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF', lastNameAr: 'مسؤول قروض بلا صندوق',
      nationalId: '29001010199901', jobTitleId: job.id, departmentId: dep.id, contractTypeId: contract.id, hireDate: '2026-01-01',
      notes: 'KPROOF CR-WEB', email: LO_EMAIL,
    });
    id = sql1(`select "Id" from hr."AspNetUsers" where lower("Email") = '${LO_EMAIL}'`);
    const userName = sql1(`select "UserName" from hr."AspNetUsers" where "Id" = '${id}'`);
    await client.ensureUserLogin(admin, id, userName, { grant: true });
    const role = (await must('Admin', 'GET', '/api/roles')).find((r) => r.name === 'LoansOfficer');
    await must('Admin', 'POST', `/api/employees/${id}/roles/${role.id}`);
    log(`created ${userName}`);
  }
  const access = sql1(`select count(*) from fin."FundAccess" where "EmployeeId" = '${id}'`);
  if (access !== '0') throw new Error(`${LO_EMAIL} has fund access (${access}) — this proof needs a LoansOfficer without it`);
}

/** Polls the page for `ms` and records what it showed: the access message, the start panel, the dashboard KPIs. */
async function watchLoanTab(page, ms) {
  return page.evaluate(async (ms) => {
    const seen = { access: false, panel: false, dashboard: false, firstSettled: null };
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const access = !!document.querySelector('[data-testid="no-loan-access"]');
      const panel = !!document.querySelector('app-loan-start-panel li');
      const dashboard = !!document.querySelector('[data-testid="dash-overall"]');
      seen.access ||= access;
      seen.panel ||= panel;
      seen.dashboard ||= dashboard;
      if (!seen.firstSettled && (access || panel || dashboard)) seen.firstSettled = access ? 'access' : panel ? 'panel' : 'dashboard';
      await new Promise((r) => setTimeout(r, 25));
    }
    return seen;
  }, ms);
}

const mode = sql1(`select "Value" from inv."Settings" where "Key"='Inventory.KitchenStoreManagedFrom'`);
try {
  // ---- 1, 2: WEB-5 (one tab, three users in a row)
  await ensureNoFundOfficer();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const page = await context.newPage();
  const net = [];
  page.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) net.push(u.pathname); });
  await page.goto(`${WEB_URL}/login`);
  await signInOnPage(page, 'Admin');
  await page.goto(`${WEB_URL}/finance/loans?tab=dashboard`);
  await page.waitForLoadState('networkidle');
  const adminView = await watchLoanTab(page, 1500);
  proof.check('WEB-5 setup: Admin sees the loan workspace (panel or dashboard)', adminView.panel || adminView.dashboard, JSON.stringify(adminView));

  await signOutOnPage(page);
  await signInOnPage(page, 'FinanceManager');
  const from = net.length;
  await page.goto(`${WEB_URL}/finance/loans?tab=dashboard`);
  await page.waitForLoadState('networkidle');
  const refetched = net.slice(from).filter((p) => /\/api\/finance\/loans\/(centers|villages)/.test(p));
  proof.check('WEB-5a: the next user\'s loan setup lists are fetched again', refetched.length > 0, `after sign-out → FinanceManager: ${refetched.length} setup-list reads`);

  await signOutOnPage(page);
  await signInOnPage(page, 'Admin');
  await page.goto(`${WEB_URL}/finance/loans?tab=dashboard`);
  await page.waitForLoadState('networkidle');
  await signOutOnPage(page);
  await signInOnPage(page, 'LoansOfficerNoFund');
  await page.goto(`${WEB_URL}/finance/loans?tab=dashboard`, { waitUntil: 'commit' });
  const seen = await watchLoanTab(page, 6000);
  proof.check('WEB-5b: the first thing shown is the access message', seen.firstSettled === 'access', `first settled: ${seen.firstSettled}`);
  proof.check('WEB-5b: never Admin\'s panel or dashboard', !seen.panel && !seen.dashboard, JSON.stringify(seen));
  await context.close();

  // ---- 2b: WEB-5 across tabs — tab 1 shows Admin's loan dashboard; tab 2 (same browser) signs out and the officer
  // without fund access signs in. Tab 1 must not keep showing Admin's dashboard.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
    const t1 = await ctx.newPage();
    await t1.goto(`${WEB_URL}/login`);
    await signInOnPage(t1, 'Admin');
    await t1.goto(`${WEB_URL}/finance/loans?tab=dashboard`);
    await t1.waitForLoadState('networkidle');
    const t2 = await ctx.newPage();
    await t2.goto(`${WEB_URL}/home`);
    await t2.waitForLoadState('networkidle');
    await signOutOnPage(t2);
    await signInOnPage(t2, 'LoansOfficerNoFund');
    await sleep(6000);
    // CR-WEB-FU (CW-4 / C-2): tab 1 is frozen behind the opaque session-changed notice; «حسنًا» reloads it.
    const covered = await t1.evaluate(() => {
      const scrim = document.querySelector('[data-testid="session-changed-notice"]')?.parentElement;
      const bg = scrim ? getComputedStyle(scrim).backgroundColor : null;
      return { notice: !!scrim, opaque: !!bg && !/^rgba\(.*,\s*0?\.\d+\)$/.test(bg), bg };
    });
    proof.check('WEB-5c: the previous user\'s workspace is covered by the opaque session notice', covered.notice && covered.opaque, JSON.stringify(covered));
    await Promise.all([t1.waitForEvent('load'), t1.getByRole('alertdialog').getByRole('button', { name: 'حسنًا' }).click()]);
    await sleep(4000);
    const snap = await t1.evaluate(() => ({ access: !!document.querySelector('[data-testid="no-loan-access"]'), dashboard: !!document.querySelector('[data-testid="dash-overall"]'), panel: !!document.querySelector('app-loan-start-panel li'), path: location.pathname }));
    proof.check('WEB-5c: a tab whose user changed elsewhere no longer shows the previous user\'s loan workspace', !snap.dashboard && !snap.panel, JSON.stringify(snap));
    await ctx.close();
  }

  // ---- 2c: WEBF-7 — Home's approvals total and «newest five» over a 450-row queue (stubbed: the dev data has no
  // queue that long; the stub is read-only, nothing reaches the API).
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
    const hp = await ctx.newPage();
    await hp.goto(`${WEB_URL}/login`);
    await signInOnPage(hp, 'FinanceManager');
    const asked = [];
    await hp.route('**/api/finance/approvals?*', (route) => {
      const url = new URL(route.request().url());
      const page = Number(url.searchParams.get('page'));
      const size = Number(url.searchParams.get('size'));
      if (size === 200) asked.push(page); // the nav badge reads its own page of 1
      const items = [];
      for (let i = (page - 1) * size; i < Math.min(page * size, 450); i++) {
        items.push({
          id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, number: `CRQ-${String(i).padStart(4, '0')}`, type: 'Expense', status: 'PendingApproval',
          date: '2026-10-01', amount: 1, fundId: 'f', fundNameAr: 'العام', toFundId: null, isInterFund: false, accountId: null, accountNameAr: 'خزينة',
          fromAccountId: null, fromAccountNameAr: null, toAccountId: null, toAccountNameAr: null, categoryId: null, categoryNameAr: null, kitchenId: null,
          seasonId: null, sponsorshipId: null, isSystemGenerated: false, needsReview: false, reversesTransactionId: null, reversedByTransactionId: null,
          createdBy: null, createdAtUtc: new Date(Date.UTC(2026, 8, 1) + i * 60000).toISOString(), approvedBy: null, approvedAtUtc: null,
        });
      }
      return route.fulfill({ json: { items, totalCount: 450, page, pageSize: size } });
    });
    await hp.goto(`${WEB_URL}/home`);
    await hp.waitForLoadState('networkidle');
    await sleep(1000);
    const text = await hp.evaluate(() => document.body.innerText);
    const totalLine = text.split('\n').map((l, i, all) => (l.includes('بانتظار الاعتماد المالي') ? `${l} ${all[i + 1] ?? ''}` : null)).find(Boolean) ?? '';
    proof.check('WEBF-7: every page of the queue is read', asked.join(',') === '1,2,3', `pages ${asked.join(',')}`);
    proof.check('WEBF-7: the total covers all 450 rows', /450/.test(totalLine), `«${totalLine.trim()}»`);
    const newest = ['CRQ-0449', 'CRQ-0448', 'CRQ-0447', 'CRQ-0446', 'CRQ-0445'].every((n) => text.includes(n)) && !text.includes('CRQ-0199');
    proof.check('WEBF-7: the five shown are the newest', newest, ['CRQ-0449', 'CRQ-0445', 'CRQ-0199'].map((n) => `${n}:${text.includes(n)}`).join(' '));
    await ctx.close();
  }

  // ---- 3, 4: WEBF-2/3 — a kitchen store holding 210 stock rows.
  const lib = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'lib.mjs')).href);
  // A store an earlier cr2 run filled is reused (210 products named «KPROOF-مكوّن CR2-…»); otherwise one is built.
  let f = { ids: {}, tag: null };
  const reuse = sql1(`select w."Id" || '|' || k."NameAr" from inv."Stock" s join inv."Warehouses" w on w."Id" = s."WarehouseId" join kit."Kitchens" k on k."Id" = w."KitchenId" join inv."Products" p on p."Id" = s."ProductId" where p."NameAr" like 'KPROOF-مكوّن CR2-%' and s."Quantity" > 0 and w."IsActive" group by w."Id", k."NameAr" having count(*) >= 210 limit 1`);
  if (reuse) {
    const [store, kitchenName] = reuse.split('|');
    f = { ids: { store }, tag: kitchenName.replace('KPROOF-مطبخ ', '') };
    log(`reusing store ${store}`);
  } else {
    f = await lib.fixture();
    const products = [];
    for (let i = 0; i < 210; i++) products.push(await f.product(`CR2-${i}`));
    await f.receipt(f.ids.store, products.map((p) => [p, 1, 2]), { token: f.tokens.admin });
  }
  const rows = sql1(`select count(*) from inv."Stock" where "WarehouseId" = '${f.ids.store}' and "Quantity" > 0`);
  log(`store ${f.ids.store}: ${rows} stock rows`);

  const s = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const p = await s.newPage();
  await p.goto(`${WEB_URL}/login`);
  await signInOnPage(p, 'Admin');
  if (mode !== 'Both') await must('Admin', 'PUT', '/api/inventory/settings/Inventory.KitchenStoreManagedFrom', { value: 'Both' });
  // INV2-S8: «المستندات» is gone; the kitchen-stores tab lives on the purchase-orders page (legacy-map).
  await p.goto(`${WEB_URL}/inventory/purchase-orders?tab=kitchen-stores`);
  await p.waitForLoadState('networkidle');
  await p.getByLabel('المطبخ').selectOption({ label: `KPROOF-مطبخ ${f.tag}` });
  await p.waitForLoadState('networkidle');
  await sleep(1500);
  const heading = await p.locator('ams-card').filter({ hasText: 'الأرصدة ·' }).first().locator('h2, h3, .heading').first().textContent().catch(() => null)
    ?? await p.getByText(/الأرصدة · \d+ سطر/).first().textContent();
  const shown = Number((heading ?? '').match(/(\d+)\s*سطر/)?.[1] ?? NaN);
  proof.check('WEBF-3: the store section counts every stock row', shown === Number(rows), `UI «${heading?.trim()}» vs psql ${rows}`);

  // INV2-S8: the store count drawer («تسوية جرد») is a stock count now — «جرد» opens /inventory/stock-counts/new for the
  // store, «تحميل الأرصدة» creates the count (a Draft on this run's own KPROOF store) with the snapshot loaded server side.
  await p.locator('[data-testid="store-count"]').first().click();
  await p.locator('[data-testid="stock-count-new-form"] [data-testid="dialog-save"] button').click();
  await p.waitForURL(/\/inventory\/stock-counts\/[0-9a-f-]{36}$/, { timeout: 20000 });
  await p.locator('[data-testid="stock-count-grid"]').waitFor({ timeout: 20000 });
  const countId = new URL(p.url()).pathname.split('/').at(-1);
  const count = await must('Admin', 'GET', `/api/inventory/stock-counts/${countId}`);
  const lines = count.items.length;
  proof.check('WEBF-2: the store count has a line per stock row', lines === Number(rows), `count ${count.number} lines ${lines} vs psql ${rows}`);
  await s.close();
} catch (e) {
  proof.fail(`aborted: ${e.stack ?? e}`);
} finally {
  const now = sql1(`select "Value" from inv."Settings" where "Key"='Inventory.KitchenStoreManagedFrom'`);
  if (mode && now !== mode) {
    await must('Admin', 'PUT', '/api/inventory/settings/Inventory.KitchenStoreManagedFrom', { value: mode }).catch((e) => log(`restore failed: ${e.message}`));
    log(`Inventory.KitchenStoreManagedFrom restored ${now} → ${mode}`);
  }
  await browser.close();
  proof.finish();
}
