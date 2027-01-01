// The live proof of a production line's one window (association_docs#89), through the real /login.
//   1. As Admin, KitchenManager and Cook, on desktop and phone: a KPROOF line of each status opens in one side window with the
//      role's tabs, the address keeps the open tab, and its full-page icon opens the same tabs as a page; no failed call,
//      no visible id, no Latin word. On a phone the window fills the screen and the main button stays at its bottom.
//   2. A run's old address opens its line on that run.
//   3. The Cook makes a KPROOF line with no window on top (association_docs#92):
//      «بدء الإنتاج» is one click, and finishing as planned is two. On a phone fewer are made: what is left goes back in two
//      parts, and the first answer about the first part is lost: pressing again returns it once. Then «صرف» opens a hand-out
//      with the line's meal chosen.
//   4. Before the Cook makes the desktop line, the KitchenManager edits its materials and costs in their rows (association_docs#90):
//      an extra and another cost are added, the extra is changed, both are removed, with no second window; it ends «جاهز» again.
//      The first answer about the extra is lost: adding it again adds no second one.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/kline.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { kitchenLine, loseAnswer, SAFE_TO_REPEAT, safeToRepeat } from './klib.mjs';
import { latinWords, launch, log, login, Proof, settled, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('kline');
const id = (t) => `[data-testid="${t}"]`;
/** The button itself: its `ams-button` host has no box of its own. */
const MAIN = `${id('line-main')} button`;
const STATUSES = { Draft: 'مسودة', AwaitingMaterials: 'بانتظار المواد', Ready: 'جاهز للإنتاج', InProduction: 'قيد الإنتاج', Produced: 'مكتمل الإنتاج', Cancelled: 'ملغى' };
const DEVICES = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

const failedSince = (net, from) => net.slice(from).filter((c) => c.status >= 400).map((c) => `${c.method} ${c.path} → ${c.status}`);
const tabIds = (page, root) => page.locator(`${root} [data-inner-tab-id]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-inner-tab-id')));

/** A new line of each status, and the run of the produced one, which still holds materials. */
async function oneOfEach() {
  const lines = [];
  for (const status of Object.keys(STATUSES)) lines.push([status, await kitchenLine(status, { name: 'بند معروض', finish: 9, bought: true })]);
  const produced = lines.find(([status]) => status === 'Produced')[1];
  const run = (await must('Admin', 'GET', '/api/kitchen/production-runs')).find((r) => r.lineId === produced.id);
  if (!run) throw new Error('the produced line has no run');
  return { lines, run };
}

async function walk(browser, role, device, { lines, run }) {
  const viewport = DEVICES[device];
  const s = await login(browser, role, { viewport });
  const { page, net } = s;
  const { permissions } = await tokenClaims(page);
  const tabs = ['now', 'materials', ...(permissions.includes('Kitchen.Costing.View') ? ['cost'] : []), 'log'];
  const who = `${role} (${device})`;

  for (const [status, line] of lines) {
    const from = net.length;
    await visit(page, `/kitchen/production?tab=lines&open=${line.id}`);
    const win = page.locator(id('drawer-window'));
    await win.waitFor({ timeout: 10000 });
    await page.locator(id('line-step')).waitFor({ timeout: 10000 });
    const pill = await page.locator(id('drawer-chips')).innerText();
    proof.check(`${who}: a ${status} line says «${STATUSES[status]}»`, pill.includes(STATUSES[status]), pill);
    const shown = await tabIds(page, id('drawer-window'));
    proof.check(`${who}: ${status}: the role's tabs`, JSON.stringify(shown) === JSON.stringify(tabs), shown.join(' '));
    if (device === 'phone') {
      await page.waitForTimeout(500); // the opening motion
      const box = await win.boundingBox();
      proof.check(`${who}: ${status}: the window fills the screen`, box.x <= 0 && box.y <= 0 && box.width >= viewport.width && box.height >= viewport.height, JSON.stringify(box));
      const main = page.locator(MAIN);
      if (await main.count()) {
        const b = await main.boundingBox();
        const bottom = b.y + b.height;
        proof.check(`${who}: ${status}: the main button is at the bottom`, bottom <= viewport.height && bottom >= viewport.height - 60, JSON.stringify(b));
      }
    }
    if (shots) await page.screenshot({ path: `${shots}/kline-${role}-${device}-${status}.png` });
    for (const tab of tabs) {
      await page.locator(`${id('drawer-window')} [data-inner-tab-id="${tab}"]`).click();
      await settled(page);
      proof.check(`${who}: ${status}: the address keeps «${tab}»`, (new URL(page.url()).searchParams.get('at') ?? 'now') === tab, page.url());
      const latin = await latinWords(page, id('drawer-window'));
      proof.check(`${who}: ${status} / ${tab}: no Latin word`, !latin.length, latin.join(', '));
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      proof.check(`${who}: ${status} / ${tab}: nothing wider than the screen`, wide <= 0, String(wide));
      await proof.step(s, `${status} / ${tab}`);
    }
    // The last tab is open: its full page opens on it.
    await page.locator(id('drawer-page-link')).click();
    await page.waitForURL((u) => u.pathname === `/kitchen/lines/${line.id}`, { timeout: 10000 });
    await page.locator('app-kitchen-line-body [data-inner-tab-id]').first().waitFor({ timeout: 10000 });
    const paged = await tabIds(page, 'app-kitchen-line-body');
    const selected = await page.locator('app-kitchen-line-body [data-inner-tab-id][aria-selected="true"]').getAttribute('data-inner-tab-id');
    proof.check(`${who}: ${status}: the page has the same tabs, on the same one`, JSON.stringify(paged) === JSON.stringify(tabs) && selected === 'log', `${paged.join(' ')} / ${selected}`);
    await settled(page);
    await proof.step(s, `${status} as a page`);
    const bad = failedSince(net, from);
    proof.check(`${who}: ${status}: no failed call`, !bad.length, bad.join(', '));
  }

  await visit(page, `/kitchen/runs/${run.id}`);
  const u = new URL(page.url());
  proof.check(`${who}: a run's old address opens its line on it`, u.pathname === `/kitchen/lines/${run.lineId}` && u.searchParams.get('at') === 'log' && u.searchParams.get('run') === run.id, u.pathname + u.search);
  await page.locator(id('line-run')).waitFor({ timeout: 10000 });
  await proof.step(s, 'a run inside its line');
  await s.context.close();
}

