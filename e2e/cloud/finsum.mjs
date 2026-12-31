// «ملخص الحسابات», the first finance report (association_docs#141): its live proof, through the real /login.
// Data: a KPROOF-FINSUM cash account with an income, an expense, an income
// reversed at once, a transfer between the two funds and an income of last month reversed today. They stay (BR-007).
//   1. The API: what those documents changed, and every fund's income and expense against the posted documents of the period.
//   2. Admin, desktop: the first finance report of «التقارير»; every row, total and account against the API's answer; the loans; the
//      day the balances are of; no chart; a ready period is one request; a date of one's own; a fund opens its window; the CSV; the paper.
//   3. Admin, phone (390 px): the same rows as cards, nothing wider than the screen.
//   4. The kitchen accountant, limited to the Kitchen fund: that fund only, and no loans.
//   Everywhere: no failed call, no id, no Latin word, axe 0 serious.
//   AMS_TEST_PASSWORD=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/finsum.mjs [shots dir]
import { mkdirSync, readFileSync } from 'node:fs';
import { must, tokenFor } from './api.mjs';
import { finlib } from './chain.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, plainText, Proof, settled, visit } from './login.mjs';
import { funds, money, newTag, today } from './r2lib.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('finsum');
const TAG = newTag('finsum');
const FM = 'FinanceManager';
const VIEW = '[data-report-view="summary"]';
const FIGURES = ['opening', 'income', 'expense', 'net', 'other', 'closing'];

const cents = (n) => Math.round(Number(n) * 100);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** A text without its direction marks and extra spaces. */
const plain = (text) => plainText(text).replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
const dmy = (iso) => iso.split('-').reverse().join('/');
const shift = (iso, days) => new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
const TODAY = today();
const THIS = { from: `${TODAY.slice(0, 7)}-01`, to: TODAY };
const lastDay = shift(THIS.from, -1);
const LAST = { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };

const summary = ({ from, to }) => must(FM, 'GET', `/api/finance/reports/summary?from=${from}&to=${to}`);

// ─── 1: the documents and the API ──────────────────────────────────────────────────────────────────────────────────
async function account(name, fundId) {
  return (await must(FM, 'POST', '/api/finance/accounts', {
    nameAr: `KPROOF-${name} ${TAG}`, type: 'Cash', fundId, bankName: null, bankBranch: null, accountNumber: null, iban: null,
    custodianEmployeeId: null, openingBalance: 0, openingDate: LAST.from, notes: 'KPROOF',
  })).id;
}
/** Makes the document and posts it (NOAPP: submit posts). */
async function posted(path, body) {
  const { id } = await must(FM, 'POST', path, body);
  await must(FM, 'POST', `/api/finance/transactions/${id}/submit`, {});
  return id;
}
const reversed = (id) => posted(`/api/finance/transactions/${id}/reverse`, { reason: `KPROOF ${TAG}` });

/** Income and expense of each fund, added up from the posted documents: no loan's document and none that was reversed. */
async function fromDocuments({ from, to }) {
  const sums = {};
  for (const [type, key] of [['Income', 'income'], ['Expense', 'expense']]) {
    for (let page = 1, seen = 0; ; page++) {
      const { items, totalCount } = await must(FM, 'GET', `/api/finance/transactions?status=Approved&type=${type}&from=${from}&to=${to}&page=${page}&size=200`);
      for (const t of items) {
        if (t.loanId || t.reversedByTransactionId) continue;
        (sums[t.fundId] ??= { income: 0, expense: 0 })[key] += cents(t.amount);
      }
      seen += items.length;
      if (!items.length || seen >= totalCount) break;
    }
  }
  return sums;
}

