// Linux cloud container only. association_docs#93 live proof: a new production line that buys what it lacks.
// - Cook, phone: the kitchen home's «بند إنتاج» opens the window; the check follows the servings; what is short is filled as
//   a purchase; a double «إنشاء وشراء المواد» is three calls and one line, and the window becomes that line, waiting to
//   receive.
// - KitchenManager, desktop: `?new=1`; the fund and the warehouse come filled under «المزيد من التفاصيل», or are asked for
//   beside the meal when the settings have no default. With the activation refused (answered here, not by the API) the
//   window is the new line, says in words what is missing, and «تفعيل» goes on with the same line.
// - The same manager, with a meal whose materials are all in (the first such meal; none = said, not walked): one button,
//   «إنشاء», and no purchase.
//   Every step: no other failed call, no GUID, no foreign date, no Latin UI text; axe 0 serious; the width sweep.
// Data: KPROOF-KNEW items, one meal and two or three lines (new each run), left as they end (BR-007).
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/knew.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('knew');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const PHONE = { width: 390, height: 844 };
const LINES = '/api/kitchen/production-lines';
const REFUSED = 'تعذّر تفعيل البند الآن.';
const list = (data) => (Array.isArray(data) ? data : data.items);
const id = (t) => `[data-testid="${t}"]`;

// ─── data (Admin through the API) ─────────────────────────────────────────────────────────────────────────────────
async function seed() {
  const store = (await must('Admin', 'GET', '/api/kitchen/warehouses')).find((w) => w.warehouseIsActive);
  if (!store) throw new Error('no active kitchen warehouse: add one to «مخازن المطبخ» first');
  const unit = list(await must('Admin', 'GET', '/api/inventory/uoms')).find((u) => u.allowsFractions);
  const group = list(await must('Admin', 'GET', '/api/inventory/item-groups'))[0];
  const item = async (name) => {
    const nameAr = `KPROOF-KNEW ${name} ${run}`;
    const made = await must('Admin', 'POST', '/api/inventory/items', { code: null, nameAr, itemGroupId: group.id, stockUomId: unit.id, attributeIds: null, description: null });
    return { id: made.id, nameAr };
  };
  const [rice, oil] = [await item('أرز'), await item('زيت')];
  const meal = await must('Admin', 'POST', '/api/kitchen/meals', { nameAr: `KPROOF-KNEW وجبة ${run}`, categoryId: null, unitLabel: 'وجبة', shelfLife: 24, shelfLifeUnit: 'Hours', description: null });
  const recipe = await must('Admin', 'POST', `/api/kitchen/meals/${meal.id}/recipe-versions`, { nameAr: 'KPROOF', mode: 'PerMeal', yieldServings: 1, copyFromVersionId: null });
  for (const it of [rice, oil]) await must('Admin', 'POST', `/api/kitchen/recipe-versions/${recipe.id}/ingredients`, { itemId: it.id, uomId: null, qty: 0.5, notes: null });
  await must('Admin', 'POST', `/api/kitchen/recipe-versions/${recipe.id}/activate`, {});
  return { rice, oil, mealId: meal.id, stocked: await stockedMeal() };
}
/** The first meal one serving of which the default warehouse covers; undefined = none. */
async function stockedMeal() {
  const meals = list(await must('Admin', 'GET', '/api/kitchen/meals')).filter((m) => m.isActive && m.currentVersionId && !m.nameAr.startsWith('KPROOF-KNEW'));
  for (const meal of meals.slice(0, 40)) {
    // 409 = the meal has no active recipe.
    const seen = await must('Admin', 'GET', `${LINES}/preview?mealId=${meal.id}&servings=1`, undefined, [200, 400, 404, 409]);
    if (seen.items?.length && seen.items.every((i) => i.enough)) return meal;
  }
  return undefined;
}
const linesNamed = async (nameAr) => (await must('Admin', 'GET', `${LINES}?page=1&pageSize=200`)).filter((l) => l.nameAr === nameAr);

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const form = (page) => page.locator(id('line-create'));
const press = (page, testId) => page.locator(`${id(testId)} button`).filter({ visible: true });
const row = (page, item) => page.getByRole('group', { name: item.nameAr }).filter({ visible: true });
const settle = async (page, ms = 600) => {
  await page.waitForTimeout(ms); // the check waits for the typing to stop
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(200);
};
/** Every write but the sign-in and the POSTs that only read. */
const writes = (s, from) => s.net.slice(from).filter((c) => c.method !== 'GET' && !/^\/api\/auth\/|\/(preview|resolve)\b/.test(c.path)).map((c) => `${c.method} ${c.path}`);
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/knew-${name}.png` }) : undefined);
async function fill(page, mealId, servings) {
  await form(page).getByLabel('الوجبة', { exact: true }).selectOption(mealId);
  await form(page).getByLabel('عدد الحصص').fill(String(servings));
  await settle(page);
}
/** Shows the rest and names the line; the fund and the warehouse are chosen where the settings have no default. */
async function details(page, name, who) {
  for (const label of ['الصندوق', 'المخزن']) {
    const field = form(page).getByLabel(label, { exact: true });
    const inFront = await field.isVisible();
    if (inFront && !(await field.inputValue())) await field.selectOption({ index: 1 });
    log(`${who}: «${label}» ${inFront ? 'has no default and is asked for beside the meal' : 'comes from the defaults'}`);
  }
  await press(page, 'quick-more').click();
  await form(page).getByLabel('اسم البند (اختياري)').fill(name);
  await settle(page);
  const filled = await Promise.all(['الصندوق', 'المخزن'].map((label) => form(page).getByLabel(label, { exact: true }).inputValue()));
  proof.check(`${who}: the fund and the warehouse are filled`, filled.every(Boolean));
}
async function clean(s, name, from, but = () => false) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400 && !but(c));
  proof.check(`${name}: no failed call (${s.role})`, bad.length === 0, bad.map((c) => `${c.status} ${c.method} ${c.path}`).join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${name}: Arabic only (${s.role})`, latin.length === 0, latin.join(', '));
  await proof.step(s, name);
}
/** The window is the new line, alone, and the address says so. */
async function becameLine(page, who, nameAr) {
  await page.waitForURL((u) => u.searchParams.has('open'), { timeout: 20000 });
  await page.locator(id('line-step')).waitFor({ timeout: 20000 });
  const made = await linesNamed(nameAr);
  const open = new URL(page.url()).searchParams.get('open');
  const windows = await page.locator('[role="dialog"]:visible').count();
  proof.check(`${who}: one line was made and the window is it`, made.length === 1 && made[0].id === open && windows === 1, `${made.length} lines, ${windows} windows`);
  return open;
}

