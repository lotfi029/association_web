// The documents list «الحركات» on the shared list layout (ticket 149): live web proof, through the real /login, on desktop and
// phone at once. Needs the API's half of the ticket (the search by name and by amount, `toFundNameAr`).
//   Data: KPROOF-RL {tag} through the API (UTF-8 from node; nothing deleted): a posted receipt and a draft one, a posted payment
//   and a transfer between two funds, a kitchen payment, a loan's payout. Every amount is this run's own.
//   1  the ready lists, in their order; each one's count, its list's total and the API's are the same number
//   2  each filter from its window: the address keeps it, the rows are the API's; a reload gives the same filters and rows;
//      a chip takes its own filter off, «مسح التصفية» all of them
//   3  the search: a name (a free text, a borrower), a number, an amount written in four ways
//   4  the row: the other party, the number, the type, the source, the fund, the account, the signed amount, the date and the
//      status; both sides of a transfer; a row opens the document's window
//   5  «قبض», «صرف», «تحويل»: each opens the create window on its own kind; on a phone they are on the first screen, and so is
//      the first card
//   6  views saved on the page before (its three filtered built-in lists and one with every filter) still open
//   7  the kitchen-only accountant sees the kitchen fund's documents only, whatever the search or the address names
//   8  1280 px: the table is no wider than its place; 390 px: cards
//   Every session: no failed call (≥ 400), no GUID, no Latin outside dir="ltr", no foreign date, nothing scrolls sideways, no
//   serious axe finding.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular AMS_KPROOF_CONFIRM=ams_modular [AMS_CHROMIUM_PATH=…] node e2e/cloud/reglist.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { must, tokenFor } from './api.mjs';
import { finlib } from './chain.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, plainText, Proof, readUntil, settled, visit } from './login.mjs';
import { loanWorld, newTag, payOut, registerLoan, today } from './r2lib.mjs';

