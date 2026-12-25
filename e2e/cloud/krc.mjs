// «الوجبات والوصفات»: the meals' live proof (association_docs#95), through the real /login. It writes one KPROOF- meal per walk
// and deletes nothing.
//   1. Admin (desktop) and KitchenManager (phone): a new meal opens its window; its first recipe is started, an item is added
//      and changed in its row, the version is made current and frozen; the frozen one says why it cannot be edited, and
//      «نسخة جديدة» copies it into one that can. The full page opens at the same version, and so does the old version address.
//   2. Admin: closing with something typed asks first. The list has the meal with its version, its cost, and its status after
//      it is stopped.
//   3. Cook: reads the same meal, is offered nothing that changes it, and every cost is «—».
//   Every step: no failed call, no visible id, no Latin word, nothing wider than the screen.
//   node e2e/cloud/krc.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { must } from './api.mjs';
import { latinWords, launch, log, login, Proof, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('krc');
const TAG = `KPROOF-وجبة ${Date.now().toString(36).toUpperCase()}`;
const LIST = '/kitchen/production?tab=meals';
const VERSIONS = '/api/kitchen/recipe-versions/';

/** The answer of a call. What it wrote is read from the API: the browser may drop an answer's body. */
const answers = (page, method, test) => page.waitForResponse((r) => r.request().method() === method && test(new URL(r.url()).pathname));
const versionInAddress = (page) => new URL(page.url()).searchParams.get('version');

/** After one step: no failed call, no id, no Latin word, nothing wider than the screen. */
async function clean(s, name, from) {
  const bad = s.net.slice(from).filter((c) => c.status >= 400);
  const latin = await latinWords(s.page);
  const wide = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${s.role}: ${name}: clean`, !bad.length && !latin.length && wide <= 0, JSON.stringify({ bad: bad.map((c) => `${c.method} ${c.path} ${c.status}`), latin, wide }));
  await proof.step(s, name);
  if (shots) await s.page.screenshot({ path: `${shots}/krc-${s.role}-${name.replace(/\s+/g, '-')}.png` });
}

/** Presses a button and waits for its call, then for the reads after it. */
async function press(page, testId, method, test) {
  const answer = answers(page, method, test);
  await page.getByTestId(testId).click();
  const res = await answer;
  await settled(page);
  return res;
}

async function walk(browser, role, opts) {
  const s = await login(browser, role, opts);
  const { page } = s;
  const name = `${TAG} ${role}`;
  let from = s.net.length;
  await visit(page, `${LIST}&new=1`);
  const create = page.getByTestId('kmeal-create');
  await create.getByLabel('اسم الوجبة', { exact: true }).fill(name);
  await create.getByLabel('مدة الصلاحية', { exact: true }).fill('24');
  const made = answers(page, 'POST', (p) => p === '/api/kitchen/meals');
  await create.getByRole('button', { name: 'إنشاء الوجبة' }).click();
  await made;
  const [{ id: mealId }] = (await must('Admin', 'GET', `/api/kitchen/meals?search=${encodeURIComponent(name)}`)).filter((m) => m.nameAr === name);
  const win = page.getByTestId('kmeal-window');
  await win.getByText('لا وصفة لهذه الوجبة بعد').waitFor();
  await clean(s, 'new meal', from);

  from = s.net.length;
  await press(page, 'kversion-new', 'POST', (p) => p.endsWith('/recipe-versions'));
  const add = page.getByTestId('recipe-add');
  await add.getByLabel('صنف آخر', { exact: true }).fill('KPROOF');
  await add.getByRole('option').first().click();
  await add.locator('input[type="number"]').fill('0.1');
  const added = await press(page, 'kingredient-new', 'POST', (p) => p.endsWith('/ingredients'));
  const row = page.locator('[data-testid^="recipe-row-"]');
  proof.check(`${role}: an item is added in its row`, added.status() === 201 && (await row.count()) === 1, String(added.status()));
  await clean(s, 'first recipe', from);

  if (role === 'Admin') {
    await row.locator('input[type="number"]').fill('0.3');
    await page.getByTestId('drawer-close').click();
    const ask = page.getByTestId('confirm-window');
    await ask.waitFor();
    await ask.getByRole('button', { name: 'متابعة التعديل' }).click();
    proof.check('closing with something typed asks first, and keeps it', (await row.locator('input[type="number"]').inputValue()) === '0.3');
  }

  from = s.net.length;
  await row.locator('input[type="number"]').fill('0.2');
  proof.check(`${role}: the quantity is saved from its row`, (await press(page, 'kversion-save', 'PUT', (p) => p.includes('/ingredients/'))).ok());
  proof.check(`${role}: the version is made current`, (await press(page, 'kversion-activate', 'POST', (p) => p.endsWith('/activate'))).ok());
  await page.getByTestId('kversion-freeze').click();
  const frozen = answers(page, 'POST', (p) => p.endsWith('/freeze'));
  await page.getByTestId('recipe-freeze').getByRole('button', { name: 'تأكيد التجميد' }).click();
  proof.check(`${role}: the version is frozen`, (await frozen).ok());
  await page.getByTestId('recipe-frozen').waitFor();
  const why = await page.getByTestId('recipe-frozen').innerText();
  const fields = await page.getByTestId('recipe').locator('input, select, textarea').count();
  proof.check(`${role}: a frozen version says why, and has nothing to type in`, why.includes('مجمّدة') && why.includes('نسخة جديدة') && fields === 0, `${fields} fields`);
  await clean(s, 'current and frozen', from);

  from = s.net.length;
  await press(page, 'kversion-copy', 'POST', (p) => p.endsWith('/recipe-versions'));
  const { versions } = await must('Admin', 'GET', `/api/kitchen/meals/${mealId}`);
  const copy = versions.find((v) => v.version === 2 && !v.isFrozen)?.id;
  await page.getByTestId('kversion-save').waitFor();
  proof.check(`${role}: «نسخة جديدة» copies it into one that can be edited`, !!copy && versionInAddress(page) === copy && (await row.count()) === 1, `${versions.length} versions`);
  await clean(s, 'copied', from);

  from = s.net.length;
  await page.getByTestId('drawer-page-link').click();
  await page.waitForURL((u) => u.pathname === `/kitchen/masters/meals/${mealId}`);
  await page.getByTestId('kversion-save').waitFor();
  proof.check(`${role}: the full page opens at the same version`, versionInAddress(page) === copy);
  await clean(s, 'full page', from);
  from = s.net.length;
  await visit(page, `/kitchen/recipe-versions/${copy}`);
  await page.getByTestId('kversion-save').waitFor();
  proof.check(`${role}: the old version address opens the meal at it`, new URL(page.url()).pathname === `/kitchen/masters/meals/${mealId}` && versionInAddress(page) === copy, page.url());
  await clean(s, 'old address', from);
  await s.context.close();
  return { mealId, name };
}

/** The meal's row, found by its whole name. */
async function find(page, name) {
  await visit(page, LIST);
  await page.getByTestId('kmeal-search').fill(name);
  const row = page.locator('[data-row-id]');
  await row.first().waitFor();
  await settled(page);
  return row;
}

async function inTheList(browser, { mealId, name }) {
  const s = await login(browser, 'Admin');
  const { page } = s;
  const from = s.net.length;
  const row = await find(page, name);
  const said = await row.innerText();
  proof.check('the list shows the meal with its current version and shelf life', (await row.count()) === 1 && /RCP_\d+/.test(said) && said.includes('24 ساعة'), said.replace(/\s+/g, ' '));
  proof.check('a cost is read for the version on the row', s.net.slice(from).some((c) => c.method === 'GET' && c.path.startsWith(VERSIONS)));
  await row.click();
  proof.check('the meal is stopped', (await press(page, 'kmeal-active', 'PUT', (p) => p === `/api/kitchen/meals/${mealId}/active`)).ok());
  await page.getByTestId('drawer-close').click();
  await page.getByTestId('ready-off').click();
  await settled(page);
  proof.check('a stopped meal is under «موقوفة»', (await row.count()) === 1 && (await row.innerText()).includes('موقوفة'));
  await clean(s, 'the list', from);
  await s.context.close();
}

async function cook(browser, { mealId, name }) {
  const s = await login(browser, 'Cook');
  const { page } = s;
  const from = s.net.length;
  const row = await find(page, name);
  proof.check('Cook: no cost in the list, and none is asked for', !(await row.innerText()).includes('ج.م') && !s.net.slice(from).some((c) => c.path.startsWith(VERSIONS)));
  await visit(page, `/kitchen/masters/meals/${mealId}`);
  await page.getByTestId('recipe-cost').waitFor();
  const buttons = await page.locator('[data-testid^="kversion-"], [data-testid^="kmeal-"]:is(ams-button), [data-testid="recipe"] :is(input, select)').count();
  proof.check('Cook: reads the recipe and is offered no change', buttons === 0, String(buttons));
  proof.check('Cook: the cost is «—»', (await page.getByTestId('recipe-cost').innerText()).includes('—'));
  await clean(s, 'reads the recipe', from);
  await s.context.close();
}

const browser = await launch();
try {
  // The two walks write a meal each, so they run side by side; what reads a walk's meal waits for it.
  const guarded = (run) =>
    run().catch((e) => {
      proof.fail(`aborted: ${e.message.split('\n')[0]}`);
      log(e.stack);
      return null;
    });
  const [admin, manager] = await Promise.all([
    guarded(() => walk(browser, 'Admin')),
    guarded(() => walk(browser, 'KitchenManager', { viewport: { width: 390, height: 844 }, touch: true })),
  ]);
  await Promise.all([admin && guarded(() => inTheList(browser, admin)), manager && guarded(() => cook(browser, manager))]);
} finally {
  await browser.close();
  proof.finish();
}