/** «المواد» and «التكلفة» of a ready KPROOF line, edited in their rows; every quantity is 0.001, so no other line waits for it. */
async function rows(browser, lineId) {
  const s = await login(browser, 'KitchenManager');
  const { page, net } = s;
  const from = net.length;
  /** Presses a row's button and waits for its call. */
  const press = async (row, name, method) => {
    const [answer] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === method && r.url().includes('/api/kitchen/'), { timeout: 15000 }),
      row.getByRole('button', { name, exact: true }).click(),
    ]);
    await settled(page);
    return answer.ok();
  };
  const oneWindow = async () => (await page.locator('[role="dialog"]:visible').count()) === 1;

  await visit(page, `/kitchen/production?tab=lines&open=${lineId}&at=materials`);
  await page.getByTestId('line-materials-table').waitFor({ timeout: 10000 });
  await settled(page);
  const before = await page.getByTestId('extra-before').innerText();
  proof.check('KitchenManager: before adding, the form says that the line may wait again', before.includes('بانتظار المواد'), before);

  const item = (await page.getByTestId('line-materials-table').locator('tbody th strong').first().innerText()).trim();
  const add = page.getByTestId('extra-add');
  await add.getByLabel('الصنف', { exact: true }).fill(item);
  await add.getByRole('option').first().click();
  await add.getByLabel(/^الكمية/).fill('0.001');
  // The API adds it, its answer is lost, and the list does not show it until the row is sent again.
  const lost = await loseAnswer(page, '/api/kitchen/extras', [`/api/kitchen/extras?lineId=${lineId}`]);
  await add.getByRole('button', { name: 'إضافة', exact: true }).click();
  const said = await add.getByText(SAFE_TO_REPEAT).waitFor({ timeout: 15000 }).then(() => true, () => false);
  await settled(page);
  proof.check('KitchenManager: a lost answer: the row says that adding again is safe', said);
  proof.check('KitchenManager: an extra is added in its row', (await press(add, 'إضافة', 'POST')) && (await oneWindow()));
  const added = await page.locator('[data-testid^="extra-row-"]').count();
  proof.check('KitchenManager: a lost answer: added again, there is one extra', lost.once() && added === 1, `${lost.told()}, extras ${added}`);
  const extra = page.locator('[data-testid^="extra-row-"]').first();
  await extra.getByLabel(/^الكمية/).fill('0.002');
  proof.check('KitchenManager: and changed there', await press(extra, 'حفظ', 'PUT'));
  await proof.step(s, 'an extra in its row');
  if (shots) await page.screenshot({ path: `${shots}/kline-rows-materials.png` });
  await extra.getByRole('button', { name: 'إزالة', exact: true }).click();
  proof.check('KitchenManager: and removed there', (await press(extra, 'تأكيد الإزالة', 'POST')) && (await page.locator('[data-testid^="extra-row-"]').count()) === 0);
  const pill = await page.locator(id('drawer-chips')).innerText();
  proof.check('KitchenManager: the line is ready again', pill.includes(STATUSES.Ready), pill);

  await page.locator(`${id('drawer-window')} [data-inner-tab-id="cost"]`).click();
  await settled(page);
  const cost = page.getByTestId('other-cost-add');
  if (await cost.count()) {
    await cost.getByLabel('البيان', { exact: true }).fill('KPROOF عمالة');
    await cost.getByLabel('المبلغ', { exact: true }).fill('1');
    proof.check('KitchenManager: another cost is added in its row', (await press(cost, 'إضافة', 'POST')) && (await oneWindow()));
    const row = page.locator('[data-testid^="other-cost-row-"]').first();
    // «الحسابات» records its expense a moment later; until then the row offers only «تحديث».
    const remove = row.getByRole('button', { name: 'إزالة', exact: true });
    for (let i = 0; i < 20 && !(await remove.count()); i++) {
      await page.waitForTimeout(500);
      const again = row.getByRole('button', { name: 'تحديث', exact: true });
      if (await again.count()) await again.click();
      await settled(page);
    }
    await remove.click();
    await row.getByRole('button', { name: 'تأكيد الإزالة', exact: true }).waitFor();
    const says = await row.innerText();
    proof.check('KitchenManager: removing it says what happens to its expense', says.includes('يُلغى معها مستند صرفها في «الحسابات»'), says);
    if (shots) await page.screenshot({ path: `${shots}/kline-rows-cost.png` });
    proof.check('KitchenManager: and it is removed there', (await press(row, 'تأكيد الإزالة', 'DELETE')) && (await page.locator('[data-testid^="other-cost-row-"]').count()) === 0);
  } else proof.fail('KitchenManager: no row to add another cost');
  await proof.step(s, 'another cost in its row');
  const bad = failedSince(net, from);
  proof.check('KitchenManager: rows: no failed call', !bad.length, bad.join(', '));
  await s.context.close();
}

