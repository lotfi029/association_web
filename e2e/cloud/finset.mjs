// «إعدادات الحسابات» (ticket 156): live web proof, through the real /login, on desktop and phone at once.
//   Data: KPROOF- through the pages themselves (nothing deleted; every row added here is left stopped). The loan days are changed
//   once and put back in a `finally`.
//   1  the way in: no row in the menu; «إعدادات الوحدات» and a link on every finance page open it
//   2  the five sections, each with the API's own data: no failed call, no GUID, no Latin word, nothing wider than the screen, axe
//      The loan types beside the section list at 1440 and 1280 px: no sideways scroll, and a used type's buttons on screen
//      (when no type is used yet, one KPROOF- loan makes one)
//   3  one row added, renamed and stopped in each list, read back from the API
//   4  something typed: another section, a link and the browser's Back ask first; staying keeps it, leaving goes on
//   5  every old address opens its section
//   6  «ابدأ هنا»: each step opens its section ready to add; after the real save, going back shows the step done. The panel shows
//      only while setup is missing, so the readiness answer is given here as if nothing were set up until this page's own save;
//      the save itself, and what the server then says, are real
//   7  the loan days: set with the loan types (desktop), and only linked to from the finance settings
//   8  FinsetCategories (the funds and the categories, no «الإعدادات») gets there from the funds page and sees that section only;
//      FinsetNone (the funds only) sees no link, is refused the address, and no call of theirs is refused
//   Pictures: e2e/cloud/out/finset-desktop.png and finset-phone.png.
//
//   AMS_TEST_PASSWORD=… [AMS_CHROMIUM_PATH=…] node e2e/cloud/finset.mjs
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { IA_GROUPS, IA_PAGES } from '../../src/app/core/nav/ia.ts';
import { client, must, tokenFor } from './api.mjs';
import { closeSideList, failedCalls, hubTabs, latinWords, launch, log, login, openSideList, Proof, readUntil, settled, visit } from './login.mjs';
import { field, loanWorld, newTag, registerLoan } from './r2lib.mjs';

const proof = new Proof('finset');
const TAG = newTag('FS');
const WIDTHS = [
  { name: 'desktop', options: {} },
  { name: 'phone', options: { viewport: { width: 390, height: 844 }, touch: true } },
];
const SETUP = IA_PAGES.find((p) => p.id === 'fset');
const MENU_PAGES = IA_GROUPS.find((g) => g.id === 'fin').pages.filter((p) => !p.unlisted);
const LOANS = '/api/finance/loans';
const CATEGORIES = '/api/finance/categories?includeInactive=true';
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

const tid = (scope, id) => scope.locator(`[data-testid="${id}"]`);
const at = (page) => new URL(page.url()).pathname + new URL(page.url()).search;
const section = (tab) => `${SETUP.path}?tab=${tab}`;
const words = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const question = (page) => page.getByRole('dialog', { name: 'تغييرات لم تُحفظ' });
const row = (page, id) => page.locator(`main [data-row-id="${id}"]`).filter({ visible: true }).first();
const all = (path) => must('Admin', 'GET', `${LOANS}/${path}?includeInactive=true`);

async function clean(s, label) {
  const failed = failedCalls(s.net);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  const wide = await s.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  proof.check(`${label}: nothing scrolls sideways`, wide.sw <= wide.iw, `${wide.sw}/${wide.iw}`);
  await proof.step(s, label);
}

async function openSection(page, tab) {
  await visit(page, section(tab));
  await page.locator(`.hub[data-page-id="fset"][data-tab-id="${tab}"] .hub__panel--side > *`).first().waitFor({ timeout: 15000 });
  await settled(page);
}

// ─── who ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A person with no role and these grants only; created once, never deleted. */
async function ensureGrantedUser({ email, userName, nationalId, lastNameAr, grants }) {
  const admin = await tokenFor('Admin');
  let emp = await client.findEmployee(admin, { email, nationalId });
  if (!emp) {
    const department = (await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive);
    if (!department) throw new Error('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-FS', lastNameAr, nationalId, departmentId: department.id, hireDate: '2026-01-01', notes: `KPROOF finset: ${grants.join(', ')}; no role`, email });
    emp = await client.findEmployee(admin, { email, nationalId });
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? userName, { grant: !emp.hasSystemAccess });
  const { permissions } = await must('Admin', 'GET', `/api/employees/${emp.id}/permissions/map`);
  for (const permission of grants) {
    if (permissions.find((p) => p.permission === permission)?.overrideState === 'Granted') continue;
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, { permission, reason: 'KPROOF finset', expiresAt: null });
  }
}