const proof = new Proof('reglist');
const TAG = newTag('RL');
const FM = 'FinanceManager';
const LIMITED = 'KitchenAccountant';
const WIDTHS = [
  { name: 'desktop', options: { viewport: { width: 1280, height: 800 } } },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const T = '/api/finance/transactions';
const PAGE = '/finance/transactions?tab=register';
/** The ready lists as the page must show them, written out here on purpose. */
const LISTS = [
  ['all', 'الكل', ''],
  ['waiting', 'تنتظر الترحيل', 'status=Draft'],
  ['in', 'قبض', 'type=Income'],
  ['out', 'صرف', 'type=Expense'],
  ['move', 'تحويل', 'type=Transfer'],
  ['funds', 'تحويل بين الصناديق', 'type=FundTransfer'],
  ['review', 'تحتاج مراجعة', 'needsAction=true&needsReview=true'],
];
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const figure = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
const arabicDigits = (text) => text.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
const dmy = (iso) => iso.split('-').reverse().join('/');
const params = (page) => new URL(page.url()).searchParams;
const TABLE = '[data-testid="transactions-table"]';
const rowOf = (page, id) => page.locator(`${TABLE} [data-row-id="${id}"]`);
const rowIds = (page) => page.locator(`${TABLE} [data-row-id]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));

/** The session's last answered list call that is not a view's count (`size=1`). */
const lastList = (s) => {
  const call = s.net.filter((c) => c.path.startsWith(`${T}?`) && new URLSearchParams(c.path.split('?')[1]).get('size') !== '1').at(-1);
  return new URLSearchParams(call?.path.split('?')[1] ?? '');
};
/** The list's total as the page shows it: the pager's, or the rows themselves when they fit one page. */
async function shownTotal(page) {
  const summary = page.locator(`${TABLE} .ams-pager__summary`);
  if (await summary.count()) return Number(flat(await summary.innerText()).replace(/,/g, '').match(/\d+/g)?.at(-1));
  return page.locator(`${TABLE} [data-row-id]`).count();
}
/** How many documents the API has for a query, under the fund the page itself asked for. */
async function apiTotal(s, query) {
  const q = new URLSearchParams(query);
  const fund = lastList(s).get('fundId');
  if (fund) q.set('fundId', fund);
  q.set('page', '1');
  q.set('size', '1');
  return (await must('Admin', 'GET', `${T}?${q}`)).totalCount;
}

async function clean(s, label) {
  const failed = failedCalls(s.net);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  proof.check(`${label}: nothing scrolls sideways`, wide.sw <= wide.iw, `${wide.sw}/${wide.iw}`);
  await proof.step(s, label);
}

const filters = (page) => tid(page, 'register-filters');
async function openFilters(page) {
  await tid(page, 'filters-open').click();
  await filters(page).waitFor({ timeout: 10000 });
  await settled(page);
}
async function closeFilters(page) {
  await tid(page, 'register-filters-window').locator('[data-testid="dialog-cancel"] button').click();
  await filters(page).waitFor({ state: 'detached', timeout: 10000 });
  await settled(page);
}

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function makeData() {
  const fin = await finlib();
  const admin = await tokenFor('Admin');
  const general = fin.FUND.general();
  const names = { cash: `KPROOF ${TAG} أ`, kitchen: `KPROOF ${TAG} ب`, donor: `KPROOF متبرع ${TAG}`, payee: `KPROOF مورد ${TAG}`, cook: `KPROOF بقال ${TAG}`, borrower: `KPROOF مقترض ${TAG}` };
  const cash = await fin.createAccount(admin, { nameAr: names.cash, fundId: general, opening: 90000 });
  const kitchen = await fin.createAccount(admin, { nameAr: names.kitchen, fundId: fin.FUND.kitchen(), opening: 90000 });
  const loans = await fin.createAccount(admin, { nameAr: `KPROOF ${TAG} ج`, fundId: fin.FUND.loan(), opening: 30000 });

  /** Amounts of this run: over a thousand, so they are written with a comma, and ending in .50. */
  const base = 2000 + (Date.now() % 40000);
  const amounts = { income: base + 0.5, draft: base + 1.5, pay: base + 2.5, move: base + 3.5, kitchen: base + 4.5 };
  const make = async (path, body, post = true) => {
    const { id } = await must('Admin', 'POST', `/api/finance/${path}`, { date: today(), paymentMethod: null, reference: null, ...body });
    if (post) await must('Admin', 'POST', `${T}/${id}/submit`, {});
    return must('Admin', 'GET', `${T}/${id}`);
  };
  const income = (amount, post) =>
    make('incomes', { amount, accountId: cash, fundId: general, categoryId: fin.categoryId('DONATIONS'), sourceSupplierId: null, sourceText: names.donor, notes: `KPROOF قبض ${TAG}`, kitchenId: null, seasonId: null }, post);
  const expense = (amount, accountId, category, payeeText) =>
    make('expenses', { amount, accountId, fundId: accountId === kitchen ? fin.FUND.kitchen() : general, categoryId: fin.categoryId(category), payeeSupplierId: null, payeeFamilyId: null, payeeText, notes: `KPROOF صرف ${TAG}`, kitchenId: null, seasonId: null });

  const docs = {
    income: await income(amounts.income),
    draft: await income(amounts.draft, false),
    pay: await expense(amounts.pay, cash, 'GENERAL-EXP', names.payee),
    move: await make('fund-transfers', { amount: amounts.move, accountId: cash, fundId: general, toFundId: fin.FUND.kitchen(), notes: `KPROOF تحويل ${TAG}` }),
    kitchen: await expense(amounts.kitchen, kitchen, 'KITCHEN-PURCH', names.cook),
  };
  const { loan } = await registerLoan(FM, await loanWorld(TAG), { name: names.borrower });
  docs.payout = await must('Admin', 'GET', `${T}/${(await payOut(FM, loan, loans)).transactionId}`);

  await fin.scopeKitchenAccountant(admin, await fin.ensureUser(admin, 'kproof.kitchenaccountant'));
  return { docs, names, cash, general, kitchenFund: fin.FUND.kitchen() };
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1: the ready lists. */
async function readyLists(s, name) {
  const { page } = s;
  await visit(page, PAGE);
  await settled(page);
  const buttons = tid(page, 'saved-views').locator('button[data-view]');
  const labels = (await buttons.allInnerTexts()).map((t) => flat(t).replace(/ \d+$/, ''));
  proof.check(`${name}: the ready lists are in their order`, labels.join('|') === LISTS.map(([, label]) => label).join('|'), labels.join('، '));
  for (const [id, label, query] of LISTS) {
    const button = page.locator(`[data-view="${id}"]`);
    await button.click();
    await settled(page);
    const api = await apiTotal(s, query);
    const total = await readUntil(() => shownTotal(page), (n) => n === api);
    const count = await readUntil(async () => Number(flat(await tid(button, 'view-count').innerText())), (n) => n === api);
    proof.check(`${name}: «${label}»: its count, its list and the API agree`, count === api && total === api, `count ${count}, list ${total}, API ${api}`);
    const asked = new URLSearchParams(query);
    const sent = [...asked].every(([k, v]) => lastList(s).get(k) === v && params(page).get(k) === v);
    proof.check(`${name}: «${label}» is the list in use, asked for and in the address`, sent && (await button.getAttribute('aria-pressed')) === 'true', page.url());
    await clean(s, `${name} list ${id}`);
  }
  await page.locator('[data-view="all"]').click();
  await settled(page);
  await proof.axe(s, `${name} list`);
  await page.screenshot({ path: join(OUT, `reglist-${name}.png`) });
}

/** 2: the filters, one after the other, all of them true of one payment. */
async function eachFilter(s, name, d) {
  const { page } = s;
  const { pay } = d.docs;
  const window = filters(page);
  const select = (id, value) => tid(window, id).locator('select').selectOption(value);
  const dates = tid(window, 'date-filter').locator('input[data-date]');
  const steps = [
    ['source', 'Manual', () => select('source-filter', 'Manual')],
    ['fundId', d.general, () => select('fund-filter', d.general)],
    ['accountId', d.cash, async () => {
      await tid(window, 'account-filter').locator('.ams-entity-picker__input').fill(d.names.cash);
      await tid(window, 'account-filter').locator('[role="option"]', { hasText: d.names.cash }).first().click();
    }],
    ['categoryId', pay.categoryId, () => select('category-filter', pay.categoryId)],
    ['type', 'Expense', () => select('type-filter', 'Expense')],
    ['status', 'Approved', () => select('status-filter', 'Approved')],
    ['from', today(), () => fillDate(dates.nth(0), today())],
    ['to', today(), () => fillDate(dates.nth(1), today())],
  ];
  await visit(page, PAGE);
  await settled(page);
  await openFilters(page);
  await proof.axe(s, `${name} filters`);
  const chosen = new URLSearchParams();
  for (const [key, value, set] of steps) {
    await set();
    await settled(page);
    chosen.set(key, value);
    const api = await apiTotal(s, chosen);
    const total = await readUntil(() => shownTotal(page), (n) => n === api);
    const kept = [...chosen].every(([k, v]) => params(page).get(k) === v && lastList(s).get(k) === v);
    proof.check(`${name}: the filter «${key}» is asked for, kept in the address, and the rows are the API's`, kept && total === api && api > 0, `list ${total}, API ${api}, ${page.url()}`);
  }
  await clean(s, `${name} filters`);
  await page.screenshot({ path: join(OUT, `reglist-filters-${name}.png`) });
  await closeFilters(page);

  const before = await rowIds(page);
  proof.check(`${name}: with every filter, the one payment`, before.join() === pay.id, `${before.length} rows`);
  const chips = (await tid(page, 'facet-chips').locator('.ams-chip').allInnerTexts()).map(flat);
  proof.check(`${name}: each filter is named above the rows`, chips.length === steps.length && chips.every((t) => !t.includes('—')), chips.join(' | '));
  await page.reload();
  await page.waitForLoadState('networkidle');
  await settled(page);
  const after = await rowIds(page);
  const again = await readUntil(async () => (await tid(page, 'facet-chips').locator('.ams-chip').allInnerTexts()).map(flat), (now) => now.join() === chips.join());
  proof.check(`${name}: a reload gives the same filters and rows`, after.join() === before.join() && again.join() === chips.join() && [...chosen].every(([k, v]) => params(page).get(k) === v), again.join(' | '));
  await clean(s, `${name} filters reloaded`);

  await tid(page, 'facet-chips').getByRole('button', { name: 'إزالة صرف', exact: true }).click();
  await settled(page);
  proof.check(`${name}: a chip takes its own filter off`, !params(page).has('type') && !lastList(s).has('type') && params(page).get('source') === 'Manual', page.url());
  await openFilters(page);
  await tid(page, 'register-filters-clear').locator('button').click();
  await settled(page);
  await closeFilters(page);
  proof.check(`${name}: «مسح التصفية» clears them all`, [...params(page).keys()].join() === 'tab' && [...lastList(s).keys()].sort().join() === 'page,size', page.url());
}

