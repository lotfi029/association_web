// «بنود الإنتاج»: the live proof of the production lines list (association_docs#94), through the real /login. Nothing is saved.
//   As Admin, KitchenManager and Cook, on desktop and phone:
//   1. The list opens on «اليوم»; every ready list says the API's own count and holds that many lines.
//   2. A row's button is one of the steps' and its permission is held; the line's window has the same main button. Only a step
//      that is a form is pressed («إنهاء الإنتاج», «إرجاع للمخزن»): it opens the line on it and saves nothing.
//   3. The search finds a line by its number; the filters are in the side window; on a phone each line is a card.
//   4. The old address of the runs opens the lines.
//   Every step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/klist.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('klist');
const LINES = '/kitchen/production?tab=lines';
const DEVICES = { desk: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, touch: true } };
/** Each ready list and the statuses it holds (none = every line). */
const LISTS = {
  today: ['Draft', 'AwaitingMaterials', 'Ready', 'InProduction', 'Produced'],
  waiting: ['AwaitingMaterials'],
  ready: ['Ready'],
  production: ['InProduction'],
  produced: ['Produced'],
  all: null,
};
/** A step's button → the permissions that may make its call (`features/kitchen/lines/line-now.ts`). */
const BUTTONS = {
  تفعيل: ['Kitchen.Production.Create'],
  'شراء المواد': ['Kitchen.MaterialRequests.Submit'],
  'بدء التنفيذ': ['Kitchen.MaterialRequests.Submit', 'Inventory.PurchaseOrders.Manage', 'Kitchen.Purchases.Manage'],
  استلام: ['Kitchen.Purchases.Receive'],
  'بدء الإنتاج': ['Kitchen.Production.Produce'],
  'إنهاء الإنتاج': ['Kitchen.Production.Produce'],
  'إرجاع للمخزن': ['Kitchen.Production.Produce'],
  صرف: ['Kitchen.MealDistributions.Create'],
};
const FORMS = ['إنهاء الإنتاج', 'إرجاع للمخزن'];

/** A read with the page's own session. */
const read = (page, path) =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
  }, path);
const sum = (counts, statuses) => (statuses ?? Object.keys(counts)).reduce((n, s) => n + (counts[s] ?? 0), 0);

async function walk(browser, role, device) {
  const s = await login(browser, role, DEVICES[device]);
  const { page, net } = s;
  const who = `${role} (${device})`;
  const { permissions } = await tokenClaims(page);
  let from = net.length;
  const clean = async (name) => {
    const bad = net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} ${c.status}`);
    const latin = await latinWords(page);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    proof.check(`${who}: ${name}: clean`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad, latin, wide }));
    await proof.step(s, name);
    if (shots) await page.screenshot({ path: `${shots}/klist-${role}-${device}-${name.replace(/\s+/g, '-')}.png` });
    from = net.length;
  };
  const rows = page.locator('ams-list-frame [data-row-id]');

  await visit(page, LINES);
  proof.check(`${who}: opens on «اليوم»`, (await page.getByTestId('ready-today').getAttribute('aria-pressed')) === 'true');
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()));
  const facets = '/api/kitchen/production-lines/facets';
  const [all, day] = [await read(page, facets), await read(page, `${facets}?from=${today}&to=${today}`)];

  const buttons = new Map();
  for (const [key, statuses] of Object.entries(LISTS)) {
    const list = page.getByTestId(`ready-${key}`);
    await list.click();
    await page.waitForLoadState('networkidle');
    const expected = sum((key === 'today' ? day : all).facets.status, statuses);
    const said = Number(await list.locator('.ams-list__n').innerText());
    const shown = await rows.count();
    proof.check(`${who}: «${key}» says and shows its lines`, said === expected && shown === Math.min(expected, 20), JSON.stringify({ expected, said, shown }));
    if (device === 'phone' && shown) proof.check(`${who}: «${key}»: each line is a card`, (await page.locator('ams-list-frame table').count()) === 0);
    const found = await rows.evaluateAll((els) => els.map((e) => [e.getAttribute('data-row-id'), e.querySelector('button')?.innerText.trim() ?? null]));
    const wrong = found.filter(([, label]) => label && !BUTTONS[label]?.some((p) => permissions.includes(p)));
    proof.check(`${who}: «${key}»: every button is a step the role may do`, !wrong.length, JSON.stringify(wrong));
    for (const [id, label] of found) if (label && !buttons.has(label)) buttons.set(label, id);
    await clean(`list ${key}`);
  }

  // One line of each button there is: its window says the same.
  for (const [label, id] of buttons) {
    if (FORMS.includes(label)) {
      await visit(page, LINES);
      await page.getByTestId('ready-all').click();
      await page.waitForLoadState('networkidle');
      const button = page.locator(`ams-list-frame [data-row-id="${id}"] button`);
      if (await button.count()) {
        const before = net.length;
        await button.click();
        await page.getByTestId('line-step').waitFor({ timeout: 10000 });
        await page.waitForLoadState('networkidle');
        const sent = net.slice(before).filter((c) => c.method !== 'GET');
        proof.check(`${who}: «${label}» on a row opens the line on it and sends nothing`, new URL(page.url()).searchParams.get('open') === id && !sent.length, JSON.stringify(sent));
      }
    } else {
      await visit(page, `${LINES}&open=${id}`);
      await page.getByTestId('line-step').waitFor({ timeout: 10000 });
    }
    const main = (await page.locator('[data-testid="line-main"] button').innerText()).trim();
    proof.check(`${who}: the window of the line has the row's button`, main === label, `row «${label}», window «${main}»`);
    await clean(`window ${[...buttons.keys()].indexOf(label) + 1}`);
  }

  await visit(page, LINES);
  await page.getByTestId('ready-all').click();
  await page.waitForLoadState('networkidle');
  const [line] = await read(page, '/api/kitchen/production-lines?page=0&pageSize=1');
  if (line) {
    await page.getByTestId('lines-search').fill(line.number);
    await page.waitForResponse((r) => r.url().includes('/production-lines?') && r.url().includes('search='));
    await page.waitForLoadState('networkidle');
    proof.check(`${who}: a line is found by its number`, (await rows.first().getAttribute('data-row-id')) === line.id);
  } else log('there is no line: the search is not walked');
  await page.getByTestId('filters-open').click();
  await page.getByLabel('المخزن', { exact: true }).waitFor({ timeout: 10000 });
  await clean('filters');

  await visit(page, '/kitchen/production?tab=runs');
  proof.check(`${who}: the old address of the runs opens the lines`, (await page.getByTestId('ready-today').count()) === 1, page.url());
  await clean('old address');
  await s.context.close();
}

const browser = await launch();
try {
  // Independent sessions, each in its own context.
  const done = await Promise.allSettled(['Admin', 'KitchenManager', 'Cook'].flatMap((role) => Object.keys(DEVICES).map((device) => walk(browser, role, device))));
  for (const r of done) {
    if (r.status === 'rejected') {
      proof.fail(`aborted: ${r.reason.message.split('\n')[0]}`);
      log(r.reason.stack);
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
