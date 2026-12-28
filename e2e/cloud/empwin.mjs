// An employee's side window and page (association_docs#174), live: the Admin, HR and a department manager, each on a desktop
// and a phone, through the real /login. For each: a row opens the person at the side with their address on the list; the same
// tabs and facts on the page; the buttons on the sign-in and the roles are there exactly when the API's `mayManage` says so,
// and a line says why when not; one's own file; outside the scope reads as not found; on a phone the window fills the screen
// with its main button at the bottom; no failed call, no GUID, Arabic only, axe, every width.
//   node e2e/cloud/empwin.mjs [role...]      Reads only: it opens the edit windows and leaves them. Needs the team of emps.mjs.
import { must } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, ROLES, settled, visibleGuids, visit } from './login.mjs';

ROLES.Manager = 'kproof.manager@local';
const VIEWS = { desktop: {}, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const ACCOUNT = /^(تغيير الحالة|إعادة تعيين كلمة المرور|إلغاء الدخول|فك القفل|إسناد دور|إزالة دور .*|منح .*)$/;
const proof = new Proof('empwin');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const picture = (name) => new URL(`./out/empwin-${name}.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const find = async (role, text) => (await must(role, 'GET', `/api/employees?searchText=${encodeURIComponent(text)}`)).items[0];

async function walk(s, role, view, people) {
  const { page: pg } = s;
  const phone = view === 'phone';
  const name = `${role} (${view})`;
  const check = (label, ok, detail) => proof.check(`${name}: ${label}`, ok, detail);
  const window = pg.locator('[data-testid="drawer-window"]');
  const words = (root, sel) => root.locator(sel).evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => (e.getAttribute('aria-label') ?? e.innerText).replace(/\s+/g, ' ').trim()));
  const facts = (root) => words(root, '.rec-facts > div');
  const tab = async (root, label) => {
    await root.getByRole('tab', { name: label }).click();
    await settled(pg);
  };
  const plain = people.plain;

  // from the row, at the side, with an address
  await visit(pg, '/employees');
  await pg.locator('[data-testid="employees-search"]').fill(plain.employeeNumber);
  await pg.waitForTimeout(500);
  await settled(pg);
  await pg.locator('[data-testid="employees-table"] [data-row-id]').first().click({ position: { x: 4, y: 4 } });
  await window.locator('[data-testid="employee-record"]').waitFor();
  await settled(pg);
  check('a row opens the person at the side, and the address says who', new URL(pg.url()).search === `?open=${plain.id}`, pg.url());
  const tabs = await words(window, '[role="tab"]');
  check('the tabs', same(tabs, ['الملف', 'الدخول والأدوار', ...(role === 'Manager' ? [] : ['الصلاحيات الخاصة'])]), tabs.join(' | '));
  const file = await facts(window);
  check('the personal and the work facts', file.length >= 11 && file.some((f) => f.includes(plain.employeeNumber)), `${file.length}`);
  const box = await window.boundingBox();
  if (phone) {
    check('the window fills the screen', box.x === 0 && box.y === 0 && box.width === 390 && box.height === 844, JSON.stringify(box));
    if (role !== 'Manager') {
      const main = await window.locator('[data-testid="emp-edit-info"] button').boundingBox();
      check('its main button is at the bottom, across the screen', main.y > 844 - 160 && main.width > 330, JSON.stringify(main));
    }
  } else check('the window is at the side', box.x < 40 && box.width < 700, JSON.stringify(box));
  await pg.waitForTimeout(300);
  await pg.screenshot({ path: picture(`${role}-${view}-file`) });
  await proof.axe(s, `the file, ${view}`);

  // the sign-in and the roles: the buttons follow the API
  for (const [who, person] of Object.entries(people)) {
    if (role === 'Manager' && !person.mine) continue;
    await visit(pg, `/employees?open=${person.id}`);
    await window.locator('[data-testid="employee-record"]').waitFor();
    const { mayManage, canHoldRoles } = await must(role, 'GET', `/api/employees/${person.id}`);
    await tab(window, 'الدخول والأدوار');
    const shown = (await words(window, 'button')).filter((b) => ACCOUNT.test(b));
    const why = (await words(window, '[data-testid="employee-why"]'))[0] ?? '';
    const acts = role !== 'Manager';
    if (who === 'self') check('my own file says why I cannot change my roles', why.includes('هذا ملفك') && !shown.some((b) => /دور|الحالة|إلغاء/.test(b)), `${shown} / ${why}`);
    else check(`${who}: the buttons are there exactly when the API lets me act`, acts && mayManage ? shown.length >= (canHoldRoles ? 3 : 2) && shown.some((b) => b.includes('دور')) === canHoldRoles && !why : shown.length === 0 && why.includes('لا تملكها') === acts, `${mayManage}, ${canHoldRoles}: ${shown.join(' | ')} / ${why}`);
    if (who !== 'plain') await pg.screenshot({ path: picture(`${role}-${view}-${who}`) });
    else await proof.axe(s, `the sign-in, ${view}`);
  }

  // an edit takes the place of the file in the same window; leaving it comes back to the file (more in empedit.mjs)
  await visit(pg, `/employees?open=${plain.id}`);
  await window.locator('[data-testid="employee-record"]').waitFor();
  if (role !== 'Manager') {
    await pg.locator('[data-testid="emp-edit-info"]').click();
    const edit = pg.getByRole('dialog', { name: 'تعديل البيانات' });
    await edit.waitFor();
    check('«تعديل البيانات» opens in the same window', (await window.count()) === 1);
    await pg.keyboard.press('Escape');
    await window.locator('[data-testid="employee-record"]').waitFor();
    check('Escape comes back to the file', (await edit.count()) === 0 && (await window.count()) === 1);
  }

  // «الصلاحيات الخاصة»: the person's exceptions and the window of a new one (association_docs#180)
  if (role !== 'Manager') {
    if (role === 'HR') {
      await visit(pg, `/employees?open=${people.above.id}`);
      await tab(window, 'الصلاحيات الخاصة');
      await window.locator('[data-testid="exception"], [data-testid="exceptions-none"]').first().waitFor();
      // «عرضها كلها» only reads
      const free = await window.locator('[data-testid="employee-exceptions"] button:not([data-testid="exceptions-all"])').count();
      check('the exceptions of a person above HR only show, and say why', free === 0 && (await words(window, '[data-testid="employee-why"]')).join().includes('لا تملكها'), `${free} buttons`);
      await visit(pg, `/employees?open=${plain.id}`);
    }
    await tab(window, 'الصلاحيات الخاصة');
    await window.locator('[data-testid="exception-new"]').waitFor();
    await settled(pg);
    await pg.screenshot({ path: picture(`${role}-${view}-exceptions`) });
    await proof.axe(s, `the exceptions, ${view}`);
    const over = await window.locator('.ams-drawer__body').evaluate((e) => e.scrollWidth - e.clientWidth);
    check('the exceptions fit the window', over <= 1, `${over}px`);
    await window.locator('[data-testid="exception-new"] button').click();
    const fresh = pg.getByRole('dialog', { name: 'استثناء جديد' });
    await fresh.waitFor();
    await settled(pg);
    check('«استثناء جديد» offers permissions, with no Latin word', (await fresh.locator('.ams-checks__row').count()) > 0 && !/[A-Za-z]/.test((await fresh.innerText()).replace(/KPROOF|RV/g, '')));
    const wide = await fresh.locator('.ams-drawer__body').evaluate((e) => e.scrollWidth - e.clientWidth);
    check('«استثناء جديد» fits its window', wide <= 1, `${wide}px`);
    if (phone) {
      await pg.waitForTimeout(400);
      const full = await fresh.boundingBox();
      check('«استثناء جديد» fills the screen', full.x === 0 && full.y === 0 && full.width === 390 && full.height === 844, JSON.stringify(full));
      const give = await fresh.locator('[data-testid="dialog-save"] button').boundingBox();
      check('its main button is at the bottom, across the screen', give.y > 844 - 160 && give.width > 330, JSON.stringify(give));
    }
    await pg.screenshot({ path: picture(`${role}-${view}-new-exception`) });
    await proof.axe(s, `a new exception, ${view}`);
    await pg.keyboard.press('Escape');
    await fresh.waitFor({ state: 'detached' });
    check('Escape leaves it and the person stays open', (await window.count()) === 1);

    // «كل ما يستطيع فعله» of a person who can do much: exactly what the API says works, each with its source (association_docs#181)
    const works = (await must(role, 'GET', `/api/employees/${people.above.id}/permissions/map`)).permissions.filter((p) => p.isGranted).length;
    await visit(pg, `/employees?open=${people.above.id}`);
    const all = pg.getByRole('dialog', { name: 'كل ما يستطيع فعله' });
    await tab(window, 'الدخول والأدوار');
    await window.locator('[data-testid="exceptions-all"]').click();
    await all.locator('[data-testid="everything-module"]').first().waitFor();
    await pg.keyboard.press('Escape');
    await all.waitFor({ state: 'detached' });
    check('«كل ما يستطيع فعله» opens from «الدخول والأدوار» and comes back to it', (await words(window, '[role="tab"][aria-selected="true"]'))[0] === 'الدخول والأدوار');
    await tab(window, 'الصلاحيات الخاصة');
    await window.locator('[data-testid="exceptions-all"]').click();
    const rows = all.locator('[data-testid="everything-module"] li');
    await rows.first().waitFor();
    await settled(pg);
    const from = await rows.locator('span').allInnerTexts();
    check('«كل ما يستطيع فعله» lists what the API says works, each with its source', from.length === works && from.every((t) => /دور «|استثناء|تأتي مع «/.test(t)), `${from.length} of ${works}`);
    const code = (await all.innerText()).replace(/KPROOF|RV/g, '').match(/[A-Za-z]{2,}/);
    check('«كل ما يستطيع فعله» has no Latin word', !code, code?.[0]);
    const spill = await all.locator('.ams-drawer__body').evaluate((e) => e.scrollWidth - e.clientWidth);
    check('«كل ما يستطيع فعله» fits its window', spill <= 1, `${spill}px`);
    await pg.screenshot({ path: picture(`${role}-${view}-everything`) });
    await proof.axe(s, `everything a person can do, ${view}`);
    await all.locator('[data-testid="everything-search"] input').fill('عرض');
    check('its search narrows the list', (await rows.count()) > 0 && (await rows.count()) < works, `${await rows.count()}`);
    await pg.keyboard.press('Escape');
    await all.waitFor({ state: 'detached' });
    check('Escape comes back to the tab', (await words(window, '[role="tab"][aria-selected="true"]'))[0] === 'الصلاحيات الخاصة');
    await visit(pg, `/employees?open=${plain.id}`);
    await tab(window, 'الصلاحيات الخاصة');
  } else await tab(window, 'الدخول والأدوار');
  const open = (await words(window, '[role="tab"][aria-selected="true"]'))[0];

  // the page: the same tab, then the same facts
  await window.locator('[data-testid="drawer-page-link"]').click();
  await pg.waitForURL(new RegExp(`/employees/${plain.id}\\?tab=`));
  const page = pg.locator('app-employee-profile-page');
  await page.locator('[data-testid="employee-record"]').waitFor();
  await settled(pg);
  check('the full-page icon opens the page on the same tab', (await words(page, '[role="tab"][aria-selected="true"]'))[0] === open && (await window.count()) === 0, open);
  await tab(page, 'الملف');
  check('the page has the same tabs and facts', same(await words(page, '[role="tab"]'), tabs) && same(await facts(page), file));
  await pg.screenshot({ path: picture(`${role}-${view}-page`), fullPage: phone });
  await proof.axe(s, `the page, ${view}`);
  check('no GUID', (await visibleGuids(pg)).length === 0);
  const latin = await latinWords(pg, 'main', { allow: ['KPROOF', 'RV', 'local'] });
  check('Arabic only', latin.length === 0, latin.join(' '));
  if (!phone && role === 'Admin') await proof.sweep(s, 'employee-page', {});
  const failed = failedCalls(s.net);
  check('no refused or failed call', failed.length === 0, failed.join(' | '));

  // outside the scope, and nobody: not found (the only refused reads of the walk)
  const gone = role === 'Manager' ? people.above.id : '00000000-0000-7000-8000-000000000001';
  for (const url of [`/employees?open=${gone}`, `/employees/${gone}`]) {
    await visit(pg, url);
    const missing = pg.locator('[data-testid="employee-missing"]');
    await missing.waitFor();
    check(`${url.replace(gone, '<id>')} reads as not found`, (await missing.innerText()).includes('غير موجود أو خارج نطاقك') && (await pg.getByRole('tab').count()) === 0);
  }
}

const only = process.argv.slice(2);
const browser = await launch();
try {
  const admin = 'admin@local';
  const plain = { ...(await find(admin, '29002020199311')), mine: true };
  const above = (await must(admin, 'GET', '/api/employees?pageSize=200')).items.find((e) => e.roleNamesAr?.includes('مدير النظام'));
  await Promise.all(['Admin', 'HR', 'Manager'].filter((r) => !only.length || only.includes(r)).map(async (role) => {
    const self = role === 'Manager' ? null : { id: (await must(role, 'GET', '/api/employees/me')).employeeNumber };
    if (self) self.id = (await find(admin, self.id)).id;
    for (const [view, options] of Object.entries(VIEWS)) {
      const s = await login(browser, role, options);
      try {
        await walk(s, role, view, { plain, above, ...(self ? { self } : {}) });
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
