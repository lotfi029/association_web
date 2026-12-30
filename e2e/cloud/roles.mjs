// The roles list and a role's side window and page (association_docs#183), live: the Admin, HR and the internal auditor, each
// on a desktop and a phone, through the real /login. For each: the groups in the order of the roles plan, every role with the
// API's own counts; the ready lists and the search; a row opens the role at the side with its address on the list, the page has
// the same facts and members; a member opens the person; who may not edit meets a line that says so and no button that edits;
// on a phone the window fills the screen; no failed call, no GUID, Arabic only, axe, every width.
//   node e2e/cloud/roles.mjs [role...]      Reads only. Run after rr (its lasting roles are the association's own ones here).
import { must } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, ROLES, settled, visibleGuids, visit } from './login.mjs';

ROLES.Auditor = 'kproof.auditor@local';
const VIEWS = { desktop: {}, phone: { viewport: { width: 390, height: 844 }, touch: true } };
/** By hand, from the roles plan: the app's own table can't prove itself. */
const GROUPS = [
  ['النظام', ['Admin', 'Employee', 'HR', 'Manager']],
  ['الرقابة', ['Auditor']],
  ['المستفيدون', ['BeneficiariesManager', 'BeneficiaryOfficer']],
  ['الكفالات', ['SponsorshipOfficer']],
  ['المخزون', ['InventoryManager', 'Storekeeper']],
  ['المالية', ['Accountant', 'FinanceManager', 'LoansOfficer']],
  ['المطبخ', ['Cook', 'KitchenManager']],
];
const EDITS = /^(دور جديد|تعديل.*|حذف.*|حفظ.*)$/;
const proof = new Proof('roles');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const picture = (name) => new URL(`./out/roles-${name}.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');

async function walk(s, role, view, api) {
  const { page: pg } = s;
  const phone = view === 'phone';
  const check = (label, ok, detail) => proof.check(`${role} (${view}): ${label}`, ok, detail);
  const window = pg.locator('[data-testid="drawer-window"]');
  const words = (root, sel) => root.locator(sel).evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => (e.getAttribute('aria-label') ?? e.innerText).replace(/\s+/g, ' ').trim()));
  const edits = async (root) => (await words(root, 'button')).filter((b) => EDITS.test(b));
  const lists = () => words(pg, '[data-testid^="ready-"]');
  const mayEdit = role === 'Admin';

  await visit(pg, '/roles');
  await pg.locator('[data-testid^="roles-group-"]').first().waitFor();
  const groups = await pg.locator('[data-testid^="roles-group-"]').evaluateAll((els) => els.map((g) => [g.querySelector('h2').textContent.trim(), [...g.querySelectorAll('[data-testid^="role-open-"]')].map((a) => a.dataset.testid.slice('role-open-'.length)).sort()]));
  const own = api.roles.filter((r) => !r.isDefault).map((r) => r.name).sort();
  check('the groups are the areas of the roles plan, then the association\'s own', same(groups, [...GROUPS, ...(own.length ? [['أدوار أضافتها الجمعية', own]] : [])]), JSON.stringify(groups));
  // Each part from its own element: [name, description, members, permissions, kind]. A count is the cell under its title, or on a phone's card the
  // field of that label, so the digits of a name are never taken for one.
  const rows = Object.fromEntries(await pg.locator('[data-row-id]').evaluateAll((els) => els.map((e) => {
    const titles = [...(e.closest('table')?.querySelectorAll('thead th') ?? [])].map((t) => t.innerText.trim());
    const count = (label) => (titles.length ? e.cells[titles.indexOf(label)] : e.querySelector(`[data-label="${label}"] dd`));
    const parts = [e.querySelector('.ams-row__name'), e.querySelector('.ams-row__sub'), count('الأعضاء'), count('الصلاحيات'), e.querySelector('.ams-pill__text')];
    return [e.dataset.rowId, parts.map((el) => (el?.offsetParent ? el.innerText.replace(/\s+/g, ' ').trim() : ''))];
  })));
  // A stored name may have spaces around it (the API proof hrstale leaves two); the page shows it without them.
  const flat = (t) => String(t).replace(/\s+/g, ' ').trim();
  const wrong = api.roles.filter((r) => {
    const kind = !r.isDefault ? 'أضافته الجمعية' : r.matchesDefault ? 'افتراضي' : 'معدّل';
    return !same(rows[r.id], [r.nameAr, r.description || 'لا يوجد وصف', r.memberCount, r.permissionCount, kind].map(flat));
  });
  check('every role shows its description, kind and the API\'s two counts', wrong.length === 0 && Object.keys(rows).length === api.roles.length, wrong.map((r) => `${r.name}: ${rows[r.id]?.join(' · ')}`).join(' | '));
  const count = (f) => String(api.roles.filter(f).length);
  const want = [['الكل', () => true], ['المعدّلة', (r) => r.isDefault && !r.matchesDefault], ['أضافتها الجمعية', (r) => !r.isDefault], ['بلا أعضاء', (r) => r.memberCount === 0]].map(([l, f]) => `${l} ${count(f)}`);
  check('the ready lists and their counts', same(await lists(), want), (await lists()).join(' | '));
  check('the line for who only reads, and no button that edits', (await pg.locator('[data-testid="roles-read-only"]').count()) === (mayEdit ? 0 : 1) && same(await edits(pg.locator('main')), mayEdit ? ['دور جديد'] : []), (await edits(pg.locator('main'))).join(' | '));
  if (!phone) {
    const edges = await pg.locator('[data-testid^="roles-group-"]').evaluateAll((els) => els.map((g) => [...g.querySelectorAll('th')].map((t) => Math.round(t.getBoundingClientRect().left)).join()));
    check('the columns of the groups line up', new Set(edges).size === 1, [...new Set(edges)].join(' / '));
  }
  await pg.screenshot({ path: picture(`${role}-${view}-list`), fullPage: true });
  await proof.axe(s, `the list, ${view}`);
  if (!phone && role === 'Admin') await proof.sweep(s, 'roles', {});

  await pg.locator('[data-testid="roles-search"]').fill('الماليه');
  await settled(pg);
  check('the search reads names and descriptions, whatever the spelling', (await pg.locator('[data-testid="role-open-FinanceManager"]').count()) === 1 && (await pg.locator('[data-testid="role-open-Cook"]').count()) === 0);
  await pg.locator('[data-testid="roles-search"]').fill('زززز');
  await settled(pg);
  await pg.locator('[data-testid="roles-show-all"] button').click();
  await settled(pg);
  check('«عرض الكل» brings every role back', (await pg.locator('[data-row-id]').count()) === api.roles.length);

  // at the side
  const { one, members } = api;
  await pg.locator(`[data-row-id="${one.id}"]`).click({ position: { x: 6, y: 6 } });
  await window.locator('[data-testid="role-shares"]').waitFor();
  await window.locator('[data-testid="role-members"]').waitFor();
  check('a row opens the role at the side, and the address says which', new URL(pg.url()).search === `?open=${one.id}`, pg.url());
  const facts = await words(window, '.facts > div');
  check('its facts', same(facts, [`المجال النظام`, `رمز الدور ${one.name}`, `الصلاحيات ${one.effectivePermissions.length} ${one.effectivePermissions.length % 100 > 10 ? 'صلاحية' : 'صلاحيات'}`, facts[3]]) && facts[3].startsWith('الأعضاء '), facts.join(' | '));
  const shares = await words(window, '[data-testid="role-shares"] li');
  const held = shares.map((t) => Number(/(\d+) من/.exec(t)[1])).reduce((a, b) => a + b, 0);
  check('what it covers in each module adds up to its permissions', held === one.effectivePermissions.length, shares.join(' | '));
  const people = await words(window, '[data-testid="role-members"] li');
  check('its members, each with a department', people.length === members.length && members.every((m) => people.some((p) => p.includes(`${m.firstNameAr} ${m.lastNameAr}`) && p.includes(m.departmentNameAr))), people.join(' | '));
  const links = await window.locator('[data-testid="role-members"] a').count();
  check('the names that open are the ones the API lets this reader open', links === members.filter((m) => m.mayOpen).length, `${links} of ${members.length}`);
  // The role is a default one: the Admin edits its name too, and nobody deletes it.
  const foot = await words(window, '.ams-drawer__foot button');
  check('its buttons: to the page, the name for who may edit it, and restoring only a changed one', same(foot, mayEdit ? ['تعديل الصلاحيات', 'تعديل الاسم والوصف', ...(one.matchesDefault ? [] : ['استعادة الصلاحيات الافتراضية'])] : ['عرض الصلاحيات']), foot.join(' | '));
  check('it says how it differs from its definition only when it does', (await window.locator('[data-testid="role-changed"]').count()) === (one.matchesDefault ? 0 : 1));
  const box = await window.boundingBox();
  check(phone ? 'the window fills the screen' : 'the window is at the side', phone ? box.x === 0 && box.y === 0 && box.width === 390 && box.height === 844 : box.x < 40 && box.width < 700, JSON.stringify(box));
  await pg.waitForTimeout(300);
  await pg.screenshot({ path: picture(`${role}-${view}-window`) });
  await proof.axe(s, `the window, ${view}`);

  // the page
  await window.locator('[data-testid="drawer-page-link"]').click();
  await pg.waitForURL(new RegExp(`/roles/${one.id}$`));
  const page = pg.locator('app-role-page');
  await page.locator('[data-testid="role-module"]').first().waitFor();
  await page.locator('[data-testid="role-members"]').waitFor();
  await settled(pg);
  check('the full-page icon opens the page, with the same facts and members', (await window.count()) === 0 && same(await words(page, '.facts > div'), facts) && same(await words(page, '[data-testid="role-members"] li'), people));
  // The page opens on the module the role has most of: for the HR role its own, where this permission is.
  check('the permissions have their Arabic names', (await page.locator('app-role-permissions').innerText()).includes(api.label), api.label);
  check(phone ? 'the modules stand one under the other' : 'the modules stand at the side, one shown', (await page.locator('[data-testid="role-rail"]').count()) === (phone ? 0 : 1) && (await page.locator('[data-testid="role-module"]').count()) > 1 === phone);
  const outside = (await page.locator('button').evaluateAll((els) => els.filter((e) => e.offsetParent && !e.closest('app-role-permissions')).map((e) => e.innerText.trim()))).filter((b) => EDITS.test(b));
  const free = await page.locator('[data-testid^="permission-row-"] input:not([disabled])').count();
  check('who only reads: a line that says so, and nothing to edit', (await page.locator('[data-testid="role-read-only"]').count()) === (mayEdit ? 0 : 1) && same(outside, mayEdit ? ['تعديل الاسم والوصف'] : []) && free > 0 === mayEdit, `${outside.join(' | ')}; ${free} free rows`);
  await pg.screenshot({ path: picture(`${role}-${view}-page`) });
  await proof.axe(s, `the page, ${view}`);
  if (!phone && role === 'Admin') await proof.sweep(s, 'role-page', {});
  check('no GUID', (await visibleGuids(pg)).length === 0);
  const latin = await latinWords(pg, 'main', { allow: ['KPROOF', 'RR', one.name] });
  check('Arabic only', latin.length === 0, latin.join(' '));

  // a member opens the person
  const first = page.locator('[data-testid="role-members"] a').first();
  const name = (await first.innerText()).trim();
  await first.click();
  await pg.waitForURL(/\/employees\/[^/]+\?tab=access$/);
  await pg.locator('app-employee-profile-page [data-testid="employee-record"]').waitFor();
  await settled(pg);
  check('a member\'s name opens the person, on «الدخول والأدوار»', (await pg.locator('h1').innerText()).trim() === name && (await words(pg, '[role="tab"][aria-selected="true"]'))[0] === 'الدخول والأدوار', name);
  const failed = failedCalls(s.net);
  check('no refused or failed call', failed.length === 0, failed.join(' | '));

  // a role that is not there (the only refused reads of the walk)
  for (const url of ['/roles?open=00000000-0000-7000-8000-000000000001', '/roles/00000000-0000-7000-8000-000000000001']) {
    await visit(pg, url);
    await pg.locator('[data-testid="role-missing"]').waitFor();
  }
  check('a role that is not there says so, at the side and on its page', true);
}

// The stack passes a folder for pictures when no role is named: only a role's name narrows the walk.
const PEOPLE = ['Admin', 'HR', 'Auditor'];
const only = process.argv.slice(2).filter((a) => PEOPLE.includes(a));
const browser = await launch();
try {
  await Promise.all(PEOPLE.filter((r) => !only.length || only.includes(r)).map(async (role) => {
    const roles = await must(role, 'GET', '/api/roles');
    const one = await must(role, 'GET', `/api/roles/${roles.find((r) => r.name === 'HR').id}`);
    const label = (await must(role, 'GET', '/api/permissions/catalog')).find((p) => p.permission === 'HR.Employees.View').labelAr;
    const api = { roles, one, label, members: await must(role, 'GET', `/api/roles/${one.id}/members`) };
    for (const [view, options] of Object.entries(VIEWS)) {
      const s = await login(browser, role, options);
      try {
        await walk(s, role, view, api);
      } catch (error) {
        proof.fail(`${role} (${view}): aborted: ${error?.message ?? error}`);
      }
      await s.context.close();
    }
  }));
} finally {
  await browser.close();
  proof.finish();
}
