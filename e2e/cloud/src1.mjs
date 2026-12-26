// «المصدر» on every finance document (ticket 136): live web proof, through the real /login, on desktop and phone at once.
//   Data: KPROOF-SRC1 {tag} through the API (UTF-8 from node; nothing deleted): one posted income (Manual), one loan's payout and
//   one collection on it (Loans). The other four sources are made by the API's own src1 proof; here their filter is compared
//   with the API whatever the count, and a source with no document is said plainly as NOT PROVEN.
//   1  the register's row says «إدخال يدوي» / «القرض الحسن», and so does the document's window
//   2  each of the six sources: the rows all have it, the total is the API's, the address keeps it, no document of another source
//   3  a reload keeps the source; so does choosing one on page 2 (back on page 1); «مسح التصفية» and the view «كل الحركات» clear it
//   4  a saved view keeps the source (desktop)
//   5  «سجل المستندات»: the column after «يحتاج مراجعة», the filter, the total = the API's; the CSV asks for the source and says it
//   6  the table is no wider than its place at 1100 and 1440, and the page never scrolls sideways
//   Every session: no failed call (≥ 400), no GUID, no Latin outside dir="ltr", no foreign date.
//
//   AMS_TEST_PASSWORD=… [AMS_API_DIR=…] [AMS_CHROMIUM_PATH=…] node e2e/cloud/src1.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { must, tokenFor } from './api.mjs';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, readUntil, settled, visit } from './login.mjs';
import { fundedAccount, loanWorld, newTag, payOut, registerLoan, today } from './r2lib.mjs';

const proof = new Proof('src1');
const TAG = newTag('SRC1');
const FM = 'FinanceManager';
/** Twin of `transactionSource` in enum-labels.ts and of FinanceEnumLabels.cs, written out here on purpose. */
const SOURCES = {
  Inventory: 'المخزن', Kitchen: 'المطبخ', Needs: 'احتياجات الأسر', Sponsorships: 'الكفالات', Loans: 'القرض الحسن', Manual: 'إدخال يدوي',
};
const OPTIONS = ['كل المصادر', ...Object.values(SOURCES)].join('|');
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const flat = (text) => plainText(text).replace(/\s+/g, ' ').trim();
const params = (page) => new URL(page.url()).searchParams;

/** What the rows on screen say under `label`, whether they are a table's or cards. */
const column = (page, scope, label) =>
  page.locator(scope).first().evaluate((root, title) => {
    const text = (e) => (e?.textContent ?? '').replace(/[↕↑↓]/g, '').replace(/\s+/g, ' ').trim();
    const heads = [...root.querySelectorAll('thead th')].map(text);
    if (heads.length) return [...root.querySelectorAll('tbody tr')].map((r) => text(r.children[heads.indexOf(title)]));
    return [...root.querySelectorAll('.ams-table-card:not(.ams-table-card--footer)')].map((card) => {
      const field = [...card.querySelectorAll('.ams-table-card__field')].find((f) => text(f.querySelector('.ams-table-card__label')) === title);
      return field ? text(field.querySelector('.ams-table-card__value')) : 'لا خانة';
    });
  }, label);

/** The session's last answered list call that is not a view's count (`size=1`). */
const lastList = (s) => {
  const call = s.net.filter((c) => c.path.startsWith('/api/finance/transactions?') && new URLSearchParams(c.path.split('?')[1]).get('size') !== '1').at(-1);
  return new URLSearchParams(call?.path.split('?')[1] ?? '');
};