async function make(browser, device, lineId) {
  const s = await login(browser, 'Cook', { viewport: DEVICES[device] });
  const { page, net } = s;
  const who = `Cook (${device})`;
  const from = net.length;
  await visit(page, `/kitchen/production?tab=lines&open=${lineId}`);
  const main = page.locator(MAIN);
  await main.waitFor({ timeout: 10000 });
  /** Presses the main button, whose call is `call`; then the line is on `next`. */
  const press = async (what, expected, call, next) => {
    const label = (await main.innerText()).trim();
    const [answer] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/production-lines/${lineId}/${call}`), { timeout: 15000 }),
      main.click(),
    ]);
    await page.locator(`${id('line-step')}[data-step="${next}"]`).waitFor({ timeout: 10000 });
    await settled(page);
    const windows = await page.locator('[role="dialog"]:visible').count();
    proof.check(`${who}: ${what}, with no window on top`, label === expected && answer.ok() && windows === 1, `«${label}» → ${answer.status()}, windows open: ${windows}`);
    if (shots) await page.screenshot({ path: `${shots}/kline-make-${device}-${call}-${next}.png` });
    const latin = await latinWords(page, id('drawer-window'));
    proof.check(`${who}: ${what}: no Latin word`, !latin.length, latin.join(', '));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    proof.check(`${who}: ${what}: nothing wider than the screen`, wide <= 0, String(wide));
    await proof.step(s, what);
  };
  await press('«بدء الإنتاج» is one click', 'بدء الإنتاج', 'start', 'finish');

  const fewer = device === 'phone';
  const servings = page.getByLabel('عدد الحصص المنتجة');
  await servings.waitFor({ timeout: 10000 });
  const planned = Number(await servings.inputValue());
  const made = fewer ? planned - 1 : planned;
  if (fewer) {
    await servings.fill(String(made));
    await settled(page);
  }
  if (shots) await page.screenshot({ path: `${shots}/kline-make-${device}-rows.png` });
  await main.click();
  await page.locator(id('line-finish-check')).waitFor({ timeout: 10000 });
  await press(fewer ? 'finishing with fewer servings' : 'finishing as planned is two clicks', `تأكيد: أُنتجت ${made} حصة`, 'finish', fewer ? 'return' : 'done');
  proof.check(`${who}: the new batch is shown`, (await page.locator(id('line-batch')).innerText()).includes(`بقي ${made} من ${made}`));

  if (fewer) {
    const back = page.locator(`${id('line-leftovers')} [role="group"]`).first().getByLabel('يُرجع');
    const left = Number(await back.inputValue());
    await back.fill(String(Math.round(left * 500) / 1000));
    // The API returns it, its answer is lost, and the line does not show it until the button is pressed again.
    const lost = await loseAnswer(page, `/api/kitchen/production-lines/${lineId}/return-leftover`, [`/api/kitchen/production-lines/${lineId}`]);
    await main.click();
    const said = await page.locator(id('drawer-window')).getByText(safeToRepeat('إرجاع للمخزن')).waitFor({ timeout: 15000 }).then(() => true, () => false);
    await settled(page);
    proof.check(`${who}: a lost answer: the line says that returning again is safe`, said);
    await press('a part of what is left goes back', 'إرجاع للمخزن', 'return-leftover', 'return');
    const rest = Number(await back.inputValue());
    proof.check(`${who}: the rest is filled in`, rest > 0 && rest < left, `${left} → ${rest}`);
    const half = Math.round(left * 500) / 1000;
    proof.check(`${who}: a lost answer: returned again, it went back once`, lost.once() && Math.abs(left - half - rest) < 0.0005, `${lost.told()}, ${left} − ${half} → ${rest}`);
    await press('the rest goes back', 'إرجاع للمخزن', 'return-leftover', 'done');
  }

  await main.click();
  await page.locator(id('hand-out-create')).waitFor({ timeout: 10000 });
  await settled(page);
  const row = page.locator(id('hand-out-row')).first();
  const [meal, count] = [await row.getByLabel('الوجبة').inputValue(), await row.getByLabel('الحصص').inputValue()];
  proof.check(`${who}: «صرف» opens a hand-out of the line's meal`, !!meal && count === String(made), `meal chosen: ${!!meal}, servings: ${count}`);
  await proof.step(s, 'hand out');
  const bad = failedSince(net, from);
  proof.check(`${who}: from start to hand-out: no failed call`, !bad.length, bad.join(', '));
  await s.context.close();
}

const browser = await launch();
try {
  const found = await oneOfEach();
  const ready = {};
  for (const device of Object.keys(DEVICES)) ready[device] = (await kitchenLine('Ready', { name: 'بند يُنتج', bought: device === 'phone' })).id;
  // Independent sessions, each in its own context.
  const done = await Promise.allSettled([
    ...['Admin', 'KitchenManager', 'Cook'].flatMap((role) => Object.keys(DEVICES).map((device) => walk(browser, role, device, found))),
    rows(browser, ready.desk).finally(() => make(browser, 'desk', ready.desk)),
    make(browser, 'phone', ready.phone),
  ]);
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
