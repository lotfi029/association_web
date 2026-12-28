// Editing an employee in their own window (association_docs#175), live: the Admin and HR, each on a desktop and a phone, through
// the real /login. Each run makes a person of its own (KPROOF) and really changes them: the facts, an e-mail that may not be
// emptied, the two numbers with the birth date, every status up to «منتهي الخدمة», and the same steps from the page. No GUID,
// Arabic only, axe, and no refused call but the ones the walk asks for.
//   node e2e/cloud/empedit.mjs [role...]
import { must } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, settled, visibleGuids, visit } from './login.mjs';

const VIEWS = { desktop: {}, phone: { viewport: { width: 390, height: 844 }, touch: true } };
const proof = new Proof('empedit');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const picture = (name) => new URL(`./out/empedit-${name}.png`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const ADMIN = 'admin@local';

let made = 0;
/** A KPROOF person born on 01/01/1990, with sign-in and the role «Employee». */
async function newPerson() {
  const tag = `${Date.now().toString(36)}${++made}`;
  const department = (await must(ADMIN, 'GET', '/api/departments')).find((d) => d.isActive);
  const serial = String((Date.now() + made * 37) % 10000).padStart(4, '0');
  const { id } = await must(ADMIN, 'POST', '/api/employees', {
    firstNameAr: 'KPROOF-تعديل', lastNameAr: `رقم ${made}`, nationalId: `290010101${serial}1`, departmentId: department.id, hireDate: '2026-01-01',
    notes: null, email: `kproof.edit.${tag}@local`, phoneNumber: null, dateOfBirth: null, address: null,
  });
  await must(ADMIN, 'POST', `/api/employees/${id}/access/grant`, { initialPassword: process.env.AMS_TEST_PASSWORD });
  const employee = (await must(ADMIN, 'GET', '/api/roles')).find((r) => r.name === 'Employee');
  await must(ADMIN, 'POST', `/api/employees/${id}/roles/${employee.id}`);
  return must(ADMIN, 'GET', `/api/employees/${id}`);
}

async function walk(s, role, view, person, other) {
  const { page: pg } = s;
  const phone = view === 'phone';
  const check = (label, ok, detail) => proof.check(`${role} (${view}): ${label}`, ok, detail);
  const window = pg.locator('[data-testid="drawer-window"]');
  const record = pg.locator('[data-testid="employee-record"]');
  const step = (name) => pg.getByRole('dialog', { name, exact: true });
  const save = window.locator('[data-testid="emp-step-save"] button');
  const refusal = window.getByRole('alert');
  const now = () => must(ADMIN, 'GET', `/api/employees/${person.id}`);
  const file = async () => {
    await record.waitFor();
    await settled(pg);
    return Object.fromEntries(await record.locator('.rec-facts > div').evaluateAll((els) => els.map((e) => [e.querySelector('dt').innerText.trim(), (e.querySelector('dd bdi') ?? e.querySelector('dd')).innerText.replace(/[\u2066-\u2069]/g, '').trim()])));
  };
  const shot = async (name) => {
    await pg.waitForTimeout(250);
    await pg.screenshot({ path: picture(`${role}-${view}-${name}`) });
    await proof.axe(s, `${name}, ${view}`);
  };
  const words = async (what) => {
    const latin = await latinWords(pg, 'body', { allow: ['KPROOF', 'Ctrl', 'K', 'local'] });
    check(`${what}: Arabic only, no GUID`, latin.length === 0 && (await visibleGuids(pg)).length === 0, latin.join(' '));
  };

  // «تعديل البيانات»
  await visit(pg, `/employees?open=${person.id}`);
  await file();
  const before = await window.boundingBox();
  await window.locator('[data-testid="emp-edit-info"]').click();
  await step('تعديل البيانات').waitFor();
  await settled(pg);
  check('the edit takes the place of the file, in the same window', (await window.count()) === 1 && !(await record.isVisible()) && same(await window.boundingBox(), before));
  check('its first field has the focus', (await pg.evaluate(() => document.activeElement?.closest('ams-field')?.textContent?.trim())) === 'الاسم الأول');
  check('the e-mail says it is what the person signs in with', (await window.locator('[data-testid="emp-email"]').innerText()).includes('يسجّل به الدخول'));
  const at = await save.boundingBox();
  check('the main button is at the bottom', phone ? at.y > 844 - 160 && at.width > 330 : at.y > 900 - 100, JSON.stringify(at));
  await shot('edit');
  await words('the edit');
  await window.locator('[data-testid="drawer-back"]').click();
  await record.waitFor();
  await settled(pg);
  check('«رجوع» comes back to the file and to its button', (await pg.evaluate(() => document.activeElement?.textContent?.trim())) === 'تعديل البيانات');

  await window.locator('[data-testid="emp-edit-info"]').click();
  await window.getByLabel('البريد الإلكتروني').fill('');
  await save.click();
  await refusal.waitFor();
  check('an empty e-mail is refused in the step, with the reason', (await refusal.innerText()).includes('يسجّل هذا الموظف الدخول ببريده الإلكتروني') && (await now()).email === person.email, await refusal.innerText());
  await shot('edit-refused');
  await window.getByLabel('البريد الإلكتروني').fill('ليس بريدًا');
  await save.click();
  await settled(pg);
  check('a wrongly written one too, in Arabic', /[ء-ي]/.test(await refusal.innerText()), await refusal.innerText());
  await window.getByLabel('البريد الإلكتروني').fill(`new.${person.email}`);
  await window.getByLabel('العنوان').fill('سنورس، الفيوم');
  await save.click();
  let facts = await file();
  check('saving comes back to the file with the new facts', facts['العنوان'] === 'سنورس، الفيوم' && facts['البريد الإلكتروني'] === `new.${person.email}` && (await window.count()) === 1, JSON.stringify(facts));

  // the two numbers
  await window.locator('[data-testid="emp-change-numbers"]').first().click();
  await step('الرقم الوظيفي والرقم القومي').waitFor();
  const corrected = person.nationalId.replace(/^2900101/, '2850715');
  await window.getByLabel('الرقم الوظيفي').fill(other.employeeNumber);
  await save.click();
  await refusal.waitFor();
  check('a used employee number is refused', (await refusal.innerText()).includes('مستخدم'), await refusal.innerText());
  await window.getByLabel('الرقم الوظيفي').fill(person.employeeNumber);
  await window.getByLabel('الرقم القومي').fill(corrected);
  check('typing again takes the refusal away', (await refusal.count()) === 0);
  check('it says what becomes of the birth date', /15\/07\/1985/.test(await window.locator('[data-testid="emp-birth-note"]').innerText()), await window.locator('[data-testid="emp-birth-note"]').innerText());
  await shot('numbers');
  await words('the numbers');
  await save.click();
  facts = await file();
  check('the birth date follows the corrected number', facts['الرقم القومي'] === corrected && facts['تاريخ الميلاد'] === '15/07/1985', JSON.stringify(facts));

  // the status
  const status = async () => {
    await window.locator('[data-testid="emp-change-status"]').click();
    await step('تغيير الحالة').waitFor();
    return window.locator('.ams-choice strong').allInnerTexts();
  };
  const choose = (label) => window.locator('.ams-choice', { hasText: label }).first().click();
  check('from «نشط»: the three that can follow', same(await status(), ['غير نشط', 'موقوف', 'منتهي الخدمة']));
  await choose('موقوف');
  check('it says that sign-in goes off and the roles stay', (await window.locator('[data-testid="emp-status-effect"]').innerText()).includes('أدواره تبقى محفوظة'));
  await shot('status');
  await words('the status');
  await save.click();
  facts = await file();
  let e = await now();
  const roles = (await must(ADMIN, 'GET', `/api/employees/${person.id}/roles`)).map((r) => r.name).join();
  check('suspended: the sign-in is off, the roles stay', facts['الحالة الوظيفية'] === 'موقوف' && e.hasSystemAccess === false && roles === 'Employee', `${e.employmentStatus} ${e.hasSystemAccess} ${roles}`);
  check('from «موقوف»: back or out', same(await status(), ['نشط', 'منتهي الخدمة']));
  check('coming back says that sign-in does not return', (await window.locator('.ams-choice').first().innerText()).includes('لا يعود الدخول وحده'));
  await choose('نشط');
  await save.click();
  await file();
  e = await now();
  check('and it does not', e.employmentStatus === 'Active' && e.hasSystemAccess === false);

  // the end of service, from the page: a step has a window of its own there
  await visit(pg, `/employees/${person.id}`);
  await file();
  await pg.locator('[data-testid="emp-change-status"]').click();
  await step('تغيير الحالة').waitFor();
  check('on the page the step opens at the side', (await window.count()) === 1 && (await record.isVisible()) && (phone || (await window.boundingBox()).x < 40));
  await choose('منتهي الخدمة');
  await settled(pg);
  check('«منتهي الخدمة» says it is final and has a red button', (await window.innerText()).includes('نهائي') && (await save.innerText()).trim() === 'إنهاء الخدمة' && /danger/.test(await save.getAttribute('class')), `${await save.innerText()} ${await save.getAttribute('class')}`);
  await shot('end');
  await window.getByLabel('تاريخ انتهاء الخدمة').fill('31/12/2025');
  await save.click();
  check('a date before the hiring is not sent', (await refusal.first().innerText()).length > 0 && (await now()).employmentStatus === 'Active', (await refusal.allInnerTexts()).join(' | '));
  await window.getByLabel('تاريخ انتهاء الخدمة').fill('20/12/2026');
  await save.click();
  await window.waitFor({ state: 'detached' });
  facts = await file();
  check('the service ended, on that date', facts['الحالة الوظيفية'] === 'منتهي الخدمة' && facts['تاريخ انتهاء الخدمة'] === '20/12/2026', JSON.stringify(facts));
  check('and nothing follows it: no «تغيير الحالة»', (await pg.locator('[data-testid="emp-change-status"]').count()) === 0);
  const failed = failedCalls(s.net);
  check('no refused call but the three asked for', failed.length === 3, failed.join(' | '));
}

const only = process.argv.slice(2);
const browser = await launch();
try {
  const other = (await must(ADMIN, 'GET', '/api/employees?pageSize=1')).items[0];
  const runs = [];
  for (const role of ['Admin', 'HR'].filter((r) => !only.length || only.includes(r))) for (const view of Object.keys(VIEWS)) runs.push({ role, view, person: await newPerson() });
  await Promise.all(runs.map(async ({ role, view, person }) => {
    const s = await login(browser, role, VIEWS[view]);
    try {
      await walk(s, role, view, person, other);
    } catch (error) {
      await s.page.screenshot({ path: picture(`${role}-${view}-aborted`) }).catch(() => undefined);
      proof.fail(`${role} (${view}): aborted: ${error?.message ?? error}`);
    }
    await s.context.close();
  }));
} finally {
  await browser.close();
  proof.finish();
}