const REGISTER = '[data-testid="transactions-table"]';
/** The list's total as the page shows it: the pager's, or the rows themselves when they fit one page. */
async function shownTotal(page) {
  const summary = page.locator(`${REGISTER} .ams-pager__summary`);
  if (await summary.count()) return Number(flat(await summary.innerText()).replace(/,/g, '').match(/\d+/g)?.at(-1));
  return page.locator(`${REGISTER} [data-row-id]`).count();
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

/** Runs `act` on the register's filters: open on the page, or in the phone's sheet, which is closed after it. */
async function inFilters(s, phone, act) {
  const { page } = s;
  if (!(await tid(page, 'register-filters').count())) await tid(page, 'filters-toggle').click();
  await tid(page, 'register-filters').waitFor();
  if (phone) await tid(page, 'register-filters').locator('[data-testid="phone-filters-open"]').click();
  await act(tid(page, 'source-filter').locator('select'));
  if (phone) await tid(page, 'phone-filters-done').click();
  await settled(page);
}
const choose = (s, phone, source) => inFilters(s, phone, (select) => select.selectOption(source));

// ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** One document of each of the two sources made here: { Manual, Loans, collection }, as the API gives them. */
async function makeDocuments() {
  const account = await fundedAccount(TAG, { amount: 30000 });
  const gift = (await must(FM, 'GET', `/api/finance/transactions?accountId=${account}&page=1&size=20`)).items;
  proof.check('data: the account has its one income', gift.length === 1, `${gift.length}`);
  const { loan } = await registerLoan(FM, await loanWorld(TAG), { name: `KPROOF-مستفيد ${TAG}` });
  const payout = await payOut(FM, loan, account);
  const collection = await must(FM, 'POST', `/api/finance/loans/${loan}/collections`, { date: today(), amount: 900, accountId: account, method: null, notes: `KPROOF ${TAG}` });
  const read = (id) => must('Admin', 'GET', `/api/finance/transactions/${id}`);
  const docs = { Manual: await read(gift[0].id), Loans: await read(payout.transactionId), collection: await read(collection.transactionId) };
  proof.check('data: the API says where each came from', docs.Manual.source === 'Manual' && docs.Loans.source === 'Loans' && docs.collection.source === 'Loans',
    `${docs.Manual.source}, ${docs.Loans.source}, ${docs.collection.source}`);
  return docs;
}

// ─── the steps ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** 1: the row and the window of one document. */
async function rowAndWindow(s, name, source, d) {
  const { page } = s;
  await visit(page, `/finance/transactions?tab=register&search=${d.number}`);
  await settled(page);
  const said = await column(page, REGISTER, 'المصدر');
  proof.check(`${name}: the row of ${d.number} says «${SOURCES[source]}»`, said.length > 0 && said.every((t) => t === SOURCES[source]), said.join('، '));
  await clean(s, `${name} row ${source}`);
  await page.locator(`${REGISTER} [data-row-id="${d.id}"] .frd-title`).click();
  // Ticket 148: the source is in the one line under the path of the money, at every width.
  const line = tid(page, 'transaction-detail');
  await line.waitFor({ timeout: 10000 });
  await settled(page);
  proof.check(`${name}: its window says it too`, flat(await line.innerText()).includes(`المصدر: ${SOURCES[source]}`), flat(await line.innerText()));
  await clean(s, `${name} window ${source}`);
}

/** 2: every source against the API, under the fund the page itself asks for. */
async function everySource(s, name, phone) {
  const { page } = s;
  await visit(page, '/finance/transactions?tab=register');
  await settled(page);
  await inFilters(s, phone, async (select) => {
    const options = (await select.locator('option').allTextContents()).map(flat).join('|');
    proof.check(`${name}: the filter offers the six sources`, options === OPTIONS, options);
  });
  const all = await shownTotal(page);
  let sum = 0;
  for (const [source, label] of Object.entries(SOURCES)) {
    await choose(s, phone, source);
    const sent = lastList(s);
    const fund = sent.get('fundId');
    const { totalCount } = await must('Admin', 'GET', `/api/finance/transactions?source=${source}&page=1&size=1${fund ? `&fundId=${fund}` : ''}`);
    const total = await readUntil(() => shownTotal(page), (n) => n === totalCount);
    proof.check(`${name}: «${label}» asks for it and shows the API's total`, sent.get('source') === source && total === totalCount, `asked ${sent.get('source')}, page ${total}, API ${totalCount}`);
    proof.check(`${name}: «${label}» is in the address`, params(page).get('source') === source, page.url());
    if (totalCount) {
      const said = [...new Set(await column(page, REGISTER, 'المصدر'))];
      proof.check(`${name}: every row says «${label}»`, said.length === 1 && said[0] === label, said.join('، '));
    } else {
      log(`NOT PROVEN ${name}: no document of «${label}» here, so only its empty list was seen (run the API's src1 proof first)`);
    }
    await clean(s, `${name} source ${source}`);
    sum += totalCount;
  }
  proof.check(`${name}: the six add up to every document`, sum === all, `${sum}/${all}`);
}

/** 3: the address after a reload, a choice made on page 2, and the two ways to clear. */
async function address(s, name, phone) {
  const { page } = s;
  await choose(s, phone, 'Loans');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await settled(page);
  const said = [...new Set(await column(page, REGISTER, 'المصدر'))];
  proof.check(`${name}: a reload keeps the source`, params(page).get('source') === 'Loans' && said.length === 1 && said[0] === SOURCES.Loans, `${page.url()} ${said.join('، ')}`);
  await page.screenshot({ path: join(OUT, `src1-register-${name}.png`) });

  await inFilters(s, phone, () => undefined);
  await tid(page, 'register-filters').locator('xpath=..').getByRole('button', { name: 'مسح التصفية' }).click();
  await settled(page);
  proof.check(`${name}: «مسح التصفية» clears it`, !params(page).has('source') && !lastList(s).has('source'), page.url());

  await visit(page, '/finance/transactions?tab=register&page=2');
  await settled(page);
  if (params(page).get('page') === '2') {
    await choose(s, phone, 'Loans');
    proof.check(`${name}: chosen on page 2, it stays in the address, on page 1`, params(page).get('source') === 'Loans' && !params(page).has('page') && lastList(s).get('page') === '1', page.url());
  } else {
    log(`NOT PROVEN ${name}: the register has one page, so a choice made on page 2 was not seen`);
    await choose(s, phone, 'Loans');
  }
  await page.locator('[data-view="all"]').click();
  await settled(page);
  proof.check(`${name}: the view «كل الحركات» clears it`, !params(page).has('source') && !lastList(s).has('source'), page.url());
  await clean(s, `${name} address`);
}

/** 4: a view of one's own. It lives in this session's browser only. */
async function savedView(s, name) {
  const { page } = s;
  await choose(s, false, 'Manual');
  await tid(page, 'view-save').click();
  await tid(page, 'view-name-dialog').locator('input').first().fill(`KPROOF-عرض ${TAG}`);
  await tid(page, 'view-name-dialog').locator('[data-testid="dialog-save"]').click();
  await settled(page);
  await page.locator('[data-view="all"]').click();
  await settled(page);
  const own = page.locator('.ams-views__view', { hasText: `KPROOF-عرض ${TAG}` });
  await own.click();
  await settled(page);
  const total = await shownTotal(page);
  const count = Number(flat(await own.locator('[data-testid="view-count"]').innerText()));
  proof.check(`${name}: a saved view brings the source back, and its count is the list's`, params(page).get('source') === 'Manual' && lastList(s).get('source') === 'Manual' && count === total, `${page.url()}, chip ${count}, list ${total}`);
  await clean(s, `${name} saved view`);
}

/** 5: the documents report. */
async function register(s, name, phone) {
  const { page } = s;
  const from = `${today().slice(0, 7)}-01`;
  await visit(page, `/reports?m=finance&r=register&f.from=${from}&f.to=${today()}&f.fundId=`);
  await settled(page);
  const view = '[data-testid="report-view"]';
  if (!phone) {
    const titles = (await page.locator(`${view} thead th`).allInnerTexts()).map((t) => flat(t).replace(/[↕↑↓]/g, '').trim());
    proof.check(`${name}: the report has «المصدر» after «يحتاج مراجعة»`, titles.indexOf('المصدر') === titles.indexOf('يحتاج مراجعة') + 1 && titles.includes('يحتاج مراجعة'), titles.join('، '));
  }
  if (phone) await tid(page, 'report-filters').locator('[data-testid="phone-filters-open"]').click();
  const select = page.locator('[data-filter="source"] select');
  const options = (await select.locator('option').allTextContents()).map(flat).join('|');
  proof.check(`${name}: the report's filter offers the six sources`, options === OPTIONS, options);
  await select.selectOption('Loans');
  if (phone) await tid(page, 'phone-filters-done').click();
  await settled(page);
  const { totalCount } = await must('Admin', 'GET', `/api/finance/reports/register?from=${from}&to=${today()}&source=Loans&page=1&size=1`);
  const metric = async () => Number(flat(await page.locator(`${view} .ams-metric__value`).first().innerText()).replace(/,/g, ''));
  const total = await readUntil(metric, (n) => n === totalCount);
  const said = [...new Set(await column(page, view, 'المصدر'))];
  proof.check(`${name}: the report shows the loans' documents only, as many as the API`, params(page).get('f.source') === 'Loans' && total === totalCount && total > 0 && said.length === 1 && said[0] === SOURCES.Loans,
    `page ${total}, API ${totalCount}, ${said.join('، ')}`);
  await clean(s, `${name} report`);
  await page.screenshot({ path: join(OUT, `src1-report-${name}.png`) });
  if (phone) return;

  const [download] = await Promise.all([page.waitForEvent('download'), tid(page, 'report-csv').click()]);
  const [head, ...rows] = readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const asked = s.net.filter((c) => c.path.includes('/reports/register?') && c.path.includes('format=csv')).at(-1)?.path ?? '';
  const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1] ?? m[2]);
  const at = cells(head).indexOf('المصدر');
  proof.check(`${name}: the CSV is asked for the source and says it on every line`,
    asked.includes('source=Loans') && at > 0 && cells(head)[at - 1] === 'يحتاج مراجعة' && rows.length === totalCount && rows.every((r) => cells(r)[at] === SOURCES.Loans), `${rows.length} lines, ${cells(head).join('، ')}`);
}