// ─── 1: the way in ─────────────────────────────────────────────────────────────────────────────────────────────────
async function wayIn(s, name) {
  const { page } = s;
  const label = `${name} the way in`;
  await visit(page, '/settings?s=modules');
  await page.locator('[data-module="fset"]').click();
  await page.locator('.hub[data-page-id="fset"]').waitFor({ timeout: 15000 });
  await settled(page);
  proof.check(`${label}: «إعدادات الوحدات» opens it on its first section`, at(page) === section('categories'), at(page));
  proof.check(`${label}: it is no row of the menu, and its module is the current one`, (await page.locator('[data-nav-id="fset"]').count()) === 0 && (await page.locator('[data-mod-id="fin"]').getAttribute('aria-current')) === 'true');
  for (const from of MENU_PAGES) {
    await visit(page, `${from.path}?tab=${from.tabs[0].id}`);
    await settled(page);
    const link = tid(page, 'module-settings-link').filter({ visible: true });
    const box = (await link.count()) === 1 ? await link.boundingBox() : null;
    proof.check(`${label}: «${from.label}» links to it`, !!box && box.height >= (name === 'phone' ? 43.5 : 37.5) && (await words(link)) === SETUP.label, JSON.stringify(box));
    if (!box) continue;
    await link.click();
    await page.locator('.hub[data-page-id="fset"]').waitFor({ timeout: 15000 });
    proof.check(`${label}: … and the link opens it`, at(page) === section('categories'), at(page));
  }
  await clean(s, label);
}

// ─── 2: the sections ───────────────────────────────────────────────────────────────────────────────────────────────
async function sections(s, name) {
  const { page } = s;
  await visit(page, SETUP.path);
  const got = await hubTabs(page);
  proof.check(`${name}: the five sections, at the side`, got.join() === SETUP.tabs.map((t) => t.id).join(), got.join(' '));
  const [categories, products, days, centers, projects, settings] = await Promise.all([
    must('Admin', 'GET', CATEGORIES), all('products'), must('Admin', 'GET', `${LOANS}/settings`), all('centers'), all('projects'), must('Admin', 'GET', '/api/finance/settings'),
  ]);
  /** What each section must show: a selector, and how many of it at least (the other width adds rows meanwhile). */
  const holds = {
    categories: ['main [data-row-id]', categories.length],
    'loan-types': ['main [data-row-id]:has([data-product])', products.length],
    projects: ['main [data-row-id]', projects.length],
    centers: ['main [data-center]', centers.length],
    settings: ['main [data-setting]', settings.filter((x) => !x.key.startsWith('Finance.Loans.')).length],
  };
  for (const t of SETUP.tabs) {
    const label = `${name} «${t.label}»`;
    await openSection(page, t.id);
    const [selector, least] = holds[t.id];
    const shown = await readUntil(() => page.locator(selector).filter({ visible: true }).count(), (n) => n >= least);
    proof.check(`${label}: the API's rows`, shown >= least && least > 0, `${shown} of ${least}`);
    const opened = await openSideList(page);
    const current = await words(page.locator('[data-testid="section-list"] [aria-current="page"]'));
    if (opened) await closeSideList(page);
    proof.check(`${label}: is the current section`, current === t.label, current);
    if (t.id === 'loan-types') {
      const typed = await tid(page, 'loan-days').locator('input').evaluateAll((els) => els.map((e) => Number(e.value)));
      proof.check(`${label}: the loan days are the API's`, typed.join() === `${days.daysToExecution},${days.lateGraceDays}`, typed.join());
      await page.screenshot({ path: join(OUT, `finset-${name}.png`), fullPage: true });
    }
    if (t.id === 'settings') {
      proof.check(`${label}: the loan days are not set here; a link says where`, (await page.locator('[data-setting^="Finance.Loans."]').count()) === 0 && (await tid(page, 'loan-days-link').count()) === 1);
    }
    await proof.axe(s, label);
    await clean(s, label);
  }
}

