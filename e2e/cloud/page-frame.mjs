// Linux cloud container only. association_docs#252: the page frame (`ams-page-frame`), measured in a browser on the built app with
// made-up answers. It needs no server and no data. (`frame.mjs` is another proof: the menu and the top bar.)
//   npm run build && node e2e/cloud/page-frame.mjs [folder of the build]
//   SHOTS=<folder> keeps a picture of every page, size and set of data; ONLY=<words> runs the checks whose name has them;
//   FIT_CALLS=1 prints the reads nobody answered. The checks are independent and run side by side.
// That a page fills the window and never scrolls is measured on every page by `rules.mjs`. Here is only what that check does not
// do: how many rows a list and a home show, text at 200 %, a phone's keyboard, paper, and that a page that has not moved to the
// frame still scrolls as a whole.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD, id, measure, NARROW, openAt, reach, serve, settled, sideBySide } from './fitlib.mjs';
import { launch, log } from './login.mjs';
import { SIZES, sizeName } from './rules/run.mjs';

const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ─── the made-up answers ───────────────────────────────────────────────────────────────────────────────────────────────────

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const at = `${day(-1)}T09:00:00Z`;
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const LONG = 'محمود عبد الرحمن عبد العزيز إبراهيم الشربيني من قرية منشأة عبد الله الكبرى';

const family = (i) => ({
  id: id(1000 + i), familyNumber: `FAM_${String(i + 1).padStart(6, '0')}`, nameAr: i % 3 ? `أسرة سعاد محمد ${i + 1}` : `أسرة ${LONG}`, phone: null, declaredHouseholdSize: null, address: null, notes: null,
  isActive: true, status: i % 4 === 1 ? 'Waiting' : 'Active', statusAr: 'نشطة', statusSince: day(-20), statusReason: null, registeredOn: day(-90), waitingBeneficiariesCount: 0, incompleteIdentityCount: 0,
  caseTypes: [], priority: null, head: null, membersCount: 5 + (i % 7), incomeStatus: null, monthlyIncome: null, incomeSources: null, mergedInto: null, hasOrphans: false,
  standardAddress: { governorateId: id(2), governorateAr: 'الفيوم', centerId: id(3), centerAr: 'إبشواي', villageId: null, villageAr: 'منشأة عبد الله الكبرى', detail: null },
  benefitsFromFoodBank: null, hasRationCard: null, totals: { membersCount: 5, totalIncome: 0, totalExpenses: 0 }, researcherOpinion: null, researcherOpinionAr: null, overdueLendingUnits: i % 5 === 0 ? 1 : 0,
  nextNeed: i % 2 ? null : { id: id(5000 + i), number: 'NED_1', titleAr: 'ثلاجة وغسالة وبوتاجاز وأجهزة كهربائية أخرى', kind: 'Issue', turn: 'Now', waitsFor: null }, lastAidOn: i % 3 ? day(-9) : null,
});
const FAMILIES = times(340, family);
const page = (rows, q) => ({ rows: rows.slice(Number(q.get('page')) * Number(q.get('pageSize')), (Number(q.get('page')) + 1) * Number(q.get('pageSize'))), total: rows.length });

