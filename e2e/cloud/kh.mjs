// «المطبخ», the kitchen's home (association_docs#103): its live proof, through the real /login. Nothing is saved: «تأكيد الأمر» is
// never pressed, and what is postponed lives in this browser's own storage.
//   As Admin, KitchenManager and Cook, on desktop and phone:
//   1. The quick buttons are the ones the role may use, then what waits, then the figures; on a phone the buttons are two by two.
//   2. The rows are the API's, in its order, and the badge is its total; a page of more than it sent says so.
//   3. A decision's button opens a window, here or on the page that owns it; an order that may be started is only looked at.
//   4. «تأجيل للغد» hides a row, a reload keeps it hidden, and «إظهار المؤجلة» brings it back.
//   5. Each figure is the API's, and the list it opens counts the same; «حصص اليوم» is the sum of its list's lines.
//   6. The board's old addresses open the lines on «اليوم»; `tab=now` opens the home, and a line's address its window.
//   Every step: no failed call, no visible id, no foreign date, no Latin word, nothing wider than the screen.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/kh.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { foreignDates, latinWords, launch, log, login, Proof, tokenClaims, visibleGuids, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kh');
const DEVICES = { desk: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const id = (t) => `[data-testid="${t}"]`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const digits = (text) => Number(text.replace(/[^\d.]/g, ''));

/** Each quick button and the permissions it takes. */
const QUICK = {
  line: ['Kitchen.Production.Create', 'Kitchen.Production.View'],
  'hand-out': ['Kitchen.MealDistributions.Create', 'Kitchen.MealDistributions.View'],
  order: ['Kitchen.Purchases.Manage'],
  waste: ['Kitchen.MealWaste.Create', 'Kitchen.MealWaste.View'],
};
const START = 'تأكيد الأمر';
const LATER = 'تأجيل للغد';

/** A read with the page's own session. */
const read = (page, path) =>
  page.evaluate(async (url) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } });
    if (!res.ok) throw new Error(`${url} -> ${res.status}`);
    return res.json();
  }, path);
/** Every line of the list «اليوم»: planned for today, the cancelled ones left out. */
async function todaysLines(page) {
  const [size, all] = [100, []];
  for (let at = 0; ; at++) {
    const rows = await read(page, `/api/kitchen/production-lines?from=${today}&to=${today}&status=Draft,AwaitingMaterials,Ready,InProduction,Produced&page=${at}&pageSize=${size}`);
    all.push(...rows);
    if (rows.length < size) return all;
  }
}
/** Reads until `ok` holds, or 15 s have passed; answers the last value read, which the check then judges. */
async function until(get, ok) {
  const end = Date.now() + 15000;
  let value = await get();
  while (!ok(value) && Date.now() < end) {
    await new Promise((done) => setTimeout(done, 100));
    value = await get();
  }
  return value;
}
/** The first window on screen: the bar's notifications box is a dialog too, there on every page but hidden. */
const WINDOW = '[role="dialog"]:visible';
const rowKeys = (page) => page.$$eval('[data-attention-id]', (els) => els.map((e) => e.getAttribute('data-attention-id')));

