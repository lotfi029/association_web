// R2W5 live proof (Finance rev. 2: «المطلوب الآن», «ملخص القروض», the review of a collection, the concurrent loan, Home, the
// write-off), through the real /login. Data: KPROOF-R2W5 rows created through the API in node (UTF-8), none of another proof's: one
// centre with two villages and four paid-out loans of 12,000 / 10 % / 12 (10,800 to pay, 900 a month), and a second centre with its own
// village, project and one late loan, which every filter must leave out. Nothing is deleted.
//        began       collected    first unpaid   village
//   1    118 days    0            1st (late 3)   first     the LoansOfficer's own
//   2    118 days    900          2nd (late 2)   first
//   3    118 days    1,800        3rd (late 1)   second
//   4    10 days     900          not due        second
//   far  118 days    0            1st (late 3)   the second centre's
// Every step: no failed call, no GUID, no Latin text.
// The LoansOfficer is put on the loan fund's access list (the seed does not) and stays on it.
//   1. FinanceManager: «ملخص القروض» = the API, both centres in it; «المطلوب الآن» has the late loans of both, and on the centre its own
//      three, the most late first; the centre stays in the URL and the village list follows it; `tel:` / `wa.me` (C8); the summary of
//      the centre = what was made here (4 borrowers, 48,000 lent, 3,600 collected, 39,600 left, 3 late), by village and by project,
//      without the second centre. Its tab «صندوق القرض» is for who is on the loan fund's list (`GET /loans/readiness`): the
//      FinanceManager (every fund) and the LoansOfficer read there what the API sends; LoansNoFund, who may read the funds and has none,
//      and LoansNoAccess, who may not read them, get no such tab and no call for it, not even from a link to it.
//   2. LoansOfficer: on its own late loan, «نتيجة التواصل» → «آخر تواصل» on the row and in the loan's «التواصل»; the row's «تحصيل
//      قسط» opens the collection window (1,200 → posted at once, needs review).
//   3. FinanceManager: «تمت المراجعة» in «التحصيلات» clears it and the count of «تحتاج مراجعة» goes down. NOAPP: an old link to
//      «تنتظر اعتمادك» opens «القروض»; its own concurrent loan waits for no approval - it pays it out itself, and the count of the waiting
//      goes down; no approve, reject or pending route is called.
//   4. N4: the write-off, on loan 2 - LoansOfficer has no «إعفاء من الباقي»; FinanceManager writes 9,900 off in one step from
//      the loan's page → «معفى», then reverses it there → Active, 9,900 left.
//   5. Home: FinanceManager's late-borrowers row = the API's count; N7: a role without Loans.View makes no `/loans/dashboard` call.
import { api, must } from './api.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, readUntil, ROLES, settled, visit } from './login.mjs';
import { approvalWords, backdatedLoan, COLLECT_SAVE, ensureLoanAccess, ensureLoansNoAccess, ensureLoansNoFund, field, fundedAccount, loanMenu, loanMenuIds, loansListMenu, loanWorld, money, newTag, today } from './r2lib.mjs';

