// The finance menu's pages: live proof, through the real /login.
//   1. Who sees which row: Admin, FinanceManager, the accountants, the loans officer and the narrowest finance users see exactly
//      the pages they may open, by name; each row opens with no failed call, no visible id and no Latin word.
//   2. The menu, the bell and «الرئيسية» count the same work, as each of them.
//   3. Every old finance address opens its new place, and with `?open=` its record's window; every finance rule of
//      legacy-map.ts is met by one of the addresses below. A fund opens in its window and, by «فتح كصفحة», on its page.
//   4. Every window opens at the side, never centred, and is resizable: the create windows, a confirmation and
//      a reason. All are cancelled.
//   5. As FinanceManager at 390, 360 and 320 px, on every finance tab: the page is no wider than the screen, nothing visible is
//      outside it except inside its own scroller, every button of the top bar keeps its width, and the fund picker has its name
//      and a full touch height. The register is measured again on the posted document with the longest loan link or party name;
//      it is looked for, never made. A list with no row, or no such document, is said plainly as NOT PROVEN.
// Data: one KPROOF- cash account (opening 0) and one draft income on it, through the API. Nothing is posted or deleted.
// PtyReader, FrdClerk and LoansReader are created by frd.mjs (the first two) and borrower-edit.mjs: run those once before.
//   node e2e/cloud/fin-menu.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_GROUPS, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { LEGACY_RULES, legacyRuleFor } from '../../src/app/core/router/legacy-map.ts';
import { must } from './api.mjs';
import { expectedNav, latinWords, launch, log, login, Proof, readUntil, settled, tokenClaims, visit, todaysBell } from './login.mjs';
import { loanMenu } from './r2lib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('fin-menu');
const TAG = Date.now().toString(36).toUpperCase();
const FINANCE = IA_GROUPS.find((g) => g.id === 'fin').pages;
const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard';

/** Each role → the proof that creates its user, when no seed does. */
const USERS = {
  Admin: null, FinanceManager: null, Accountant: null, KitchenAccountant: null, LoansOfficer: null,
  PtyReader: 'frd.mjs', FrdClerk: 'frd.mjs', LoansReader: 'borrower-edit.mjs',
};

const ANY_ID = '00000000-0000-0000-0000-000000000001';
/** An old address → its new path and tab. `record`: with `?open=<a real one>` that record's window opens there too. */
const OLD = [
  ['/finance/dashboard', '/finance', 'overview'],
  ['/finance/approvals', '/finance/transactions', 'register', { record: 'transaction' }],
  ['/finance/transactions?tab=approvals', '/finance/transactions', 'register', { record: 'transaction' }],
  ['/finance/transactions?tab=entries&new=1', '/finance/transactions', 'register', { gone: ['new'] }],
  [`/finance/transactions?tab=entries&open=${ANY_ID}`, '/finance/transactions', 'register', { gone: ['open'] }],
  ['/finance/transactions?tab=open', '/finance/transactions', 'register'],
  [`/finance/transactions?tab=parties&open=${ANY_ID}&view=statement`, '/finance/transactions', 'register', { gone: ['open', 'view'] }],
  [`/finance/entries/${ANY_ID}`, '/finance/transactions', 'register', { gone: ['open'] }],
  ['/finance/reconciliations', '/finance/accounts', 'reconciliations', { record: 'reconciliation' }],
  ['/finance/reports', '/reports', null, { query: { m: 'finance' } }],
  ['/finance/categories', '/finance/settings', 'categories', { record: 'category' }],
  ['/finance/loans?tab=pending', '/finance/loans', 'loans'],
  ['/finance/loans?tab=setup', '/finance/settings', 'loan-types', { query: { tab: 'loan-types' } }],
  ['/settings?s=funds', '/finance/funds', 'funds', { record: 'fund', gone: ['s'] }],
  ['/settings?s=categories', '/finance/settings', 'categories', { record: 'category', gone: ['s'] }],
  ['/settings?s=finance', '/finance/settings', 'settings', { gone: ['s'] }],
  ['/finance/settings', '/finance/settings', 'categories', { query: { tab: 'categories' } }],
  ['/finance/settings?tab=funds', '/finance/funds', 'funds', { record: 'fund', gone: ['tab'] }],
  ['/finance/settings?new=1', '/finance/funds', 'funds'],
  ['/finance/settings?tab=categories', '/finance/settings', 'categories', { record: 'category' }],
  ['/finance/sponsorships', '/sponsorships', 'sponsorships'],
  [`/finance/sponsorships/${ANY_ID}`, '/sponsorships', 'sponsorships'],
  ['/finance/assets', '/finance', 'overview'],
  ['/finance/payroll', '/finance', 'overview'],
  [`/finance/payroll/${ANY_ID}`, '/finance', 'overview'],
];