// ─── 3: the lists ──────────────────────────────────────────────────────────────────────────────────────────────────
async function lists(s, name) {
  const { page } = s;
  const mark = name === 'phone' ? 'P' : 'D';
  const named = (what) => `KPROOF ${what} ${TAG}${mark}`;
  const press = async (scope, label) => {
    await button(scope, label).click();
    await settled(page);
  };

  // a category: its window opens after the save, and holds the edit and the stop
  const category = named('بند');
  await openSection(page, 'categories');
  await tid(page, 'category-new').locator('button').click();
  await field(page, '[data-testid="category-create"]', 'الكود', `${TAG}${mark}`.slice(-12));
  await field(page, '[data-testid="category-create"]', 'الاسم', category);
  await press(page, 'إنشاء البند');
  const findCategory = async (nameAr) => (await must('Admin', 'GET', CATEGORIES)).find((c) => c.nameAr === nameAr);
  const added = await findCategory(category);
  proof.check(`${name}: a category is added and opens`, !!added && new URL(page.url()).searchParams.get('open') === added.id, at(page));
  const win = tid(page, 'drawer-window').last();
  await press(win, 'تعديل');
  await win.getByLabel('الاسم', { exact: true }).fill(`${category} 2`);
  await press(win, 'حفظ');
  proof.check(`${name}: the category is renamed`, (await findCategory(`${category} 2`))?.id === added?.id);
  await press(win, 'تعطيل البند');
  proof.check(`${name}: the category is stopped`, (await findCategory(`${category} 2`))?.isActive === false);
  await clean(s, `${name} a category`);

  // a loan type
  const type = named('تمويل');
  const TYPE = '[data-testid="product-form"]';
  const typeRow = (nameAr) => page.locator(`main [data-row-id]:has([data-product="${nameAr}"])`);
  await openSection(page, 'loan-types');
  await tid(page, 'product-new').locator('button').click();
  await field(page, TYPE, 'اسم التمويل', type);
  await field(page, TYPE, 'قيمة التمويل (جنيه)', 12000);
  await proof.axe(s, `${name} a new loan type`);
  await press(page, 'حفظ النوع');
  await typeRow(type).waitFor({ timeout: 10000 });
  await press(typeRow(type), 'تعديل');
  await field(page, TYPE, 'اسم التمويل', `${type} 2`);
  await press(page, 'حفظ النوع');
  await typeRow(`${type} 2`).waitFor({ timeout: 10000 });
  await press(typeRow(`${type} 2`), 'إيقاف');
  const product = (await all('products')).find((p) => p.nameAr === `${type} 2`);
  proof.check(`${name}: a loan type is added, renamed and stopped`, product?.amount === 12000 && product.isActive === false, JSON.stringify(product && [product.amount, product.isActive]));
  await clean(s, `${name} a loan type`);

  // a project
  const project = named('مشروع');
  await openSection(page, 'projects');
  await tid(page, 'project-new').locator('button').click();
  await field(page, '[data-testid="project-form"]', 'اسم المشروع', project);
  await proof.axe(s, `${name} a new project`);
  await press(page, 'حفظ المشروع');
  const madeProject = (await all('projects')).find((p) => p.nameAr === project);
  proof.check(`${name}: a project is added`, !!madeProject);
  if (madeProject) {
    await press(row(page, madeProject.id), 'تعديل');
    await field(page, '[data-testid="project-form"]', 'اسم المشروع', `${project} 2`);
    await press(page, 'حفظ المشروع');
    await press(row(page, madeProject.id), 'إيقاف');
    const now = (await all('projects')).find((p) => p.id === madeProject.id);
    proof.check(`${name}: the project is renamed and stopped`, now.nameAr === `${project} 2` && !now.isActive, JSON.stringify([now.nameAr, now.isActive]));
  }
  await clean(s, `${name} a project`);

  // a centre and its village
  const center = named('مركز');
  const village = named('قرية');
  const PLACE = '[data-testid="place-form"]';
  await openSection(page, 'centers');
  await tid(page, 'center-new').locator('button').click();
  await field(page, PLACE, 'اسم المركز', center);
  await press(page, 'حفظ المركز');
  const centerBox = (nameAr) => page.locator(`main [data-center="${nameAr}"]`);
  await press(centerBox(center), 'قرية جديدة');
  await field(page, PLACE, 'اسم القرية', village);
  await press(page, 'حفظ القرية');
  const villageRow = (nameAr) => centerBox(center).locator(`[data-village="${nameAr}"]`);
  await press(villageRow(village), 'تعديل');
  await field(page, PLACE, 'اسم القرية', `${village} 2`);
  await press(page, 'حفظ القرية');
  await press(villageRow(`${village} 2`), 'إيقاف');
  const madeCenter = (await all('centers')).find((c) => c.nameAr === center);
  const madeVillage = (await all('villages')).find((v) => v.nameAr === `${village} 2`);
  proof.check(`${name}: a village is added in its centre, renamed and stopped`, !!madeVillage && madeVillage.centerId === madeCenter?.id && !madeVillage.isActive);
  // The centre's own buttons come before its villages'.
  await button(centerBox(center), 'تعديل').first().click();
  await field(page, PLACE, 'اسم المركز', `${center} 2`);
  await press(page, 'حفظ المركز');
  await button(centerBox(`${center} 2`), 'إيقاف').first().click();
  await settled(page);
  const centerNow = (await all('centers')).find((c) => c.id === madeCenter?.id);
  proof.check(`${name}: a centre is added, renamed and stopped`, centerNow?.nameAr === `${center} 2` && !centerNow.isActive, JSON.stringify(centerNow && [centerNow.nameAr, centerNow.isActive]));
  await clean(s, `${name} a centre and a village`);
}

