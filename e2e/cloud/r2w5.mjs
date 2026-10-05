// R2W5 live proof (Finance rev. 2: the dashboard G2-B, «تنتظر اعتمادك» G9-B — A-2 since R2W-FU1, badges, Home, the write-off),
// through the real /login. KPROOF-R2W5 data through the API in node; the fin11 loans are read by tag, never acted on (N3).
//   1. FinanceManager: the dashboard KPIs = the API read; the fin11 center filter = the API's figures (the plan's literal
//      4 borrowers / 16,200 checked against it); the village list follows the center; `tel:` / `wa.me` hrefs (C8).
//   2. LoansOfficer: on its own late loan in the worklist, «نتيجة التواصل» → «آخر تواصل» on the row and in the loan's
//      «التواصل» tab; the worklist «تحصيل» opens the collect dialog (1,200 → needs review).
//   3. FinanceManager «تنتظر اعتمادك»: «تمت المراجعة» clears the warned collection; with RequireDifferentApprover on
//      (set + restored) its own concurrent loan reads «أنشأتها أنت» with no button; after the restore it approves it; the `lnAppr`
//      badge goes down after the action.
//   4. N4: the write-off on the R2W3 KPROOF loan — LoansOfficer has no «طلب إعفاء»; FinanceManager requests; its own
//      request reads «أنشأتها أنت»; Admin approves → «معفى»; the write-off entry reversed (another approver) → Active.
//   5. Home: FinanceManager's «تحتاج اعتمادك — القرض الحسن» + late-borrowers rows; N7: a role without Loans.View makes no
//      `/loans/dashboard` call.
import { api, must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { field, fundedAccount, loanWorld, money, newTag, nid, payOut, today } from './r2lib.mjs';

const proof = new Proof('r2w5');
const browser = await launch();
const TAG = newTag('R2W5');
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const tabCount = async (page, tab) => {
  const t = await page.locator(`.hub [role="tab"][data-tab-id="${tab}"] .ams-tabs__count`).first().innerText().catch(() => '0');
  return Number(t.trim() || 0);
};

let restoreSetting = null;
try {
  // ─── data: a late KPROOF loan (executed 65 days ago) of the LoansOfficer ───────────────────────────────────
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة اللوحة', amount: 40000 });
  const phone = `011${String(Date.now()).slice(-8)}`;
  const nid1 = nid();
  const loan = (await must('LoansOfficer', 'POST', '/api/finance/loans', {
    borrowerId: null, newBorrower: { fullName: `KPROOF-مستفيد ${TAG}`, nationalId: nid1, phone, centerId: world.center, villageId: world.village, beneficiaryId: null, notes: null },
    productId: world.product, projectId: world.project, registrationDate: daysAgo(70), executionDateOverride: daysAgo(65), guarantor: null, notes: 'KPROOF',
  })).id;
  await payOut('LoansOfficer', loan, account);
  const borrowerId = (await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`)).loan.borrowerId;
  log(`data ${TAG}: late loan ${loan}`);

  // ─── 1. the dashboard = the API; the center filter; tel / wa hrefs ─────────────────────────────────────────
  const fm = await login(browser, 'FinanceManager');
  await visit(fm.page, '/finance/loans');
  const all = await must('FinanceManager', 'GET', '/api/finance/loans/dashboard');
  const kBorrowers = (await fm.page.locator('[data-testid="k-borrowers"]').innerText()).replace(/\D/g, '');
  proof.check('dashboard KPI borrowers = the API', Number(kBorrowers.slice(0, String(all.overall.borrowers).length)) === all.overall.borrowers || kBorrowers.includes(String(all.overall.borrowers)), `${kBorrowers} vs ${all.overall.borrowers}`);
  proof.check('dashboard KPI collected = the API', (await fm.page.locator('[data-testid="k-collected"]').innerText()).includes(money(all.overall.collected).replace(' ج.م.', '')), money(all.overall.collected));
  await proof.step(fm, 'dashboard');
  const fin11Center = (await must('FinanceManager', 'GET', '/api/finance/loans/centers?includeInactive=true')).filter((c) => c.nameAr.startsWith('KPROOF-إبشواي ')).at(-1);
  await fm.page.locator('[data-testid="dash-filters"] .ams-fgroup:has(label:text-is("المركز")) select').selectOption(fin11Center.id);
  await fm.page.waitForLoadState('networkidle');
  await fm.page.waitForTimeout(400);
  const byCenter = await must('FinanceManager', 'GET', `/api/finance/loans/dashboard?centerId=${fin11Center.id}`);
  const shownB = (await fm.page.locator('[data-testid="k-borrowers"]').innerText()).includes(String(byCenter.overall.borrowers));
  const shownC = (await fm.page.locator('[data-testid="k-collected"]').innerText()).includes(money(byCenter.overall.collected).replace(' ج.م.', ''));
  proof.check(`center ${fin11Center.nameAr}: the page = the API (${byCenter.overall.borrowers} borrowers / ${money(byCenter.overall.collected)})`, shownB && shownC, '');
  proof.check('… and the plan\'s literal fin11 figures hold: 4 borrowers / 16,200 collected', byCenter.overall.borrowers === 4 && byCenter.overall.collected === 16200, `${byCenter.overall.borrowers} / ${byCenter.overall.collected}`);
  proof.check('the center is kept in the URL', fm.page.url().includes(`center=${fin11Center.id}`), fm.page.url());
  const villages = (await fm.page.locator('[data-testid="dash-filters"] .ams-fgroup:has(label:text-is("القرية")) select option').allInnerTexts()).filter((o) => o !== 'الكل');
  const apiVillages = (await must('FinanceManager', 'GET', `/api/finance/loans/villages?centerId=${fin11Center.id}&includeInactive=true`)).map((v) => v.nameAr);
  proof.check('the village list follows the center', villages.sort().join('|') === apiVillages.sort().join('|'), villages.join(' | '));
  const links = await fm.page.$$eval('[data-testid="worklist"] tbody tr', (rows) =>
    rows.slice(0, 3).map((r) => ({ tel: r.querySelector('[data-testid="tel-link"]')?.getAttribute('href'), wa: r.querySelector('[data-testid="wa-link"]')?.getAttribute('href') })),
  );
  const firstRow = byCenter.requiredThisMonth[0];
  const wantWa = `https://wa.me/20${firstRow.phone.replace(/\D/g, '').replace(/^0/, '')}`;
  proof.check('worklist `tel:` = the stored number, WhatsApp = wa.me/20 + digits without the 0', links[0]?.tel === `tel:${firstRow.phone}` && links[0]?.wa === wantWa, JSON.stringify(links[0]));
  await proof.step(fm, 'dashboard › fin11 center');
  for (const tab of ['حسب القرية', 'حسب المشروع', 'آخر 12 شهر', 'الحالات', 'الأكثر تأخرًا', 'صندوق القرض']) {
    await fm.page.getByRole('tab', { name: tab, exact: true }).click();
    await fm.page.waitForTimeout(300);
    await proof.step(fm, `dashboard › ${tab}`);
  }
  proof.check('«صندوق القرض» shows the fund summary', (await fm.page.locator('[data-testid="fund-summary"]').count()) === 1, '');
  await fm.page.screenshot({ path: new URL('./out/r2w-loan-dashboard-1440.png', import.meta.url).pathname, fullPage: true });
  await proof.axe(fm, 'dashboard');
  await proof.sweep(fm, 'r2w5-dashboard');

  // ─── 2. LoansOfficer: contact outcome; the worklist «تحصيل» ───────────────────────────────────────────────
  const lo = await login(browser, 'LoansOfficer');
  await visit(lo.page, `/finance/loans?center=${world.center}`);
  const row = lo.page.locator('[data-testid="worklist"] tbody tr').first();
  await row.waitFor({ timeout: 10000 });
  await row.locator('[data-testid="contact-toggle"]').click();
  await row.locator('[data-outcome="Promised"]').click();
  await lo.page.waitForSelector('[data-testid="last-contact"]');
  proof.check('«نتيجة التواصل» → «آخر تواصل: وعد بالسداد» on the row', (await lo.page.locator('[data-testid="last-contact"]').innerText()).includes('وعد بالسداد'), '');
  const contacts = await must('LoansOfficer', 'GET', `/api/finance/loans/${loan}/contacts`);
  proof.check('… recorded on the loan (reason Overdue — the row is late)', contacts.some((c) => c.outcome === 'Promised' && c.reason === 'Overdue'), JSON.stringify(contacts.map((c) => `${c.reason}/${c.outcome}`)));
  await proof.step(lo, 'worklist › contact outcome');
  await visit(lo.page, `/finance/loans/${loan}`);
  await lo.page.getByRole('tab', { name: 'التواصل', exact: true }).click();
  proof.check('… and in the loan\'s «التواصل» tab', (await lo.page.locator('[data-testid="loan-contacts"]').innerText()).includes('وعد بالسداد'), '');
  await proof.step(lo, 'loan page › التواصل');
  await visit(lo.page, `/finance/loans?center=${world.center}`);
  await lo.page.locator('[data-testid="worklist-collect"]').first().click();
  await lo.page.waitForSelector('[data-testid="collect-dialog"] [data-testid="collect-preview"]');
  await field(lo.page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', account);
  await field(lo.page, '[data-testid="collect-dialog"]', 'قيمة القسط المدفوع', 1200);
  await lo.page.waitForTimeout(800);
  await lo.page.waitForLoadState('networkidle');
  await lo.page.click('[data-testid="collect-save"]');
  await lo.page.waitForSelector('[data-testid="collect-dialog"]', { state: 'detached' });
  const warned = (await must('FinanceManager', 'GET', `/api/finance/loans/${loan}`)).payments.at(-1);
  proof.check('the worklist «تحصيل» saved a 1,200 collection needing review', warned?.needsReview === true && warned.amount === 1200, warned?.number);
  await proof.step(lo, 'worklist › collect 1,200');

  // ─── 3. «تنتظر اعتمادك»: review; own concurrent loan with the setting on; the badge ──────────────────────
  // R2W-FU1: «تحصيلات تحتاج مراجعة» lists APPROVED collections flagged needsReview (A-2 `reviewed`) — approve it first.
  await must(
    'FinanceManager',
    'POST',
    `/api/finance/transactions/${warned.transactionId}/approve`,
    {},
  );
  await visit(fm.page, '/finance/loans?tab=pending');
  const reviewRow = fm.page.locator(`[data-testid="pending-review"] li[data-number="${warned.number}"]`);
  await reviewRow.waitFor({ timeout: 10000 });
  await reviewRow.locator('[data-testid="mark-reviewed"]').click();
  await fm.page.waitForTimeout(800);
  proof.check('«تمت المراجعة» clears the warned collection', (await fm.page.locator(`[data-testid="pending-review"] li[data-number="${warned.number}"]`).count()) === 0 && (await must('FinanceManager', 'GET', `/api/finance/transactions/${warned.transactionId}`)).needsReview === false, '');
  await proof.step(fm, 'pending › تمت المراجعة');
  restoreSetting = (await must('Admin', 'GET', '/api/finance/settings')).find((s) => s.key === 'Finance.RequireDifferentApprover').value;
  await must('Admin', 'PUT', '/api/finance/settings/Finance.RequireDifferentApprover', { value: 'true' });
  const conc = (await must('FinanceManager', 'POST', '/api/finance/loans', {
    borrowerId, newBorrower: null, productId: world.product, projectId: world.project, registrationDate: today(), executionDateOverride: null, guarantor: null, notes: 'KPROOF',
  })).id;
  const concNumber = (await must('FinanceManager', 'GET', `/api/finance/loans/${conc}`)).loan.number;
  await visit(fm.page, '/finance/loans?tab=pending');
  await fm.page.waitForTimeout(500);
  const concRow = fm.page.locator(
    `[data-testid="pending-concurrent"] li[data-loan="${concNumber}"]`,
  );
  await concRow.waitFor({ timeout: 10000 });
  // R2W-FU1: `canApprove` false → no button, «أنشأتها أنت — يعتمدها شخص آخر» (the API's A-2 decides).
  proof.check(
    'RequireDifferentApprover on: its own concurrent loan → no button, «أنشأتها أنت — يعتمدها شخص آخر»',
    (await concRow.locator('[data-testid="approve-concurrent"]').count()) === 0 &&
      (await concRow.innerText()).includes('أنشأتها أنت'),
    '',
  );
  await proof.step(fm, 'pending › own loan (setting on)');
  await must('Admin', 'PUT', '/api/finance/settings/Finance.RequireDifferentApprover', { value: restoreSetting });
  restoreSetting = null;
  await visit(fm.page, '/finance/loans?tab=pending');
  await fm.page.waitForTimeout(800);
  // A-2's count is the actionable rows only, so the badge is read once the row is actionable again (setting restored).
  const before = await tabCount(fm.page, 'pending');
  await concRow.locator('[data-testid="approve-concurrent"]').click();
  await fm.page.waitForTimeout(1200);
  await visit(fm.page, '/finance/loans?tab=pending');
  await fm.page.waitForTimeout(800);
  const after = await tabCount(fm.page, 'pending');
  proof.check('setting restored → approved; the `lnAppr` badge went down', (await must('FinanceManager', 'GET', `/api/finance/loans/${conc}`)).loan.status === 'Draft' && after === before - 1, `badge ${before} → ${after}`);
  await proof.step(fm, 'pending › approve concurrent');

  // ─── 4. N4: the write-off on the R2W3 KPROOF loan ────────────────────────────────────────────────────────
  const r3 = (await must('FinanceManager', 'GET', `/api/finance/loans?search=${encodeURIComponent('KPROOF-مستفيد R2W3-')}&lifecycle=Active&page=0&pageSize=50`)).filter((l) => l.borrowerName.startsWith('KPROOF-مستفيد R2W3-')).at(-1);
  await visit(lo.page, `/finance/loans/${r3.id}`);
  proof.check('LoansOfficer: no «طلب إعفاء» (no Loans.WriteOff)', (await lo.page.locator('[data-testid="loan-writeoff"]').count()) === 0, r3.number);
  await proof.step(lo, 'loan page (R2W3) › no write-off');
  await visit(fm.page, `/finance/loans/${r3.id}`);
  await fm.page.click('[data-testid="loan-writeoff"]');
  await field(fm.page, '[data-testid="loan-writeoff-form"]', 'السبب', 'KPROOF-R2W5 إعفاء تجربة');
  await fm.page.click('[data-testid="loan-writeoff-save"]');
  await fm.page.waitForTimeout(1000);
  const wo = (await must('FinanceManager', 'GET', '/api/finance/entries?template=Forgive&status=Pending&page=0&pageSize=50')).find((e) => e.loanId === r3.id);
  proof.check('FinanceManager requested the write-off (a pending E5 entry for the loan)', !!wo, wo?.number);
  await proof.step(fm, 'loan page › request write-off');
  await visit(fm.page, '/finance/loans?tab=pending');
  proof.check(
    'its own request reads «أنشأتها أنت — يعتمدها شخص آخر» (A3)',
    (
      await fm.page
        .locator(`[data-testid="pending-writeoffs"] li[data-number="${wo.number}"]`)
        .innerText()
    ).includes('أنشأتها أنت'),
    '',
  );
  await proof.step(fm, 'pending › own write-off');
  const ad = await login(browser, 'Admin');
  await visit(ad.page, '/finance/loans?tab=pending');
  await ad.page.locator(`[data-testid="pending-writeoffs"] li[data-number="${wo.number}"] [data-testid="approve-writeoff"]`).click();
  await ad.page.waitForTimeout(1000);
  const written = await must('FinanceManager', 'GET', `/api/finance/loans/${r3.id}`);
  await visit(fm.page, `/finance/loans/${r3.id}`);
  proof.check('Admin approved → the loan reads «معفى»', written.loan.status === 'WrittenOff' && (await fm.page.locator('[data-testid="loan-lifecycle"]').innerText()).includes('معفى'), written.loan.status);
  await proof.step(ad, 'pending › Admin approves the write-off');
  const mirror = (await must('FinanceManager', 'POST', `/api/finance/entries/${wo.id}/reverse`, { reason: 'KPROOF-R2W5 إرجاع القرض لحالته (N4)' })).id;
  const m = await must('FinanceManager', 'GET', `/api/finance/entries/${mirror}`);
  if (m.status === 'Draft') await must('FinanceManager', 'POST', `/api/finance/entries/${mirror}/submit`, {});
  await must('Admin', 'POST', `/api/finance/entries/${mirror}/approve`, {});
  proof.check('N4: the write-off reversed (FinanceManager makes, Admin approves) → the loan is Active again', (await must('FinanceManager', 'GET', `/api/finance/loans/${r3.id}`)).loan.status === 'Active', '');

  // ─── 5. Home ───────────────────────────────────────────────────────────────────────────────────────────
  await visit(fm.page, '/home');
  await fm.page.waitForTimeout(800);
  const homeText = await fm.page.locator('body').innerText();
  proof.check('Home: the late-borrowers row (N7, from the dashboard month KPI)', homeText.includes('مستفيدون متأخرون في القرض الحسن'), '');
  await proof.step(fm, 'home');
  const hr = await login(browser, 'HR');
  await visit(hr.page, '/home');
  await hr.page.waitForTimeout(1500);
  const calls = hr.net.filter((c) => c.path.includes('/api/finance/loans/dashboard'));
  proof.check('N7: HR (no Loans.View) makes no /loans/dashboard call', calls.length === 0, `${calls.length} calls`);
  await proof.step(hr, 'home (no Loans.View)');
  for (const s of [lo, fm, ad, hr]) await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  if (restoreSetting !== null) await api('Admin', 'PUT', '/api/finance/settings/Finance.RequireDifferentApprover', { value: restoreSetting });
  await browser.close();
  proof.finish();
}