const fund = (i, cash, bank) => ({
  fundId: id(200 + i), fundNameAr: i ? `صندوق رقم ${i}` : 'صندوق رعاية الأسر والأيتام والمشروعات الموسمية', fundKind: 'Other', cash, bank, total: cash + bank,
  accounts: [{ accountId: id(300 + i), type: 'Cash', number: `C${i}`, nameAr: 'خزينة', isActive: true, balance: cash }, { accountId: id(400 + i), type: 'Bank', number: `B${i}`, nameAr: 'بنك', isActive: true, balance: bank }],
});
const dashboard = (funds, stale) => ({
  funds, cashTotal: funds.reduce((n, f) => n + f.cash, 0), bankTotal: funds.reduce((n, f) => n + f.bank, 0), pendingApprovals: 0, pendingApprovalsAmount: 0, draftsAwaitingAccount: 0, draftsAwaitingAccountAmount: 0,
  needsReview: 0, accountsNotReconciled: stale,
});
const draft = (i) => ({
  id: id(600 + i), number: `EXP_${i}`, type: i % 2 ? 'Income' : 'Expense', status: 'Draft', date: day(-i), amount: 1250000.5 + i, fundId: id(200), fundNameAr: 'العام', toFundId: null, isInterFund: false,
  accountId: i % 3 ? id(300) : null, accountNameAr: i % 3 ? 'خزينة المقر الرئيسي' : null, fromAccountId: null, toAccountId: null, categoryId: id(5), categoryNameAr: 'كهرباء ومياه وغاز', isSystemGenerated: false,
  needsReview: false, createdAtUtc: at, source: 'Manual', counterpartyNameAr: i ? `شركة التوريدات ${i}` : LONG,
});
const late = (i) => ({ loanId: id(700 + i), number: `LN_${i}`, borrowerName: i ? `مقترض رقم ${i}` : LONG, phone: null, late: 3 + i, remaining: 98000.75, firstUnpaid: day(-40 - i) });
const loans = (rows) => ({
  today: day(0), overall: {}, month: { borrowersRequired: rows.length, amountRequired: 0, collectedThisMonth: 0, achievement: 0, lateBorrowers: rows.length, needingReview: 0 }, requiredThisMonth: [], byVillage: [],
  byProject: [], byCenter: rows.length ? [{ id: id(3), late: rows.length + 4 }] : [], statusCounts: {}, last12Months: [], topLate: rows,
});
const READY = { loanFundId: id(200), inScope: true, activeAccounts: 1, availableBalance: 1, largestAccountAvailable: 1, activeProducts: 1, centersWithActiveVillage: 1, activeProjects: 1 };

const LINE = id(800);
const material = (i) => ({
  itemId: id(810 + i), itemNameAr: i % 4 ? `صنف رقم ${i}` : 'أرز مصري عريض الحبة درجة أولى', unitNameAr: 'كجم', status: ['Enough', 'Short', 'Consumed'][i % 3], plannedPerServing: 0.1, plannedTotal: 500.25, received: 480, fromShared: 0,
  returned: 0, netIssued: 480, consumed: 120, wasted: 1, released: 0, retained: 12, actualPerServing: 0.1, consumedValue: 125000.5, wastedValue: null, isExtra: false,
});
const line = (full, n = 0) => ({
  id: n ? id(900 + n) : LINE, number: `KPO_${String(n + 1).padStart(4, '0')}`, mealId: id(6), mealNameAr: 'أرز بالدجاج', recipeVersionId: id(7), recipeVersionCode: 'R1', sponsorSupplierId: null, plannedServings: 5000, producedServings: 0,
  openServings: 5000, plannedDate: day(1), status: full ? 'Ready' : 'Draft', storedStatus: null, closedReason: null, estCost: null, estPerServing: null, estReadyDate: null, approvedAtUtc: null, runCount: 0, nameAr: null,
  displayNameAr: full ? `غداء الجمعة لأسر ${LONG}` : 'غداء الجمعة', isShort: false, warehouseId: id(8), warehouseNameAr: 'مخزن المطبخ', createdByEmployeeId: null, notes: full ? 'بلا ملح. '.repeat(40) : null,
});
const moves = (n) => times(n, (i) => ({ fromStatus: 'Draft', toStatus: 'Ready', note: `ملاحظة ${i + 1}`, employeeId: null, atUtc: at }));
const card = (full) => ({
  line: line(full), plannedServings: 5000, producedServings: 0, openServings: 5000, overPlan: 0, runCount: 0, firstRunAtUtc: null, lastRunAtUtc: null, productionHours: 0, materials: full ? times(40, material) : [],
  oneServing: full ? times(40, material) : [], supply: [], runs: [], batches: [], timeline: moves(full ? 60 : 1), frozen: false, frozenAtUtc: null,
  cost: { totalPerServing: 18.5, perServingEstimated: true, totalCost: 925, estTotalPerServing: 18.5, estTotalCost: 925, parts: [] },
});
const loan = (i) => ({
  id: id(700 + i), number: `LND_${i + 1}`, familyId: id(1000 + i), beneficiaryId: null, warehouseId: id(9), purpose: 'كرسي متحرك لمريض', periodType: 'Fixed', periodTypeAr: 'محددة',
  lentOn: day(-20), expectedReturnDate: day(10), actualEndDate: null, status: 'Active', statusAr: 'سارية', unitCount: 1, openUnitCount: 1, isOverdue: false, isDueSoon: false, isOpenFollowUp: false,
  daysOut: 20, isHistorical: false, receiverName: LONG, receiverPhone: null, handedOverAtUtc: at,
});
const lookups = (n, name) => times(n, (i) => ({ id: id(9000 + i), nameAr: `${name} ${i + 1}`, isActive: true, rank: i }));