// ─── 4: leaving ────────────────────────────────────────────────────────────────────────────────────────────────────
async function leaving(s, name) {
  const { page } = s;
  const label = `${name} leaving`;
  const stay = () => button(question(page), 'متابعة التعديل').click();
  const leave = () => button(question(page), 'تجاهل التغييرات').click();
  const asked = () => question(page).waitFor({ timeout: 5000 }).then(() => true, () => false);

  // another section
  await openSection(page, 'loan-types');
  const grace = page.getByLabel('أيام السماح قبل اعتبار القسط متأخرًا', { exact: true });
  const saved = await grace.inputValue();
  const typed = String(Number(saved) + 1);
  await grace.fill(typed);
  await openSideList(page);
  await page.locator('[data-section="projects"]').click();
  proof.check(`${label}: another section asks first`, (await asked()) && at(page) === section('loan-types'), at(page));
  await proof.axe(s, `${label}: the question`);
  await stay();
  proof.check(`${label}: staying keeps what was typed`, (await grace.inputValue()) === typed && at(page) === section('loan-types'));
  await openSideList(page);
  await page.locator('[data-section="projects"]').click();
  await asked();
  await leave();
  await page.waitForURL((u) => u.searchParams.get('tab') === 'projects', { timeout: 10000 });
  await openSection(page, 'loan-types');
  proof.check(`${label}: what was not saved is not there`, (await grace.inputValue()) === saved, await grace.inputValue());

  // a link of the section itself
  await openSection(page, 'settings');
  const cash = page.locator('[data-setting="Finance.CashDenominations"] input');
  await cash.fill(`${await cash.inputValue()},1`);
  await tid(page, 'loan-days-link').click();
  proof.check(`${label}: a link asks first`, (await asked()) && at(page) === section('settings'), at(page));
  await leave();
  await page.waitForURL((u) => u.searchParams.get('tab') === 'loan-types', { timeout: 10000 });

  // the browser's Back, from a window with a name typed
  await visit(page, '/finance/funds');
  await tid(page, 'module-settings-link').filter({ visible: true }).click();
  await tid(page, 'category-new').locator('button').click();
  await field(page, '[data-testid="category-create"]', 'الاسم', 'KPROOF');
  await page.goBack();
  // The browser changes the address before the guard can ask: what counts is the question, over the section and its window.
  const asksNow = await asked();
  const kept = (await page.locator('.hub[data-page-id="fset"][data-tab-id="categories"]').isVisible()) && (await tid(page, 'category-create').isVisible());
  proof.check(`${label}: the browser's Back asks first, the section and its window still on screen`, asksNow && kept, JSON.stringify({ asked: asksNow, kept }));
  await stay();
  proof.check(`${label}: staying keeps the window`, (await tid(page, 'category-create').getByLabel('الاسم', { exact: true }).inputValue()) === 'KPROOF' && at(page) === section('categories'), at(page));
  await page.goBack();
  await asked();
  await leave();
  const back = await page.waitForURL((u) => u.pathname === '/finance/funds', { timeout: 10000 }).then(() => true, () => false);
  proof.check(`${label}: leaving goes back`, back, at(page));
  await settled(page);
  await clean(s, label);
}

