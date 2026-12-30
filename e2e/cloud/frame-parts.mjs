// Linux cloud container only. association_docs#254: the shared parts on the page frame, used as a person uses them, on the built app with
// made-up answers: no server and no data. What a page looks like as it stands is measured by `rules.mjs`; here is what takes a press or
// two pages to see: the rows that fit, more rows, the folded side list, «عرض الكل», the same room while loading, a table that turns
// into cards, and paper.
//   npm run build && node e2e/cloud/frame-parts.mjs [folder of the build]      (ONLY=<words> runs the checks whose name has them;
//   python3 with pypdf reads the PDF)
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as catalog from '../../src/app/core/permissions/permissions.ts';
import { sideBySide } from './fitlib.mjs';
import { pagesOf, times } from './pdf-text.mjs';
import { context, launch, newPage, open, resize, settle, thrown } from './rules/browser.mjs';
import { DESIGN_SYSTEM, menuPages, OTHER_PAGES } from './rules/pages.mjs';
import { SIZES, sizeName } from './rules/run.mjs';
import { everyPermission, serve } from './rules/server.mjs';
import { readShapes } from './rules/shapes.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '');
const app = { root: process.argv[2] ?? join(root, 'dist/association_web/browser'), shapes: readShapes(root, join(root, 'e2e/cloud/out/rules-shapes.json')), permissions: everyPermission(catalog) };
const PATHS = new Map([...DESIGN_SYSTEM, ...menuPages(), ...OTHER_PAGES].map((p) => [p.id, p.path]));
const [WIDE, LAPTOP, SMALL] = SIZES;

const faults = [];
const browser = await launch();
const servers = {};
const contexts = {};
for (const state of ['much', 'loading', 'failed']) {
  servers[state] = await serve({ ...app, state });
  contexts[state] = await context(browser, { hold: state === 'loading' });
  await contexts[state].addInitScript(() => (window.print = () => (window.printed = true)));
}

/** Opens a page of the check's list in a window, does something on it, and closes it. `say` notes a fault. */
async function on(id, size, where, act, state = 'much') {
  const page = await newPage(contexts[state]);
  const say = (fault) => faults.push(`${where}: ${fault}`);
  try {
    await resize(page, size);
    if (!(await open(page, servers[state].url + PATHS.get(id)))) say('the page never came to rest');
    const seen = await act(page, say);
    for (const t of await thrown(page)) say(`the page ${t}`);
    return seen;
  } finally {
    await page.close();
  }
}

/** The rows of the page's table, or its cards: how many there are, how many are whole in sight, and their heights. */
const rows = (page) =>
  page.evaluate(() => {
    const all = [...document.querySelectorAll('main [data-row-id]')];
    let area = all[0].parentElement;
    while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement;
    const box = area.getBoundingClientRect();
    const title = document.querySelector('main thead th')?.getBoundingClientRect();
    const from = title?.bottom ?? box.top;
    const at = all.map((r) => r.getBoundingClientRect());
    return {
      count: all.length, table: !!title, whole: at.filter((r) => r.top >= from - 1 && r.bottom <= box.bottom + 1).length, room: box.bottom - from,
      heights: [...new Set(at.map((r) => Math.round(r.height)))], titles: title ? Math.round(title.top - box.top) : 0, moves: area.scrollHeight - area.clientHeight,
    };
  });

/** A table that is the list: the rows that fit, all of one height; with more asked for, they scroll under their titles. */
const list = (id, size) => (where) =>
  on(id, size, where, async (page, say) => {
    const fit = await rows(page);
    if (fit.heights.length !== 1) say(`rows of ${fit.heights.join(' and ')}px`);
    if (fit.count !== Math.max(5, fit.whole)) say(`${fit.count} rows shown, ${fit.whole} of them in sight`);
    if (Math.floor((fit.room + 1) / fit.heights[0]) > fit.count) say(`${fit.count} rows where ${Math.floor(fit.room / fit.heights[0])} fit`);
    if (!fit.table || size.width <= 560) return;
    await page.getByTestId('pager-size').selectOption('20');
    await settle(page);
    await page.evaluate(() => document.querySelector('main [data-row-id]:last-child').scrollIntoView({ block: 'end' }));
    const more = await rows(page);
    if (more.count !== 20 || more.moves < 100) say(`20 rows asked for: ${more.count} shown, and they move by ${more.moves}px`);
    if (more.titles !== 0) say(`20 rows asked for: the column titles left their place by ${more.titles}px`);
  });

/** The page has a menu of what it can create, and the list a button of its own: one of them is the main one. */
const oneMain = (where) =>
  on('kmeals.waste', LAPTOP, where, async (page, say) => {
    const looks = await page.evaluate(() => ['main ams-menu-button button', 'main .ams-main button'].map((q) => getComputedStyle(document.querySelector(q)).backgroundColor));
    if (looks[0] === looks[1]) say('two main buttons');
  });