/** An ordinary day of «الحسابات»: no fund below zero, one box to count, more documents and late borrowers than a list shows. */
const ordinary = (path, q) => {
  if (path === '/api/finance/dashboard') return dashboard([fund(0, 48000, 312000), fund(1, 1200, 0)], []);
  if (path === '/api/finance/accounts') return [{ id: id(300), number: 'C0', nameAr: 'خزينة المقر', type: 'Cash', fundId: id(200), isActive: true, balance: 0, lastReconciledOn: day(-9) }];
  if (path === '/api/finance/transactions') return { items: times(Math.min(12, Number(q.get('size') ?? 20)), (i) => draft(i + 1)), totalCount: 12, page: 1, size: 5 };
  if (path === '/api/finance/loans/dashboard') return loans(times(7, (i) => late(i + 1)));
  return answersOf(false)(path, q);
};

/** What the API answers: `full` = too much of everything, else nothing. */
const answersOf = (full) => (path, q) => {
  switch (path) {
    case '/api/families':
      return page(full ? FAMILIES : [], q);
    case '/api/families/facets':
      return { total: full ? FAMILIES.length : 0, facets: full ? { followUp: { yes: 12345 }, onWaitingList: { yes: 987 }, status: { Suspended: 45 } } : {} };
    case '/api/finance/dashboard':
      return full
        ? dashboard([fund(0, 123456789.75, 987654321.25), fund(1, -45000.5, 100), fund(2, -120, 0), fund(3, 10, 10)], [{ accountId: id(400), number: 'B0', nameAr: 'الحساب الجاري ببنك مصر فرع الفيوم', type: 'Bank', lastReconciled: day(-45) }, { accountId: id(401), number: 'B1', nameAr: 'بنك', type: 'Bank', lastReconciled: day(-41) }])
        : dashboard([], []);
    case '/api/finance/transactions':
      return full ? { items: times(Math.min(40, Number(q.get('size') ?? 20)), draft), totalCount: 1287, page: 1, size: 5 } : { items: [], totalCount: 0, page: 1, size: 5 };
    case '/api/finance/loans/dashboard':
      return loans(full ? times(10, late) : []);
    case '/api/finance/loans/readiness':
      return READY;
    case '/api/finance/accounts':
      return full ? times(3, (i) => ({ id: id(300 + i), number: `C${i}`, nameAr: `خزينة المقر رقم ${i + 1}`, type: 'Cash', fundId: id(200), isActive: true, balance: 0, lastReconciledOn: i ? day(-30) : null })) : [];
    case `/api/kitchen/production-lines/${LINE}`:
      return { line: line(full), ingredients: [], materialRequests: [], movements: [], history: [] };
    case `/api/kitchen/production-lines/${LINE}/card`:
      return card(full);
    case `/api/kitchen/production-lines/${LINE}/materials`:
      return { lineId: LINE, number: 'KPO_0001', approved: true, items: [], totalValue: null };
    case `/api/kitchen/production-lines/${LINE}/run-preview`:
      return { lineId: LINE, servings: 5000, openServings: 5000, maxProducible: 5000, items: [] };
    case '/api/kitchen/production-lines':
      return full ? { rows: times(20, (i) => line(true, i + 1)), total: 250 } : [];
    case '/api/kitchen/production-lines/facets':
      return { total: full ? 250 : 0, facets: { status: full ? { Ready: 250 } : {} } };
    case '/api/inventory/lendings':
      return page(full ? times(40, loan) : [], q);
    case '/api/inventory/warehouses/mine':
      return { hasAll: true, canOperateAll: true, warehouses: [] };
    case '/api/families/case-types':
    case '/api/families/lookups/case-types':
      return lookups(full ? 24 : 0, 'نوع حالة');
    default:
      return undefined;
  }
};