/** 3: the search. */
async function search(s, name, d) {
  const { page } = s;
  const { pay, income, payout } = d.docs;
  const amount = pay.amount.toFixed(2);
  const list = [
    ['a payee', d.names.payee, pay],
    ['a donor', d.names.donor, income],
    ['a borrower', d.names.borrower, payout],
    ['a number', pay.number, pay],
    ['an amount', amount, pay],
    ['an amount with a comma', figure(pay.amount), pay],
    ['an amount without its last zero', String(pay.amount), pay],
    ['an amount in Arabic digits', arabicDigits(amount), pay],
  ];
  await visit(page, PAGE);
  await settled(page);
  for (const [what, text, doc] of list) {
    await tid(page, 'register-search').fill(text);
    await settled(page);
    const found = await readUntil(() => rowOf(page, doc.id).count(), (n) => n === 1);
    const ids = await rowIds(page);
    proof.check(`${name}: the search finds ${what}`, found === 1 && lastList(s).get('search') === text && params(page).get('search') === text, `«${text}»: ${ids.length} rows`);
    if (what === 'a payee') await clean(s, `${name} search`);
  }
  await tid(page, 'register-search').fill(`KPROOF لا أحد ${TAG}`);
  await settled(page);
  proof.check(`${name}: nothing found is said`, (await tid(page, 'register-none').count()) === 1, '');
  await clean(s, `${name} search with no result`);
}