/** The side list: whole beside the content, or one button when the window is too short for it. Never a scrolling area of its own. */
const side = (where) =>
  on('settings.password-policy', LAPTOP, where, async (page, say) => {
    const nav = page.getByTestId('section-list');
    const beside = await page.evaluate(() => {
      const [a, b] = ['[data-testid="section-list"]', '[data-testid="password-policy-form"]'].map((q) => document.querySelector(q).getBoundingClientRect());
      return a.left >= b.right && Math.abs(a.top - b.top) < 24;
    });
    if (!beside) say('the list is not beside the section');
    await resize(page, { width: 1440, height: 300 });
    await settle(page);
    if (await nav.count()) say('a window too short for the list still shows it');
    const fold = page.getByTestId('side-fold');
    if (!(await fold.innerText()).includes('كلمة المرور')) say('the button does not name the section on screen');
    await fold.click();
    await settle(page);
    if ((await nav.locator('[data-side-tab]').count()) !== 4) say('the button does not open the list');
    await page.keyboard.press('Escape');
    await nav.waitFor({ state: 'detached', timeout: 3000 }).catch(() => say('Escape does not close the list'));
    await fold.click();
    await nav.locator('[data-tab-id="modules"]').click();
    await settle(page);
    if (!page.url().includes('s=modules')) say(`a section of the list opened ${page.url()}`);
  });

/** A home shows the tasks that fit; «عرض الكل» shows them all, and then the content scrolls. */
const home = (where) =>
  on('ktoday.now', SMALL, where, async (page, say) => {
    const seen = () => page.locator('[data-attention-id]').evaluateAll((r) => ({ all: r.length, shown: r.filter((e) => e.checkVisibility()).length }));
    const before = await seen();
    if (before.shown < 1 || before.shown >= before.all) say(`${before.shown} of ${before.all} tasks on a small laptop`);
    if (await page.getByTestId('home-more').count()) say('says how many tasks are shown while it shows fewer');
    await page.getByTestId('home-tasks-all').locator('button').click();
    await settle(page);
    const after = await seen();
    if (after.shown !== after.all) say(`«عرض الكل» shows ${after.shown} of ${after.all}`);
    if (await page.getByTestId('home-tasks-all').count()) say('«عرض الكل» is still there with every task on screen');
  });

/** Loading and failure stand in the same box as the rows. */
const sameRoom = (id) => async (where) => {
  const box = (state) => on(id, LAPTOP, `${where}, ${state}`, (page) => page.locator('main .ams-list__card').first().evaluate((e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom].map(Math.round).join(' to '); }), state);
  const [much, loading, failed] = await Promise.all(['much', 'loading', 'failed'].map(box));
  if (loading !== much) faults.push(`${where}: the list is at ${loading}px while it loads and at ${much}px after`);
  if (failed !== much) faults.push(`${where}: the list is at ${failed}px after a failure and at ${much}px with rows`);
};

/** A window right at the least height a frame needs comes to rest: it does not go to and fro between its two layouts. */
const limit = (where) =>
  on('ksupply.store', SMALL, where, async (page, say) => {
    const looks = new Set();
    for (let height = 550; height >= 430; height -= 6) {
      await resize(page, { width: 1366, height });
      if (!(await settle(page, { most: 1500 }))) say(`never comes to rest in a window of ${height}px`);
      looks.add(await page.evaluate(() => document.querySelector('.ams-frame').classList.contains('ams-frame--tight')));
    }
    if (looks.size !== 2) say('the limit is not among these heights any more: change them');
  });

/** A table with less room than it needs is cards, whatever the window's width, and a table again with enough. */
const cards = (where) =>
  on('design-system', WIDE, where, async (page, say) => {
    const part = page.locator('[data-testid="ds-table"] ams-table');
    const isTable = async (width) => {
      await part.evaluate((e, w) => (e.style.width = w), width);
      await settle(page);
      return part.evaluate((e) => ({ table: !!e.querySelector('table'), out: e.scrollWidth - e.clientWidth }));
    };
    const narrow = await isTable('300px');
    await isTable('700px');
    // The table comes back in a few rounds of drawing (whole, then with closer columns): wait for it, not for the first rest.
    await part.locator('table').waitFor({ timeout: 3000 }).catch(() => {});
    const wide = await isTable('700px');
    if (narrow.table || narrow.out > 0) say(`in 300px it is ${narrow.table ? 'still a table' : 'cards'}, ${narrow.out}px too wide`);
    if (!wide.table) say('with 700px again it stays cards');
  });

/** Paper has no window: the report prints every row, over as many pages as it needs, as wide as the sheet. */
const paper = (where) =>
  on('report', LAPTOP, where, async (page, say) => {
    await page.getByRole('button', { name: 'طباعة' }).click();
    await page.waitForFunction(() => window.printed, null, { timeout: 30000 });
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 700, height: 1000 });
    const seen = await page.evaluate(() => {
      const sheet = document.querySelector('.ams-print');
      const cutBy = [];
      for (let up = sheet.parentElement; up; up = up.parentElement) if (getComputedStyle(up).overflowY !== 'visible') cutBy.push(up.className || up.tagName);
      const r = sheet.getBoundingClientRect();
      return { rows: sheet.querySelectorAll('tbody tr').length, height: r.height, top: r.top + scrollY, width: r.width, page: document.documentElement.scrollHeight, cutBy, title: sheet.querySelector('.ams-print__title')?.checkVisibility() };
    });
    if (seen.rows < 600) say(`${seen.rows} rows on paper`);
    if (seen.cutBy.length) say(`the paper is cut by ${seen.cutBy.join(', ')}`);
    if (seen.top > 1 || Math.abs(seen.width - 700) > 1) say(`the paper starts at ${seen.top}px and is ${seen.width}px wide`);
    if (seen.page < seen.height - 1) say(`the paper is ${seen.height}px and the document only ${seen.page}px`);
    if (!seen.title) say('the paper has no title');
  });

