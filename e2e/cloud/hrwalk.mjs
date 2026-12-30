// The whole HR module in one walk (association_docs#187), live: the Admin, HR and a department manager, each on a desktop and a
// phone, through the real /login.
//   Admin and HR: add a person, let them sign in with a password the system chooses and a role, sign in as that person and
//     change the password, give them an exception and see a page open that was closed, end it and see it closed again.
//   Admin: change the permissions of a default role and restore it. HR reads that role and can change nothing.
//   The manager may do none of this: they see their own people, no button that edits, and the roles stay closed.
// On every screen and window: no visible id, no Latin word, no sideways scroll, no centred window; and no refused or failed call.
//   node e2e/cloud/hrwalk.mjs [role...]      Run after emps.mjs (the manager's team). Each run leaves its KPROOF people; the role
//                                           goes back to what it was, also when a step fails or the walk is stopped.
import { addDays, todayCairo } from '../../src/app/util/date.ts';
import { must } from './api.mjs';
import { failedCalls, fillDate, latinWords, launch, log, login, openLogin, Proof, readUntil, ROLES, settled, submitSignIn, visibleGuids, visit } from './login.mjs';

ROLES.Manager = 'kproof.manager@local';
const ADMIN = 'admin@local';
const VIEWS = { desktop: {}, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard';
/** What the exception gives, and the page it opens. HR holds it, so HR may give it. */
const GIVEN = 'HR.Departments.View';
const PAGE = '/departments';
/** The default role that is changed and restored. */
const EDITED = 'Cook';

const proof = new Proof('hrwalk');
const sorted = (list) => [...list].sort().join();
const picture = (name) => new URL(`./out/hrwalk-${name}.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
/** A sign-in over the limit of ten a minute is the proof's own pace: it is waited out and sent again. */
const failures = (net) => failedCalls(net).filter((c) => !c.startsWith('429 /api/auth/'));

// ---- the default role: what it had before the walk ----
const before = new Map();
async function putRolesBack() {
  for (const [id, permissions] of before) {
    const now = await must(ADMIN, 'GET', `/api/roles/${id}`);
    if (sorted(now.permissions) !== sorted(permissions)) {
      await must(ADMIN, 'PUT', `/api/roles/${id}/permissions`, { permissions });
      log(`${now.name}: its permissions were put back`);
    }
    before.delete(id);
  }
}
// A finally does not run when the walk is stopped (`stack.sh walk` stops a long one).
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    putRolesBack()
      .catch((e) => console.error(`A role was NOT put back: ${e.message}`))
      .finally(() => process.exit(1));
  });
}

/** A national number of nobody. */
async function freeNationalId() {
  const two = (n) => String(n).padStart(2, '0');
  const any = (n) => Math.floor(Math.random() * n);
  for (;;) {
    const id = `291${two(1 + any(12))}${two(1 + any(28))}01${String(any(10000)).padStart(4, '0')}1`;
    if ((await must(ADMIN, 'GET', `/api/employees?searchText=${id}`)).totalCount === 0) return id;
  }
}

/** What every screen of the walk must hold. */
function lookAt(pg, name) {
  return async (what, { allow = [] } = {}) => {
    await settled(pg);
    const latin = await latinWords(pg, 'body', { allow: ['KPROOF', 'RV', 'RR', 'Ctrl', 'K', 'local', ...allow] });
    const guids = await visibleGuids(pg);
    const wide = await pg.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('.ams-drawer__body')].map((e) => e.scrollWidth - e.clientWidth).filter((over) => over > 1));
    const centred = await pg.locator(CENTRED).count();
    const wrong = [
      ...(latin.length ? [`Latin: ${latin.join(' ')}`] : []),
      ...(guids.length ? [`ids: ${guids.join(' ')}`] : []),
      ...(wide.length ? [`sideways scroll: ${wide.join(', ')}px`] : []),
      ...(centred ? [`${centred} centred windows`] : []),
    ];
    proof.check(`${name}: ${what}: Arabic only, no id, no sideways scroll, no centred window`, wrong.length === 0, wrong.join('; '));
  };
}

/** Opens an address that this person may not open. */
async function staysClosed(pg, address) {
  const at = await visit(pg, address);
  return { ok: new URL(at, 'http://x').pathname !== address, at };
}

/** The person signs in with the password the system chose, and changes it before anything else opens. */
async function firstSignIn(browser, options, name, email, chosen, own) {
  const s = await openLogin(browser, name, options);
  const { page: pg } = s;
  await submitSignIn(pg, email, chosen, name);
  proof.check(`${name}: the first sign-in asks for a new password`, new URL(pg.url()).pathname === '/change-password', new URL(pg.url()).pathname);
  await lookAt(pg, name)('the change of password');
  await pg.getByLabel('كلمة المرور الحالية', { exact: true }).fill(chosen);
  await pg.getByLabel('كلمة المرور الجديدة', { exact: true }).fill(own);
  const [answer] = await Promise.all([
    pg.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/change-password'),
    pg.getByRole('button', { name: 'حفظ كلمة المرور' }).click(),
  ]);
  proof.check(`${name}: the new password is saved`, answer.status() === 204, String(answer.status()));
  await pg.waitForURL((u) => !u.pathname.startsWith('/change-password'), { timeout: 30000 });
  // The app signs in again by itself; over the limit of sign-ins it shows /login instead.
  if (new URL(pg.url()).pathname === '/login') await submitSignIn(pg, email, own, name);
  await pg.waitForLoadState('networkidle');
  proof.check(`${name}: and the system opens`, !/^\/(login|change-password)/.test(new URL(pg.url()).pathname), new URL(pg.url()).pathname);
  await lookAt(pg, name)('their first page');
  return s;
}

/** Admin and HR: a person from the first window to the end of their exception. */
async function onePerson(browser, s, role, view, facts) {
  const { page: pg } = s;
  const name = `${role} (${view})`;
  const check = (label, ok, detail) => proof.check(`${name}: ${label}`, ok, detail);
  const look = lookAt(pg, name);
  const window = pg.locator('[data-testid="drawer-window"]');
  const dialog = (title) => pg.getByRole('dialog', { name: title, exact: true });
  const save = (win) => win.locator('[data-testid="dialog-save"] button').click();
  const shot = (what) => pg.screenshot({ path: picture(`${role}-${view}-${what}`) });

  // ---- add them ----
  const tag = `${Date.now().toString(36)}${role.toLowerCase()}${view[0]}`;
  const email = `kproof.walk.${tag}@local`;
  await visit(pg, '/employees');
  await pg.locator('[data-testid="employees-table"] [data-row-id]').first().waitFor();
  await look('the list');
  await pg.getByRole('button', { name: 'موظف جديد' }).click();
  const fresh = dialog('موظف جديد');
  await fresh.waitFor();
  await fresh.getByLabel('الاسم الأول').fill('KPROOF-جولة');
  await fresh.getByLabel('اسم العائلة').fill(view === 'phone' ? 'الهاتف' : 'المكتب');
  await fresh.getByLabel('الرقم القومي').fill(await freeNationalId());
  const department = fresh.getByLabel('القسم');
  await department.locator(`option[value="${facts.department.id}"]`).waitFor({ state: 'attached' });
  await department.selectOption(facts.department.id);
  await look('«موظف جديد»');
  await shot('new');
  const [made] = await Promise.all([pg.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/employees'), save(fresh)]);
  check('the person is added', made.status() === 201, String(made.status()));
  const { id } = await made.json();
  await window.locator('[data-testid="employee-record"]').waitFor();
  await settled(pg);
  const tab = (await window.locator('[role="tab"][aria-selected="true"]').innerText()).trim();
  check('their window opens at «الدخول والأدوار»', new URL(pg.url()).searchParams.get('open') === id && tab === 'الدخول والأدوار', tab);
  await look('the new person');

  // ---- let them sign in: the e-mail, a password the system chooses, the role ----
  await window.locator('[data-testid="emp-grant"] button').click();
  const grant = dialog('منح الدخول');
  await grant.waitFor();
  await grant.locator('[data-testid="emp-grant-email"] input').fill(email);
  await grant.locator('[data-testid="emp-grant-roles"] select').selectOption({ label: facts.employeeRole });
  await look('«منح الدخول»');
  await shot('grant');
  await grant.locator('[data-testid="emp-step-save"] button').click();
  const shown = window.locator('[data-testid="emp-password-chosen"]');
  await shown.waitFor();
  // Held here only: never printed, never in a picture.
  const chosen = (await shown.innerText()).trim();
  await window.locator('[data-testid="emp-step-done"] button').click();
  await window.locator('[data-testid="employee-record"]').waitFor();
  await settled(pg);
  check('the password shows once', (await shown.count()) === 0);
  const [person, held] = await Promise.all([must(ADMIN, 'GET', `/api/employees/${id}`), must(ADMIN, 'GET', `/api/employees/${id}/roles`)]);
  check('they have sign-in, the e-mail and the role (= the API)', person.hasSystemAccess && person.email === email && held.map((r) => r.name).join() === 'Employee', `${person.hasSystemAccess} / ${held.map((r) => r.name)}`);

  // ---- sign in as them ----
  const them = `the person of ${name}`;
  const own = process.env.AMS_TEST_PASSWORD;
  const first = await firstSignIn(browser, VIEWS[view], them, email, chosen, own);
  try {
    const closed = await staysClosed(first.page, PAGE);
    proof.check(`${them}: «الأقسام» is closed without the permission`, closed.ok, closed.at);

    // ---- the exception, until tomorrow ----
    await window.getByRole('tab', { name: 'الصلاحيات الخاصة' }).click();
    await window.locator('[data-testid="exception-new"] button').click();
    const exception = dialog('استثناء جديد');
    await exception.waitFor();
    await exception.locator('[data-testid="exception-search"] input').fill(facts.given);
    await exception.locator('.ams-checks__row').filter({ has: pg.getByText(facts.given, { exact: true }) }).locator('input').check();
    await exception.locator('[data-testid="exception-reason"] textarea').fill('KPROOF تجربة الجولة');
    await exception.locator('[data-testid="exception-end"] select').selectOption({ label: 'حتى يوم محدد' });
    await fillDate(exception.locator('[data-testid="exception-last-day"]'), addDays(todayCairo(), 1));
    await look('«استثناء جديد»');
    await shot('exception');
    await save(exception);
    await exception.waitFor({ state: 'detached' });
    const row = window.locator('[data-testid="exception"]').filter({ hasText: facts.given });
    await row.waitFor();
    const said = (await row.innerText()).replace(/\s+/g, ' ');
    check('the exception is listed: given, with its reason and its end', ['ممنوحة', 'تجربة الجولة', 'ينتهي'].every((w) => said.includes(w)), said);
    await look('the exceptions');

    // ---- see it work: opening the page again asks for a new token, which carries it ----
    const at = await visit(first.page, PAGE);
    const heading = await readUntil(async () => (await first.page.locator('app-departments-page h1').allInnerTexts()).join().trim());
    proof.check(`${them}: «الأقسام» opens with the exception`, new URL(at, 'http://x').pathname === PAGE && heading === 'الأقسام', `${at}: ${heading}`);
    await lookAt(first.page, them)('«الأقسام»');
    const failed = failures(first.net);
    proof.check(`${them}: no refused or failed call`, failed.length === 0, failed.join(' | '));

    // ---- end it ----
    await row.getByRole('button', { name: `إلغاء الاستثناء: ${facts.given}` }).click();
    const question = dialog('إلغاء الاستثناء');
    await question.waitFor();
    await look('«إلغاء الاستثناء»');
    await question.getByRole('button', { name: 'إلغاء الاستثناء', exact: true }).click();
    await question.waitFor({ state: 'detached' });
    await window.locator('[data-testid="exceptions-none"]').waitFor();
    check('the exception is gone', (await row.count()) === 0);
    // Something was taken away, so the API ended their session: the page they had does not open, and they sign in again.
    const after = await staysClosed(first.page, PAGE);
    proof.check(`${them}: «الأقسام» is closed as soon as it ends`, after.ok, after.at);
  } finally {
    await first.context.close();
  }
  const again = await openLogin(browser, them, VIEWS[view]);
  try {
    await submitSignIn(again.page, email, own, them);
    await again.page.waitForLoadState('networkidle');
    const still = await staysClosed(again.page, PAGE);
    const failed = failures(again.net);
    proof.check(`${them}: and stays closed after they sign in again, with no refused call`, still.ok && !still.at.startsWith('/login') && failed.length === 0, `${still.at} ${failed.join(' | ')}`);
  } finally {
    await again.context.close();
  }
}

/** The Admin: one permission more and one less in a default role, then its definition again. */
async function editRole(s, name, facts) {
  const { page: pg } = s;
  const check = (label, ok, detail) => proof.check(`${name}: ${label}`, ok, detail);
  const look = lookAt(pg, name);
  const dialog = (title) => pg.getByRole('dialog', { name: title, exact: true });
  const read = () => must(ADMIN, 'GET', `/api/roles/${facts.role.id}`);
  /** Presses a button that changes the role, and gives the version that the change names. */
  const madeOn = async (button) => (await Promise.all([pg.waitForRequest((r) => ['PUT', 'POST'].includes(r.method()) && r.url().includes(`/api/roles/${facts.role.id}/`)), button.click()]))[0].headers()['if-match'];
  const role = await read();
  const has = new Set(role.effectivePermissions);
  const kitchen = facts.catalog.filter((p) => p.permission.startsWith('Kitchen.'));
  // Each changes itself alone: the added one needs nothing the role lacks, and nothing the role has needs the removed one.
  const added = kitchen.find((p) => !has.has(p.permission) && (!p.impliedBy || has.has(p.impliedBy)));
  const removed = kitchen.find((p) => role.permissions.includes(p.permission) && p.permission !== added?.impliedBy && !facts.catalog.some((q) => q.impliedBy === p.permission && has.has(q.permission)));
  if (!added || !removed) throw new Error(`${role.name}: no permission to add or to remove`);

  before.set(role.id, role.permissions);
  try {
    // The page opens on the module the role has most of: for the cook, the kitchen.
    await visit(pg, `/roles/${role.id}`);
    await pg.locator(`[data-testid="permission-row-${added.permission}"]`).waitFor();
    await look('the page of a role', { allow: [role.name] });
    for (const { permission } of [added, removed]) await pg.locator(`[data-testid="permission-row-${permission}"] input`).click();
    const bar = pg.locator('[data-testid="role-save-bar"]');
    // The count follows the second press a moment later: wait for it, then read what the bar says.
    await bar.getByText('تغييران لم يُحفظا').waitFor({ timeout: 5000 }).catch(() => {});
    check('the changes wait to be saved', (await bar.innerText()).includes('تغييران لم يُحفظا'), await bar.innerText());
    await bar.getByRole('button', { name: 'حفظ الصلاحيات' }).click();
    const sure = dialog(`حفظ صلاحيات «${role.nameAr}»`);
    await sure.waitFor();
    const lists = await Promise.all(['added', 'removed'].map((k) => sure.locator(`[data-testid="role-save-${k}"] li`).allInnerTexts()));
    check('the question names what is added and what is removed', lists[0].length === 1 && lists[0][0].includes(added.labelAr) && lists[1].length === 1 && lists[1][0].includes(removed.labelAr), lists.flat().join(' | '));
    await look('the question before the save', { allow: [role.name] });
    const first = await madeOn(sure.getByRole('button', { name: 'حفظ الصلاحيات', exact: true }));
    await sure.waitFor({ state: 'detached' });
    await pg.locator('[data-testid="role-changed"]').waitFor();
    const changed = await read();
    check('the role changed (= the API), and its page says so', changed.permissions.includes(added.permission) && !changed.permissions.includes(removed.permission) && changed.matchesDefault === false, `${changed.matchesDefault}`);
    await look('a changed role', { allow: [role.name] });

    await pg.locator('[data-testid="role-restore"] button').click();
    const restore = dialog('استعادة الصلاحيات الافتراضية');
    await restore.waitFor();
    await look('«استعادة الصلاحيات الافتراضية»', { allow: [role.name] });
    const second = await madeOn(restore.getByRole('button', { name: 'استعادة', exact: true }));
    await restore.waitFor({ state: 'detached' });
    await settled(pg);
    check('two changes from one open page, each on the role as it was then', first === `"${role.version}"` && second === `"${changed.version}"` && first !== second, `${first} then ${second}`);
    const back = await read();
    check('and is restored to its definition (= the API)', back.matchesDefault === true && sorted(back.permissions) === sorted(back.defaultPermissions) && (await pg.locator('[data-testid="role-changed"]').count()) === 0, `${back.matchesDefault}`);
  } finally {
    await putRolesBack();
  }
  check('the role is as the walk found it', sorted((await read()).permissions) === sorted(role.permissions));
}

/** HR reads the same role and can change nothing. */
async function readRole(s, name, { role }) {
  const { page: pg } = s;
  await visit(pg, `/roles/${role.id}`);
  await pg.locator('[data-testid="role-read-only"]').waitFor();
  await pg.locator('[data-testid="role-module"]').first().waitFor();
  const free = await pg.locator('[data-testid^="permission-row-"] input:not([disabled])').count();
  const buttons = await pg.locator('[data-testid="role-edit"], [data-testid="role-restore"], [data-testid="role-delete"]').count();
  proof.check(`${name}: a role only shows`, free === 0 && buttons === 0, `${free} free rows, ${buttons} buttons`);
  await lookAt(pg, name)('the page of a role', { allow: [role.name] });
}

/** A department manager: their own people, nothing to press, and the roles closed. */
async function manager(s, name, { role }) {
  const { page: pg } = s;
  const check = (label, ok, detail) => proof.check(`${name}: ${label}`, ok, detail);
  const look = lookAt(pg, name);
  await visit(pg, '/employees');
  await settled(pg);
  const rows = pg.locator('[data-testid="employees-table"] [data-row-id]');
  if (!(await rows.count())) throw new Error('nobody in the list: run emps.mjs first, it makes the manager\'s team');
  const mine = (await must('Manager', 'GET', '/api/employees?page=0&pageSize=20')).totalCount;
  check('only the people of their departments', (await rows.count()) === Math.min(20, mine) && mine < (await must(ADMIN, 'GET', '/api/employees?pageSize=1')).totalCount, `${mine}`);
  check('no «موظف جديد»', (await pg.getByRole('button', { name: 'موظف جديد' }).count()) === 0);
  await look('the list');
  await rows.first().click({ position: { x: 4, y: 4 } });
  const window = pg.locator('[data-testid="drawer-window"]');
  const record = window.locator('[data-testid="employee-record"]');
  await record.waitFor();
  const tabs = (await window.getByRole('tab').allInnerTexts()).map((t) => t.trim());
  check('a person has two tabs, without the exceptions', tabs.join() === 'الملف,الدخول والأدوار', tabs.join(' | '));
  await window.getByRole('tab', { name: 'الدخول والأدوار' }).click();
  await settled(pg);
  const acts = await window.locator('[data-opens], [data-testid="emp-unlock"], [data-testid="emp-revoke"]').count();
  check('and nothing to change', acts === 0, `${acts} buttons`);
  await look('a person');
  for (const address of ['/roles', `/roles/${role.id}`, PAGE]) {
    const closed = await staysClosed(pg, address);
    check(`${address.replace(role.id, '<id>')} stays closed`, closed.ok, closed.at);
  }
}

// The stack passes a folder for pictures when no role is named: only a role's name narrows the walk.
const PEOPLE = ['Admin', 'HR', 'Manager'];
const only = process.argv.slice(2).filter((a) => PEOPLE.includes(a));
const browser = await launch();
try {
  // One after another: the first call signs the Admin in, and three sign-ins at the same moment answer 409.
  const roles = await must(ADMIN, 'GET', '/api/roles');
  const catalog = await must(ADMIN, 'GET', '/api/permissions/catalog');
  const departments = await must(ADMIN, 'GET', '/api/departments');
  const facts = {
    catalog,
    role: roles.find((r) => r.name === EDITED),
    employeeRole: roles.find((r) => r.name === 'Employee').nameAr,
    given: catalog.find((p) => p.permission === GIVEN).labelAr,
    // Not the manager's team, which emps.mjs counts.
    department: departments.find((d) => d.isActive && d.code !== 'KPEMPS'),
  };
  await Promise.all(PEOPLE.filter((r) => !only.length || only.includes(r)).map(async (role) => {
    for (const [view, options] of Object.entries(VIEWS)) {
      const name = `${role} (${view})`;
      let s;
      try {
        s = await login(browser, role, options);
        if (role === 'Manager') await manager(s, name, facts);
        else {
          await onePerson(browser, s, role, view, facts);
          await (role === 'Admin' ? editRole : readRole)(s, name, facts);
        }
        const failed = failures(s.net);
        proof.check(`${name}: no refused or failed call`, failed.length === 0, failed.join(' | '));
      } catch (error) {
        await s?.page.screenshot({ path: picture(`${role}-${view}-aborted`), mask: [s.page.locator('[data-testid="emp-password-chosen"]')] }).catch(() => undefined);
        proof.fail(`${name}: aborted: ${error?.message ?? error}`);
      }
      await s?.context.close();
    }
  }));
} finally {
  await putRolesBack().catch((e) => proof.fail(`a role was NOT put back: ${e.message}`));
  await browser.close();
  proof.finish();
}