const proof = new Proof('r2w5');
const browser = await launch();
const TAG = newTag('R2W5');
const FM = 'FinanceManager';
const LO = 'LoansOfficer';
// No role, two grants (Finance.Loans.View, Finance.Funds.View) and no fund: made here (`ensureLoansNoFund`).
ROLES.LoansNoFund = 'kproof.loansnofund@local';
// No role, one grant (Finance.Loans.View) and no fund: made here (`ensureLoansNoAccess`).
ROLES.LoansNoAccess = 'kproof.loansnoaccess@local';
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const press = (scope, id) => tid(scope, id).locator('button').first().click();
/** A text on one line, without the mark the app puts before a negative amount. */
const text = async (locator) => plainText(await locator.innerText()).replace(/\u200E/g, '').replace(/\s+/g, ' ').trim();
const loanOf = (id) => must(FM, 'GET', `/api/finance/loans/${id}`);
const viewCount = async (page, view) => Number((await text(tid(page.locator(`[data-view="${view}"]`), 'view-count'))).replace(/\D/g, ''));
const row = (page, id) => page.locator(`[data-testid="worklist"] [data-row-id="${id}"]`);
const rowIds = (page) => page.locator('[data-testid="worklist"] [data-row-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));
/** A step, once the page is still: nothing failed since the person signed in, Arabic only; GUIDs and dates are `step`'s. */
async function clean(s, label) {
  await settled(s.page);
  const failed = failedCalls(s.net);
  proof.check(`${s.role}: ${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${s.role}: ${label}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}
/** The rows of the summary's table, once `ok` holds for them (or as they are after 5 s). */
const groupRows = (page, ok) => readUntil(async () => (await tid(page, 'dash-groups').locator('[data-row-id]').allInnerTexts()).map(plainText), ok);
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
const READINESS = '/api/finance/loans/readiness';
const FUND_TAB = '[data-inner-tab-id="fund"]';
/** The tab «صندوق القرض» of the summary on screen: what it says is what the API sends this person. */
async function fundTab(s) {
  await s.page.locator(FUND_TAB).click();
  await tid(s.page, 'fund-summary').waitFor({ timeout: 10000 });
  await settled(s.page);
  const fund = await must(s.role, 'GET', '/api/finance/loans/fund-summary');
  const shown = [await text(tid(s.page, 'fs-closing')), await text(tid(s.page, 'fs-outstanding'))];
  proof.check(`${s.role}: «صندوق القرض» shows the fund summary, as the API sends it`, same(shown, [money(fund.closingCash), money(fund.outstandingWithBorrowers)]), shown.join(' / '));
  await clean(s, 'summary › صندوق القرض');
}

try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────
  await ensureLoanAccess(LO);
  const world = await loanWorld(TAG);
  const village2Name = `KPROOF-قرية ثانية ${TAG}`;
  const second = { ...world, village: (await must(FM, 'POST', '/api/finance/loans/villages', { centerId: world.center, nameAr: village2Name })).id };
  const farWorld = await loanWorld(`${TAG}-2`);
  // Six payouts of 12,000 leave it: the five loans and the concurrent one.
  const account = await fundedAccount(TAG, { label: 'خزينة اللوحة', amount: 82000 });
  const loan1 = await backdatedLoan(LO, world, { name: `KPROOF-مستفيد أول ${TAG}`, days: 118, account, phone: '01112345671' });
  const loan2 = await backdatedLoan(FM, world, { name: `KPROOF-مستفيد ثان ${TAG}`, days: 118, account, phone: '01112345672', paid: [900] });
  const loan3 = await backdatedLoan(FM, second, { name: `KPROOF-مستفيد ثالث ${TAG}`, days: 118, account, phone: '01112345673', paid: [900, 900] });
  const loan4 = await backdatedLoan(FM, second, { name: `KPROOF-مستفيد رابع ${TAG}`, days: 10, account, phone: '01112345674', paid: [900] });
  const far = await backdatedLoan(FM, farWorld, { name: `KPROOF-مستفيد مركز آخر ${TAG}`, days: 118, account, phone: '01112345675' });
  log(`data ${TAG}: ${[loan1, loan2, loan3, loan4].map((l) => l.number).join(', ')} (center ${world.centerName}), ${far.number} (center ${farWorld.centerName})`);

  // ─── 1. the summary = the API; the centre's late loans; tel / wa hrefs; the summary of the centre ──────────────────
  const fm = await login(browser, FM);
  await visit(fm.page, '/finance/loans?tab=loans&summary=center');
  await tid(fm.page, 'dash-overall').waitFor({ timeout: 15000 });
  await settled(fm.page);
  const all = await must(FM, 'GET', '/api/finance/loans/dashboard');
  const allShown = await tiles(fm.page);
  proof.check('«ملخص القروض»: borrowers, lent, collected, left and late = the API', same(allShown, tilesOf(all.overall, all.month.lateBorrowers)), JSON.stringify(allShown));
  for (const [id, name, own, other] of [
    ['center', 'حسب المركز', world.centerName, farWorld.centerName],
    ['village', 'حسب القرية', world.villageName, farWorld.villageName],
    ['project', 'حسب المشروع', world.projectName, farWorld.projectName],
  ]) {
    await fm.page.locator(`[data-inner-tab-id="${id}"]`).click();
    // The other's name is the first one's and «-2».
    const both = (rows) => rows.some((text) => text.includes(own) && !text.includes(other)) && rows.some((text) => text.includes(other));
    const rows = await groupRows(fm.page, both);
    proof.check(`summary of all › «${name}» has the loans of both centers`, both(rows), `${rows.length} rows`);
  }
  await clean(fm, 'summary');

  await visit(fm.page, '/finance/loans');
  const late = [loan1.id, loan2.id, loan3.id];
  const lateOfBoth = [...late, far.id].sort();
  // Searched by this run's tag: among many other loans these would be on a later page.
  await tid(fm.page, 'now-search').fill(TAG);
  const found = await readUntil(async () => (await rowIds(fm.page)).sort(), (ids) => same(ids, lateOfBoth));
  proof.check('with no center chosen, the late loans of both centers are there', same(found, lateOfBoth), `${found.length} rows`);
  await tid(fm.page, 'now-search').fill('');
  await tid(fm.page, 'filters-open').click();
  const filter = (label) => tid(fm.page, 'dash-filters').locator(`.ams-fgroup:has(label:text-is("${label}")) select`);
  const offers = (options) => options.some((o) => o.trim() === farWorld.villageName);
  const everyVillage = await readUntil(() => filter('القرية').locator('option').allInnerTexts(), offers);
  proof.check('… and the village of the other center is offered', offers(everyVillage), `${everyVillage.length} options`);
  await filter('المركز').selectOption(world.center);
  await settled(fm.page);
  const apiVillages = (await must(FM, 'GET', `/api/finance/loans/villages?centerId=${world.center}&includeInactive=true`)).map((v) => v.nameAr).sort().join('|');
  const villagesIn = (options) => options.map((o) => o.trim()).filter((o) => o !== 'الكل').sort().join('|');
  const villages = villagesIn(await readUntil(() => filter('القرية').locator('option').allInnerTexts(), (options) => villagesIn(options) === apiVillages));
  proof.check('the village list follows the center: the two made here', villages === apiVillages && villages === [world.villageName, village2Name].sort().join('|'), villages);
  await clean(fm, 'المطلوب الآن › center → village');
  await fm.page.keyboard.press('Escape');
  await tid(fm.page, 'dash-filters').waitFor({ state: 'detached', timeout: 10000 });
  proof.check('the center is kept in the URL', new URL(fm.page.url()).searchParams.get('center') === world.center, fm.page.url());
  const listed = await readUntil(() => rowIds(fm.page), (ids) => same(ids, late));
  proof.check('its rows are its three late loans, the most late first; not the one that is not due, nor the other center\'s', same(listed, late), `${listed.length} rows`);
  const first = row(fm.page, loan1.id);
  const links = { tel: await tid(first, 'tel-link').getAttribute('href'), wa: await tid(first, 'wa-link').getAttribute('href') };
  proof.check('`tel:` = the stored number, WhatsApp = wa.me/20 + digits without the 0', links.tel === 'tel:01112345671' && links.wa === 'https://wa.me/201112345671', JSON.stringify(links));
  await clean(fm, 'المطلوب الآن › the center');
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
  proof.check('… and it is not the summary of all: the other center is left out', !same(centerShown, allShown), `all: ${JSON.stringify(allShown)}`);
  const groups = [
    ['center', 'حسب المركز', [[world.centerName, 48000, 3600, 39600]]],
    // The first village: 0 + 900 of 21,600; the second: 1,800 + 900 of 21,600.
    ['village', 'حسب القرية', [[world.villageName, 24000, 900, 20700], [village2Name, 24000, 2700, 18900]]],
    ['project', 'حسب المشروع', [[world.projectName, 48000, 3600, 39600]]],
  ];
  for (const [id, name, wanted] of groups) {
    await fm.page.locator(`[data-inner-tab-id="${id}"]`).click();
    const holds = (rows) => rows.length === wanted.length && wanted.every(([group, ...sums]) => rows.some((r) => r.includes(group) && sums.every((n) => r.includes(money(n)))));
    const rows = await groupRows(fm.page, holds);
    proof.check(`summary › «${name}»: lent, collected and left of each`, holds(rows), rows.join(' / ').replace(/\s+/g, ' '));
    await clean(fm, `summary › ${name}`);
  }
  await proof.axe(fm, 'ملخص القروض');
  await proof.sweep(fm, 'r2w5-summary', { drawer: '[data-testid="loan-summary-window"]' });
  // The page is opened straight on the loans, as from a link: it asks by itself whether the person is on the loan fund's list.
  const drawn = await fm.page.locator(FUND_TAB).waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('FinanceManager, who has every fund, has the tab «صندوق القرض»', drawn, `the page asked for the readiness: ${fm.net.slice(opened).filter((c) => c.path === READINESS).map((c) => c.status).join(', ') || 'no'}`);
  if (drawn) await fundTab(fm);

  const lo = await login(browser, LO);
  await visit(lo.page, '/finance/loans?tab=loans&summary=center');
  await fundTab(lo);

  await ensureLoansNoFund();
  const itsFunds = await must('LoansNoFund', 'GET', '/api/finance/funds');
  proof.check('LoansNoFund: the API gives it no loan fund', !itsFunds.some((f) => f.kind === 'Loan'), `${itsFunds.length} funds`);
  await ensureLoansNoAccess();
  const unread = await api('LoansNoAccess', 'GET', '/api/finance/funds');
  proof.check('LoansNoAccess: the API does not let it read the funds', unread.status === 403, `${unread.status}`);
  for (const role of ['LoansNoFund', 'LoansNoAccess']) {
    const { loanFundId, inScope } = await must(role, 'GET', READINESS);
    proof.check(`${role}: there is a loan fund, and it is not on its list`, loanFundId !== null && inScope === false, `inScope ${inScope}`);
    const none = await login(browser, role);
    await visit(none.page, '/finance/loans?tab=loans&summary=fund');
    // The page's own message says that the readiness was answered: before that nobody has the tab.
    await tid(none.page, 'no-loan-access').waitFor({ timeout: 15000 });
    await none.page.locator('[data-inner-tab-id="center"][aria-selected="true"]').waitFor({ timeout: 15000 });
    await settled(none.page);
    const asked = none.net.filter((c) => c.path.includes('/loans/fund-summary'));
    proof.check(`${role}: no tab «صندوق القرض», and a link to it opens the first tab with no call for the fund`, (await none.page.locator(FUND_TAB).count()) === 0 && (await tid(none.page, 'fund-summary').count()) === 0 && asked.length === 0, `${asked.length} calls`);
    await clean(none, 'summary › no loan fund');
    await none.context.close();
  }

  // ─── 2. LoansOfficer: contact outcome; the row's «تحصيل قسط» ──────────────────────────────────────────────
  await visit(lo.page, `/finance/loans?center=${world.center}`);
  const own = row(lo.page, loan1.id);
  await own.waitFor({ timeout: 15000 });
  await tid(own, 'worklist-more').click();
  await own.locator('[data-action-id="Promised"]').click();
  await tid(own, 'last-contact').waitFor({ timeout: 10000 });
  const lastContact = await text(tid(own, 'last-contact'));
  proof.check('«نتيجة التواصل» → «آخر تواصل: وعد بالسداد» on the row', lastContact === 'آخر تواصل: وعد بالسداد', lastContact);
  const contacts = await must(LO, 'GET', `/api/finance/loans/${loan1.id}/contacts`);
  proof.check('… recorded on the loan, once (reason Overdue — the row is late)', contacts.length === 1 && contacts[0].outcome === 'Promised' && contacts[0].reason === 'Overdue', contacts.map((c) => `${c.reason}/${c.outcome}`).join(', '));
  await clean(lo, 'المطلوب الآن › contact outcome');
  await visit(lo.page, `/finance/loans/${loan1.id}`);
  await tid(lo.page, 'loan-contacts').waitFor({ timeout: 10000 });
  proof.check('… and in the loan\'s «التواصل» section', (await text(tid(lo.page, 'loan-contacts'))).includes('وعد بالسداد'), '');
  await clean(lo, 'loan page › التواصل');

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
  await clean(lo, 'المطلوب الآن › collect 1,200');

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
  await clean(fm, 'التحصيلات › تمت المراجعة');

  await visit(fm.page, '/finance/loans?tab=pending');
  await tid(fm.page, 'loans-table').waitFor({ timeout: 15000 });
  proof.check('an old link to «تنتظر اعتمادك» opens «القروض»', (await fm.page.locator('.hub[data-tab-id="loans"]').count()) === 1, fm.page.url());
  await clean(fm, 'the old pending link');
  const conc = (await must(FM, 'POST', '/api/finance/loans', {
    borrowerId: loan1.borrower, newBorrower: null, productId: world.product, projectId: world.project, registrationDate: today(), executionDateOverride: null, guarantor: null, notes: 'KPROOF',
  })).id;
  const registered = (await loanOf(conc)).loan;
  proof.check('its own concurrent loan is concurrent for the API and waits for its payout only', registered.isConcurrent === true && registered.status === 'Draft', `${registered.number} ${registered.status}`);
  await visit(fm.page, `/finance/loans?center=${world.center}&show=wait`);
  const concRow = row(fm.page, conc);
  await concRow.waitFor({ timeout: 15000 });
  const left = await approvalWords(fm.page, '[data-testid="worklist"]');
  const concText = await text(concRow);
  proof.check('the row asks for no approval: «لم يُصرف بعد», with «صرف القرض» for the person who registered it', left.length === 0 && concText.includes('لم يُصرف بعد') && !/أنشأتها أنت|موافقة المدير/.test(concText) && (await text(concRow.locator('[data-next="payout"]'))) === 'صرف القرض', concText);
  const waitingBefore = await viewCount(fm.page, 'wait');
  proof.check('one loan of the center waits', waitingBefore === 1, `${waitingBefore}`);
  await clean(fm, 'المطلوب الآن › own concurrent loan');
  await concRow.locator('[data-next="payout"] button').click();
  await fm.page.locator('[data-testid="loan-main"][data-main="payout"]').waitFor({ timeout: 15000 });
  const mark = (await tid(fm.page, 'loan-concurrent').allInnerTexts()).map((t) => plainText(t).trim()).join(' | ');
  proof.check('its window has the mark «قرض متزامن»', mark === 'قرض متزامن', mark || 'no mark');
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
  await clean(fm, 'المطلوب الآن › concurrent paid out');

  // ─── 4. N4: the write-off ────────────────────────────────────────────────────────────────────────────────
  await visit(lo.page, `/finance/loans/${loan2.id}`);
  await tid(lo.page, 'loan-more').waitFor({ timeout: 10000 });
  const officerMenu = await loanMenuIds(lo.page);
  proof.check('LoansOfficer: no «إعفاء من الباقي» (no Loans.WriteOff)', officerMenu.includes('contact') && !officerMenu.includes('writeoff'), `${loan2.number}: ${officerMenu.join(', ')}`);
  await clean(lo, 'loan page › no write-off');
  await visit(fm.page, `/finance/loans/${loan2.id}`);
  await loanMenu(fm.page, 'writeoff');
  await field(fm.page, '[data-testid="loan-writeoff-form"]', 'السبب', 'KPROOF-R2W5 إعفاء تجربة');
  await press(fm.page, 'loan-writeoff-save');
  await tid(fm.page, 'loan-writeoff-reverse').waitFor({ timeout: 10000 });
  const written = await loanOf(loan2.id);
  const lifecycle = await text(tid(fm.page, 'loan-lifecycle'));
  proof.check('FinanceManager writes the rest (10,800 − 900) off in one step → the loan reads «معفى»', written.loan.status === 'WrittenOff' && written.writeOffs.length === 1 && written.writeOffs[0].amount === 9900 && lifecycle === 'معفى', `${written.loan.status} ${written.writeOffs.map((w) => w.amount).join(', ')} ${lifecycle}`);
  await clean(fm, 'loan page › written off');
  await press(fm.page, 'loan-writeoff-reverse');
  await field(fm.page, '[data-testid="loan-reverse-form"]', 'سبب العكس', 'KPROOF-R2W5 إرجاع القرض لحالته (N4)');
  await press(fm.page, 'loan-reverse-save');
  await proof.until('N4: the write-off reversed from the loan → Active again, 9,900 left', async () => {
    const { loan } = await loanOf(loan2.id);
    return loan.status === 'Active' && loan.figures.remaining === 9900;
  });
  await settled(fm.page);
  await clean(fm, 'loan page › the write-off reversed');

  // ─── 5. Home ───────────────────────────────────────────────────────────────────────────────────────────
  await visit(fm.page, '/home');
  const lateRow = fm.page.locator('[data-home-card="fin"] [data-work="lnLate"]');
  await lateRow.waitFor({ timeout: 15000 });
  const lateNow = (await must(FM, 'GET', '/api/finance/loans/dashboard')).month.lateBorrowers;
  const lateSaid = Number((await text(lateRow.locator('.num'))).replace(/\D/g, ''));
  proof.check('Home: the late-borrowers row (N7), with the API\'s count, the four made here among them', (await text(lateRow)).includes('مستفيدون متأخرون في القرض الحسن') && lateSaid === lateNow && lateNow >= 4, `${lateSaid} / ${lateNow}`);
  await clean(fm, 'home');
  const gone = [...fm.net, ...lo.net].filter((c) => /\/(approve|reject|approvals)$|\/loans\/pending/.test(c.path.split('?')[0]));
  proof.check('NOAPP: no approve, reject or pending route was called', gone.length === 0, gone.map((c) => `${c.method} ${c.path}`).join(', '));
  const hr = await login(browser, 'HR');
  await visit(hr.page, '/home');
  await settled(hr.page);
  const calls = hr.net.filter((c) => c.path.includes('/api/finance/loans/dashboard'));
  proof.check('N7: HR (no Loans.View) makes no /loans/dashboard call', calls.length === 0, `${calls.length} calls`);
  await clean(hr, 'home (no Loans.View)');
  for (const s of [lo, fm, hr]) await s.context.close();
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