async function documents() {
  const list = await funds();
  const [general, kitchen] = ['General', 'Kitchen'].map((kind) => list.find((f) => f.kind === kind && f.isActive));
  const categories = await must(FM, 'GET', '/api/finance/categories');
  const category = (code) => categories.find((c) => c.code === code).id;
  const a = await account('خزينة العام', general.id);
  const before = { now: await summary(THIS), last: await summary(LAST) };

  const income = (amount, date) => posted('/api/finance/incomes', {
    date, amount, accountId: a, fundId: general.id, categoryId: category('DONATIONS'), paymentMethod: null, sourceSupplierId: null, sourceText: 'KPROOF',
    reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null,
  });
  await income(1000, TODAY);
  await posted('/api/finance/expenses', {
    date: TODAY, amount: 300, accountId: a, fundId: general.id, categoryId: category('GENERAL-EXP'), paymentMethod: null, payeeSupplierId: null, payeeFamilyId: null,
    payeeText: 'KPROOF', reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null, productionOrderId: null,
  });
  await reversed(await income(70, TODAY));
  await reversed(await income(90, LAST.to));
  await posted('/api/finance/fund-transfers', { date: TODAY, amount: 200, accountId: a, fundId: general.id, toFundId: kitchen.id, reference: null, notes: 'KPROOF' });

  const after = { now: await summary(THIS), last: await summary(LAST) };
  /** What the documents changed in a period: a fund's figures, or the total's. */
  const change = (period, fundId) => {
    const of = (r) => (fundId ? r.funds.find((f) => f.fundId === fundId) : r.total);
    return FIGURES.map((k) => (cents(of(after[period])[k]) - cents(of(before[period])[k])) / 100).join(' ');
  };
  const check = (what, got, wanted) => proof.check(what, got === wanted, `${got} (${FIGURES.join(' ')})`);
  check('this month, General: 1,000 in and 300 out; the transfer (−200) and the late reversal (−90) are «other»', change('now', general.id), '90 1000 300 700 -290 500');
  check('this month, Kitchen: the transfer is not its income', change('now', kitchen.id), '0 0 0 0 200 200');
  check('this month, the total: the transfer is in nothing', change('now'), '90 1000 300 700 -90 700');
  check('last month: its document reversed today is not income; the balance of that day keeps it', change('last', general.id), '0 0 0 0 90 90');

  const [now, last] = [await fromDocuments(THIS), await fromDocuments(LAST)];
  for (const [name, r, sums] of [['this month', after.now, now], ['last month', after.last, last]]) {
    // A fund's figures hold its pockets' (ticket 226), and each pocket is a row of its own too.
    const of = (f, key) => r.funds.filter((x) => x.fundId === f.fundId || x.parentFundId === f.fundId).reduce((n, x) => n + (sums[x.fundId]?.[key] ?? 0), 0);
    const wrong = r.funds.filter((f) => cents(f.income) !== of(f, 'income') || cents(f.expense) !== of(f, 'expense'));
    const missing = Object.keys(sums).filter((id) => !r.funds.some((f) => f.fundId === id));
    proof.check(`${name}: every fund's income and expense are its documents'`, !wrong.length && !missing.length, [...wrong.map((f) => f.fundNameAr), ...missing].join(', ') || `${r.funds.length} funds`);
  }
  return { general, kitchen };
}

// ─── the screen ────────────────────────────────────────────────────────────────────────────────────────────────────
const isSummary = (r) => new URL(r.url()).pathname === '/api/finance/reports/summary' && !new URL(r.url()).searchParams.has('format');

/** Does `act`, and gives the answer the page then got. */
async function answerOf(page, act) {
  const [response] = await Promise.all([page.waitForResponse(isSummary, { timeout: 30000 }), act()]);
  const answer = await response.json();
  // The page keeps the pockets out until «عرض الجيوب» is on.
  const body = { ...answer, funds: answer.funds.filter((f) => !f.parentFundId) };
  await page.locator(VIEW).waitFor({ timeout: 20000 });
  await settled(page);
  return body;
}