// ─── 5: the old addresses ──────────────────────────────────────────────────────────────────────────────────────────
const OLD = [
  ['/finance/settings', 'categories'],
  ['/finance/settings?tab=categories', 'categories'],
  ['/finance/settings?tab=settings', 'settings'],
  ['/finance/categories', 'categories'],
  ['/settings?s=categories', 'categories'],
  ['/settings?s=finance', 'settings'],
  ['/finance/loans?tab=setup', 'loan-types'],
];
async function oldAddresses(s, name) {
  const { page } = s;
  for (const [address, tab] of OLD) {
    await visit(page, address);
    const on = await page.locator('.hub[data-page-id="fset"]').getAttribute('data-tab-id', { timeout: 10000 }).catch(() => 'none');
    proof.check(`${name}: ${address} opens «${tab}»`, on === tab && at(page) === section(tab), at(page));
  }
  for (const address of ['/settings?s=funds', '/finance/settings?tab=funds']) {
    await visit(page, address);
    proof.check(`${name}: ${address} still opens the funds`, new URL(page.url()).pathname === '/finance/funds', at(page));
  }
  await clean(s, `${name} old addresses`);
}

// ─── 6: «ابدأ هنا» ─────────────────────────────────────────────────────────────────────────────────────────────────
async function start(s, name) {
  const { page } = s;
  const label = `${name} «ابدأ هنا»`;
  const nameOf = (what) => `KPROOF ${what} بداية ${TAG}${name === 'phone' ? 'P' : 'D'}`;
  const from = s.net.length;
  const savedHere = (path) => (s.net.slice(from).some((c) => c.method === 'POST' && c.path === `${LOANS}/${path}` && c.status < 300) ? 1 : 0);
  await page.route('**/api/finance/loans/readiness', async (route) => {
    const answer = await route.fetch();
    if (!answer.ok()) return route.fulfill({ response: answer });
    const json = { ...(await answer.json()), activeAccounts: 0, availableBalance: 0, largestAccountAvailable: 0 };
    return route.fulfill({ response: answer, json: { ...json, activeProducts: savedHere('products'), centersWithActiveVillage: savedHere('villages'), activeProjects: savedHere('projects') } });
  });
  const now = async () => {
    await visit(page, '/finance/loans?tab=dashboard');
    await tid(page, 'loan-start-panel').waitFor({ timeout: 15000 });
    await settled(page);
  };
  const ok = async (key) => (await tid(page, `start-${key}`).getAttribute('data-ok')) === 'true';
  /** Presses the step, saves in the section it opens, and goes back by the browser. */
  const step = async (key, tab, save) => {
    await now();
    proof.check(`${label} ${key}: is missing`, !(await ok(key)));
    await tid(page, `start-link-${key}`).click();
    await page.waitForURL((u) => u.pathname === SETUP.path && !u.searchParams.has('new'), { timeout: 15000 });
    await settled(page);
    proof.check(`${label} ${key}: opens «${tab}» with its form open`, at(page) === section(tab) && (await tid(page, 'drawer-window').count()) === 1, at(page));
    await save();
    await settled(page);
    await page.goBack();
    await tid(page, `start-${key}`).waitFor({ timeout: 15000 });
    await proof.until(`${label} ${key}: going back shows it done`, () => ok(key));
  };

  await step('product', 'loan-types', async () => {
    await field(page, '[data-testid="product-form"]', 'اسم التمويل', nameOf('تمويل'));
    await field(page, '[data-testid="product-form"]', 'قيمة التمويل (جنيه)', 12000);
    await button(page, 'حفظ النوع').click();
  });
  await step('project', 'projects', async () => {
    await field(page, '[data-testid="project-form"]', 'اسم المشروع', nameOf('مشروع'));
    await button(page, 'حفظ المشروع').click();
  });
  await step('place', 'centers', async () => {
    const PLACE = '[data-testid="place-form"]';
    // A centre with no village waits for one: its village's form opens. Else a centre is asked for first.
    if (await tid(page, 'place-form').getByLabel('اسم المركز', { exact: true }).count()) {
      await field(page, PLACE, 'اسم المركز', nameOf('مركز'));
      await button(page, 'حفظ المركز').click();
      await settled(page);
      await button(page.locator(`main [data-center="${nameOf('مركز')}"]`), 'قرية جديدة').click();
    }
    await field(page, PLACE, 'اسم القرية', nameOf('قرية'));
    await button(page, 'حفظ القرية').click();
  });
  await now();
  await tid(page, 'start-link-account').click();
  await page.waitForURL((u) => u.pathname === '/finance/accounts', { timeout: 15000 });
  await settled(page);
  proof.check(`${label} account: opens the accounts, with «حساب جديد» there`, await button(page.locator('main'), 'حساب جديد').isVisible(), at(page));
  await now();
  await tid(page, 'start-link-balance').click();
  await page.waitForURL((u) => u.pathname === '/finance/transactions', { timeout: 15000 });
  await tid(page, 'drawer-window').first().waitFor({ timeout: 10000 });
  proof.check(`${label} balance: opens a new «قبض»`, true, at(page));
  await page.unroute('**/api/finance/loans/readiness');

  const real = await must('Admin', 'GET', `${LOANS}/readiness`);
  proof.check(`${label}: the server counts them too`, real.activeProducts > 0 && real.activeProjects > 0 && real.centersWithActiveVillage > 0, JSON.stringify(real));
  // Left stopped, like every row of this proof.
  for (const path of ['products', 'projects', 'villages', 'centers']) {
    for (const x of (await all(path)).filter((r) => r.nameAr.includes(TAG) && r.nameAr.includes('بداية') && r.nameAr.endsWith(name === 'phone' ? 'P' : 'D') && r.isActive)) {
      await must('Admin', 'POST', `${LOANS}/${path}/${x.id}/status`, { isActive: false });
    }
  }
  await clean(s, label);
}