/** 4: what a row says, and that it opens the window. */
async function rows(s, name, d) {
  const { page } = s;
  const { pay, income, draft, move } = d.docs;
  const { cash, payee, donor } = d.names;
  const date = dmy(today());
  const list = [
    ['the payment', pay, [payee, pay.number, 'صرف', 'إدخال يدوي', pay.fundNameAr, cash, `−${figure(pay.amount)}`, date, 'مُرحّل']],
    ['the receipt', income, [donor, income.number, 'قبض', 'إدخال يدوي', income.fundNameAr, cash, `+${figure(income.amount)}`, date, 'مُرحّل', 'طباعة المستند']],
    ['the draft', draft, [donor, draft.number, 'قبض', `+${figure(draft.amount)}`, 'مسودة', 'ترحيل']],
    ['the transfer', move, [`من ${move.fundNameAr} إلى ${move.toFundNameAr}`, move.number, 'تحويل بين الصناديق', `${move.fundNameAr} ← ${move.toFundNameAr}`, cash, figure(move.amount), date]],
  ];
  for (const [what, doc, words] of list) {
    await visit(page, `${PAGE}&search=${doc.number}`);
    await settled(page);
    const row = rowOf(page, doc.id);
    const has = (text) => words.filter((w) => !text.includes(w));
    const said = await readUntil(async () => flat(await row.innerText()), (text) => has(text).length === 0);
    proof.check(`${name}: ${what}'s row says everything`, has(said).length === 0, `${said}${has(said).length ? `; missing: ${has(said).join(' | ')}` : ''}`);
    await clean(s, `${name} row of ${what}`);
  }
  await rowOf(page, move.id).locator('.frd-title b').click();
  await tid(page, 'tx-path').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${name}: a row opens the document's window`, params(page).get('open') === move.id && params(page).get('search') === move.number, page.url());
  await clean(s, `${name} window`);
  await tid(page, 'drawer-close').click();
  await proof.until(`${name}: closed, the list is as it was`, async () => !params(page).has('open') && (await rowOf(page, move.id).count()) === 1);
}