/** What the page is at the moment the browser takes the paper, which waits for no redraw: a table and not cards on a phone too, no column of
 * buttons, and the figures of a report with it. */
const atPrint = (id, size, sheet) => (where) =>
  on(id, size, where, async (page, say) => {
    // After the app's own listener: what it has not drawn by now does not reach the paper.
    await page.evaluate((q) => addEventListener('beforeprint', () => {
      const paper = document.querySelector(q);
      window.onPaper = { tables: paper.querySelectorAll('table').length, cards: paper.querySelectorAll('.ams-table-cards, table.ams-cards').length, figures: !!paper.querySelector('.rshell__metrics'), titles: [...paper.querySelectorAll('thead th')].map((t) => t.textContent.trim()) };
    }), sheet);
    await page.pdf({ format: 'A4' });
    const seen = await page.evaluate(() => window.onPaper);
    if (!seen.tables || seen.cards) say(`${seen.tables} tables and ${seen.cards} lists of cards on paper`);
    if (seen.titles.includes('الإجراء')) say('the paper has a column of buttons');
    if (id.startsWith('report') && !seen.figures) say('the figures of the report are not on the paper');
  });

/** A table longer than its page says its column titles again on the next one: those that sort it, which are buttons, and the plain ones. */
const titlesOnEveryPage = (id) => (where) =>
  on(id, LAPTOP, where, async (page, say) => {
    await page.getByRole('button', { name: 'طباعة' }).click();
    await page.waitForFunction(() => window.printed, null, { timeout: 30000 });
    await page.emulateMedia({ media: 'print' });
    await settle(page);
    const titles = await page.evaluate(() => [...document.querySelectorAll('.ams-print thead th')].map((th) => (th.querySelector('.ams-sort')?.firstChild ?? th).textContent.trim()));
    const sheets = await pagesOf(await page.pdf({ format: 'A4', preferCSSPageSize: true }));
    if (sheets.length < 2) say('is on one page, so no title is said again');
    if (!titles.length || titles.some((t) => !t)) say(`its titles are «${titles.join('», «')}»`);
    // Word by word, since a title of two words may take two lines, and as many times as the titles have it: one title does not stand for another.
    const rows = sheets.map((text, i) => ({ text, page: i + 1 })).filter(({ text }) => /REC-\d/.test(text));
    for (const word of new Set(titles.flatMap((t) => t.split(/\s+/)))) {
      const without = rows.filter(({ text }) => times(text, word) < times(titles.join(' '), word));
      if (without.length) say(`«${word}» of the titles is not on ${without.length} of ${rows.length} pages, the first of them page ${without[0].page}`);
    }
  });

const LISTS = ['ksupply.store', 'kmeals.waste'];
const checks = [
  ['a report on paper', paper],
  ['the titles of a report on every page of paper', titlesOnEveryPage('report')],
  ['the titles of the stock ledger on every page of paper', titlesOnEveryPage('report-movements')],
  ['a finance report as it is printed', atPrint('report-finance', LAPTOP, '.ams-print')],
  ['a finance report as a phone prints it', atPrint('report-finance', SIZES.at(-1), '.ams-print')],
  ['a kitchen order as a phone prints it', atPrint('kitchen-order', SIZES.at(-1), '.ams-print')],
  ...LISTS.flatMap((id) => SIZES.map((size) => [`the list ${id}, ${sizeName(size)}`, list(id, size)])),
  ...[...LISTS, 'bens.list'].map((id) => [`the list ${id}, loading and failed`, sameRoom(id)]),
  ['one main button beside the page\'s menu', oneMain],
  ['the side list of «الإعدادات»', side],
  ['the home «المطبخ»', home],
  ['a table with little room', cards],
  ['a window at the least height', limit],
].filter(([name]) => !process.env.ONLY || name.includes(process.env.ONLY));
try {
  await sideBySide(checks, async ([where, run]) => {
    try {
      await run(where);
    } catch (e) {
      faults.push(`${where}: the proof stopped: ${e.message.split('\n')[0]}`);
    }
  });
} finally {
  await browser.close();
  for (const s of Object.values(servers)) s.close();
}
for (const f of faults) console.log(`  - ${f}`);
console.log(faults.length ? `${faults.length} faults in ${checks.length} checks` : `${checks.length} checks: the shared parts hold on the page frame`);
if (faults.length) process.exitCode = 1;
