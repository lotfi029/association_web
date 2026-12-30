// The loans page's three lists: live web proof, through the real /login. KPROOF- data through the API in node; nothing is deleted.
// Admin, on a desktop and on a phone, each with its own centre and loans:
//   1. «المطلوب الآن»  - the late and the due within 3 days, the most late first, then the waiting; a loan due later is not there;
//                       every row has its button; «نتيجة التواصل» is recorded with the row's reason; the ready lists and the
//                       centre and village filters, kept in the URL; «تعديل المستفيد» opens from the late row with no phone.
//   2. the waiting    - «صرف القرض» and «تفعيل القرض» open the loan's window on that button; once activated, the loan is late.
//   3. «القروض»       - the four ready lists count what the API counts; a row opens the window; «مفتوحة» leads to the waiting;
//                       «ملخص القروض»: by centre, village, project and the fund, as the API sends them.
//   4. «التحصيلات»    - a picked period = the API's total for it; «تمت المراجعة» clears a flagged collection.
//   5. on the phone   - every row is a card with a 44px button, and nothing is wider than the screen.
// Every step: no failed call, no GUID, no Latin text. The reader's side is in borrower-edit.mjs.
//
//   AMS_TEST_PASSWORD=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/loans-now.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { client, must, tokenFor } from './api.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, Proof, settled, visit } from './login.mjs';
import { fundedAccount, loanWorld, money, newTag, nid, registerLoan, today } from './r2lib.mjs';