/** The tables on screen, a table's rows or a phone's cards: the title, the cells of each row and of the total. */
async function shown(page) {
  const tables = await page.locator(`${VIEW} .ams-table-group__item`).evaluateAll((items) =>
    items.map((item) => {
      const cell = (c) => c.querySelector('.ams-name > *')?.textContent ?? c.textContent;
      const values = (card) => [...card.querySelectorAll('.ams-table-card__value')].map(cell);
      const cards = [...item.querySelectorAll('.ams-table-card')];
      const isTotal = (card) => card.classList.contains('ams-table-card--footer');
      return {
        title: item.querySelector('h3')?.textContent ?? '',
        rows: cards.length ? cards.filter((c) => !isTotal(c)).map(values) : [...item.querySelectorAll('tbody tr')].map((tr) => [...tr.cells].map(cell)),
        total: cards.length ? cards.filter(isTotal).flatMap(values) : [...item.querySelectorAll('tfoot td')].map(cell),
      };
    }));
  return tables.map((t) => ({ title: plain(t.title), rows: t.rows.map((r) => r.map(plain)), total: t.total.map(plain).filter(Boolean) }));
}

/** What the page must show of an answer. */
function wanted(r) {
  const accounts = (place, type, kind, opening, closing) => ({
    title: `أرصدة البنك والخزائن: ${place}`,
    rows: r.accounts.filter((a) => a.type === type).map((a) => [plain(a.nameAr), kind, money(a.opening), money(a.closing)]),
    total: [`إجمالي ${place}`, money(opening), money(closing)],
  });
  const way = !r.loans || cents(r.loans.difference) === 0 ? '' : r.loans.difference > 0 ? ' (المحصَّل أقل من المطلوب)' : ' (المحصَّل أكثر من المطلوب)';
  return [
    {
      title: 'الدخل والمصروف بحسب الصندوق',
      rows: r.funds.map((f) => [plain(f.fundNameAr), ...FIGURES.map((k) => money(f[k]))]),
      total: ['الإجمالي', ...FIGURES.map((k) => money(r.total[k]))],
    },
    accounts('البنك', 'Bank', 'حساب بنكي', r.bankOpening, r.bankClosing),
    accounts('الخزائن', 'Cash', 'خزينة نقدية', r.cashOpening, r.cashClosing),
    ...(r.loans
      ? [{
          title: 'القرض الحسن: المحصَّل من المطلوب',
          rows: [['المطلوب في الفترة', money(r.loans.required)], ['المحصَّل', money(r.loans.collected)], [`الفرق${way}`, money(r.loans.difference)]],
          total: [],
        }]
      : []),
  ];
}

async function matches(s, name, answer) {
  const [got, want] = [await shown(s.page), wanted(answer)];
  const wrong = want.flatMap((t, i) => {
    if (!got[i] || got[i].title !== t.title) return [`«${t.title}» is «${got[i]?.title ?? 'absent'}»`];
    if (!same(got[i].total, t.total)) return [`${t.title}, total: ${got[i].total.join(' | ')} not ${t.total.join(' | ')}`];
    const row = t.rows.findIndex((r, n) => !same(got[i].rows[n], r));
    if (row >= 0) return [`${t.title}: ${got[i].rows[row]?.join(' | ') ?? 'no row'} not ${t.rows[row].join(' | ')}`];
    return got[i].rows.length === t.rows.length || t.rows.length === 0 ? [] : [`${t.title}: ${got[i].rows.length} rows, not ${t.rows.length}`];
  });
  proof.check(`${name}: the tables are the API's figures`, got.length === want.length && !wrong.length, wrong.slice(0, 3).join('; ') || `${want.map((t) => t.rows.length).join(', ')} rows`);
  const notes = plain((await s.page.locator(`${VIEW} [data-testid="report-summary"]`).allInnerTexts()).join(' '));
  proof.check(`${name}: the balances are said to be of the end of the period`, notes.includes(`الأرصدة في نهاية يوم ${dmy(answer.to)}`) && notes.includes(`قبل يوم ${dmy(answer.from)}`), notes.slice(0, 120));
}