// ─── the pages ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The pages on the frame. */
const PAGES = [
  { name: 'the list «الأسر»', kind: 'list', path: '/beneficiaries', ready: '#main :is(.ams-rows tbody tr, .ams-row-cards > li)' },
  { name: 'the home «الحسابات»', kind: 'home', path: '/finance' },
  { name: 'the record of a production line', path: `/kitchen/lines/${LINE}`, ready: '[role="tabpanel"]:not([hidden])' },
  { name: 'its tab «المواد»', path: `/kitchen/lines/${LINE}?at=materials`, ready: '[data-testid="line-materials"]' },
  { name: 'the form «أسرة جديدة»', path: '/beneficiaries/new' },
];
/** A page that has not moved: the whole page scrolls. */
const NOT_MOVED = { name: 'the inventory\'s «الإعارات», which has not moved', path: '/inventory/lending?tab=lendings', ready: '#main table, #main .ams-table-card' };

const faults = [];
const fail = (where, part, fault) => faults.push(`${where}: ${part}: ${fault}`);
const picture = (p, name) => (SHOTS ? p.screenshot({ path: join(SHOTS, `${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`) }) : null);
const done = async (p, where) => {
  for (const e of p.errors) fail(where, 'the app', `threw «${e}»`);
  await p.context().close();
};

/** The rows of a list or of a home, in one window with one set of data. */
async function rowsShown(browser, site, target, size, data, where) {
  const p = await openAt(browser, site.url, target.path, size, target);
  await (target.kind === 'list' ? list(p, size, where) : home(p, size, where, data));
  await picture(p, `${size.width} ${target.path} ${data}`);
  await done(p, where);
}

const TITLES = '#main .ams-rows thead th';
const ROWS = '#main :is(.ams-rows tbody tr, .ams-row-cards > li)';
/** How many rows there are, how many are whole in sight, and where the column titles are. */
const rows = (p) =>
  p.evaluate(({ TITLES, ROWS }) => {
    const all = [...document.querySelectorAll(ROWS)];
    const area = all[0].closest('.ams-list__rows').getBoundingClientRect();
    const titles = document.querySelector(TITLES)?.getBoundingClientRect() ?? null;
    const from = titles ? titles.bottom : area.top;
    const whole = all.filter((r) => { const b = r.getBoundingClientRect(); return b.top >= from - 1 && b.bottom <= area.bottom + 1; }).length;
    return { count: all.length, whole, titles: titles && Math.round(titles.top - area.top), room: area.bottom - from, row: all[0].getBoundingClientRect().height };
  }, { TITLES, ROWS });

/** A list: the rows that fit, and no scrolling then; under 5, or with more asked for, they scroll under fixed titles. */
async function list(p, size, where) {
  const fit = await rows(p);
  const could = Math.floor((fit.room + 1) / fit.row);
  log(`  ${where}: ${fit.count} rows, ${fit.whole} in sight`);
  if (fit.count !== Math.max(5, fit.whole)) fail(where, 'the rows', `${fit.count} shown, ${fit.whole} in sight`);
  if (could > fit.count) fail(where, 'the rows', `${fit.count} shown where ${could} fit`);
  if (size.width > NARROW) {
    await p.getByTestId('pager-size').selectOption('50');
    await p.waitForFunction((sel) => document.querySelectorAll(sel).length === 50, ROWS);
    await settled(p);
    for (const f of await measure(p)) fail(`${where}, 50 rows`, f.part, f.says);
    const moved = await p.evaluate((sel) => { const area = document.querySelector(sel).closest('.ams-list__rows'); area.scrollTop = 900; return area.scrollTop; }, ROWS);
    if (moved < 899) fail(`${where}, 50 rows`, 'the rows', 'do not scroll');
    const after = await rows(p);
    if (after.titles !== 0) fail(`${where}, 50 rows`, 'the column titles', `left their place by ${after.titles}px as the rows scrolled`);
  }
}

