// R2W5 live proof (Finance rev. 2: «المطلوب الآن», «ملخص القروض», the review of a collection, the concurrent loan, Home, the
// write-off), through the real /login. Data: KPROOF-R2W5 rows created through the API in node (UTF-8), none of another proof's: one
// centre with two villages and four paid-out loans of 12,000 / 10 % / 12 (10,800 to pay, 900 a month). Nothing is deleted.
//        began       collected    first unpaid   village
//   1    118 days    0            1st (late 3)   first     the LoansOfficer's own
//   2    118 days    900          2nd (late 2)   first
//   3    118 days    1,800        3rd (late 1)   second
//   4    10 days     900          not due        second
// The LoansOfficer is put on the loan fund's access list (the seed does not) and stays on it.
//   1. FinanceManager: «ملخص القروض» = the API; «المطلوب الآن» on the centre has its three late loans, the most late first; the centre
//      stays in the URL and the village list follows it; `tel:` / `wa.me` (C8); the summary of the centre = what was made here (4
//      borrowers, 48,000 lent, 3,600 collected, 39,600 left, 3 late), by village and by project. Its tab «صندوق القرض» is for who has the
//      loan fund: the FinanceManager (every fund) and the LoansOfficer read there what the API sends; LoansNoFund, who may read the funds
//      and has none, gets no such tab and no call for it, not even from a link to it.
//   2. LoansOfficer: on its own late loan, «نتيجة التواصل» → «آخر تواصل» on the row and in the loan's «التواصل»; the row's «تحصيل
//      قسط» opens the collection window (1,200 → posted at once, needs review).
//   3. FinanceManager: «تمت المراجعة» in «التحصيلات» clears it and the count of «تحتاج مراجعة» goes down. NOAPP: an old link to
//      «تنتظر اعتمادك» opens «القروض»; its own concurrent loan waits for no approval - it pays it out itself, and the count of the waiting
//      goes down; no approve, reject or pending route is called.
//   4. N4: the write-off, on loan 2 - LoansOfficer has no «إعفاء من الباقي»; FinanceManager writes 9,900 off in one step from
//      the loan's page → «معفى», then reverses it there → Active, 9,900 left.
//   5. Home: FinanceManager's late-borrowers row = the API's count; N7: a role without Loans.View makes no `/loans/dashboard` call.
import { must } from './api.mjs';
import { launch, log, login, plainText, Proof, readUntil, ROLES, settled, visit } from './login.mjs';
import { approvalWords, backdatedLoan, COLLECT_SAVE, ensureLoanAccess, ensureLoansNoFund, field, fundedAccount, loanMenu, loanMenuIds, loansListMenu, loanWorld, money, newTag, today } from './r2lib.mjs';