async function clean(s, name) {
  const [bad, latin] = [failedCalls(s.net), await latinWords(s.page, 'main')];
  // Against the screen, not `innerWidth`: a phone's browser lays a page that is too wide out on a wider one.
  const wide = (await s.page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))) - s.page.viewportSize().width;
  proof.check(`${name}: no failed call, Arabic only, nothing wider than the screen`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad, latin, wide }));
  await proof.step(s, name, { expectUrl: '/reports' });
  await proof.axe(s, name);
  if (shots) await s.page.screenshot({ path: `${shots}/finsum-${name.replace(/[^\w]+/g, '-')}.png`, fullPage: true });
}

/** From «التقارير» to the report, as a person does. */
async function openFromList(s, name) {
  const { page } = s;
  await visit(page, '/reports?m=finance');
  await page.locator('[data-catalog-ready]').waitFor({ timeout: 20000 });
  const cards = await page.$$eval('.rcat__section .rcat__card', (els) => els.map((e) => e.getAttribute('data-report')));
  proof.check(`${name}: the first finance report`, cards[0] === 'summary', cards.slice(0, 3).join(' '));
  return answerOf(page, () => page.locator('.rcat__card[data-report="summary"]').first().click());
}

async function periods(s, name) {
  const { page } = s;
  const asked = [];
  const note = (r) => isSummary(r) && asked.push(r.url());
  page.on('request', note);
  const last = await answerOf(page, () => page.locator('[data-testid="report-preset"] [data-segment="lastMonth"]').click());
  page.off('request', note);
  proof.check(`${name}: a ready period is one request, for last month`, asked.length === 1 && last.from === LAST.from && last.to === LAST.to, `${asked.length}: ${last.from} – ${last.to}`);
  await matches(s, `${name}, last month`, last);
  const from = shift(LAST.from, 4);
  const own = await answerOf(page, () => fillDate(page.locator('[data-filter="from"]'), from));
  const marked = await page.locator('[data-testid="report-preset"] [aria-checked="true"]').count();
  proof.check(`${name}: dates of one's own, no ready period marked; the loans follow any period`, own.from === from && own.to === LAST.to && marked === 0 && !!own.loans, `${own.from} – ${own.to}, marked ${marked}`);
  await matches(s, `${name}, own dates`, own);
}

async function fundWindow(s, name, answer) {
  const { page } = s;
  await page.locator(`${VIEW} .ams-name .ams-opener`).first().click();
  const win = page.locator('[data-testid="drawer-window"]').filter({ hasText: answer.funds[0].fundNameAr }).first();
  const opened = await win.waitFor({ timeout: 15000 }).then(() => true, () => false);
  await settled(page);
  await proof.step(s, `${name}: a fund's window`);
  await page.keyboard.press('Escape');
  await win.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  proof.check(`${name}: a fund's name opens its window`, opened, answer.funds[0].fundNameAr);
}

async function csv(s, name, answer) {
  const { page } = s;
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByTestId('report-csv').click()]);
  const text = readFileSync(await download.path(), 'utf8');
  const missing = [...answer.funds.map((f) => f.fundNameAr), ...answer.accounts.map((a) => a.number)].filter((x) => !text.includes(x));
  proof.check(`${name}: «تصدير CSV» has every fund and account`, text.startsWith('\ufeff') && !missing.length, missing.slice(0, 3).join(', ') || download.suggestedFilename());
}