async function walk(browser, role, device) {
  const s = await login(browser, role, DEVICES[device]);
  const { page, net } = s;
  const who = `${role} (${device})`;
  const { permissions } = await tokenClaims(page);
  let from = net.length;
  const clean = async (name) => {
    const bad = net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} ${c.status}`);
    const [latin, guids, dates] = [await latinWords(page, 'main'), await visibleGuids(page), await foreignDates(page)];
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    proof.check(`${who}: ${name}: clean`, !bad.length && !latin.length && !guids.length && !dates.length && wide <= 0, JSON.stringify({ bad, latin, guids, dates, wide }));
    if (shots) await page.screenshot({ path: `${shots}/kh-${role}-${device}-${name.replace(/[^\w]+/g, '-')}.png`, fullPage: true });
    from = net.length;
  };
  const home = async () => {
    await visit(page, '/kitchen');
    await page.locator(`${id('home-tasks-none')}, [data-attention-id]`).first().waitFor({ timeout: 20000 });
  };
  /** A home shows the tasks that fit (association_docs#254) and folds the rest, again at every visit: «عرض الكل» shows them all. It
   * goes away once they are on screen, a moment after the press; when it does not, the checks and presses after it fail. */
  const showAll = async () => {
    const all = page.locator(id('home-tasks-all'));
    if (!(await all.count())) return;
    await all.locator('button').click();
    await all.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  };

  // 1. The page, in its order.
  await home();
  await clean('home');
  await proof.axe(s, `${who}: home`);
  const tiles = await page.$$eval('[data-tile]', (els) => els.map((e) => ({ id: e.getAttribute('data-tile'), x: Math.round(e.getBoundingClientRect().x), y: Math.round(e.getBoundingClientRect().y) })));
  const wanted = Object.keys(QUICK).filter((k) => QUICK[k].every((p) => permissions.includes(p)));
  proof.check(`${who}: the quick buttons are the role's`, same(tiles.map((t) => t.id), wanted), tiles.map((t) => t.id).join(' '));
  if (device === 'phone' && tiles.length > 1) {
    const columns = new Set(tiles.map((t) => t.x)).size;
    const lines = new Set(tiles.map((t) => t.y)).size;
    proof.check(`${who}: the quick buttons are two by two`, columns === 2 && lines === Math.ceil(tiles.length / 2), JSON.stringify(tiles));
  }
  const tops = await page.evaluate(() => ['[data-tile]', '[data-testid="home-tasks"]', 'ams-stat-card'].map((q) => document.querySelector(q)?.getBoundingClientRect().y).filter((y) => y !== undefined));
  proof.check(`${who}: buttons, then the list, then the figures`, same(tops, [...tops].sort((a, b) => a - b)), tops.join(' '));

  // 2. The rows are the API's.
  const sent = await read(page, '/api/kitchen/decisions');
  proof.check(`${who}: the rows are the API's, in its order`, same(await rowKeys(page), sent.items.map((d) => d.key)), `${sent.items.length} of ${sent.total}`);
  proof.check(`${who}: the badge is the API's total`, digits(await page.locator(id('home-tasks-count')).innerText()) === sent.total);
  // Only with every row on screen is what it says of how many true.
  await showAll();
  proof.check(`${who}: «عرض الكل» shows every row`, await page.locator('[data-attention-id]').evaluateAll((rows) => rows.every((r) => r.checkVisibility())));
  proof.check(`${who}: it says when there are more`, ((await page.locator(id('home-more')).count()) === 1) === (sent.total > sent.items.length && sent.items.length > 0));
  if (!sent.total) proof.check(`${who}: with nothing waiting it says so`, (await page.locator(id('home-tasks-none')).innerText()).includes('لا شيء ينتظر قرارك الآن'));

  // 3. One decision of each kind.
  const kinds = [...new Map(sent.items.map((d) => [d.kind, d])).values()];
  for (const d of kinds) {
    await home();
    await showAll();
    const row = page.locator(`[data-attention-id="${d.key}"]`);
    const labels = (await row.locator('button').allInnerTexts()).map((t) => t.trim());
    const [main] = labels.filter((l) => l !== LATER);
    proof.check(`${who}: ${d.kind}: one button and «${LATER}»`, labels.at(-1) === LATER && labels.length <= 2, labels.join(' | '));
    if (!main || main === START) continue;
    from = net.length;
    await row.locator('button').first().click();
    const opened = await page.locator(WINDOW).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    await page.waitForTimeout(1500);
    proof.check(`${who}: ${d.kind}: «${main}» opens its window`, opened, page.url());
    await clean(`decision ${d.kind}`);
  }

  // 4. Postponed in this browser.
  if (sent.items.length) {
    const { key } = sent.items[0];
    await home();
    await page.locator(`[data-attention-id="${key}"]`).getByRole('button', { name: LATER, exact: true }).click();
    const gone = !(await until(() => rowKeys(page), (keys) => !keys.includes(key))).includes(key);
    await home();
    const stays = !(await rowKeys(page)).includes(key);
    await page.locator(id('home-postponed')).locator('button').click();
    const back = (await until(() => rowKeys(page), (keys) => keys.includes(key))).includes(key);
    proof.check(`${who}: «${LATER}» hides a row, a reload keeps it hidden, and it can be brought back`, gone && stays && back, JSON.stringify({ gone, stays, back }));
  }

  // 5. The figures and their lists.
  await home();
  await page.waitForLoadState('networkidle');
  const figures = await read(page, `/api/kitchen/home?from=${today}&to=${today}&groupBy=day`);
  const lines = permissions.includes('Kitchen.Production.View') ? await read(page, '/api/kitchen/production-lines/facets') : null;
  const api = {
    today: figures.kpis.producedOfPlannedToday?.value ?? null,
    ...(lines ? { waiting: lines.facets.status.AwaitingMaterials ?? 0 } : {}),
    ready: figures.readyMeals.servingsOnHand,
    expiring: figures.readyMeals.batchesExpiring,
  };
  const shown = await page.$$eval('[data-testid^="home-figure-"]', (els) => els.map((e) => [e.getAttribute('data-testid').slice('home-figure-'.length), e.querySelector('b').textContent.trim()]));
  proof.check(`${who}: the figures are the API's`, same(shown.map(([k, v]) => [k, digits(v)]), Object.entries(api)), JSON.stringify(shown));
  if (lines) {
    const planned = await todaysLines(page);
    const sum = (key) => planned.reduce((n, l) => n + l[key], 0);
    proof.check(`${who}: «حصص اليوم» is what the lines of its list made`, sum('producedServings') === api.today, `${sum('producedServings')} / ${api.today}`);
    proof.check(`${who}: … out of what they planned`, sum('plannedServings') === figures.kpis.plannedToday.value, `${sum('plannedServings')} / ${figures.kpis.plannedToday.value}`);
  }
  const LISTS = { today: 'today', waiting: 'waiting', ready: 'ready', expiring: 'soon' };
  for (const [key] of shown) {
    await home();
    const link = page.locator(`${id(`home-figure-${key}`)} a`);
    if (!(await link.count())) continue;
    from = net.length;
    await link.click();
    const pick = page.locator(id(`ready-${LISTS[key]}`));
    await pick.waitFor({ timeout: 15000 });
    await page.waitForLoadState('networkidle');
    const on = (await pick.getAttribute('aria-pressed')) === 'true';
    // «حصص اليوم» counts meals and its list lines; the ready meals are counted in the line under the list's title.
    const count = async () => (key === 'ready' ? digits((await page.locator('.ams-list__summary').innerText()).split('حصة')[0]) : digits(await pick.locator('.ams-list__n').innerText()));
    const counted = await until(count, (n) => (key === 'today' ? n > 0 : n === api[key]));
    proof.check(`${who}: the figure «${key}» opens its list${key === 'today' ? '' : ', which counts the same'}`, on && (key === 'today' || counted === api[key]), `${counted} / ${api[key]}`);
    await clean(`list of ${key}`);
  }

  // 6. The addresses.
  if (lines) {
    for (const old of ['/kitchen?tab=board', '/kitchen?tab=today']) {
      await visit(page, old);
      const u = new URL(page.url());
      const on = await page.locator(id('ready-today')).getAttribute('aria-pressed');
      proof.check(`${who}: ${old} opens the lines on «اليوم»`, u.pathname === '/kitchen/production' && u.searchParams.get('tab') === 'lines' && on === 'true', u.pathname + u.search);
    }
    const [line] = await read(page, '/api/kitchen/production-lines?page=0&pageSize=1');
    if (line) {
      await visit(page, `/kitchen?open=${line.id}`);
      const opened = await page.locator(WINDOW).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
      proof.check(`${who}: a line's address on «المطبخ» opens the line`, opened && new URL(page.url()).pathname === '/kitchen', page.url());
      await clean('a line by its address');
    }
  }
  await visit(page, '/kitchen?tab=now');
  proof.check(`${who}: tab=now opens the home, with no tab strip`, (await page.locator(id('home-tasks')).count()) === 1 && (await page.locator('.hub [role="tab"]').count()) === 0);
  await s.context.close();
}

const browser = await launch();
try {
  for (const role of ['Admin', 'KitchenManager', 'Cook']) {
    const done = await Promise.allSettled(Object.keys(DEVICES).map((device) => walk(browser, role, device)));
    for (const r of done) {
      if (r.status === 'rejected') {
        proof.fail(`${role}: aborted: ${r.reason.message.split('\n')[0]}`);
        log(r.reason.stack);
      }
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