// ─── the types table beside the section list ───────────────────────────────────────────────────────────────────────
/** A type some loan uses, the row with the most in it; a KPROOF loan makes one when no type is used yet. */
async function usedType() {
  const used = async () => (await all('products')).find((p) => p.isLocked);
  const found = await used();
  if (found) return found;
  const tag = `${TAG} مستخدم`;
  await registerLoan('Admin', await loanWorld(tag), { name: `KPROOF مستفيد ${tag}` });
  return used();
}

async function typesTable(s) {
  const { page } = s;
  const type = await usedType();
  proof.check('there is a used loan type to look at', !!type);
  if (!type) return;
  const before = page.viewportSize();
  for (const width of [1440, 1280]) {
    const label = `the loan types @${width}`;
    await page.setViewportSize({ width, height: 900 });
    await openSection(page, 'loan-types');
    const row = page.locator('main [data-testid="products-table"] [data-row-id]').filter({ hasText: type.nameAr }).filter({ hasText: 'مستخدم' }).first();
    await row.waitFor({ timeout: 10000 });
    await row.scrollIntoViewIfNeeded();
    const box = await page.locator('[data-testid="products-table"]').evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
    proof.check(`${label}: the table is no wider than its card`, box.scroll <= box.client, `${box.scroll}/${box.client}`);
    const buttons = await row.locator('button').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        const card = e.closest('[data-testid="products-table"]').getBoundingClientRect();
        const inside = r.width > 0 && r.left >= Math.max(0, card.left) && r.right <= Math.min(innerWidth, card.right) && r.top >= 0 && r.bottom <= innerHeight;
        return { name: e.textContent.trim(), inside, x: `${Math.round(r.left)}..${Math.round(r.right)}` };
      }),
    );
    const names = buttons.map((b) => b.name).join('|');
    proof.check(`${label}: the three buttons of a used type are on screen`, names === `تعديل|نسخ كنوع جديد|${type.isActive ? 'إيقاف' : 'تفعيل'}` && buttons.every((b) => b.inside), JSON.stringify(buttons));
    await page.screenshot({ path: join(OUT, `finset-types-${width}.png`) });
  }
  await page.setViewportSize(before);
  await clean(s, 'the loan types table');
}

// ─── 7: the loan days ──────────────────────────────────────────────────────────────────────────────────────────────
async function loanDays(s, before) {
  const { page } = s;
  const next = { daysToExecution: before.daysToExecution, lateGraceDays: before.lateGraceDays === 9 ? 8 : 9 };
  await openSection(page, 'loan-types');
  await page.getByLabel('أيام السماح قبل اعتبار القسط متأخرًا', { exact: true }).fill(String(next.lateGraceDays));
  await button(page, 'حفظ أيام القرض').click();
  await settled(page);
  const now = await must('Admin', 'GET', `${LOANS}/settings`);
  proof.check('the loan days are saved with the loan types', now.daysToExecution === next.daysToExecution && now.lateGraceDays === next.lateGraceDays, JSON.stringify(now));
  const key = (await must('Admin', 'GET', '/api/finance/settings')).find((x) => x.key === 'Finance.Loans.LateGraceDays');
  proof.check('… and it is the one value the finance settings hold', Number(key?.value) === next.lateGraceDays, key?.value);
  await clean(s, 'the loan days');
}