/** The calls since `from` that failed; an over-limit session refresh is repeated by `visit`. */
const failedSince = (s, from) =>
  s.net.slice(from).filter((c) => c.status >= 400 && !(c.status === 429 && c.path === '/api/auth/refresh')).map((c) => `${c.method} ${c.path} → ${c.status}`);

const totals = (page) =>
  page.evaluate(() => {
    const sum = (selector) => [...document.querySelectorAll(selector)].reduce((n, e) => n + Number(e.textContent.trim()), 0);
    return { bell: sum('.tb__pop-count'), pages: sum('.sb__sub .sb__badge'), modules: sum('[data-mod-id] .sb__badge'), home: sum('[data-nav-id="home"] .sb__badge') };
  });

// ─── 1 and 2: the rows and the counts ──────────────────────────────────────────────────────────────────────────────
async function menu(browser, role) {
  let s;
  try {
    s = await login(browser, role);
  } catch (e) {
    throw new Error(`${e.message.split('\n')[0]}${USERS[role] ? ` (this user is created by e2e/cloud/${USERS[role]}: run it once first)` : ''}`);
  }
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  await visit(page, '/home');
  const wanted = (expectedNav(permissions).fin ?? []).map((id) => [id, FINANCE.find((p) => p.id === id).label]);
  const shown = await page.$$eval('[data-group-id="fin"] [data-nav-id]', (els) => els.map((e) => [e.getAttribute('data-nav-id'), e.querySelector('.sb__label')?.textContent.trim()]));
  // The sponsorship view alone opens no finance page since «حسابات الكفلاء والمستفيدين» left the menu (association_docs#223).
  proof.check(`${role}: the finance rows are the pages the person may open`, wanted.length > 0 === (role !== 'PtyReader') && JSON.stringify(shown) === JSON.stringify(wanted), shown.map(([, label]) => label).join('، '));
  const counts = await totals(page);
  proof.check(`${role}: the menu, the bell and «الرئيسية» count the same work`, new Set(Object.values(counts)).size === 1, JSON.stringify(counts));
  if (shots) await page.screenshot({ path: `${shots}/fin-menu-${role}.png` });

  for (const [id, label] of wanted) {
    const row = page.locator(`[data-group-id="fin"] [data-nav-id="${id}"]`);
    if (!(await row.isVisible())) await page.locator('[data-mod-id="fin"]').click();
    const from = s.net.length;
    await row.click();
    await page.locator(`.hub[data-page-id="${id}"]`).waitFor({ timeout: 15000 });
    await settled(page);
    const bad = failedSince(s, from);
    const latin = await latinWords(page, 'main');
    const at = new URL(page.url()).pathname;
    proof.check(`${role}: «${label}» opens`, at === FINANCE.find((p) => p.id === id).path && !bad.length && !latin.length, [at, ...bad, ...latin].join(', '));
    await proof.step(s, `«${label}»`);
  }
  await s.context.close();
}

// ─── 3: the old addresses ──────────────────────────────────────────────────────────────────────────────────────────
const parts = (address) => {
  const [path, search = ''] = address.split('?');
  return [path, Object.fromEntries(new URLSearchParams(search))];
};
const withOpen = (address, id) => `${address}${address.includes('?') ? '&' : '?'}open=${id}`;

