// CR-WEB-2 proof - what one person's sign-in leaves for the next on the same computer (WEB-5 / LW-3). Env as cr1, plus the admin
// login the API's kproof fixture reads (LOCAL: AMS_ADMIN_USER/PASSWORD). Writes one LoansOfficer login without fund access
// (kproof.cr.lo@local, reused across runs). Nothing is deleted.
//
// 1  WEB-5a: Admin opens «القرض الحسن» (loan setup lists load), signs out, FinanceManager signs in on the same tab →
//    the lists are fetched again for them.
// 2  WEB-5b: Admin (loan setup complete) then a LoansOfficer without fund access, same tab → from the first render the
//    loan dashboard shows the access message, never Admin's panel or dashboard. 2b: the same across two tabs.
// The approvals queue left with the approvals (NOAPP), and the kitchen-store section with KST. A count of a full warehouse is the
// API's proof 239.4 (association_docs#250).

import { ROLES, WEB_URL, Proof, launch, log, signInOnPage } from './login.mjs';
import { client, must, tokenFor } from './api.mjs';
import { sleep, sql1 } from './crlib.mjs';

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
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF', lastNameAr: 'مسؤول قروض بلا صندوق',
      nationalId: '29001010199901', departmentId: dep.id, hireDate: '2026-01-01',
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

/** Polls the page for `ms` and records what it showed: the access message, the start panel, the rows of «المطلوب الآن». */
async function watchLoanTab(page, ms) {
  return page.evaluate(async (ms) => {
    const seen = { access: false, panel: false, dashboard: false, firstSettled: null };
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const access = !!document.querySelector('[data-testid="no-loan-access"]');
      const panel = !!document.querySelector('app-loan-start-panel li');
      const dashboard = !!document.querySelector('[data-testid="worklist"], [data-testid="now-none"]');
      seen.access ||= access;
      seen.panel ||= panel;
      seen.dashboard ||= dashboard;
      if (!seen.firstSettled && (access || panel || dashboard)) seen.firstSettled = access ? 'access' : panel ? 'panel' : 'dashboard';
      await new Promise((r) => setTimeout(r, 25));
    }
    return seen;
  }, ms);
}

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
    const snap = await t1.evaluate(() => ({ access: !!document.querySelector('[data-testid="no-loan-access"]'), dashboard: !!document.querySelector('[data-testid="worklist"], [data-testid="now-none"]'), panel: !!document.querySelector('app-loan-start-panel li'), path: location.pathname }));
    proof.check('WEB-5c: a tab whose user changed elsewhere no longer shows the previous user\'s loan workspace', !snap.dashboard && !snap.panel, JSON.stringify(snap));
    await ctx.close();
  }
} catch (e) {
  proof.fail(`aborted: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