async function paper(s, name, answer) {
  const { page } = s;
  await page.evaluate(() => {
    window.__printed = 0;
    window.print = () => (window.__printed += 1);
  });
  await page.getByRole('button', { name: 'طباعة', exact: true }).click();
  await page.waitForFunction(() => window.__printed === 1, null, { timeout: 10000 }).catch(() => {});
  await page.emulateMedia({ media: 'print' });
  const on = await page.evaluate((view) => {
    const visible = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
    const seen = (selector) => [...document.querySelectorAll(selector)].filter(visible);
    // On paper a title that sorts has no box of its own, only its text.
    const drawn = (text) => {
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      return range.getBoundingClientRect().width > 0;
    };
    // A sorted column's title and a record's name are buttons on screen and plain words on paper.
    const pressed = seen('button, a').filter((b) => !b.matches('.ams-sort, .ams-name .ams-opener'));
    return {
      printed: window.__printed,
      tables: seen(`${view} table`).length,
      titles: [...document.querySelectorAll(`${view} th`)].every((th) => !th.querySelector('button') || drawn(th.querySelector('.ams-sort')?.firstChild)),
      names: seen(`${view} tbody td:first-child .ams-name`).length,
      notes: seen(`${view} [data-testid="report-summary"]`).length,
      heading: seen('.ams-print__title').length,
      buttons: pressed.map((b) => b.textContent.trim()).slice(0, 5),
      controls: seen('input, select, [data-testid="report-preset"]').length,
    };
  }, VIEW);
  if (shots) await page.pdf({ path: `${shots}/finsum-paper.pdf`, format: 'A4', printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  // A table with no row says so in words, in the place of the table.
  const ok = on.printed === 1 && on.tables === wanted(answer).filter((t) => t.rows.length).length && on.titles && on.names === answer.funds.length + answer.accounts.length
    && on.notes >= 3 && on.heading === 1 && !on.buttons.length && on.controls === 0;
  proof.check(`${name}: the paper has the tables with their titles and names, and nothing to press`, ok, JSON.stringify(on));
}

async function admin(browser) {
  const s = await login(browser, 'Admin');
  const name = 'Admin desktop';
  const answer = await openFromList(s, name);
  proof.check(`${name}: opens on this month up to today`, answer.from === THIS.from && answer.to === THIS.to, `${answer.from} – ${answer.to}`);
  proof.check(`${name}: the loans are there`, !!answer.loans && cents(answer.loans.difference) === cents(answer.loans.required) - cents(answer.loans.collected), JSON.stringify(answer.loans));
  await matches(s, name, answer);
  proof.check(`${name}: no chart`, (await s.page.locator(`${VIEW} :is(canvas, ams-bar-chart, ams-line-chart)`).count()) === 0);
  await clean(s, name);
  await fundWindow(s, name, answer);
  await csv(s, name, answer);
  await paper(s, name, answer);
  await periods(s, name);
  proof.check(`${name}: no failed call to the end`, !failedCalls(s.net).length, failedCalls(s.net).join(', '));
  await s.context.close();
}

async function phone(browser) {
  const s = await login(browser, 'Admin', { viewport: { width: 390, height: 844 }, touch: true });
  const name = 'Admin phone';
  await matches(s, name, await openFromList(s, name));
  await clean(s, name);
  await s.context.close();
}

async function limited(browser, { general, kitchen }) {
  const s = await login(browser, 'KitchenAccountant');
  const name = 'kitchen accountant';
  const answer = await openFromList(s, name);
  proof.check(`${name}: the Kitchen fund only, and no loans`, same(answer.funds.map((f) => f.fundId), [kitchen.id]) && answer.loans === null, `${answer.funds.map((f) => f.fundNameAr).join(', ')}, loans ${JSON.stringify(answer.loans)}`);
  await matches(s, name, answer);
  const text = await s.page.locator('ams-report-shell').innerText();
  proof.check(`${name}: the General fund is named nowhere`, !text.includes(general.nameAr), general.nameAr);
  await clean(s, name);
  await s.context.close();
}

const browser = await launch();
try {
  const data = await documents();
  // Before that user signs in: a permission reaches the token at the next sign-in.
  const fin = await finlib();
  const token = await tokenFor('admin@local');
  await fin.scopeKitchenAccountant(token, await fin.ensureUser(token, 'kproof.kitchenaccountant'));
  // They only read, so they run side by side; one that stops does not stop the others.
  await Promise.all([admin(browser), phone(browser), limited(browser, data)].map((part, i) =>
    part.catch((e) => {
      proof.fail(`${['desktop', 'phone', 'limited user'][i]} aborted: ${e.message.split('\n')[0]}`);
      log(e.stack);
    })));
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