/** One of each record an old address may name: its id and what its window says. */
async function records() {
  const [funds, categories, transactions, reconciliations] = await Promise.all([
    must('Admin', 'GET', '/api/finance/funds?includeInactive=true'),
    must('Admin', 'GET', '/api/finance/categories?includeInactive=true'),
    must('Admin', 'GET', '/api/finance/transactions?page=1&size=1'),
    must('Admin', 'GET', '/api/finance/reconciliations?page=1&size=1'),
  ]);
  const of = (row, says) => (row ? { id: row.id, says: row[says] } : null);
  return {
    fund: of(funds[0], 'nameAr'),
    category: of(categories[0], 'nameAr'),
    transaction: of(transactions.items[0], 'number'),
    reconciliation: of(reconciliations.items[0], 'number'),
  };
}

function everyRuleIsMet() {
  const finance = LEGACY_RULES.filter((r) => r.from.startsWith('/finance') || r.to.startsWith('/finance'));
  const addresses = OLD.flatMap(([from, , , o]) => (o?.record ? [from, withOpen(from, ANY_ID)] : [from]));
  const met = new Set(['/finance/settings?open=x', ...addresses].map((a) => legacyRuleFor(...parts(a))?.rule));
  const missed = finance.filter((r) => !met.has(r));
  proof.check('every finance rule of legacy-map.ts is met by an address of this proof', finance.length > 0 && !missed.length, missed.map((r) => `${r.from} → ${r.to}`).join(', '));
}

async function opensAt(s, address, [path, tab, { query = {}, gone = [] } = {}], record = null) {
  const { page } = s;
  const from = s.net.length;
  await visit(page, address);
  const on = tab === null ? null : await page.locator('.hub').first().getAttribute('data-tab-id', { timeout: 10000 }).catch(() => 'none');
  // Read once the page is there: before it, the address may still be the old one.
  await readUntil(() => new URL(page.url()).pathname, (at) => at === path);
  const u = new URL(page.url());
  let ok = u.pathname === path && on === tab && Object.entries(query).every(([k, v]) => u.searchParams.get(k) === v) && gone.every((k) => !u.searchParams.has(k));
  if (record) {
    const win = tid(page, 'drawer-window').filter({ hasText: record.says });
    ok &&= u.searchParams.get('open') === record.id && (await win.first().waitFor({ timeout: 10000 }).then(() => true, () => false));
  }
  const bad = failedSince(s, from);
  const what = record ? address.replace(record.id, '<id>') : address;
  proof.check(`${what} opens its new place`, ok && !bad.length, [u.pathname + u.search, `tab ${on}`, ...bad].join(', '));
  await proof.step(s, what);
}

async function oldAddresses(browser) {
  const s = await login(browser, 'Admin');
  for (const [address, ...to] of OLD) await opensAt(s, address, to);
  await s.context.close();
}

async function oldRecords(browser, data) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  for (const [address, ...to] of OLD) {
    const kind = to[2]?.record;
    if (!kind) continue;
    if (data[kind]) await opensAt(s, withOpen(address, data[kind].id), to, data[kind]);
    else log(`${address}: no ${kind} on this database - its window is not checked`);
  }
  // The old first tab was the funds, so a record with no tab is a fund.
  const { fund } = data;
  await opensAt(s, `/finance/settings?open=${fund.id}`, ['/finance/funds', 'funds'], fund);

  await opensAt(s, `/finance/funds?open=${fund.id}`, ['/finance/funds', 'funds'], fund);
  const asPage = tid(tid(page, 'drawer-window'), 'drawer-page-link');
  const offered = (await asPage.count()) === 1;
  proof.check('the fund\'s window offers «فتح كصفحة»', offered);
  const onPage = async (how) => {
    const number = tid(page, 'detail-number').filter({ hasText: fund.says });
    const shown = await number.waitFor({ timeout: 10000 }).then(() => true, () => false);
    const at = new URL(page.url()).pathname;
    proof.check(`the fund's page opens ${how}`, shown && at === `/finance/funds/${fund.id}`, shown ? '' : 'the fund is not named');
    await proof.step(s, `the fund's page ${how}`);
  };
  if (offered) {
    await asPage.click();
    await onPage('by «فتح كصفحة»');
  }
  const from = s.net.length;
  await visit(page, `/finance/funds/${fund.id}`);
  await onPage('by its address');
  proof.check('the fund\'s page: no failed call', !failedSince(s, from).length, failedSince(s, from).join(', '));
  await s.context.close();
}