// ─── the cook, on a phone ───────────────────────────────────────────────────────────────────────────────────────────
async function cook(browser, d) {
  const s = await login(browser, 'Cook', { viewport: PHONE, touch: true });
  const { page } = s;
  const from = s.net.length;
  const nameAr = `KPROOF-KNEW بند الطباخ ${run}`;
  await visit(page, '/kitchen');
  await page.locator(id('home-quick')).getByRole('link', { name: 'بند إنتاج', exact: true }).click();
  await form(page).waitFor({ timeout: 15000 });

  await fill(page, d.mealId, 4);
  const first = await row(page, d.rice).getByLabel('الكمية').inputValue();
  await form(page).getByLabel('عدد الحصص').fill('10');
  await settle(page);
  const then = await row(page, d.rice).getByLabel('الكمية').inputValue();
  proof.check('cook: the check and the purchase follow the servings', first === '2' && then === '5' && (await row(page, d.oil).count()) === 1, `${first} → ${then}`);
  await details(page, nameAr, 'cook');

  const heights = await form(page).locator('input:not([type="checkbox"]), select, textarea').filter({ visible: true }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  proof.check('cook: fields of 44px or more', heights.length > 0 && heights.every((h) => h >= 44), heights.join(' '));
  const buy = press(page, 'quick-second');
  const box = await buy.boundingBox();
  proof.check('cook: «إنشاء وشراء المواد» is on screen, 44px or more', (await buy.innerText()).trim() === 'إنشاء وشراء المواد' && box.height >= 44 && box.y + box.height <= PHONE.height, JSON.stringify(box));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check('cook: nothing wider than the screen', wide <= 0, String(wide));
  await proof.axe(s, 'a new line that lacks materials');
  await shot(page, 'cook-new');

  // Two presses, three calls, one line.
  const before = s.net.length;
  await buy.dblclick();
  const lineId = await becameLine(page, 'cook', nameAr);
  await page.locator(`${id('line-step')}[data-step="receive"]`).waitFor({ timeout: 25000 });
  await settle(page);
  const sent = writes(s, before);
  const want = [`POST ${LINES}`, `POST ${LINES}/${lineId}/activate`, `POST ${LINES}/${lineId}/purchase-order`];
  proof.check('cook: create, activate and buy, each once', JSON.stringify(sent) === JSON.stringify(want), sent.join(', '));
  proof.check('cook: what was bought is waiting to be received', (await row(page, d.rice).count()) === 1 && (await row(page, d.oil).count()) === 1);
  await shot(page, 'cook-line');
  await clean(s, 'cook: the whole walk', from);
  await s.context.close();
}

// ─── the kitchen manager, on a desktop ──────────────────────────────────────────────────────────────────────────────
async function manager(browser, d) {
  const s = await login(browser, 'KitchenManager');
  const { page } = s;
  const from = s.net.length;
  const nameAr = `KPROOF-KNEW بند المدير ${run}`;
  await visit(page, '/kitchen/production?tab=lines&new=1');
  await form(page).waitFor({ timeout: 15000 });
  await fill(page, d.mealId, 10);
  await details(page, nameAr, 'manager');
  await proof.axe(s, 'a new line with its details');
  await proof.sweep(s, 'knew-window', { drawer: id('line-create') });
  await shot(page, 'manager-new');

  // The line is made and its activation refused: the window is the line, and says so.
  const activate = (url) => url.pathname.startsWith(LINES) && url.pathname.endsWith('/activate');
  await page.route(activate, (route) => route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ status: 409, title: 'Conflict', detail: REFUSED }) }), { times: 1 });
  const before = s.net.length;
  await press(page, 'quick-second').click();
  const lineId = await becameLine(page, 'manager', nameAr);
  const said = await page.locator(`${id('drawer-window')} [role="alert"]`).filter({ visible: true }).first().innerText();
  proof.check('manager: the line says what is missing, in words', said.includes('أُنشئ البند، ولم يكتمل تفعيله ولا شراء مواده') && said.includes(REFUSED), said);
  proof.check('manager: nothing was bought for a line that is not active', !writes(s, before).some((w) => w.endsWith('/purchase-order')), writes(s, before).join(', '));
  await proof.axe(s, 'a new line with a step missing');
  await shot(page, 'manager-missing');

  // The next step is this line's own button: the same line goes on.
  const main = press(page, 'line-main');
  proof.check('manager: «تفعيل» is the next step', (await main.innerText()).trim() === 'تفعيل', await main.innerText());
  await main.click();
  await page.locator(`${id('line-step')}[data-step="buy"]`).waitFor({ timeout: 20000 });
  const made = await linesNamed(nameAr);
  proof.check('manager: trying again made no second line', made.length === 1 && made[0].id === lineId && made[0].status === 'AwaitingMaterials', made.map((l) => l.status).join(', '));
  // The one refusal is the one answered above.
  const refused = s.net.slice(from).filter((c) => c.status === 409 && c.path.endsWith('/activate')).length;
  proof.check('manager: refused once', refused === 1, String(refused));
  await clean(s, 'manager: a refused step', from, (c) => c.status === 409 && c.path.endsWith('/activate'));

  if (d.stocked) await nothingShort(s, d.stocked);
  else log('no meal has all its materials in: «nothing short» is not walked');
  await s.context.close();
}
async function nothingShort(s, meal) {
  const { page } = s;
  const from = s.net.length;
  const nameAr = `KPROOF-KNEW بند مكتمل ${run}`;
  await visit(page, '/kitchen/production?tab=lines&new=1');
  await form(page).waitFor({ timeout: 15000 });
  await fill(page, meal.id, 1);
  await details(page, nameAr, 'nothing short');
  const save = (await press(page, 'dialog-save').innerText()).trim();
  const buying = (await press(page, 'quick-second').count()) + (await page.locator(id('line-buy')).filter({ visible: true }).count());
  proof.check('nothing short: one button, «إنشاء», and no purchase', save === 'إنشاء' && buying === 0, `${save}, ${buying}`);
  await shot(page, 'enough');
  const before = s.net.length;
  await press(page, 'dialog-save').click();
  await becameLine(page, 'nothing short', nameAr);
  proof.check('nothing short: one call', writes(s, before).join() === `POST ${LINES}`, writes(s, before).join(', '));
  await clean(s, 'nothing short', from);
}

const browser = await launch();
try {
  const d = await seed();
  // Two lines, two sessions: neither waits for the other.
  for (const r of await Promise.allSettled([cook(browser, d), manager(browser, d)])) {
    if (r.status === 'rejected') {
      proof.fail(`aborted: ${String(r.reason?.message ?? r.reason).split('\n')[0]}`);
      log(r.reason?.stack ?? '');
    }
  }
} catch (error) {
  proof.fail(`stopped: ${error.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
