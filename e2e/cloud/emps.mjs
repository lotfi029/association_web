// «الموظفون» as a table (association_docs#173), live: the Admin, HR and a department manager, each on a desktop and a phone,
// through the real /login. For each: the columns they may see, the three counts and the departments' counts (= the API), a count
// that filters and is removed above the list, the search by national number, «تصفية» in the side window, an empty result with
// «عرض الكل», a row that opens the person at the side (more in empwin.mjs), and no failed call, no GUID, Arabic only, axe, every width.
//   node e2e/cloud/emps.mjs [role...]      Makes one lasting department (KPEMPS) with two people, managed by kproof.manager.
import { must } from './api.mjs';
import { failedCalls, latinWords, launch, log, login, Proof, ROLES, settled, visibleGuids, visit } from './login.mjs';

ROLES.Manager = 'kproof.manager@local';
const VIEWS = { desktop: {}, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const NEED = 'المطلوب الآن';
const ALL = ['الموظف', 'القسم', 'الأدوار', 'الدخول', 'الحالة', NEED];
/** What a row of the API needs first, as the start of its words («استثناء ينتهي» goes on with the day). */
function needOf(e) {
  if (e.hasSystemAccess && e.lockoutEnd && new Date(e.lockoutEnd) > new Date()) return 'الحساب مقفل';
  if (e.hasSystemAccess && e.hasRole === false) return 'دخول بلا دور';
  if (e.exceptionEndsAt) return 'استثناء ينتهي';
  return e.hasSystemAccess && e.mustChangePassword ? 'كلمة مرور مؤقتة' : '';
}
const NATIONAL_IDS = ['29002020199311', '29002020199321'];
const proof = new Proof('emps');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const totalOf = async (role, query) => (await must(role, 'GET', `/api/employees?page=0&pageSize=1&${query}`)).totalCount;

async function team() {
  const admin = 'admin@local';
  const find = async (text) => (await must(admin, 'GET', `/api/employees?searchText=${text}`)).items[0];
  let department = (await must(admin, 'GET', '/api/departments')).find((d) => d.code === 'KPEMPS');
  department ??= await must(admin, 'POST', '/api/departments', { code: 'KPEMPS', nameAr: 'KPROOF-فريق الموظفين' });
  const manager = await find('29001010199071');
  if (!manager) throw new Error('kproof.manager not found');
  for (const [i, nationalId] of NATIONAL_IDS.entries()) {
    if (await find(nationalId)) continue;
    await must(admin, 'POST', '/api/employees', { firstNameAr: 'KPROOF-موظف', lastNameAr: ['الفريق الأول', 'الفريق الثاني'][i], nationalId, departmentId: department.id, hireDate: '2026-01-01', notes: 'KPROOF', email: null, phoneNumber: null, dateOfBirth: null, address: null });
  }
  await must(admin, 'PUT', `/api/departments/${department.id}/manager`, { managerId: manager.id });
}

async function walk(s, role, view) {
  const { page: pg } = s;
  const name = `${role} (${view})`;
  const phone = view === 'phone';
  const check = (label, ok, detail) => proof.check(`${name}: ${label}`, ok, detail);
  const words = (sel) => pg.$$eval(sel, (els) => els.filter((e) => e.offsetParent).map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
  const rows = () => pg.locator('[data-row-id]').count();
  const chips = () => words('.ams-chip');
  const first = '[data-testid="employees-table"] [data-row-id]';
  /** On a phone the window is the whole screen, with its main button at the bottom and across it. */
  const fills = async (win, label) => {
    const box = await win.boundingBox();
    check(`${label} fills the screen`, box.x === 0 && box.y === 0 && box.width === 390 && box.height === 844, JSON.stringify(box));
    const main = await win.locator('[data-testid="dialog-save"] button').boundingBox();
    check(`the main button of ${label} is at the bottom, across the screen`, main.y > 844 - 160 && main.width > 330, JSON.stringify(main));
  };

  // The list shows as many rows as the window holds; this proof compares 20.
  await visit(pg, '/employees?pageSize=20');
  await pg.locator(first).first().waitFor();
  await settled(pg);

  // A card has the need in its foot, with no title over it.
  const want = ALL.filter((c) => (role !== 'Manager' || c !== 'الأدوار') && (!phone || c !== NEED));
  const heads = phone ? ['الموظف', ...(await words(`${first}:first-child dt`)), 'الحالة'] : await words('[data-testid="employees-table"] thead th');
  check('the columns', same([...heads].sort(), [...want].sort()), heads.join(' | '));
  const listed = await must(role, 'GET', '/api/employees?page=0&pageSize=20');
  const needs = await pg.$$eval(first, (els) => els.map((e) => [e.dataset.rowId, e.querySelector('.need strong')?.innerText.trim() ?? '']));
  const wrong = listed.items.filter((e) => {
    const said = needs.find(([id]) => id === e.id)?.[1];
    return said === undefined || (needOf(e) ? !said.startsWith(needOf(e)) : said !== '');
  });
  check('each row says what the person needs first = the API', wrong.length === 0, wrong.map((e) => `${e.employeeNumber}: ${needOf(e) || '-'}`).join(' | '));
  if (role === 'Manager') check('and nothing of exceptions for a department manager', listed.exceptionNoticeDays === null && listed.items.every((e) => e.exceptionEndsAt === null));
  check('«موظف جديد» only for who may add', (await pg.getByRole('button', { name: 'موظف جديد' }).count()) === (role === 'Manager' ? 0 : 1));

  const figures = await words('ams-stat-card b');
  const totals = await Promise.all(['status=Active', 'hasSystemAccess=true', 'status=Suspended'].map((q) => totalOf(role, q)));
  check('the three counts = the API', same(figures, totals.map(String)), figures.join(' '));
  const everyone = await totalOf(role, '');
  const lookup = (await must(role, 'GET', '/api/departments/lookup')).filter((d) => d.employeeCount !== null);
  const lists = await words('.ams-list__pick');
  check('the departments and their counts = the API', same(lists, [`كل الأقسام ${everyone}`, ...lookup.map((d) => `${d.nameAr} ${d.employeeCount}`)]), lists.join(' | '));
  if (role === 'Manager') check('only their own department, and nobody else', lookup.length === 1 && everyone === 2 && (await rows()) === 2, `${lookup.length} / ${everyone}`);
  await pg.screenshot({ path: new URL(`./out/emps-${role}-${view}.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), fullPage: phone });
  await proof.axe(s, `the list, ${view}`);

  if (phone && role !== 'Manager') {
    await pg.getByRole('button', { name: 'موظف جديد' }).click();
    const fresh = pg.getByRole('dialog', { name: 'موظف جديد' });
    await fresh.waitFor();
    await pg.waitForTimeout(400);
    await fills(fresh, '«موظف جديد»');
    await pg.screenshot({ path: new URL(`./out/emps-${role}-${view}-new.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1') });
    await pg.keyboard.press('Escape');
    await fresh.waitFor({ state: 'detached' });
  }

  // a count filters, says so above the list, and is removed there
  const access = pg.locator('ams-stat-card button', { hasText: 'لديهم دخول' });
  await access.click();
  await settled(pg);
  check('a count filters the list', same(await chips(), ['الدخول: لديه دخول']) && (await rows()) === Math.min(20, totals[1] || 0), `${await chips()} / ${await rows()}`);
  await pg.getByRole('button', { name: 'إزالة لديه دخول' }).click();
  await settled(pg);
  check('and is removed above it', (await rows()) === Math.min(20, everyone) && (await chips()).length === 0);

  const search = pg.locator('[data-testid="employees-search"]');
  await search.fill(NATIONAL_IDS[1]);
  await pg.waitForTimeout(500);
  await settled(pg);
  check('the search finds one person by the national number', (await rows()) === 1 && (await words(first))[0].includes('الفريق الثاني'), `${await rows()}`);
  await search.fill('');
  await pg.waitForTimeout(500);
  await settled(pg);

  // «تصفية» at the side; nobody is «منتهي الخدمة» with sign-in, so the list is empty and offers everything back
  await pg.locator('[data-testid="filters-open"]').click();
  const window = pg.getByRole('dialog', { name: 'تصفية الموظفين' });
  await window.waitFor();
  check('«تصفية» is the side window', (await pg.locator('[data-testid="drawer-window"]').count()) === 1);
  await pg.waitForTimeout(400);
  if (phone) await fills(window, '«تصفية»');
  if (role === 'Manager') check('no filter by a role for who may not read roles', (await window.getByLabel('الدور').count()) === 0);
  await pg.screenshot({ path: new URL(`./out/emps-${role}-${view}-filter.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1') });
  await window.getByLabel('الحالة').selectOption('Terminated');
  await window.getByLabel('الدخول للنظام').selectOption('true');
  await window.getByRole('button', { name: 'تطبيق' }).click();
  await settled(pg);
  check('two filters, both named above the list', same(await chips(), ['الحالة: منتهي الخدمة', 'الدخول: لديه دخول']), (await chips()).join(' | '));
  check('an empty result says so', (await words('[data-testid="employees-none"]')).join().includes('لا شيء في هذه القائمة'));
  await pg.getByRole('button', { name: 'عرض الكل' }).click();
  await settled(pg);
  check('«عرض الكل» gives the list back', (await rows()) === Math.min(20, everyone) && (await chips()).length === 0, `${await rows()}`);

  check('no GUID', (await visibleGuids(pg)).length === 0);
  const latin = await latinWords(pg, 'main', { allow: ['KPROOF', 'RV'] });
  check('Arabic only', latin.length === 0, latin.join(' '));
  if (!phone && role === 'Admin') await proof.sweep(s, 'employees', { table: '[data-testid="employees-table"]' });

  await pg.locator(first).first().click({ position: { x: 4, y: 4 } });
  await pg.waitForURL(/\/employees\?pageSize=20&open=[0-9a-f-]{36}$/);
  await pg.locator('[data-testid="drawer-window"] [data-testid="employee-record"]').waitFor();
  await settled(pg);
  check('a row opens the person at the side', true);
  const failed = failedCalls(s.net);
  check('no refused or failed call', failed.length === 0, failed.join(' | '));
}

const only = process.argv.slice(2);
await team();
log('the team is ready');
const browser = await launch();
try {
  for (const role of ['Admin', 'HR', 'Manager'].filter((r) => !only.length || only.includes(r))) {
    for (const [view, options] of Object.entries(VIEWS)) {
      const s = await login(browser, role, options);
      try {
        await walk(s, role, view);
      } catch (error) {
        proof.fail(`${role} (${view}): aborted: ${error?.message ?? error}`);
      }
      await s.context.close();
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