// ─── 4: the windows ────────────────────────────────────────────────────────────────────────────────────────────────
/** A draft income on an empty KPROOF- account of its own; it is never posted. */
async function seedDraft() {
  const [funds, categories] = await Promise.all([must('Admin', 'GET', '/api/finance/funds'), must('Admin', 'GET', '/api/finance/categories')]);
  const fund = funds.find((f) => f.kind === 'General' && f.isActive) ?? funds.find((f) => f.isActive);
  const category = categories.find((c) => c.code === 'DONATIONS');
  if (!fund || !category) throw new Error('no active fund, or no DONATIONS category, to draft an income with');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const account = await must('Admin', 'POST', '/api/finance/accounts', {
    nameAr: `KPROOF-FINMENU خزينة ${TAG}`, type: 'Cash', fundId: fund.id, bankName: null, bankBranch: null, accountNumber: null, iban: null,
    custodianEmployeeId: null, openingBalance: 0, openingDate: today, notes: 'KPROOF',
  });
  const draft = await must('Admin', 'POST', '/api/finance/incomes', {
    date: today, amount: 10, accountId: account.id, categoryId: category.id, paymentMethod: null, sourceSupplierId: null, sourceText: null,
    reference: null, notes: `KPROOF-FINMENU مسودة ${TAG}`, kitchenId: null, seasonId: null,
  });
  return draft.id;
}

async function windows(browser, draft) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  const button = (name) => () => page.locator('main').getByRole('button', { name, exact: true }).first().click();
  // The one confirmation left in the finance pages: «إيقاف» of an active borrower (the home's «ترحيل» asks nothing).
  let loan = null;
  for (const l of await must('Admin', 'GET', '/api/finance/loans?lifecycle=Active&page=0&pageSize=20')) {
    if ((await must('Admin', 'GET', `/api/finance/borrowers/${l.borrowerId}`)).borrower.isActive) {
      loan = l;
      break;
    }
  }
  if (!loan) notProven('a confirmation at the side: no loan of an active borrower');
  // [name, address, how it opens, its content, the button that cancels it]
  const list = [
    ['a new account', '/finance/accounts?tab=accounts', button('حساب جديد'), 'account-create', 'إلغاء'],
    ['a new fund', '/finance/funds', button('صندوق جديد'), 'fund-create', 'إلغاء'],
    ['a new category', '/finance/settings?tab=categories', button('بند جديد'), 'category-create', 'إلغاء'],
    ['a new loan type', '/finance/settings?tab=loan-types', () => tid(page, 'product-new').click(), 'product-quick', 'إلغاء'],
    ...(loan
      ? [['a confirmation', `/finance/loans?tab=loans&open=${loan.id}`, async () => {
          await loanMenu(page, 'borrower');
          await tid(page, 'borrower-toggle').locator('button').click();
        }, 'confirm-window', 'رجوع']]
      : []),
    ['a reason', `/finance/transactions?tab=register&open=${draft}`, () => tid(page, 'tx-cancel').click(), 'reason-window', 'إلغاء'],
  ];
  for (const [name, address, open, content, cancel] of list) {
    try {
      await visit(page, address);
      await open();
      // The content's test id is on a wrapper around the window or on a part inside it, by the kind of form.
      await tid(page, content).waitFor({ state: 'attached', timeout: 10000 });
      const win = tid(page, 'drawer-window').last();
      await win.waitFor({ timeout: 10000 });
      const its = await win.evaluate((el, id) => !!(el.closest(`[data-testid="${id}"]`) ?? el.querySelector(`[data-testid="${id}"]`)), content);
      await page.waitForTimeout(500); // the opening motion
      const view = page.viewportSize();
      const box = await win.boundingBox();
      const centred = await page.locator(CENTRED).count();
      const inside = box.x >= 0 && box.x <= 24 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height + 1;
      proof.check(`${name}: at the side, not centred`, its && !centred && inside, JSON.stringify({ its, centred, ...box }));
      if (shots) await page.screenshot({ path: `${shots}/fin-window-${content}.png` });

      const grip = tid(win, 'drawer-grip');
      const size = async () => Number(await grip.getAttribute('aria-valuenow'));
      const least = Number(await grip.getAttribute('aria-valuemin'));
      // The screen follows the key a moment later: each width is waited for.
      await grip.press('Home');
      const narrow = await readUntil(size, (w) => w === least);
      await grip.press('ArrowRight');
      const wide = await readUntil(size, (w) => w > narrow);
      await page.waitForTimeout(400);
      const drawn = (await win.boundingBox()).width;
      proof.check(`${name}: resizable`, wide > narrow && Math.abs(drawn - wide) <= 2, `${narrow} → ${wide} px, drawn ${Math.round(drawn)}`);
      await proof.step(s, name);

      await win.getByRole('button', { name: cancel, exact: true }).last().click();
      await tid(page, content).waitFor({ state: 'detached', timeout: 10000 });
      proof.check(`${name}: «${cancel}» closes it`, true);
    } catch (e) {
      proof.fail(`${name}: ${String(e).split('\n')[0]}`);
    }
  }
  const writes = s.net.filter((c) => c.method !== 'GET' && c.path.startsWith('/api/finance/')).map((c) => `${c.method} ${c.path}`);
  proof.check('the windows changed nothing', !writes.length, writes.join(', '));
  const after = await must('Admin', 'GET', `/api/finance/transactions/${draft}`);
  proof.check('the draft is still a draft', after.status === 'Draft', after.status);
  await s.context.close();
}