/** 5: the three buttons. */
async function buttons(s, name) {
  const { page } = s;
  await visit(page, PAGE);
  await settled(page);
  const three = tid(page, 'register-actions').locator('button');
  const labels = (await three.allInnerTexts()).map(flat);
  proof.check(`${name}: three buttons`, labels.join('|') === 'قبض|صرف|تحويل', labels.join('، '));
  if (name === 'phone') {
    const m = await page.evaluate((table) => {
      const box = (e) => e.getBoundingClientRect();
      const all = [...document.querySelectorAll('[data-testid="register-actions"] button')].map(box);
      return { top: Math.min(...all.map((b) => b.top)), end: Math.max(...all.map((b) => b.bottom)), low: Math.min(...all.map((b) => b.height)), card: box(document.querySelector(`${table} [data-row-id]`)).top, height: window.innerHeight };
    }, TABLE);
    proof.check('phone: the three buttons and the first card are on the first screen', m.end <= m.height && m.low >= 44 && m.card < m.top - 100, JSON.stringify(m));
  }
  for (const [i, label] of labels.entries()) {
    await three.nth(i).click();
    const form = tid(page, 'transaction-form');
    await form.waitFor({ timeout: 10000 });
    await settled(page);
    const title = flat(await tid(page, 'drawer-window').locator('h2').first().innerText());
    proof.check(`${name}: «${label}» opens its own create window`, title === `${label} جديد`, title);
    await tid(page, 'dialog-cancel').locator('button').click();
    await form.waitFor({ state: 'detached', timeout: 10000 });
  }
  await clean(s, `${name} buttons`);
}

/** 6: views left in the browser by the page before, under the same key and the same names. */
async function oldViews(s, name, d) {
  const { page } = s;
  const { pay } = d.docs;
  await visit(page, PAGE);
  await settled(page);
  // One saved now tells the key, which has the user's own id in it.
  await tid(page, 'view-save').click();
  await tid(page, 'view-name-dialog').locator('input').first().fill(`KPROOF عرض ${TAG}`);
  await tid(page, 'view-name-dialog').locator('[data-testid="dialog-save"] button').click();
  await settled(page);
  const month = `from=${today().slice(0, 7)}-01&to=${today()}`;
  const old = [
    ['تحتاج إجراء', 'needsAction=true'],
    ['قبض الشهر', `${month}&type=Income`],
    ['صرف الشهر', `${month}&type=Expense`],
    ['كل التصفيات', new URLSearchParams({
      accountId: d.cash, categoryId: pay.categoryId, from: today(), fundId: d.general, search: pay.number, source: 'Manual', status: 'Approved', to: today(), type: 'Expense',
    }).toString()],
  ].map(([label, query], i) => ({ id: `old${i}`, label: `KPROOF ${label} ${TAG}`, query }));
  const key = await page.evaluate((views) => {
    const at = Object.keys(localStorage).find((k) => /^ams\.views\..+\.ftx\.register$/.test(k));
    if (at) localStorage.setItem(at, JSON.stringify([...JSON.parse(localStorage.getItem(at)), ...views]));
    return at ?? null;
  }, old);
  proof.check(`${name}: a user's own views are kept where they were`, key !== null, '');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await settled(page);
  for (const { id, label, query } of old) {
    const button = page.locator(`[data-view="${id}"]`);
    await button.click();
    await settled(page);
    const api = await apiTotal(s, query);
    const total = await readUntil(() => shownTotal(page), (n) => n === api);
    const count = Number(flat(await tid(button, 'view-count').innerText()));
    const kept = [...new URLSearchParams(query)].every(([k, v]) => params(page).get(k) === v && lastList(s).get(k) === v);
    proof.check(`${name}: the old view «${label}» opens on its own filters, with its count`, kept && total === api && count === api && api > 0 && (await button.getAttribute('aria-pressed')) === 'true', `count ${count}, list ${total}, API ${api}, ${page.url()}`);
    await clean(s, `${name} old view ${id}`);
  }
}