// ─── 8: who may open less ──────────────────────────────────────────────────────────────────────────────────────────
async function reader(browser, role, options, name, seesCategories) {
  const s = await login(browser, role, options);
  const { page } = s;
  const label = `${name} ${role}`;
  try {
    await visit(page, '/finance/funds');
    await settled(page);
    const link = tid(page, 'module-settings-link').filter({ visible: true });
    proof.check(`${label}: ${seesCategories ? 'the funds page links to the settings' : 'no link'}`, (await link.count()) === (seesCategories ? 1 : 0));
    proof.check(`${label}: no «الإعدادات» in the menu`, (await page.locator('[data-nav-id="settings"], [data-nav-id="fset"]').count()) === 0);
    if (seesCategories && (await link.count())) {
      await link.click();
      await page.locator('.hub[data-page-id="fset"]').waitFor({ timeout: 15000 });
      await settled(page);
      const got = await hubTabs(page);
      proof.check(`${label}: that section only`, got.join() === 'categories' && at(page) === section('categories'), `${got.join(' ')} ${at(page)}`);
      proof.check(`${label}: reads only`, (await tid(page, 'category-new').count()) === 0);
      await proof.axe(s, label);
      await clean(s, label);
    }
    await visit(page, seesCategories ? section('loan-types') : SETUP.path);
    proof.check(`${label}: ${seesCategories ? 'another section' : 'the address'} is refused`, new URL(page.url()).pathname === '/not-authorized', at(page));
    await clean(s, `${label}, the refused address`);
  } finally {
    await s.context.close();
  }
}

async function walk(s, name) {
  try {
    for (const part of [wayIn, sections, lists, leaving, oldAddresses, start]) {
      try {
        await part(s, name);
      } catch (e) {
        proof.fail(`${name} ${part.name}: ${String(e.stack ?? e).split('\n').slice(0, 3).join(' ')}`);
        await s.page.unrouteAll({ behavior: 'ignoreErrors' });
        await s.page.screenshot({ path: join(OUT, `finset-error-${name}-${part.name}.png`) }).catch(() => undefined);
      }
    }
  } finally {
    if (name !== 'desktop') await s.context.close();
  }
}

const browser = await launch();
let days = null;
try {
  // One sign-in at a time: two of one user at the same moment make one answer 409.
  await tokenFor('Admin');
  days = await must('Admin', 'GET', `${LOANS}/settings`);
  const funds = ['Finance.Funds.View', 'Finance.Funds.AllFunds'];
  await ensureGrantedUser({ email: 'kproof.finsetcategories@local', userName: 'kproof.finsetcategories', nationalId: '29001010199953', lastNameAr: 'قارئ البنود', grants: [...funds, 'Finance.Categories.View'] });
  await ensureGrantedUser({ email: 'kproof.finsetnone@local', userName: 'kproof.finsetnone', nationalId: '29001010199954', lastNameAr: 'قارئ الصناديق', grants: funds });
  for (const role of ['FinsetCategories', 'FinsetNone']) await tokenFor(role);

  const sessions = {};
  for (const { name, options } of WIDTHS) sessions[name] = await login(browser, 'Admin', options);
  await Promise.all(WIDTHS.map(({ name }) => walk(sessions[name], name)));
  await typesTable(sessions.desktop).catch((e) => proof.fail(`the loan types table: ${String(e).split('\n')[0]}`));
  // Alone: the other width reads the same days.
  await loanDays(sessions.desktop, days);
  await sessions.desktop.context.close();

  for (const { name, options } of WIDTHS) {
    await reader(browser, 'FinsetCategories', options, name, true);
    await reader(browser, 'FinsetNone', options, name, false);
  }
} catch (e) {
  proof.fail(`threw: ${e.stack ?? e}`);
} finally {
  if (days) {
    await must('Admin', 'PUT', `${LOANS}/settings`, days).then(
      () => log(`the loan days are put back: ${JSON.stringify(days)}`),
      (e) => proof.fail(`the loan days were not put back: ${e.message}`),
    );
  }
  await browser.close();
  proof.finish();
}
