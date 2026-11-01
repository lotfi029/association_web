// CR-WEB-3 proof — forms and screens (WEBF-1, WEBF-5, WEBF-6, WEBF-9, WEBF-10). Run before the fix (failures quoted in
// PROGRESS) and after it. WEBF-4 (`isMoney`) and WEBF-8 (a disabled button + a boolean) are covered by unit specs /
// the source. Writes only KPROOF-CR3 data: a loan world (center, village, project, funding type), a funded loan-fund
// account, two borrowers + loans through the wizard / the API; one employee login gets the kproof password. Nothing is
// deleted. Stubbed responses never reach the API.
//
// 1  WEBF-1: the wizard's POST works, the GET after it fails once → a second «حفظ» click registers nothing; psql: 1 loan.
// 2  WEBF-5: HR's leave list (73+ requests) has a pager; page 2 shows other rows; a filter change returns to page 1.
// 3  WEBF-6: an ordinary employee opens «طلب إجازة»: no 403; a stubbed 409 on submit shows its message.
// 4  WEBF-9: in the collect dialog, «حفظ» is disabled during the 300 ms after the amount changes.
// 5  WEBF-10: a borrower read that fails shows an Arabic message.

import { ROLES, WEB_URL, Proof, launch, log, login, signInOnPage } from './login.mjs';
import { API_DIR, must, tokenFor } from './api.mjs';
import { field, fundedAccount, loanWorld, newTag, nid, payOut, registerLoan } from './r2lib.mjs';
import { sleep, sql1 } from './crlib.mjs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const proof = new Proof('cr3');
const browser = await launch();
const TAG = newTag('CR3');