const proof = new Proof('r2w5');
const browser = await launch();
const TAG = newTag('R2W5');
const FM = 'FinanceManager';
const LO = 'LoansOfficer';
// No role, two grants (Finance.Loans.View, Finance.Funds.View) and no fund: made here (`ensureLoansNoFund`).
ROLES.LoansNoFund = 'kproof.loansnofund@local';
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const press = (scope, id) => tid(scope, id).locator('button').first().click();
/** A text on one line, without the mark the app puts before a negative amount. */
const text = async (locator) => plainText(await locator.innerText()).replace(/\u200E/g, '').replace(/\s+/g, ' ').trim();
const loanOf = (id) => must(FM, 'GET', `/api/finance/loans/${id}`);
const viewCount = async (page, view) => Number((await text(tid(page.locator(`[data-view="${view}"]`), 'view-count'))).replace(/\D/g, ''));
const row = (page, id) => page.locator(`[data-testid="worklist"] [data-row-id="${id}"]`);
const rowIds = (page) => page.locator('[data-testid="worklist"] [data-row-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));
/** What the four tiles of «ملخص القروض» say. */
const tiles = async (page) => ({
  borrowers: await text(tid(page, 'k-funding').locator('.ams-stat__caption')),
  funding: await text(tid(page, 'k-funding').locator('.ams-stat__value')),
  collected: await text(tid(page, 'k-collected').locator('.ams-stat__value')),
  remaining: await text(tid(page, 'k-remaining').locator('.ams-stat__value')),
  late: await text(tid(page, 'k-late').locator('.ams-stat__value')),
});
const tilesOf = (o, late) => ({ borrowers: `${o.borrowers} مستفيدًا`, funding: money(o.funding), collected: money(o.collected), remaining: money(o.remaining), late: String(late) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const FUND_TAB = '[data-inner-tab-id="fund"]';
/** The tab «صندوق القرض» of the summary on screen: what it says is what the API sends this person. */
async function fundTab(s) {
  await s.page.locator(FUND_TAB).click();
  await tid(s.page, 'fund-summary').waitFor({ timeout: 10000 });
  await settled(s.page);
  const fund = await must(s.role, 'GET', '/api/finance/loans/fund-summary');
  const shown = [await text(tid(s.page, 'fs-closing')), await text(tid(s.page, 'fs-outstanding'))];
  proof.check(`${s.role}: «صندوق القرض» shows the fund summary, as the API sends it`, same(shown, [money(fund.closingCash), money(fund.outstandingWithBorrowers)]), shown.join(' / '));
  await proof.step(s, 'summary › صندوق القرض');
}

try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────
  await ensureLoanAccess(LO);
  const world = await loanWorld(TAG);
  const village2Name = `KPROOF-قرية ثانية ${TAG}`;
  const second = { ...world, village: (await must(FM, 'POST', '/api/finance/loans/villages', { centerId: world.center, nameAr: village2Name })).id };
  // Five payouts of 12,000 leave it: the four loans and the concurrent one.
  const account = await fundedAccount(TAG, { label: 'خزينة اللوحة', amount: 70000 });
  const loan1 = await backdatedLoan(LO, world, { name: `KPROOF-مستفيد أول ${TAG}`, days: 118, account, phone: '01112345671' });
  const loan2 = await backdatedLoan(FM, world, { name: `KPROOF-مستفيد ثان ${TAG}`, days: 118, account, phone: '01112345672', paid: [900] });
  const loan3 = await backdatedLoan(FM, second, { name: `KPROOF-مستفيد ثالث ${TAG}`, days: 118, account, phone: '01112345673', paid: [900, 900] });
  const loan4 = await backdatedLoan(FM, second, { name: `KPROOF-مستفيد رابع ${TAG}`, days: 10, account, phone: '01112345674', paid: [900] });
  log(`data ${TAG}: ${[loan1, loan2, loan3, loan4].map((l) => l.number).join(', ')} (center ${world.centerName})`);

  // ─── 1. the summary = the API; the centre's late loans; tel / wa hrefs; the summary of the centre ──────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, '/finance/loans?tab=loans&summary=center');
  await tid(fm.page, 'dash-overall').waitFor({ timeout: 15000 });
  await settled(fm.page);
  const all = await must(FM, 'GET', '/api/finance/loans/dashboard');
  const allShown = await tiles(fm.page);
  proof.check('«ملخص القروض»: borrowers, lent, collected, left and late = the API', same(allShown, tilesOf(all.overall, all.month.lateBorrowers)), JSON.stringify(allShown));
  await proof.step(fm, 'summary');

  await visit(fm.page, '/finance/loans');
  await tid(fm.page, 'filters-open').click();
  const filter = (label) => tid(fm.page, 'dash-filters').locator(`.ams-fgroup:has(label:text-is("${label}")) select`);
  await filter('المركز').selectOption(world.center);
  await settled(fm.page);
  const apiVillages = (await must(FM, 'GET', `/api/finance/loans/villages?centerId=${world.center}&includeInactive=true`)).map((v) => v.nameAr).sort().join('|');
  const villagesIn = (options) => options.map((o) => o.trim()).filter((o) => o !== 'الكل').sort().join('|');
  const villages = villagesIn(await readUntil(() => filter('القرية').locator('option').allInnerTexts(), (options) => villagesIn(options) === apiVillages));
  proof.check('the village list follows the center: the two made here', villages === apiVillages && villages === [world.villageName, village2Name].sort().join('|'), villages);
  await proof.step(fm, 'المطلوب الآن › center → village');
  await fm.page.keyboard.press('Escape');
  await tid(fm.page, 'dash-filters').waitFor({ state: 'detached', timeout: 10000 });
  proof.check('the center is kept in the URL', new URL(fm.page.url()).searchParams.get('center') === world.center, fm.page.url());
  const late = [loan1.id, loan2.id, loan3.id];
  const listed = await readUntil(() => rowIds(fm.page), (ids) => same(ids, late));
  proof.check('its rows are the three late loans, the most late first; the one not due is not there', same(listed, late), `${listed.length} rows`);
  const first = row(fm.page, loan1.id);
  const links = { tel: await tid(first, 'tel-link').getAttribute('href'), wa: await tid(first, 'wa-link').getAttribute('href') };
  proof.check('`tel:` = the stored number, WhatsApp = wa.me/20 + digits without the 0', links.tel === 'tel:01112345671' && links.wa === 'https://wa.me/201112345671', JSON.stringify(links));
  await proof.step(fm, 'المطلوب الآن › the center');
  await fm.page.screenshot({ path: new URL('./out/r2w-loan-dashboard-1440.png', import.meta.url).pathname, fullPage: true });
  await proof.axe(fm, 'المطلوب الآن');
  await proof.sweep(fm, 'r2w5-dashboard', { table: '[data-testid="worklist"]' });

  const opened = fm.net.length;
  await visit(fm.page, '/finance/loans?tab=loans');
  await tid(fm.page, 'filters-open').click();
  await tid(fm.page, 'loans-filters').locator('.ams-fgroup:has(label:text-is("المركز")) select').selectOption(world.center);
  await settled(fm.page);
  await fm.page.keyboard.press('Escape');
  await tid(fm.page, 'loans-filters').waitFor({ state: 'detached', timeout: 10000 });
  await loansListMenu(fm.page, 'summary');
  await tid(fm.page, 'summary-filtered').waitFor({ timeout: 15000 });
  await settled(fm.page);
  const byCenter = await must(FM, 'GET', `/api/finance/loans/dashboard?centerId=${world.center}`);
  // 4 × 12,000 lent and 4 × 10,800 = 43,200 to pay; 0 + 900 + 1,800 + 900 collected.
  const made = { borrowers: 4, funding: 48000, collected: 3600, remaining: 39600 };
  const centerShown = await tiles(fm.page);
  proof.check(`the summary of ${world.centerName} = the API`, same(centerShown, tilesOf(byCenter.overall, byCenter.month.lateBorrowers)), JSON.stringify(centerShown));
  proof.check('… and what was made here: 4 borrowers, 48,000 lent, 3,600 collected, 39,600 left, 3 late', same(centerShown, tilesOf(made, 3)), JSON.stringify(centerShown));
  const groups = [
    ['center', 'حسب المركز', [[world.centerName, 48000, 3600, 39600]]],
    // The first village: 0 + 900 of 21,600; the second: 1,800 + 900 of 21,600.
    ['village', 'حسب القرية', [[world.villageName, 24000, 900, 20700], [village2Name, 24000, 2700, 18900]]],
    ['project', 'حسب المشروع', [[world.projectName, 48000, 3600, 39600]]],
  ];
  for (const [id, name, wanted] of groups) {
    await fm.page.locator(`[data-inner-tab-id="${id}"]`).click();
    const holds = (rows) => rows.length === wanted.length && wanted.every(([group, ...sums]) => rows.some((r) => r.includes(group) && sums.every((n) => r.includes(money(n)))));
    const rows = await readUntil(async () => (await tid(fm.page, 'dash-groups').locator('[data-row-id]').allInnerTexts()).map(plainText), holds);
    proof.check(`summary › «${name}»: lent, collected and left of each`, holds(rows), rows.join(' / ').replace(/\s+/g, ' '));
    await proof.step(fm, `summary › ${name}`);
  }
  await proof.axe(fm, 'ملخص القروض');
  await proof.sweep(fm, 'r2w5-summary', { drawer: '[data-testid="loan-summary-window"]' });
  // The page is opened straight on the loans, as from a link: the tab must not wait for another page to have read the funds.
  const drawn = await fm.page.locator(FUND_TAB).waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('FinanceManager, who has every fund, has the tab «صندوق القرض»', drawn, `the page asked for the funds: ${fm.net.slice(opened).some((c) => c.path.split('?')[0] === '/api/finance/funds') ? 'yes' : 'no'}`);
  if (drawn) await fundTab(fm);

  const lo = await login(browser, LO);
  await visit(lo.page, '/finance/loans?tab=loans&summary=center');
  await fundTab(lo);

  await ensureLoansNoFund();
  const itsFunds = await must('LoansNoFund', 'GET', '/api/finance/funds');
  proof.check('LoansNoFund: the API gives it no loan fund', !itsFunds.some((f) => f.kind === 'Loan'), `${itsFunds.length} funds`);
  const none = await login(browser, 'LoansNoFund');
  await visit(none.page, '/finance/loans?tab=loans&summary=fund');
  await none.page.locator('[data-inner-tab-id="center"][aria-selected="true"]').waitFor({ timeout: 15000 });
  await settled(none.page);
  const asked = none.net.filter((c) => c.path.includes('/loans/fund-summary'));
  proof.check('LoansNoFund: no tab «صندوق القرض», and a link to it opens the first tab with no call for the fund', (await none.page.locator(FUND_TAB).count()) === 0 && (await tid(none.page, 'fund-summary').count()) === 0 && asked.length === 0, `${asked.length} calls`);
  await proof.step(none, 'summary › no loan fund');
  await none.context.close();

  // ─── 2. LoansOfficer: contact outcome; the row's «تحصيل قسط» ──────────────────────────────────────────────
  await visit(lo.page, `/finance/loans?center=${world.center}`);
  const own = row(lo.page, loan1.id);
  await own.waitFor({ timeout: 15000 });
  await press(own, 'contact-toggle');
  await own.locator('[data-outcome="Promised"]').click();
  await tid(own, 'last-contact').waitFor({ timeout: 10000 });
  const lastContact = await text(tid(own, 'last-contact'));
  proof.check('«نتيجة التواصل» → «آخر تواصل: وعد بالسداد» on the row', lastContact === 'آخر تواصل: وعد بالسداد', lastContact);
  const contacts = await must(LO, 'GET', `/api/finance/loans/${loan1.id}/contacts`);
  proof.check('… recorded on the loan, once (reason Overdue — the row is late)', contacts.length === 1 && contacts[0].outcome === 'Promised' && contacts[0].reason === 'Overdue', contacts.map((c) => `${c.reason}/${c.outcome}`).join(', '));
  await proof.step(lo, 'المطلوب الآن › contact outcome');
  await visit(lo.page, `/finance/loans/${loan1.id}`);
  await tid(lo.page, 'loan-contacts').waitFor({ timeout: 10000 });
  proof.check('… and in the loan\'s «التواصل» section', (await text(tid(lo.page, 'loan-contacts'))).includes('وعد بالسداد'), '');
  await proof.step(lo, 'loan page › التواصل');

  await visit(lo.page, `/finance/loans?center=${world.center}`);
  await press(own, 'worklist-collect');
  await lo.page.waitForSelector('[data-testid="collect-dialog"] [data-testid="collect-preview"]');
  await field(lo.page, '[data-testid="collect-dialog"]', 'أين وُضع المبلغ؟', account);
  await field(lo.page, '[data-testid="collect-dialog"]', 'قيمة القسط المدفوع', 1200);
  await settled(lo.page);
  await lo.page.click(COLLECT_SAVE);
  await lo.page.waitForSelector('[data-testid="collect-dialog"]', { state: 'detached' });
  await settled(lo.page);
  const { payments } = await loanOf(loan1.id);
  const warned = payments[0];
  proof.check('the row\'s «تحصيل قسط» saved one collection of 1,200, posted at once and needing review', payments.length === 1 && warned.amount === 1200 && warned.needsReview === true && warned.documentStatus === 'Approved', payments.map((p) => `${p.number} ${p.amount} ${p.documentStatus}`).join(', '));
  await proof.step(lo, 'المطلوب الآن › collect 1,200');

  // ─── 3. the review; the own concurrent loan; no approval step ─────────────────────────────────────────────
  await visit(fm.page, '/finance/loans?tab=collections');
  await fm.page.locator('[data-view="review"]').click();
  await tid(fm.page, 'collections-search').fill(warned.number);
  await settled(fm.page);
  const toReview = async () => (await must(FM, 'GET', '/api/finance/loans/collections?needsReview=true&page=1&pageSize=1')).totalCount;
  const flagged = await toReview();
  const flaggedShown = await readUntil(() => viewCount(fm.page, 'review'), (n) => n === flagged);
  proof.check('«تحتاج مراجعة» counts what the API counts', flaggedShown === flagged && flagged > 0, `${flaggedShown} / ${flagged}`);
  const reviewRow = fm.page.locator(`[data-testid="collections-table"] [data-row-id="${warned.transactionId}"]`);
  await tid(reviewRow, 'collection-needs-review').waitFor({ timeout: 10000 });
  await press(reviewRow, 'collection-review');
  await proof.until('«تمت المراجعة» takes the collection out of «تحتاج مراجعة»', async () => (await reviewRow.count()) === 0);
  proof.check('… and clears the flag of its document', (await must(FM, 'GET', `/api/finance/transactions/${warned.transactionId}`)).needsReview === false, warned.number);
  await proof.until('… and the count goes down by one', async () => (await viewCount(fm.page, 'review')) === flagged - 1, async () => `${flagged} → ${await viewCount(fm.page, 'review')}`);
  await proof.step(fm, 'التحصيلات › تمت المراجعة');

  await visit(fm.page, '/finance/loans?tab=pending');
  await tid(fm.page, 'loans-table').waitFor({ timeout: 15000 });
  proof.check('an old link to «تنتظر اعتمادك» opens «القروض»', (await fm.page.locator('.hub[data-tab-id="loans"]').count()) === 1, fm.page.url());
  await proof.step(fm, 'the old pending link');
  const conc = (await must(FM, 'POST', '/api/finance/loans', {
    borrowerId: loan1.borrower, newBorrower: null, productId: world.product, projectId: world.project, registrationDate: today(), executionDateOverride: null, guarantor: null, notes: 'KPROOF',
  })).id;
  const registered = (await loanOf(conc)).loan;
  proof.check('its own concurrent loan is marked «متزامن» and waits for its payout only', registered.isConcurrent === true && registered.status === 'Draft', `${registered.number} ${registered.status}`);
  await visit(fm.page, `/finance/loans?center=${world.center}&show=wait`);
  const concRow = row(fm.page, conc);
  await concRow.waitFor({ timeout: 15000 });
  const left = await approvalWords(fm.page, '[data-testid="worklist"]');
  const concText = await text(concRow);
  proof.check('the row asks for no approval: «لم يُصرف بعد», with «صرف القرض» for the person who registered it', left.length === 0 && concText.includes('لم يُصرف بعد') && !/أنشأتها أنت|موافقة المدير/.test(concText) && (await text(concRow.locator('[data-next="payout"]'))) === 'صرف القرض', concText);
  const waitingBefore = await viewCount(fm.page, 'wait');
  proof.check('one loan of the center waits', waitingBefore === 1, `${waitingBefore}`);
  await proof.step(fm, 'المطلوب الآن › own concurrent loan');
  await concRow.locator('[data-next="payout"] button').click();
  await fm.page.locator('[data-testid="loan-main"][data-main="payout"] button').click();
  await field(fm.page, '[data-testid="loan-payout-form"]', 'الحساب', account);
  await press(fm.page, 'loan-payout-save');
  await tid(fm.page, 'loan-payout-form').waitFor({ state: 'detached', timeout: 15000 });
  await settled(fm.page);
  const paidOut = (await loanOf(conc)).loan.status;
  proof.check('… who pays it out in one step → Active', paidOut === 'Active', paidOut);
  await fm.page.keyboard.press('Escape');
  await tid(fm.page, 'drawer-window').waitFor({ state: 'detached', timeout: 10000 });
  await proof.until('the loan left the waiting ones, and their count went down', async () => (await concRow.count()) === 0 && (await viewCount(fm.page, 'wait')) === 0, async () => `${waitingBefore} → ${await viewCount(fm.page, 'wait')}`);
  await proof.step(fm, 'المطلوب الآن › concurrent paid out');

  // ─── 4. N4: the write-off ────────────────────────────────────────────────────────────────────────────────
  await visit(lo.page, `/finance/loans/${loan2.id}`);
  await tid(lo.page, 'loan-more').waitFor({ timeout: 10000 });
  const officerMenu = await loanMenuIds(lo.page);
  proof.check('LoansOfficer: no «إعفاء من الباقي» (no Loans.WriteOff)', officerMenu.includes('contact') && !officerMenu.includes('writeoff'), `${loan2.number}: ${officerMenu.join(', ')}`);
  await proof.step(lo, 'loan page › no write-off');
  await visit(fm.page, `/finance/loans/${loan2.id}`);
  await loanMenu(fm.page, 'writeoff');
  await field(fm.page, '[data-testid="loan-writeoff-form"]', 'السبب', 'KPROOF-R2W5 إعفاء تجربة');
  await press(fm.page, 'loan-writeoff-save');
  await tid(fm.page, 'loan-writeoff-reverse').waitFor({ timeout: 10000 });
  const written = await loanOf(loan2.id);
  const lifecycle = await text(tid(fm.page, 'loan-lifecycle'));
  proof.check('FinanceManager writes the rest (10,800 − 900) off in one step → the loan reads «معفى»', written.loan.status === 'WrittenOff' && written.writeOffs.length === 1 && written.writeOffs[0].amount === 9900 && lifecycle === 'معفى', `${written.loan.status} ${written.writeOffs.map((w) => w.amount).join(', ')} ${lifecycle}`);
  await proof.step(fm, 'loan page › written off');
  await press(fm.page, 'loan-writeoff-reverse');
  await field(fm.page, '[data-testid="loan-reverse-form"]', 'سبب العكس', 'KPROOF-R2W5 إرجاع القرض لحالته (N4)');
  await press(fm.page, 'loan-reverse-save');
  await proof.until('N4: the write-off reversed from the loan → Active again, 9,900 left', async () => {
    const { loan } = await loanOf(loan2.id);
    return loan.status === 'Active' && loan.figures.remaining === 9900;
  });
  await settled(fm.page);
  await proof.step(fm, 'loan page › the write-off reversed');

  // ─── 5. Home ───────────────────────────────────────────────────────────────────────────────────────────
  await visit(fm.page, '/home');
  const lateRow = fm.page.locator('[data-home-card="fin"] [data-work="lnLate"]');
  await lateRow.waitFor({ timeout: 15000 });
  const lateNow = (await must(FM, 'GET', '/api/finance/loans/dashboard')).month.lateBorrowers;
  const lateSaid = Number((await text(lateRow.locator('.num'))).replace(/\D/g, ''));
  proof.check('Home: the late-borrowers row (N7), with the API\'s count, the three made here among them', (await text(lateRow)).includes('مستفيدون متأخرون في القرض الحسن') && lateSaid === lateNow && lateNow >= 3, `${lateSaid} / ${lateNow}`);
  await proof.step(fm, 'home');
  const gone = [...fm.net, ...lo.net].filter((c) => /\/(approve|reject|approvals)$|\/loans\/pending/.test(c.path.split('?')[0]));
  proof.check('NOAPP: no approve, reject or pending route was called', gone.length === 0, gone.map((c) => `${c.method} ${c.path}`).join(', '));
  const hr = await login(browser, 'HR');
  await visit(hr.page, '/home');
  await settled(hr.page);
  const calls = hr.net.filter((c) => c.path.includes('/api/finance/loans/dashboard'));
  proof.check('N7: HR (no Loans.View) makes no /loans/dashboard call', calls.length === 0, `${calls.length} calls`);
  await proof.step(hr, 'home (no Loans.View)');
  for (const s of [lo, fm, hr]) await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