/** 7: a user of one fund. */
async function limited(s, name, d) {
  const { page } = s;
  const { kitchen, pay, move } = d.docs;
  await visit(page, PAGE);
  await settled(page);
  const { items, totalCount } = await must(LIMITED, 'GET', `${T}?page=1&size=20`);
  proof.check(`${name} limited: the API gives the kitchen fund's documents only`, items.length > 0 && items.every((t) => t.fundId === d.kitchenFund || t.toFundId === d.kitchenFund), `${totalCount}`);
  const shown = await readUntil(() => rowIds(page), (ids) => ids.join() === items.map((t) => t.id).join());
  proof.check(`${name} limited: the page shows those rows`, shown.join() === items.map((t) => t.id).join() && (await shownTotal(page)) === totalCount, `${shown.length} rows`);
  await proof.axe(s, `${name} limited list`);

  await openFilters(page);
  const mine = (await must(LIMITED, 'GET', '/api/finance/funds')).map((f) => f.nameAr);
  const offered = (await tid(page, 'fund-filter').locator('option').allTextContents()).map(flat).filter((t) => t !== 'كل الصناديق');
  const line = tid(page, 'fund-from-header');
  const named = (await line.count()) ? flat(await line.innerText()) : '';
  proof.check(`${name} limited: the window names no fund but the user's`, offered.every((f) => mine.includes(f)) && (offered.length > 0 || mine.some((f) => named.includes(f))), `${offered.join('، ')} ${named}`);
  await closeFilters(page);

  const seek = async (text) => {
    await tid(page, 'register-search').fill(text);
    await settled(page);
    return rowIds(page);
  };
  const own = await seek(d.names.cook);
  proof.check(`${name} limited: finds the payment of the kitchen`, own.includes(kitchen.id), `${own.length} rows`);
  for (const text of [d.names.payee, pay.number, figure(pay.amount)]) {
    const ids = await seek(text);
    proof.check(`${name} limited: «${text}» finds nothing of the general fund`, !ids.includes(pay.id), `${ids.length} rows`);
  }
  // The other side of a transfer into the kitchen: its fund is not the user's to see (the account serves every fund, so it is).
  await seek(move.number);
  const row = rowOf(page, move.id);
  const said = (await row.count()) ? flat(await row.innerText()) : '';
  proof.check(`${name} limited: a transfer from the general fund does not name that fund`, said !== '' && !said.includes(move.fundNameAr), said);
  await clean(s, `${name} limited search`);

  await visit(page, `${PAGE}&fundId=${d.general}`);
  await settled(page);
  proof.check(`${name} limited: an address that names another fund shows the user's own`, lastList(s).get('fundId') !== d.general && !(await rowIds(page)).includes(pay.id), page.url());
  await clean(s, `${name} limited address`);
}

/** 8: the table in its place, or cards. */
async function widths(s, name) {
  const { page } = s;
  await visit(page, PAGE);
  await settled(page);
  if (name === 'phone') {
    const cards = await page.locator(`${TABLE} .ams-table-card`).count();
    proof.check('phone: each row is a card', cards > 0 && (await page.locator(`${TABLE} table`).count()) === 0, `${cards} cards`);
    return;
  }
  const { sw, cw } = await page.locator(`${TABLE} .ams-tablewrap`).evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  proof.check('desktop: at 1280 px the table is no wider than its place', sw <= cw, `${sw}/${cw}`);
}

async function walk(s, name, d) {
  try {
    await readyLists(s, name);
    await widths(s, name);
    await eachFilter(s, name, d);
    await search(s, name, d);
    await rows(s, name, d);
    await buttons(s, name);
    await oldViews(s, name, d);
  } catch (e) {
    proof.fail(`${name} threw: ${e.stack ?? e}`);
  } finally {
    await s.context.close();
  }
}
async function walkLimited(s, name, d) {
  try {
    await limited(s, name, d);
  } catch (e) {
    proof.fail(`${name} limited threw: ${e.stack ?? e}`);
  } finally {
    await s.context.close();
  }
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin', FM]) await tokenFor(role);
  const d = await makeData();
  // After its funds are set, so its token has them.
  await tokenFor(LIMITED);
  log(`data ${TAG}: ${Object.values(d.docs).map((t) => t.number).join(', ')}`);
  const sessions = [];
  for (const { name, options } of WIDTHS) {
    sessions.push([walk, await login(browser, 'Admin', options), name]);
    sessions.push([walkLimited, await login(browser, LIMITED, options), name]);
  }
  await Promise.all(sessions.map(([run, s, name]) => run(s, name, d)));
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