/** A home: more columns on a wide window, then fewer rows in each section, and only with one row left does it scroll. */
const columns = {};
const shownRows = {};
async function home(p, size, where, data) {
  const seen = await p.evaluate(() => {
    const visible = (e) => e.checkVisibility();
    const lists = ['home-docs', 'home-late'].map((t) => document.querySelector(`[data-testid="${t}"]`)).filter(Boolean);
    const boxes = [...document.querySelectorAll('[data-testid="home-bank"], [data-testid="home-cash"], [data-testid="home-quick"]')].map((e) => Math.round(e.getBoundingClientRect().top));
    const below = document.querySelector('[data-testid="home-below"]')?.getBoundingClientRect();
    const docs = lists[0]?.getBoundingClientRect();
    const end = Math.max(...lists.map((l) => l.getBoundingClientRect().bottom));
    const tallest = Math.max(...lists.flatMap((l) => [...l.querySelectorAll('li')].map((r) => r.getBoundingClientRect().height)));
    return {
      free: innerHeight - 32 - end, // 32: the page's own room at its end
      tallest,
      rows: lists.map((l) => [...l.querySelectorAll('li')].filter(visible).length),
      all: lists.map((l) => visible(l.querySelector('[data-testid$="-all"]'))),
      band: Math.max(...boxes.map((t) => boxes.filter((o) => Math.abs(o - t) < 40).length), 0),
      beside: !!below && !!docs && below.top < docs.bottom && docs.top < below.bottom,
      scrolls: [...document.querySelectorAll('#main *')].some((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1),
    };
  });
  log(`  ${where}: ${seen.rows.join(' and ')} rows, ${seen.band} columns of money${seen.beside ? ', the funds beside the work' : ''}${seen.scrolls ? ', the sections scroll' : ''}`);
  if (data === 'too much') columns[size.width] = seen.band + (seen.beside ? 1 : 0);
  else shownRows[size.width] = Math.max(...seen.rows);
  if (size.width > NARROW && Math.max(...seen.rows) < 5 && seen.free > seen.tallest + 1) fail(where, 'the sections', `show ${seen.rows.join(' and ')} rows with ${Math.round(seen.free)}px free`);
  if (seen.all.includes(false)) fail(where, '«عرض الكل»', 'is not shown');
  if (seen.rows.some((n) => n < 1)) fail(where, 'a section', 'shows no row');
  if (size.width > NARROW && seen.scrolls && Math.max(...seen.rows) > 1) fail(where, 'the sections', `scroll with ${Math.max(...seen.rows)} rows each: fewer rows come first`);
}

/** Text at 200 %: everything can still be brought into sight and pressed, and nothing scrolls inside another. */
async function enlarged(browser, site, target, size, where) {
  const p = await openAt(browser, site.url, target.path, size, { ...target, zoom: 2 });
  const { out, count } = await reach(p);
  if (!count) fail(where, 'the page', 'is empty');
  if (out.length) fail(where, `${out.length} of ${count}`, `cannot be reached: ${out.slice(0, 5).join(' ')}`);
  // So large, the frame may scroll as one, its title with it: only what scrolls is asked here.
  for (const f of await measure(p)) if (/^(scrolls|is .* (tall|wide))/.test(f.says)) fail(where, f.part, f.says);
  await picture(p, `${size.width} ${target.path} 200`);
  await done(p, where);
}

/** Playwright has no keyboard to open, so the page is told what a phone's own says: the window's visible part is shorter. */
const fakeKeyboard = () => {
  const real = window.visualViewport;
  const fake = new EventTarget();
  let hidden = 0;
  for (const k of ['width', 'offsetTop', 'offsetLeft', 'pageTop', 'pageLeft', 'scale']) Object.defineProperty(fake, k, { get: () => real[k] });
  Object.defineProperty(fake, 'height', { get: () => real.height - hidden });
  Object.defineProperty(window, 'visualViewport', { value: fake });
  window.openKeyboard = (h) => {
    hidden = h;
    fake.dispatchEvent(new Event('resize'));
  };
};
async function keyboard(browser, site, where) {
  const phone = SIZES.at(-1);
  const p = await openAt(browser, site.url, '/beneficiaries/new', phone, { before: fakeKeyboard });
  const fields = p.locator('#main .ams-card input:not([type="file"]):not([type="checkbox"]):not([type="radio"])');
  const count = await fields.count();
  if (count < 5) fail(where, 'the form', `has ${count} fields to type in`);
  for (const i of [0, Math.floor(count / 2), count - 1]) {
    await fields.nth(i).evaluate((e) => e.focus());
    await p.evaluate(() => window.openKeyboard(340));
    await p.waitForTimeout(150);
    const r = await fields.nth(i).evaluate((e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, from: document.querySelector('.ams-top__head')?.getBoundingClientRect().bottom ?? 0, to: window.visualViewport.height }; });
    if (r.top < 64 || r.bottom > r.to) fail(where, `field ${i + 1} of ${count}`, `is hidden: ${Math.round(r.top)} to ${Math.round(r.bottom)}px, in sight are 64 to ${r.to}px`);
    await p.evaluate(() => window.openKeyboard(0));
    await p.waitForTimeout(100);
  }
  for (const f of await measure(p)) fail('the form «أسرة جديدة», phone, the keyboard closed again', f.part, f.says);
  await done(p, where);
}