// ─── 5: the phone ──────────────────────────────────────────────────────────────────────────────────────────────────
/** What is wider than a screen of `width`: the document, the content, and every visible element outside it that no scroller of its own holds. */
const outside = (page, width) =>
  page.evaluate((width) => {
    const main = document.querySelector('main');
    const out = [];
    if (document.documentElement.scrollWidth > width) out.push(`the document is ${document.documentElement.scrollWidth}px`);
    // A phone's browser lays a page that is too wide out on a wider screen.
    if (innerWidth !== width) out.push(`laid out at ${innerWidth}px`);
    if (main.scrollWidth > main.clientWidth + 1) out.push(`the content is ${main.scrollWidth}px in ${main.clientWidth}px`);
    // What holds the page itself is never "its own scroller": it would excuse everything.
    const held = (el) => {
      for (let p = el.parentElement; p && !p.contains(main); p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true;
      return false;
    };
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      // 1px: the words kept for a screen reader only. The closed menu waits outside the screen.
      if (r.width <= 1 || r.height <= 1 || (r.left >= -1 && r.right <= width + 1) || el.closest('app-sidebar')) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || held(el)) continue;
      out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').split(' ')[0]} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return out.slice(0, 6);
  }, width);

/** What a card shows of a document on one line on a desktop: its loan link, or its party. */
const longestText = (t) => Math.max(t.loanNumber ? `قرض ${t.loanNumber} · ${t.borrowerName ?? ''}`.length : 0, (t.counterpartyNameAr ?? '').length, (t.party?.nameAr ?? '').length);
const LONG = 30;

/** The posted document with the longest loan link or party name among the newest 1000, or null when none is long. */
async function longDocument() {
  let best = null;
  for (let page = 1; page <= 5; page++) {
    const { items, totalCount } = await must('FinanceManager', 'GET', `/api/finance/transactions?status=Approved&page=${page}&size=200`);
    for (const t of items) if (!best || longestText(t) > longestText(best)) best = t;
    if (!items.length || page * 200 >= totalCount) break;
  }
  return best && longestText(best) >= LONG ? best : null;
}

/** Said in the log and kept in the results: this run could not look at it. */
function notProven(what) {
  proof.rows.push({ notProven: what });
  log(`NOT PROVEN ${what}`);
}