/** 6: the register's table in its place, at the narrowest width that still shows a table and at the usual one. */
async function widths(s, name) {
  const { page } = s;
  await visit(page, '/finance/transactions?tab=register');
  await settled(page);
  for (const width of [1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(350);
    const { sw, cw } = await page.locator(`${REGISTER} .ams-tablewrap`).evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
    proof.check(`${name} @${width}: the table is no wider than its place`, sw <= cw, `${sw}/${cw}`);
    await clean(s, `${name} @${width}`);
    await page.screenshot({ path: join(OUT, `src1-register-${width}.png`) });
  }
}

async function walk(s, docs, name) {
  const phone = name === 'phone';
  try {
    await rowAndWindow(s, name, 'Manual', docs.Manual);
    await rowAndWindow(s, name, 'Loans', docs.Loans);
    await everySource(s, name, phone);
    await address(s, name, phone);
    if (!phone) await savedView(s, name);
    await register(s, name, phone);
    if (!phone) await widths(s, name);
  } catch (e) {
    proof.fail(`${name} threw: ${e.stack ?? e}`);
  } finally {
    await s.context.close();
  }
}

const browser = await launch();
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  for (const role of ['admin@local', 'Admin', FM]) await tokenFor(role);
  const docs = await makeDocuments();
  log(`data ${TAG}: ${docs.Manual.number}, ${docs.Loans.number}, ${docs.collection.number}`);
  const desktop = await login(browser, 'Admin');
  const phone = await login(browser, 'Admin', { viewport: { width: 390, height: 844 }, touch: true });
  await Promise.all([walk(desktop, docs, 'desktop'), walk(phone, docs, 'phone')]);
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