/** Paper has no window: the line's card prints whole, all four panes, over as many pages as it needs. */
async function paper(browser, site, where) {
  const p = await openAt(browser, site.url, `/kitchen/lines/${LINE}`, SIZES[1], { ready: '[role="tabpanel"]:not([hidden])' });
  await p.emulateMedia({ media: 'print' });
  await p.setViewportSize({ width: 700, height: 1000 });
  const seen = await p.evaluate(() => {
    const sheet = document.querySelector('.ams-print');
    const cutBy = [];
    for (let up = sheet.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowY !== 'visible') cutBy.push(up.className || up.tagName);
    const r = sheet.getBoundingClientRect();
    return { panes: [...sheet.querySelectorAll('[role="tabpanel"]')].filter((e) => e.getBoundingClientRect().height > 20).length, height: r.height, top: r.top + scrollY, width: r.width, page: document.documentElement.scrollHeight, cutBy, wide: [...document.querySelectorAll('.app-shell, .app-shell__main, #main, #main *')].filter((e) => !e.closest('.ams-print')).map((e) => e.getBoundingClientRect()).filter((b) => b.width > 701).length };
  });
  if (seen.wide) fail(where, 'the paper', `${seen.wide} parts are wider than the sheet, so the browser shrinks the whole print`);
  if (seen.panes !== 4) fail(where, 'the panes', `${seen.panes} of 4 print`);
  if (seen.cutBy.length) fail(where, 'the paper', `is cut by ${seen.cutBy.join(', ')}`);
  if (seen.top > 1 || Math.abs(seen.width - 700) > 1) fail(where, 'the paper', `starts at ${seen.top}px and is ${seen.width}px wide`);
  if (seen.page < seen.height - 1) fail(where, 'the paper', `is ${seen.height}px and the document only ${seen.page}px`);
  const pdf = (await p.pdf({ format: 'A4' })).toString('latin1');
  log(`  ${where}: ${(pdf.match(/\/Type\s*\/Page\b/g) ?? []).length} pages`);
  await done(p, where);
}

/** Buttons are not printed, but the name that opens a row's record and the title that sorts a column are words of the report. */
async function namesOnPaper(browser, site, where) {
  const p = await openAt(browser, site.url, '/design-system', SIZES[1], { ready: '[data-testid="ds-report"] tbody tr' });
  await p.emulateMedia({ media: 'print' });
  const read = () => p.evaluate(() => {
    const shown = (e) => e.getBoundingClientRect().height > 0 && e.checkVisibility({ visibilityProperty: true });
    const rows = [...document.querySelectorAll('[data-testid="ds-report"] .ams-print tbody tr')];
    return { rows: rows.length, unnamed: rows.filter((r) => ![...r.cells[0].querySelectorAll('*')].some((e) => !e.children.length && e.matches('button, .ams-name__text') && shown(e))).length, buttons: [...document.querySelectorAll('[data-testid="ds-report"] .ams-print .ams-btn')].filter(shown).length };
  });
  const seen = await read();
  if (!seen.rows || seen.unnamed) fail(where, 'the names', `${seen.unnamed} of ${seen.rows} rows print without theirs`);
  if (seen.buttons) fail(where, 'the paper', `prints ${seen.buttons} buttons`);
  await done(p, where);
}