const proof = new Proof('loans-now');
const TAG = newTag('LNOW');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const press = (scope, id) => tid(scope, id).locator('button').first().click();
const number = (text) => Number(text.replace(/[^\d.-]/g, ''));
const daysAgo = (n) => {
  const d = new Date(`${today()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};
/** `X-Total-Count` of a loans list, as Admin. */
async function total(query) {
  const res = await fetch(`${client.API_URL}/api/finance/loans?${query}&page=0&pageSize=1`, { headers: { Authorization: `Bearer ${await tokenFor('Admin')}` } });
  return Number(res.headers.get('x-total-count'));
}

async function clean(s, label) {
  const failed = failedCalls(s.net);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** An existing loan that began `days` ago (its first installment is due one month after that), activated or left waiting. */
async function existing(world, name, days, { phone = '01012345678', activate = true } = {}) {
  const began = daysAgo(days);
  const { id } = await must('Admin', 'POST', '/api/finance/loans/opening', {
    borrowerId: null,
    newBorrower: { fullName: `KPROOF-${name} ${world.tag}`, nationalId: nid(), phone, centerId: world.center, villageId: world.village, familyId: null, notes: 'KPROOF' },
    productId: world.product, projectId: world.project, registrationDate: began, executionDateOverride: began, guarantor: null, notes: 'KPROOF',
    collectedToDate: 0, asOfDate: today(),
  });
  if (activate) await must('Admin', 'POST', `/api/finance/loans/${id}/activate`, {});
  return { id, number: (await must('Admin', 'GET', `/api/finance/loans/${id}`)).loan.number };
}

async function data(size) {
  const tag = `${TAG}-${size === 'phone' ? '2' : '1'}`;
  const world = { ...(await loanWorld(tag)), tag };
  // One after the other: the borrowers' national IDs and the loans' numbers follow the order.
  const recent = await existing(world, 'متأخر قليلًا', 50);
  const late = await existing(world, 'متأخر كثيرًا', 100, { phone: null });
  const soon = await existing(world, 'قريب', 28); // due today to 3 days from now, by the length of the month
  const far = await existing(world, 'بعيد', 16);
  const waiting = await existing(world, 'قائم ينتظر', 75, { activate: false });
  const draft = await registerLoan('Admin', world, { name: `KPROOF-لم يُصرف ${tag}` });
  const account = await fundedAccount(tag, { label: 'خزينة التحصيل', amount: 100 });
  return { world, recent, late, soon, far, waiting, draft: { id: draft.loan, number: draft.number }, account };
}

// ─── the paths, on one screen size ─────────────────────────────────────────────────────────────────────────────────
async function paths(browser, size, options) {
  const phone = size === 'phone';
  const d = await data(size);
  const { world } = d;
  log(`${size}: data ${world.tag}`);
  const s = await login(browser, 'Admin', options);
  const { page } = s;
  const row = (loan) => page.locator(`[data-testid="worklist"] [data-row-id]:has([data-loan="${loan.number}"])`);
  const order = () => page.locator('[data-testid="worklist"] [data-loan]').evaluateAll((els) => els.map((e) => e.getAttribute('data-loan')));
  const is = (got, loans) => JSON.stringify(got) === JSON.stringify(loans.map((l) => l.number));

  // 1. «المطلوب الآن»
  await visit(page, `/finance/loans?center=${world.center}`);
  await row(d.late).waitFor({ timeout: 15000 });
  await settled(page);
  const waitingInOrder = [d.waiting, d.draft].sort((a, b) => a.number.localeCompare(b.number));
  const rows = await order();
  proof.check(`${size}: the most late first, then the due, then the waiting`, is(rows, [d.late, d.recent, d.soon, ...waitingInOrder]), rows.join(', '));
  proof.check(`${size}: a loan due two weeks from now is not asked for`, !rows.includes(d.far.number), d.far.number);
  const next = async (loan) => (await row(loan).locator('[data-next]').innerText()).trim();
  const buttons = [await next(d.late), await next(d.soon), await next(d.draft), await next(d.waiting)];
  proof.check(`${size}: every row has its button`, JSON.stringify(buttons) === JSON.stringify(['تحصيل قسط', 'تحصيل قسط', 'صرف القرض', 'تفعيل القرض']), buttons.join('، '));
  const api = await must('Admin', 'GET', `/api/finance/loans/${d.late.id}`);
  proof.check(`${size}: «المطلوب» is the API's`, (await tid(row(d.late), 'now-required').innerText()).trim() === money(api.loan.figures.amountThisMonth), money(api.loan.figures.amountThisMonth));
  proof.check(`${size}: the phone and WhatsApp links`, (await tid(row(d.soon), 'tel-link').getAttribute('href')) === 'tel:01012345678' && (await tid(row(d.soon), 'wa-link').getAttribute('href')) === 'https://wa.me/201012345678', '');
  await clean(s, `${size}: «المطلوب الآن»`);
  await page.screenshot({ path: join(OUT, `loans-now-${size}.png`), fullPage: true });

  if (phone) {
    const cards = await page.locator('[data-testid="worklist"]').evaluate((list) => ({
      table: list.querySelectorAll('table').length,
      low: [...list.querySelectorAll('[data-row-id]')].filter((r) => !((r.querySelector('[data-next] button')?.getBoundingClientRect().height ?? 0) >= 44)).map((r) => r.querySelector('[data-loan]')?.getAttribute('data-loan')),
      width: document.documentElement.scrollWidth,
      screen: window.innerWidth,
    }));
    proof.check('phone: every row is a card with its button, 44px tall', cards.table === 0 && cards.low.length === 0, JSON.stringify(cards));
    proof.check('phone: nothing is wider than the screen', cards.width <= cards.screen, `${cards.width}/${cards.screen}`);
  }

  await tid(row(d.late), 'worklist-more').click();
  // Every row's menu is in the page, hidden while it is closed.
  await row(d.late).locator('.ams-menu-button__pop').waitFor({ timeout: 5000 });
  const menu = await row(d.late).locator('.ams-menu-button__pop').boundingBox();
  const view = page.viewportSize();
  proof.check(`${size}: the outcomes are on the screen`, !!menu && menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= view.width && menu.y + menu.height <= view.height, JSON.stringify(menu));
  await page.keyboard.press('Escape');
  await proof.until(`${size}: Escape closes them`, async () => (await page.locator('[data-testid="worklist"] .ams-menu-button__pop').filter({ visible: true }).count()) === 0);
  await tid(row(d.late), 'worklist-more').click();
  await row(d.late).locator('[data-action-id="Promised"]').click();
  await proof.until(`${size}: «آخر تواصل» on the row`, async () => (await tid(row(d.late), 'last-contact').count()) === 1);
  const contacts = await must('Admin', 'GET', `/api/finance/loans/${d.late.id}/contacts`);
  proof.check(`${size}: recorded with the reason «متأخر»`, contacts.length === 1 && contacts[0].outcome === 'Promised' && contacts[0].reason === 'Overdue', JSON.stringify(contacts.map((c) => `${c.reason}/${c.outcome}`)));

  await tid(row(d.late), 'worklist-more').click();
  await row(d.late).locator('[data-action-id="edit"]').click();
  await tid(page, 'borrower-fields').waitFor({ timeout: 10000 });
  proof.check(`${size}: «تعديل المستفيد» opens from the late row with no phone`, (await tid(page, 'drawer-window').count()) === 1, '');
  await settled(page);
  await page.keyboard.press('Escape');
  await tid(page, 'drawer-window').waitFor({ state: 'detached', timeout: 10000 });

  for (const [id, wanted] of [['late', [d.late, d.recent]], ['soon', [d.soon]], ['wait', waitingInOrder]]) {
    await page.locator(`[data-view="${id}"]`).click();
    await proof.until(`${size}: the ready list «${id}»`, async () => is(await order(), wanted) && new URL(page.url()).searchParams.get('show') === id, async () => `${(await order()).join(', ')} ${page.url()}`);
    proof.check(`${size}: … counts its rows`, number(await tid(page.locator(`[data-view="${id}"]`), 'view-count').innerText()) === wanted.length, '');
  }
  if (!phone) {
    await tid(page, 'filters-open').click();
    await tid(page, 'dash-filters').locator('.ams-fgroup:has(label:text-is("القرية")) select').selectOption(world.village);
    await settled(page);
    await page.keyboard.press('Escape');
    await tid(page, 'dash-filters').waitFor({ state: 'detached', timeout: 10000 });
    const u = new URL(page.url()).searchParams;
    proof.check('desktop: the village joins the centre and the list in the URL', u.get('village') === world.village && u.get('center') === world.center && u.get('show') === 'wait', page.url());
    proof.check('desktop: … and the read is for that village', s.net.some((c) => c.path.startsWith('/api/finance/loans?') && c.path.includes(`villageId=${world.village}`)), '');
  }
  await clean(s, `${size}: the ready lists`);

  // 2. the waiting loans
  await row(d.draft).locator('[data-next="payout"] button').click();
  await page.locator('[data-testid="loan-main"][data-main="payout"]').waitFor({ timeout: 10000 });
  proof.check(`${size}: «صرف القرض» opens the loan's window`, new URL(page.url()).searchParams.get('open') === d.draft.id, '');
  await settled(page);
  await page.keyboard.press('Escape');
  await tid(page, 'drawer-window').waitFor({ state: 'detached', timeout: 10000 });
  await row(d.waiting).locator('[data-next="activate"] button').click();
  await page.locator('[data-testid="loan-main"][data-main="activate"]').waitFor({ timeout: 10000 });
  await settled(page);
  await press(page, 'loan-main');
  await settled(page);
  await page.keyboard.press('Escape');
  await tid(page, 'drawer-window').waitFor({ state: 'detached', timeout: 10000 });
  await page.locator('[data-view="late"]').click();
  await proof.until(`${size}: once activated, the existing loan is among the late`, async () => is(await order(), [d.late, d.waiting, d.recent]), async () => (await order()).join(', '));
  await clean(s, `${size}: the waiting loans`);

  // 3. «القروض»
  await visit(page, '/finance/loans?tab=loans');
  await tid(page, 'loans-table').waitFor({ timeout: 15000 });
  await settled(page);
  const views = await page.locator('[data-view]').evaluateAll((els) => els.slice(0, 4).map((e) => e.getAttribute('data-view')));
  proof.check(`${size}: the ready lists of «القروض»`, views.join() === 'open,late,paid,all', views.join());
  for (const [id, query] of [['open', 'lifecycle=Active'], ['late', 'status=Late'], ['paid', 'status=Paid'], ['all', '']]) {
    const count = number(await tid(page.locator(`[data-view="${id}"]`), 'view-count').innerText());
    const wanted = await total(query);
    // The other screen size makes its own loans meanwhile: its count may be one step ahead of the page's.
    proof.check(`${size}: «${id}» counts what the API counts`, count > 0 || wanted === 0 ? Math.abs(count - wanted) <= 6 : false, `chip ${count}, API ${wanted}`);
  }
  await page.locator('[data-view="open"]').click();
  await settled(page);
  proof.check(`${size}: «مفتوحة» leads to the loans that wait`, (await tid(page, 'loans-waiting-link').getAttribute('href'))?.includes('show=wait') === true, '');
  await tid(page, 'loans-search').fill(d.soon.number);
  await proof.until(`${size}: the search finds one loan`, async () => (await page.locator('[data-testid="loans-table"] [data-next]').count()) === 1);
  await settled(page);
  proof.check(`${size}: with «تحصيل قسط»`, (await page.locator('[data-testid="loans-table"] [data-next="collect"]').count()) === 1, '');
  await page.locator('[data-testid="loans-table"]').getByText(d.soon.number, { exact: true }).first().click();
  await tid(page, 'loan-head').waitFor({ timeout: 10000 });
  proof.check(`${size}: a row opens the loan's window here`, new URL(page.url()).searchParams.get('open') === d.soon.id && (await tid(page, 'drawer-window').count()) === 1, page.url());
  await settled(page);
  await clean(s, `${size}: «القروض»`);

  await visit(page, '/finance/loans?tab=loans&summary=village');
  await tid(page, 'dash-groups').waitFor({ timeout: 15000 });
  await settled(page);
  const sums = await must('Admin', 'GET', '/api/finance/loans/dashboard');
  for (const [tab, groups] of [['village', sums.byVillage], ['project', sums.byProject], ['center', sums.byCenter]]) {
    await page.locator(`[data-inner-tab-id="${tab}"]`).click();
    const shown = async () => (await tid(page, 'dash-groups').innerText()).includes(groups.find((g) => g.nameAr.includes(world.tag)).nameAr);
    await proof.until(`${size}: «ملخص القروض» by ${tab}`, shown);
  }
  await page.locator('[data-inner-tab-id="fund"]').click();
  await tid(page, 'fund-summary').waitFor({ timeout: 10000 });
  proof.check(`${size}: … and the loan fund`, new URL(page.url()).searchParams.get('summary') === 'fund', page.url());
  await settled(page);
  await clean(s, `${size}: «ملخص القروض»`);
  await page.screenshot({ path: join(OUT, `loans-summary-${size}.png`) });

  // 4. «التحصيلات»: one flagged collection of today
  const flagged = await must('Admin', 'POST', `/api/finance/loans/${d.soon.id}/collections`, { date: today(), amount: 137, accountId: d.account, method: null, notes: 'KPROOF' });
  proof.check(`${size}: the collection is flagged for review`, flagged.needsReview === true, flagged.number);
  await visit(page, '/finance/loans?tab=collections');
  await tid(page, 'filters-open').click();
  await tid(page, 'collections-filters').waitFor({ timeout: 15000 });
  const dates = page.locator('[data-testid="collections-filters"] .ams-range input');
  await fillDate(dates.nth(0), today());
  await fillDate(dates.nth(1), today());
  await page.keyboard.press('Escape');
  await tid(page, 'collections-filters').waitFor({ state: 'detached', timeout: 10000 });
  await tid(page, 'collections-search').fill(d.soon.number);
  await settled(page);
  const inPeriod = await must('Admin', 'GET', `/api/finance/loans/collections?from=${today()}&to=${today()}&search=${d.soon.number}&page=1&pageSize=20`);
  await proof.until(`${size}: the picked period lists the API's collections`, async () => number(await tid(page, 'collections-count').innerText()) === inPeriod.totalCount && inPeriod.totalCount === 1, () => `${inPeriod.totalCount}`);
  await press(page, 'collection-review');
  await settled(page);
  await proof.until(`${size}: «تمت المراجعة» clears the flag`, async () => (await tid(page, 'collection-needs-review').count()) === 0 && (await tid(page, 'collection-review').count()) === 0);
  proof.check(`${size}: … on the document too`, (await must('Admin', 'GET', `/api/finance/transactions/${flagged.transactionId}`)).needsReview === false, flagged.number);
  if (phone) {
    const width = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    proof.check('phone: «التحصيلات» is no wider than the screen', width[0] <= width[1], width.join('/'));
  }
  await clean(s, `${size}: «التحصيلات»`);
  await s.context.close();
}

const browser = await launch();
try {
  // Each size has its own centre, loans and session, so the two run side by side.
  const sizes = [['desktop', {}], ['phone', { viewport: { width: 390, height: 844 }, touch: true }]];
  // The two sizes run together: sign in first, or both write the same user at once and one login answers 409.
  for (const role of ['admin@local', 'Admin', 'FinanceManager']) await tokenFor(role);
  const done = await Promise.allSettled(sizes.map(([size, options]) => paths(browser, size, options)));
  for (const [i, r] of done.entries()) if (r.status === 'rejected') proof.fail(`${sizes[i][0]} threw: ${r.reason?.stack ?? r.reason}`);
  let n = 0;
  if (done.some((r) => r.status === 'rejected')) for (const context of browser.contexts()) for (const p of context.pages()) await p.screenshot({ path: join(OUT, `loans-now-crash-${n++}.png`) }).catch(() => null);
} finally {
  await browser.close();
  proof.finish();
}
