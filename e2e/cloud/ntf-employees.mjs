// The notifications of «الموظفون», of a person's own password and of their drafts (association_docs#303, kinds 34 to 39).
//   1. «الموارد البشرية» on a computer: two employees locked out, with a sign-in and no role, a temporary password and an exception that
//      ends. Each notification names them, and its button opens the employee at «فك القفل», «إسناد دور», «إعادة تعيين كلمة المرور» or
//      «الصلاحيات الخاصة»: the address then keeps the employee alone, and nothing of the employee is written before a button there is pressed.
//   2. «فك القفل» there finishes one: «بقي 1 من 2».
//   3. Their own password: «تغيير كلمة المرور» opens the page of it.
//   4. The storekeeper on a phone: two drafts, by their kind and never their reason; «إكمال» opens the one pressed.
// The database is told that these things happened some days ago, and that the morning comes again (as ntflib.mjs of the API does).
// Data: two KPROOF-NTF employees and two draft issues each run (never deleted, BR-007). The password of HR is as new again at the end.
//   node e2e/cloud/ntf-employees.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { API_DIR, draftIssue, must, tokenFor } from './api.mjs';
import { failedCalls, latinWords, launch, login, Proof, readUntil, settled, visibleGuids, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-employees');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);
const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const items = (data) => (Array.isArray(data) ? data : data.items);
const employeeOf = async (role) => JSON.parse(Buffer.from((await tokenFor(role)).split('.')[1], 'base64url').toString('utf8')).sub;
const secret = () => `Kp1!${randomBytes(12).toString('hex')}`;

const KINDS = [35, 36, 37, 38, 39];
async function morning() {
  await readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" in (${KINDS})`), (n) => n === String(KINDS.length), 40000);
  sql(`update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (${KINDS})`);
  await readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" in (${KINDS}) and "ToldOn" = date '${today}'`), (n) => n === String(KINDS.length), 40000);
}

async function employee(lastNameAr) {
  const departmentId = items(await must('Admin', 'GET', '/api/departments')).find((d) => d.isActive).id;
  let nationalId;
  do nationalId = `290010101${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}1`;
  while (sql(`select 1 from hr."AspNetUsers" where "NationalId" = '${nationalId}'`));
  const { id } = await must('Admin', 'POST', '/api/employees', {
    firstNameAr: 'KPROOF-NTF', lastNameAr: `${lastNameAr} ${run}`, nationalId, departmentId, hireDate: '2026-01-01', notes: 'KPROOF-NTF',
    email: `kproof.ntf.${run}.${nationalId}@local`, phoneNumber: null, dateOfBirth: null, address: null,
  });
  await must('Admin', 'POST', `/api/employees/${id}/access/grant`, { initialPassword: secret() });
  // One that HR holds: nobody acts on an employee who may do what they may not.
  await must('Admin', 'POST', `/api/employees/${id}/permissions/grant`, {
    permission: 'HR.Departments.View', reason: 'KPROOF-NTF', expiresAt: new Date(Date.now() + 5 * 86400000).toISOString(),
  });
  return { id, nameAr: `KPROOF-NTF ${lastNameAr} ${run}` };
}

const bell = (page) => page.locator('[data-testid="bell"] button');
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/ntf-employees-${name}.png` }) : null);
const newest = async (role, kind) => items(await must(role, 'GET', '/api/notifications?pageSize=100')).find((n) => n.kind === kind);

async function openList(page) {
  await bell(page).click();
  await listWindow(page).locator('[data-notification]').first().waitFor({ timeout: 20000 });
  await settled(page);
}
/** Opens this notification from the list, and checks its row. */
async function openOne(s, role, kind, title) {
  const { page } = s;
  const { id } = await newest(role, kind);
  await visit(page, '/home');
  await openList(page);
  const row = listWindow(page).locator(`[data-notification="${id}"]`);
  // One's own password is one matter all day: in a second run of the day its notification is an earlier one.
  while (!(await row.count())) {
    const shown = await listWindow(page).locator('[data-notification]').count();
    await listWindow(page).locator('[data-testid="notifications-more"] button').click();
    await readUntil(() => listWindow(page).locator('[data-notification]').count(), (n) => n > shown, 20000);
  }
  const text = spaces(await row.innerText());
  proof.check(`${kind}: its row says «${title}»`, text.startsWith(title), text);
  await row.locator('[data-testid="notification-open"]').click();
}

/** Presses the button of one employee: their window opens at `there`, the address keeps the employee alone, and nothing is written. */
async function atNeed(s, kind, title, people, button, there) {
  const { page, net } = s;
  await openOne(s, 'HR', kind, title);
  const window = page.getByRole('dialog', { name: 'الموظفون', exact: true });
  const record = window.locator(`[data-record="${people[0].id}"]`);
  await record.waitFor({ timeout: 20000 });
  const names = spaces(await window.innerText());
  proof.check(`${kind}: its window names the two`, people.every((p) => names.includes(p.nameAr)), names);
  if (kind === 34) await proof.axe(s, 'the employees of a notification');
  const from = net.length;
  await record.getByRole('button', { name: button }).click();
  await proof.until(`${kind}: «${button}» opens the employee at it`, () => there(page), () => page.url());
  await proof.until(`${kind}: and the address keeps the employee alone`, () => page.url().includes(`open=${people[0].id}`) && !page.url().includes('do='), () => page.url());
  await settled(page);
  await shot(s, String(kind));
  const wrote = net.slice(from).filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/notifications/')).map((c) => `${c.method} ${c.path}`);
  proof.check(`${kind}: and nothing of the employee is written`, wrote.length === 0, wrote.join(' '));
  await proof.step(s, `the employee at «${button}»`);
}

const browser = await launch();
const hr = await employeeOf('HR');
try {
  await morning(); // what was there before
  const people = [await employee('أول'), await employee('ثان')];
  const ids = people.map((p) => `'${p.id}'`).join(', ');
  const drafts = [await draftIssue('Storekeeper', `NTF سبب ${run}`, today), await draftIssue('Storekeeper', `NTF سبب ${run}`, today)];
  sql(`update hr."AspNetUsers" set "PasswordChangedAt" = now() - interval '3 days', "LockoutEnd" = now() + interval '25 minutes' where "Id" in (${ids})`);
  sql(`update hr.password_history set "CreatedAt" = now() - interval '3 days' where "UserId" in (${ids})`);
  const { maxAgeDays } = await must('Admin', 'GET', '/api/settings/password-policy');
  sql(`update hr."AspNetUsers" set "PasswordChangedAt" = now() - interval '${maxAgeDays - 6} days' where "Id" = '${hr}'`);
  sql(`update inv."StockDocuments" set "CreatedAtUtc" = now() - interval '3 days' where "Id" in (${drafts.map((d) => `'${d.id}'`).join(', ')})`);
  await morning();

  const s = await login(browser, 'HR');
  const { page } = s;
  await openList(page);
  const latin = await latinWords(page, '[role="dialog"]', { allow: ['KPROOF-NTF'] });
  proof.check('the list is Arabic only', latin.length === 0, latin.join(' '));
  await shot(s, 'list');
  await proof.step(s, 'the list');

  const dialog = (at) => at.getByRole('dialog').last();
  await atNeed(s, 35, 'حسابا دخول بلا دور', people, 'إسناد دور', async (p) => (await p.getByRole('dialog', { name: 'إسناد دور', exact: true }).count()) === 1);
  await atNeed(s, 36, 'حسابا دخول بكلمة مرور مؤقتة', people, 'إعادة تعيين كلمة المرور', async (p) => (await p.getByRole('dialog', { name: 'إعادة تعيين كلمة المرور', exact: true }).count()) === 1);
  await atNeed(s, 37, 'قرب انتهاء استثناءي صلاحية', people, 'عرض الاستثناء', async (p) => (await dialog(p).locator('[role="tab"][aria-selected="true"]', { hasText: 'الصلاحيات الخاصة' }).count()) === 1);
  await atNeed(s, 34, 'حسابا موظفين بانتظار فك القفل', people, 'فك القفل', async (p) => (await p.locator('[data-testid="employee-needs"]').getByRole('button', { name: 'فك القفل' }).count()) === 1);

  await page.locator('[data-testid="employee-needs"]').getByRole('button', { name: 'فك القفل' }).click();
  await readUntil(async () => (await newest('HR', 34)).remaining, (n) => n === 1, 40000);
  await visit(page, '/home');
  await openList(page);
  const left = spaces(await listWindow(page).locator(`[data-notification="${(await newest('HR', 34)).id}"]`).innerText());
  proof.check('one is unlocked: «بقي 1 من 2»', left.includes('بقي 1 من 2'), left);

  await openOne(s, 'HR', 38, 'كلمة مرورك تنتهي خلال 7 أيام');
  await proof.until('38: goes to where the password is changed', () => new URL(page.url()).pathname === '/change-password', () => page.url());

  const phone = await login(browser, 'Storekeeper', { viewport: { width: 390, height: 844 }, touch: true });
  await openOne(phone, 'Storekeeper', 39, 'مسودتان لك بانتظار الإكمال');
  const mine = phone.page.getByRole('dialog', { name: 'أكمل ما بدأته', exact: true });
  const record = mine.locator(`[data-record="${drafts[0].id}"]`);
  await record.waitFor({ timeout: 20000 });
  const words = spaces(await mine.innerText());
  proof.check('39: the kind of document, never its reason', words.includes('صرف لاستخدام داخلي') && !words.includes('سبب'), words);
  const guids = await visibleGuids(phone.page);
  proof.check('39: no id on screen', guids.length === 0, guids.join(' '));
  await shot(phone, 'drafts');
  await proof.axe(phone, 'my drafts');
  await record.getByRole('button', { name: 'إكمال' }).click();
  await proof.until('39: «إكمال» opens that draft', () => new URL(phone.page.url()).pathname === `/inventory/documents/${drafts[0].id}`, () => phone.page.url());
  await settled(phone.page);
  await proof.step(phone, 'the draft');

  for (const one of [s, phone]) {
    const failed = failedCalls(one.net);
    proof.check(`${one.role}: no failed call`, failed.length === 0, JSON.stringify(failed));
    await one.context.close();
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  sql(`update hr."AspNetUsers" set "PasswordChangedAt" = now() where "Id" = '${hr}'`);
  await browser.close();
  proof.finish();
}