/** A page that has not moved is as it was: the whole page scrolls, and nothing in it does. */
async function notMoved(browser, site, size, where) {
  const p = await openAt(browser, site.url, NOT_MOVED.path, size, NOT_MOVED);
  const seen = await p.evaluate(() => {
    window.scrollTo(0, 1e6);
    const inner = [...document.querySelectorAll('#main *')].filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).length;
    const pager = document.querySelector('#main nav.ams-pager').getBoundingClientRect();
    return { height: document.scrollingElement.scrollHeight, moved: window.scrollY, window: innerHeight, inner, shell: document.querySelector('.app-shell').offsetHeight, pager: pager.bottom };
  });
  log(`  ${where}: ${seen.height}px tall`);
  if (seen.height <= seen.window || seen.moved !== seen.height - seen.window) fail(where, 'the page', `does not scroll: ${JSON.stringify(seen)}`);
  if (seen.inner) fail(where, 'the content', 'scrolls inside the page');
  if (seen.shell !== seen.height) fail(where, 'the shell', `is ${seen.shell}px on a page of ${seen.height}px`);
  await done(p, where);
}

/** The sample on `/design-system` lives in a box of its own: another window's height changes nothing in it. */
async function sample(browser, site) {
  const box = async (height) => {
    const p = await openAt(browser, site.url, '/design-system', { width: 1440, height }, { ready: '[data-testid="ds-frame"]' });
    const r = await p.getByTestId('ds-frame').evaluate((e) => [...e.querySelectorAll('ams-page-frame, ams-page-frame h1, ams-page-frame nav, ams-page-frame tr')].map((x) => { const a = x.getBoundingClientRect(); const b = e.getBoundingClientRect(); return [Math.round(a.top - b.top), Math.round(a.height)].join(); }).join(' '));
    await done(p, '/design-system');
    return r;
  };
  const [small, big] = await Promise.all([box(640), box(1200)]);
  if (!small || small !== big) fail('/design-system', 'the sample of the frame', 'follows the height of the window');
}

const root = process.argv[2] ?? BUILD;
const full = await serve(answersOf(true), { root });
const usual = await serve(ordinary, { root });
const browser = await launch();
const checks = [
  ...PAGES.filter((t) => t.kind).flatMap((t) => SIZES.map((size) => [`${t.name}, ${sizeName(size)}, too much`, (where) => rowsShown(browser, full, t, size, 'too much', where)])),
  ...PAGES.filter((t) => t.kind === 'home').flatMap((t) => SIZES.map((size) => [`${t.name}, ${sizeName(size)}, an ordinary day`, (where) => rowsShown(browser, usual, t, size, 'an ordinary day', where)])),
  ...PAGES.flatMap((t) => SIZES.filter((s) => s.width > 560).map((size) => [`${t.name}, ${sizeName(size)} at 200 %`, (where) => enlarged(browser, full, t, size, where)])),
  ...SIZES.map((size) => [`${NOT_MOVED.name}, ${sizeName(size)}`, (where) => notMoved(browser, full, size, where)]),
  ['the form «أسرة جديدة», phone, with the keyboard open', (where) => keyboard(browser, full, where)],
  ['the production line on paper', (where) => paper(browser, full, where)],
  ['the names in a report on paper', (where) => namesOnPaper(browser, full, where)],
  ['/design-system', () => sample(browser, full)],
].filter(([name]) => !process.env.ONLY || name.includes(process.env.ONLY));
try {
  await sideBySide(checks, async ([where, run]) => {
    try {
      await run(where);
    } catch (e) {
      fail(where, 'the proof', `stopped: ${e.message.split('\n')[0]}`);
    }
  });
  if (columns[1920] && columns[1366] && columns[1920] <= columns[1366]) fail('the home «الحسابات»', 'the columns', `${columns[1920]} at 1920px, ${columns[1366]} at 1366px: a wide window gets more`);
  if (shownRows[1920] && shownRows[1366] && shownRows[1920] <= shownRows[1366]) fail('the home «الحسابات»', 'the sections', `${shownRows[1366]} rows on a small laptop and ${shownRows[1920]} on a big screen`);
} finally {
  await browser.close();
  for (const s of [full, usual]) s.close();
}
for (const f of faults.slice(0, 80)) log(`  - ${f}`);
log(faults.length ? `${faults.length} faults in ${checks.length} checks` : `${checks.length} checks: the page frame holds, on paper, with a keyboard and with large text too`);
if (faults.length) process.exitCode = 1;
