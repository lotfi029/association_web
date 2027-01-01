// «ملخص المطبخ», the kitchen's first report (association_docs#102): its live proof, through the real /login. Nothing is saved.
//   1. As Admin, KitchenManager and Cook, on a desktop and a phone: «التقارير» lists the summary first under «المطبخ», and it opens with
//      its nine sections, no chart, no failed call, no visible id, no Latin word and nothing wider than the screen.
//   2. Money is the reader's only with `Kitchen.Costing.View`; every sum is «—» without it.
//   3. The first name of every column that opens a record opens it: a window over the report, or the record's page.
//   4. A ready period is one request; the days shown are the ones the API answered for.
//   5. «تصدير Excel» gives a file and «طباعة» prints; without the export permission the button is not there.
//   6. The table of the batches near their end leads to «صلاحية الوجبات», for who may open it.
//   7. The old address of the insights opens the report, and «المطبخ» still shows what waits with no insight on it.
//   node e2e/cloud/krep.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { foreignDates, latinWords, launch, log, login, Proof, settled, tokenClaims, visibleGuids, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('krep');
const REPORT = '/reports?m=kitchen&r=overview';
const SECTIONS = ['notes', 'produced', 'cost', 'received', 'waste', 'spent', 'held', 'stuck', 'sponsors'];
const PHONE = { viewport: { width: 390, height: 844 }, touch: true };
const at = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
const isOverview = (r) => new URL(r.url()).pathname === '/api/kitchen/reports/overview';

/** After one step: no failed call, no id, no foreign date, no Latin word, nothing wider than the screen. */
async function clean(s, name, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} ${c.status}`);
  const [latin, guids, dates] = [await latinWords(s.page, 'main'), await visibleGuids(s.page), await foreignDates(s.page)];
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${name}: clean`, !bad.length && !latin.length && !guids.length && !dates.length && wide <= 0, JSON.stringify({ bad, latin, guids, dates, wide }));
  if (shots) await s.page.screenshot({ path: `${shots}/krep-${name.replace(/[^\w]+/g, '-')}.png`, fullPage: true });
}

async function openReport(page) {
  await visit(page, REPORT);
  await page.locator('[data-report-view="overview"]').waitFor({ timeout: 20000 });
}

async function reads(s, name, permissions) {
  const { page, net } = s;
  let from = net.length;
  await visit(page, '/reports?m=kitchen');
  await page.locator('[data-catalog-ready]').waitFor({ timeout: 20000 });
  const cards = await page.$$eval('.rcat__card', (els) => els.map((e) => e.getAttribute('data-report')));
  proof.check(`${name}: the summary is the first kitchen report`, cards[0] === 'overview', cards.slice(0, 3).join(' '));
  await page.locator('.rcat__card[data-report="overview"]').click();
  await page.locator('[data-report-view="overview"]').waitFor({ timeout: 20000 });
  const got = await page.$$eval('[data-report-section]', (els) => els.map((e) => e.getAttribute('data-report-section')));
  proof.check(`${name}: its nine sections, in order`, JSON.stringify(got) === JSON.stringify(SECTIONS), got.join(' '));
  proof.check(`${name}: no chart`, (await page.locator('[data-report-view] :is(canvas, ams-bar-chart, ams-line-chart)').count()) === 0);
  await clean(s, `${name} report`, from);
  await proof.axe(s, `${name} report`);

  const sums = await page.$$eval('[data-report-section="waste"] .ams-metric', (els) =>
    els.filter((e) => e.querySelector('.ams-metric__label').textContent.trim().startsWith('قيمة')).map((e) => e.querySelector('.ams-metric__value').textContent.trim()));
  const costs = permissions.includes('Kitchen.Costing.View');
  proof.check(`${name}: money ${costs ? 'shows' : 'is «—»'}`, sums.length === 2 && sums.every((v) => (v === '—') !== costs), sums.join(' | '));

  from = net.length;
  const more = page.locator('[data-report-view="overview"] .ams-table-group__link a');
  const may = permissions.includes('Kitchen.Reports.View');
  proof.check(`${name}: the link to «صلاحية الوجبات» is there only with its permission`, (await more.count()) === (may ? 1 : 0));
  if (may) {
    await more.click();
    await page.locator('[data-report-view="expiry"]').waitFor({ timeout: 20000 });
    await settled(page);
    proof.check(`${name}: the link opens the report`, at(page) === '/reports?m=kitchen&r=expiry', at(page));
    await clean(s, `${name} expiry`, from);
  }

  from = net.length;
  await visit(page, '/kitchen?tab=home');
  await page.locator('[data-report-view="overview"]').waitFor({ timeout: 20000 });
  proof.check(`${name}: the old address of the insights opens the report`, at(page) === REPORT, at(page));
  await visit(page, '/kitchen');
  await page.getByTestId('home-tasks').waitFor({ timeout: 20000 });
  const left = await page.locator('main table').count();
  proof.check(`${name}: «المطبخ» shows what waits, and no insight`, (await page.getByTestId('home-tasks').count()) === 1 && left === 0, `${left} tables`);
  await clean(s, `${name} kitchen`, from);
}