try {
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { amount: 50000 });
  log(`world ${TAG}`);

  // ---- 1: WEBF-1
  {
    // An existing borrower (their first loan registered through the API) — the path the server's NationalIdTaken check
    // does not cover: a second POST carries the borrowerId.
    const nationalId = nid();
    await registerLoan('LoansOfficer', world, { name: `KPROOF-مستفيد ${TAG}`, nationalId });
    const lo = await login(browser, 'LoansOfficer');
    await lo.page.goto(`${WEB_URL}/finance/loans?tab=loans&new=1`);
    await lo.page.waitForSelector('[data-testid="wizard-step-borrower"]');
    await field(lo.page, '[data-testid="wizard-step-borrower"]', 'الرقم القومي', nationalId);
    await lo.page.click('[data-testid="wizard-lookup"]');
    await sleep(1500); // an existing borrower: the lookup finds them (no new-borrower form)
    await lo.page.click('[data-testid="wizard-next"]');
    await field(lo.page, '[data-testid="wizard-step-funding"]', 'نوع التمويل', world.product);
    await field(lo.page, '[data-testid="wizard-step-funding"]', 'اسم المشروع', world.project);
    await lo.page.click('[data-testid="wizard-next"]');
    await lo.page.waitForSelector('[data-testid="wizard-sentence"]');
    const posts = [];
    lo.page.on('response', (r) => { if (r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/finance/loans') posts.push(r.status()); });
    let failed = 0;
    await lo.page.route(/\/api\/finance\/loans\/[0-9a-f-]{36}$/, (route) => {
      if (route.request().method() === 'GET' && failed === 0) {
        failed++;
        return route.fulfill({ status: 500, contentType: 'application/problem+json', body: JSON.stringify({ status: 500, title: 'Server error' }) });
      }
      return route.fallback();
    });
    await lo.page.click('[data-testid="wizard-save"]');
    await sleep(2500);
    // A second «حفظ», walking back to it if the wizard moved (a retried POST answers NationalIdTaken → step 1, borrower found).
    for (let i = 0; i < 4; i++) {
      const save = lo.page.locator('[data-testid="wizard-save"]');
      if ((await save.count()) && (await save.isVisible())) {
        if (await save.isEnabled()) await save.click();
        break;
      }
      const next = lo.page.locator('[data-testid="wizard-next"]');
      if (!(await next.count()) || !(await next.isEnabled())) break;
      await next.click();
      await sleep(800);
    }
    await sleep(2500);
    const loans = sql1(`select count(*) from fin."Loans" l join fin."Borrowers" b on b."Id" = l."BorrowerId" where b."NationalId" = '${nationalId}'`);
    proof.check('WEBF-1: a failed read after the POST, then «حفظ» again → one new loan', loans === '2', `psql: loans for the borrower = ${loans} (1 before the wizard) (stubbed GET failures ${failed}; POST /loans statuses ${JSON.stringify(posts)}; wizard error «${(await lo.page.locator('app-loan-wizard .inline-error, [data-testid="wizard-error"]').first().textContent().catch(() => ''))?.trim()}»)`);
    await lo.context.close();
  }

  // ---- 2: WEBF-5
  {
    const hr = await login(browser, 'HR');
    await hr.page.goto(`${WEB_URL}/leaves`);
    await hr.page.waitForLoadState('networkidle');
    const total = Number(sql1('select count(*) from hr.leave_requests'));
    // UIA-P: the leaves pager is ams-pager (its nav renders only when there is more than one page of 20).
    const pager = hr.page.locator('[data-testid="leaves-pager"] nav');
    const current = async () => ((await pager.count()) ? (await pager.locator('[aria-current="page"]').textContent()).trim() : '1');
    const hasPager = (await pager.count()) > 0;
    proof.check('WEBF-5: the leave list has a pager when there are more than 50', hasPager, `psql ${total} requests; pager ${hasPager}`);
    if (hasPager) {
      const firstPage = await hr.page.locator('.rows .row b').allTextContents();
      const [res] = await Promise.all([
        hr.page.waitForResponse((r) => r.url().includes('/api/leaves/requests?') && r.url().includes('page=1')),
        pager.getByRole('button', { name: 'الصفحة التالية' }).click(),
      ]);
      const body = await res.json();
      proof.check('WEBF-5: page 2 is read (page=1 on the wire) and shown', body.items.length > 0 && (await current()) === '2', `${body.items.length} rows on page 2 of ${body.totalCount}; page 1 shown first`);
      await hr.page.getByLabel('كل الحالات').selectOption({ index: 1 });
      await hr.page.waitForLoadState('networkidle');
      const info = await current();
      proof.check('WEBF-5: a filter change returns to page 1', info === '1', `current page ${info}`);
    }
    await hr.context.close();
  }

  // ---- 3: WEBF-6 — an ordinary employee (Employee role only).
  {
    const email = sql1(`select u."Email" from hr."AspNetUsers" u join hr."AspNetUserRoles" ur on ur."UserId" = u."Id" join hr."AspNetRoles" r on r."Id" = ur."RoleId"
      where u."Email" ilike 'kproof.rv.colleague.%' and u."HasSystemAccess" and u."EmploymentStatus" = 1 group by u."Email" having bool_and(r."Name" = 'Employee') order by 1 limit 1`);
    const id = sql1(`select "Id" from hr."AspNetUsers" where "Email" = '${email}'`);
    const lib = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'lib.mjs')).href);
    await lib.userToken(await lib.adminToken(), { id, userName: sql1(`select "UserName" from hr."AspNetUsers" where "Id" = '${id}'`) });
    ROLES.PlainEmployee = email;
    const emp = await login(browser, 'PlainEmployee');
    const from = emp.net.length;
    await emp.page.goto(`${WEB_URL}/leaves`);
    await emp.page.waitForLoadState('networkidle');
    await emp.page.getByRole('button', { name: 'طلب إجازة' }).first().click();
    await emp.page.waitForLoadState('networkidle');
    await sleep(2000); // the form's own reads start when the drawer opens
    const forbidden = emp.net.slice(from).filter((c) => c.status === 403);
    proof.check('WEBF-6: the request form makes no 403 read', forbidden.length === 0, `${forbidden.length} × 403; leave reads: ${emp.net.slice(from).filter((c) => c.path.startsWith('/api/leaves')).map((c) => `${c.status} ${c.path.split('?')[0].replace(/[0-9a-f-]{36}/, '{id}')}`).join(', ')} (${email})`);
    await emp.page.route('**/api/leaves/requests', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ status: 409, title: 'Leave.Overlap', detail: 'يتداخل مع طلب آخر.' }) })
        : route.fallback());
    await emp.page.getByRole('button', { name: 'إرسال الطلب' }).click();
    await sleep(1500);
    const msg = (await emp.page.locator('app-leave-request-form .leave-form__error').first().textContent().catch(() => null))?.trim() ?? null;
    proof.check('WEBF-6: a submit error shows its message', !!msg, `message: ${msg}`);
    await emp.context.close();
  }

  // ---- 4, 5: WEBF-9 / WEBF-10 — the collect dialog.
  {
    const { loan } = await registerLoan('LoansOfficer', world, { name: `KPROOF-مستفيد ب ${TAG}` });
    await payOut('LoansOfficer', loan, account);
    const lo = await login(browser, 'LoansOfficer');
    await lo.page.goto(`${WEB_URL}/finance/loans?tab=loans&new=1&kind=collect`);
    const dialog = lo.page.locator('[data-testid="collect-dialog"]');
    await dialog.waitFor();
    // WEBF-10 first: the borrower read fails once.
    let failed = 0;
    await lo.page.route(/\/api\/finance\/borrowers\/[0-9a-f-]{36}$/, (route) => {
      if (failed === 0) {
        failed++;
        return route.fulfill({ status: 500, contentType: 'application/problem+json', body: JSON.stringify({ status: 500, title: 'Server error' }) });
      }
      return route.fallback();
    });
    await dialog.getByLabel('الرقم القومي أو الاسم أو التليفون').fill(`مستفيد ب ${TAG}`);
    await dialog.locator('.picker__item').first().click({ timeout: 10000 });
    await sleep(1000);
    const err = (await dialog.locator('[data-testid="collect-error"]').textContent().catch(() => null))?.trim() ?? null;
    proof.check('WEBF-10: a failed borrower read shows a message', !!err && /[؀-ۿ]/.test(err), `message: ${err}`);
    // WEBF-9: pick again (the read works now), wait for the preview, then change the amount and look at once.
    await dialog.getByLabel('الرقم القومي أو الاسم أو التليفون').fill(`مستفيد ب ${TAG} `);
    await dialog.locator('.picker__item').first().click({ timeout: 10000 });
    await dialog.locator('[data-testid="collect-preview"]').waitFor({ timeout: 10000 });
    await lo.page.waitForLoadState('networkidle');
    await field(lo.page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', account);
    await sleep(1000);
    const saveBtn = dialog.locator('[data-testid="collect-save"] button, button[data-testid="collect-save"]').first();
    const enabledBefore = await saveBtn.isEnabled();
    const amount = dialog.locator('.ams-fgroup:has(label:text-is("قيمة القسط المدفوع")) input').first();
    await amount.fill('901');
    const enabledDuring = await saveBtn.isEnabled();
    await sleep(1500);
    const enabledAfter = await saveBtn.isEnabled();
    proof.check('WEBF-9: «حفظ» is disabled while the new amount waits for its preview', enabledBefore && !enabledDuring && enabledAfter, `before ${enabledBefore}, within 300 ms ${enabledDuring}, after ${enabledAfter}`);
    await lo.context.close();
  }
} catch (e) {
  proof.fail(`aborted: ${e.stack ?? e}`);
} finally {
  await browser.close();
  log(`tag ${TAG}`);
  proof.finish();
}