async function phone(browser) {
  const s = await login(browser, 'FinanceManager', { viewport: { width: 390, height: 844 }, touch: true });
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  const has = (p) => permissions.includes(p);
  let picked = 0;

  async function measure(address, name, { fund, row = null }) {
    await page.setViewportSize({ width: 390, height: 844 });
    const from = s.net.length;
    await visit(page, address);
    if (row) {
      const listed = await page.locator(`.ams-table-card[data-row-id="${row}"]`).waitFor({ timeout: 10000 }).then(() => true, () => false);
      proof.check(`${name}: the document is in the list`, listed);
    }
    const rows = await page.locator('main :is(.ams-table-card:not(.ams-table-card--footer), table.ams-cards-phone tbody tr:not(:has(td.empty)))').count();
    if (!rows) notProven(`${name}: the list has no row, so only the empty page was measured`);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(250);
      const wide = await outside(page, width);
      proof.check(`${name} @${width}: no wider than the screen`, !wide.length, wide.join(', ') || `${rows} rows`);
      const bar = await page.$$eval('.tb :is(button, select)', (els) =>
        els.filter((e) => e.checkVisibility()).map((e) => [e.getAttribute('data-testid') ?? e.id ?? '', Math.round(e.getBoundingClientRect().width)]));
      const search = bar.find(([id]) => id === 'search-open')?.[1] ?? 0;
      proof.check(`${name} @${width}: the search button and the rest of the top bar are at least 40px wide`, search >= 40 && bar.every(([, w]) => w >= 40), JSON.stringify(bar));
      if (shots) await page.screenshot({ path: `${shots}/fin-phone-${name.replace(/[^\w-]+/g, '-')}-${width}.png` });
      if (!fund) continue;
      const picker = page.getByRole('combobox', { name: 'الصندوق', exact: true }).and(page.locator('#app-shell-fund-scope'));
      const box = (await picker.count()) === 1 ? await picker.boundingBox() : null;
      picked++;
      proof.check(`${name} @${width}: the fund picker is named «الصندوق» and 44px high`, !!box && box.height >= 44, JSON.stringify(box));
    }
    proof.check(`${name}: no failed call`, !failedSince(s, from).length, failedSince(s, from).join(', '));
    await proof.step(s, `phone ${name}`);
  }

  for (const at of FINANCE) {
    for (const tab of at.tabs.filter((t) => tabAllowed(t, has))) await measure(`${at.path}?tab=${tab.id}`, `${at.id} ${tab.id}`, { fund: tab.scope === 'fund' });
  }
  const long = await longDocument();
  if (long) {
    log(`the longest posted document: ${long.number}, ${longestText(long)} characters in one text`);
    await measure(`/finance/transactions?tab=register&search=${encodeURIComponent(long.number)}`, 'ftx register, a long posted document', { fund: true, row: long.id });
  } else notProven(`the register with a long text: no posted document has a loan link or a party name of ${LONG} characters or more`);
  proof.check('the fund picker was measured', picked > 0, `${picked} times`);
  await s.context.close();
}

todaysBell(); // the counts read below are on that bell (association_docs#293)
const browser = await launch();
try {
  everyRuleIsMet();
  const [data, draft] = await Promise.all([records(), seedDraft()]);
  log(`draft «KPROOF-FINMENU مسودة ${TAG}»`);
  // Independent sessions, each in its own context; the draft is made before any of them counts the waiting work.
  const runs = [
    ...Object.keys(USERS).map((role) => [role, menu(browser, role)]),
    ['old addresses', oldAddresses(browser)],
    ['old records', oldRecords(browser, data)],
    ['windows', windows(browser, draft)],
    ['phone', phone(browser)],
  ];
  const done = await Promise.allSettled(runs.map(([, run]) => run));
  done.forEach((r, i) => {
    if (r.status !== 'rejected') return;
    proof.fail(`${runs[i][0]}: aborted: ${r.reason.message.split('\n')[0]}`);
    log(r.reason.stack);
  });
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