/** The first name of each column that opens a record, table by table. */
async function names(s, name) {
  const { page, net } = s;
  await openReport(page);
  const first = await page.$$eval('[data-report-view] ams-table', (tables) =>
    tables.flatMap((t, table) => {
      const row = t.querySelector('tbody tr');
      return [...(row?.querySelectorAll('.ams-name .ams-opener') ?? [])].map((_, cell) => ({ table, cell }));
    }));
  proof.check(`${name}: names that open a record (${first.length})`, first.length > 0, 'no record in the last seven days: run the kitchen proof of the API first');
  for (const { table, cell } of first) {
    await openReport(page);
    const from = net.length;
    const button = page.locator('[data-report-view] ams-table').nth(table).locator('tbody tr').first().locator('.ams-name .ams-opener').nth(cell);
    const text = (await button.innerText()).trim();
    await button.click();
    const opened = await page
      .waitForFunction(() => [...document.querySelectorAll('[role="dialog"]')].some((d) => d.checkVisibility()) || !document.querySelector('[data-report-view]'), null, { timeout: 15000 })
      .then(() => true, () => false);
    await settled(page);
    const bad = net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} ${c.status}`);
    proof.check(`${name}: «${text}» opens its record`, opened && !bad.length, JSON.stringify({ at: at(page), bad }));
  }
}

async function period(s, role, name) {
  const { page } = s;
  await openReport(page);
  // Its first read has to end: the app cancels it when a period is chosen, and the new one could not be told from it (association_docs#167).
  await settled(page);
  const asked = [];
  const note = (r) => isOverview(r) && asked.push(new URL(r.url()));
  page.on('request', note);
  const sent = page.waitForRequest((r) => isOverview(r));
  await page.locator('[data-testid="report-preset"] [data-segment="last30"]').click();
  await sent;
  await settled(page);
  page.off('request', note);
  proof.check(`${name}: a ready period is one request, by week`, asked.length === 1 && asked[0].searchParams.get('groupBy') === 'week', String(asked.length));
  // Asked of the API itself: the browser can drop an answer's body before it is read (association_docs#167).
  const body = await must(role, 'GET', asked.at(-1).pathname + asked.at(-1).search);
  const day = (iso) => iso.split('-').reverse().join('/');
  const basis = (await page.getByTestId('report-basis').innerText()).replace(/[\u2066-\u2069]/g, '');
  proof.check(`${name}: the days shown are the API's`, basis.includes(day(body.from)) && basis.includes(day(body.to)), basis);
}

async function paper(s, name, permissions) {
  const { page } = s;
  await openReport(page);
  await page.evaluate(() => {
    window.__printed = 0;
    window.print = () => (window.__printed += 1);
  });
  await page.getByRole('button', { name: 'طباعة', exact: true }).click();
  await page.waitForTimeout(500);
  proof.check(`${name}: «طباعة» prints`, (await page.evaluate(() => window.__printed)) === 1);
  const sheet = page.getByTestId('report-xlsx');
  const may = permissions.includes('Kitchen.Reports.Export');
  proof.check(`${name}: «تصدير Excel» is there only with its permission`, (await sheet.count()) === (may ? 1 : 0));
  if (!may) return;
  const file = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), sheet.click()]).then(([d]) => d.suggestedFilename(), () => '');
  proof.check(`${name}: «تصدير Excel» gives a file`, file.endsWith('.xlsx'), file);
}

const browser = await launch();
try {
  for (const role of ['Admin', 'KitchenManager', 'Cook']) {
    for (const [size, options] of [['desktop', {}], ['phone', PHONE]]) {
      const s = await login(browser, role, options);
      const name = `${role} ${size}`;
      const { permissions } = await tokenClaims(s.page);
      await reads(s, name, permissions);
      if (size === 'desktop') {
        await period(s, role, name);
        await paper(s, name, permissions);
        await names(s, name);
      }
      await s.context.close();
    }
  }
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}