// D3 live proof — HR after HR-REDESIGN (design B, docs: the «Redesign HR and Identity» plan), through the real /login;
// KPROOF data made through the UI (the browser sends UTF-8) or the API (Node fetch, UTF-8).
//   1. Employees — «موظف جديد» opens the «إضافة موظف» window (no job title, no contract type); a card opens «ملف الموظف».
//   2. Profile — a side card (name, number, status) + section cards; «تعديل البيانات» edits the address in a floating
//      window (= the API); the KitchenManager's «المطابخ» card lists the kitchen; Admin's «الصلاحيات الخاصة» card opens on
//      this employee; `/employees?open=<id>` lands on the profile.
//   3. Removed pages — /leaves, /lookups and the old settings sections land on Home; no leave call is made.
//   4. Departments — a KPROOF department created in its window; «تعيين مدير» sets a manager in a window (= the API).
//   5. Roles — a card grid; a KPROOF role created in its window becomes the chosen card; one permission granted in its
//      matrix and saved (= the API).
//   6. Sweep 390/768/1440 + axe on each page; 1440 screenshots; zero 403, no GUID, Arabic only.
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, tokenClaims, visit } from './login.mjs';

const proof = new Proof('d3');
const browser = await launch();
const numbers = {};
const out = (name) => new URL(`./out/${name}`, import.meta.url).pathname;
const has = (claims, p) => claims.permissions.includes(p);

async function latin(session, what, allow = []) {
  const words = await latinWords(session.page, 'main', { allow: ['KPROOF', 'D3', ...allow] });
  proof.check(`${session.role}: ${what} is Arabic only`, words.length === 0, words.join(' '));
}

async function shoot(session, name, opts = {}) {
  await session.page.waitForTimeout(600);
  await session.page.screenshot({ path: out(`${name}-1440.png`), fullPage: true });
  await proof.axe(session, name);
  await proof.sweep(session, name, opts);
}

const resp = (page, method, pathPart) =>
  page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.includes(pathPart), { timeout: 20000 });

try {
  const f = await chain();
  const admin = f.tokens.admin;
  const tag = f.tag;
  const kitchenName = lib.sql1(`select "NameAr" from kit."Kitchens" where "Id"='${f.ids.kitchen}'`);
  log(`data ${tag}: kitchen ${kitchenName}`);

  const adm = await login(browser, 'Admin');
  const hr = await login(browser, 'HR');
  const hrClaims = await tokenClaims(hr.page);

  // ─── 1. create an employee in its window ───────────────────────────────────────────────────────────────────────────
  const creator = has(hrClaims, 'HR.Employees.Create') ? hr : adm;
  numbers.creator = creator.role;
  await visit(creator.page, '/employees');
  proof.check(`${creator.role}: employees render as a table with three counts that filter`,
    (await creator.page.locator('[data-testid="employees-table"]').count()) === 1 && (await creator.page.locator('ams-stat-card button[aria-pressed]').count()) === 3);
  await creator.page.getByRole('button', { name: 'موظف جديد' }).click();
  const d = creator.page.locator('[role="dialog"]:has(.qc)');
  await d.waitFor();
  proof.check(`${creator.role}: «موظف جديد» opens the «إضافة موظف» window`, (await d.innerText()).includes('إضافة موظف'));
  proof.check(`${creator.role}: the window has no job title and no contract type`, (await d.getByLabel('المسمى الوظيفي').count()) === 0 && (await d.getByLabel('نوع العقد').count()) === 0);
  const first = `KPROOF-D3`;
  const last = `موظف ${tag}`;
  // a well-formed Egyptian national id (century 2, a real date, governorate 01) — `EgyptianNationalId.TryParse`
  const t = String(Date.now());
  const nationalId = `290${String(1 + (Number(t.slice(-4)) % 12)).padStart(2, '0')}${String(1 + (Number(t.slice(-6, -4)) % 28)).padStart(2, '0')}01${t.slice(-5)}`;
  await d.getByLabel('الاسم الأول بالعربية').fill(first);
  await d.getByLabel('اسم العائلة بالعربية').fill(last);
  await d.getByLabel('الرقم القومي').fill(nationalId);
  await d.getByLabel('تاريخ التعيين').fill(lib.today());
  const dept = d.getByLabel('القسم');
  await dept.locator('option').nth(1).waitFor({ state: 'attached' });
  await dept.selectOption(await dept.locator('option').nth(1).getAttribute('value'));
  const [created] = await Promise.all([resp(creator.page, 'POST', '/api/employees'), d.getByRole('button', { name: 'إنشاء الموظف' }).click()]);
  const empId = (await created.json()).id;
  proof.check(`${creator.role}: the employee is created in the window`, created.status() === 201 && !!empId, `${created.status()}`);
  await creator.page.waitForTimeout(800);
  proof.check(`${creator.role}: the window closes after the save`, (await creator.page.locator('.qc').count()) === 0);
  numbers.employee = (await lib.api('GET', `/api/employees/${empId}`, admin)).employeeNumber;
  await proof.step(creator, 'employees › created');

  // a card opens the profile
  await visit(hr.page, '/employees');
  await hr.page.locator('[data-testid="employees-search"]').fill(numbers.employee);
  const card = hr.page.locator(`[data-testid="employee-open-${numbers.employee}"]`);
  await card.waitFor({ timeout: 10000 });
  await card.click();
  await hr.page.waitForURL(new RegExp(`/employees/${empId}$`));
  proof.check('HR: a card opens «ملف الموظف» /employees/:id', true, new URL(hr.page.url()).pathname.replace(empId, ':id'));
  await shoot(hr, 'd3-employees-list');

  // ─── 2. the profile page ───────────────────────────────────────────────────────────────────────────────────────────
  const side = hr.page.locator('[data-testid="employee-profile"]');
  await side.waitFor();
  const sideText = await side.innerText();
  proof.check('HR profile: the side card = name, number', sideText.includes(first) && sideText.includes(last) && sideText.includes(numbers.employee), sideText.replace(/\n/g, ' / '));
  proof.check('HR profile: no drawer, no tabs', (await hr.page.locator('.ams-drawer, [role="tab"]').count()) === 0);
  const sections = (await hr.page.locator('.pb-main h2').allInnerTexts()).map((x) => x.trim());
  proof.check('HR profile: no files and no leaves section', !sections.some((x) => x.includes('الملفات') || x.includes('الإجازات')), sections.join(' | '));
  if (has(hrClaims, 'HR.Employees.Update')) {
    await hr.page.locator('[data-testid="emp-edit-info"]').click();
    const dlg = hr.page.locator('[data-testid="emp-info-dialog"]');
    await dlg.waitFor();
    const address = `KPROOF-D3 عنوان ${tag}`;
    await dlg.getByLabel('العنوان').fill(address);
    const [put] = await Promise.all([resp(hr.page, 'PUT', `/api/employees/${empId}`), dlg.getByRole('button', { name: 'حفظ', exact: true }).click()]);
    const after = await lib.api('GET', `/api/employees/${empId}`, admin);
    proof.check('HR profile: an edit saved in the window = the API', put.status() < 300 && after.address === address, `${put.status()} → ${after.address}`);
  } else proof.fail('HR lacks HR.Employees.Update — the edit could not be proved');
  await proof.step(hr, 'profile › edit');
  await latin(hr, 'the profile page');
  await shoot(hr, 'd3-employee-profile');

  // «المطابخ» on the KitchenManager's profile
  await visit(hr.page, `/employees/${f.users.km.id}`);
  const kitchensOk = await hr.page.locator('.pb-kitchens li', { hasText: kitchenName }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('HR profile «المطابخ»: the KitchenManager\'s kitchen is listed', kitchensOk, kitchenName);
  await proof.step(hr, 'profile › kitchens (KitchenManager)');

  // old deep link: ?open= lands on the profile
  await visit(hr.page, `/employees?open=${f.users.km.id}`);
  const landed = await hr.page.waitForURL(new RegExp(`/employees/${f.users.km.id}$`), { timeout: 10000 }).then(() => true, () => false);
  proof.check('HR: /employees?open=<id> lands on the profile (old deep links)', landed, hr.page.url());

  // Admin: the overrides card on the new employee (D-4)
  await visit(adm.page, `/employees/${empId}`);
  const ov = adm.page.locator('.overrides-card');
  const matrix = await ov.locator('.ams-pm__module').first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  const picked = await ov.getByLabel('الموظف', { exact: true }).inputValue().catch(() => '');
  proof.check('Admin profile «الصلاحيات الخاصة»: the overrides screen opens on this employee (D-4)', matrix && picked === empId, `matrix ${matrix}, picker ${picked === empId ? 'this employee' : picked}`);
  await proof.step(adm, 'profile › overrides');

  // ─── 3. removed pages land on Home ─────────────────────────────────────────────────────────────────────────────────
  for (const old of ['/leaves', '/leaves?tab=pending', '/lookups', '/settings?s=password', '/settings?s=leave-policy', '/settings?s=hr-lookups']) {
    const from = hr.net.length;
    await visit(hr.page, old);
    const at = new URL(hr.page.url()).pathname;
    const leaveCalls = hr.net.slice(from).filter((c) => c.path.startsWith('/api/leaves') || c.path.startsWith('/api/job-titles') || c.path.startsWith('/api/contract-types') || c.path.startsWith('/api/policy'));
    proof.check(`HR: ${old} lands on Home, no removed API is read`, at === '/home' && leaveCalls.length === 0, `${at}; ${leaveCalls.map((c) => c.path).join(',')}`);
  }
  const nav = await hr.page.locator('[data-nav-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-nav-id')));
  proof.check('HR: the menu has no leaves and no lookups page', !nav.some((x) => /leave|lookup|job|contract/i.test(x ?? '')), nav.join(','));

  // ─── 4. departments ─────────────────────────────────────────────────────────────────────────────────────────────
  const orgActor = has(hrClaims, 'HR.Departments.Create') && has(hrClaims, 'HR.Departments.AssignManager') ? hr : adm;
  numbers.orgActor = orgActor.role;
  await visit(orgActor.page, '/departments');
  proof.check(`${orgActor.role}: departments render as cards`, (await orgActor.page.locator('.org-card').count()) > 0);
  await orgActor.page.getByRole('button', { name: 'قسم جديد' }).click();
  const od = orgActor.page.locator('[role="dialog"]:has(.qc)');
  await od.waitFor();
  const code = `KPROOF-D3-${tag}`;
  await od.getByLabel('الرمز').fill(code);
  await od.getByLabel('الاسم بالعربية').fill(`KPROOF-D3 قسم ${tag}`);
  const [dc] = await Promise.all([resp(orgActor.page, 'POST', '/api/departments'), od.getByRole('button', { name: 'حفظ', exact: true }).click()]);
  proof.check(`${orgActor.role}: a department created in its window`, dc.status() === 201, `${dc.status()}`);
  const dcard = orgActor.page.locator(`.org-card[data-dept-id="${code}"]`);
  await dcard.waitFor({ timeout: 10000 });
  await dcard.getByRole('button', { name: 'تعيين مدير' }).click();
  const md = orgActor.page.locator('[data-testid="department-manager"]');
  const sel = md.getByLabel('مدير القسم');
  await sel.waitFor({ timeout: 10000 });
  await sel.selectOption(empId);
  const [mg] = await Promise.all([resp(orgActor.page, 'PUT', '/manager'), md.getByRole('button', { name: 'حفظ', exact: true }).click()]);
  await orgActor.page.waitForTimeout(600);
  const deptRow = (await lib.api('GET', '/api/departments?includeInactive=true', admin)).find((x) => x.code === code);
  proof.check(`${orgActor.role}: the manager window sets the manager (= the API)`, mg.status() < 300 && deptRow?.managerId === empId, `${mg.status()} → ${deptRow?.managerName}`);
  proof.check(`${orgActor.role}: the card shows the manager's name`, (await dcard.innerText()).includes(first));
  await proof.step(orgActor, 'departments › manager');
  await shoot(orgActor, 'd3-departments');

  // ─── 5. roles ────────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(adm.page, '/roles');
  proof.check('Admin: roles as a card grid + the chosen role\'s detail, no drawer',
    (await adm.page.locator('.rcard').count()) > 0 && (await adm.page.locator('[data-testid="role-detail"]').count()) === 1 && (await adm.page.locator('.ams-drawer').count()) === 0);
  await adm.page.getByRole('button', { name: 'دور جديد' }).click();
  const rd = adm.page.locator('[role="dialog"]:has(.qc)');
  await rd.waitFor();
  const roleName = `KPROOF_D3_${tag}`;
  await rd.getByLabel('رمز الدور (معرّف فريد)').fill(roleName);
  await rd.locator('[data-testid="quick-more"] button').click(); // FW: the Arabic name is under «المزيد من التفاصيل»
  await rd.getByLabel('اسم الدور (اختياري)').fill(`KPROOF-D3 دور ${tag}`);
  const [rc] = await Promise.all([resp(adm.page, 'POST', '/api/roles'), rd.getByRole('button', { name: 'إنشاء الدور' }).click()]);
  const roleId = (await rc.json()).id;
  await adm.page.waitForTimeout(800);
  proof.check('Admin: the new role is the chosen card', (await adm.page.locator(`.rcard[data-role-id="${roleName}"][aria-current="true"]`).count()) === 1);
  const pane = adm.page.locator('[data-testid="role-detail"]');
  // an HR permission (never a Finance one — fin1 asserts no other role holds a Finance claim)
  const hrModule = pane.locator('.ams-pm__module', { has: adm.page.locator('h3', { hasText: 'الموارد البشرية' }) });
  // option A: the modules start closed - open them all first
  await pane.getByRole('button', { name: 'فتح الكل' }).click();
  const box = hrModule.locator('button.ams-pm__check[aria-checked="false"]').first();
  await box.waitFor({ timeout: 15000 });
  const before = (await lib.api('GET', `/api/roles/${roleId}`, admin)).permissions.length;
  await box.click();
  const [rp] = await Promise.all([resp(adm.page, 'PUT', `/api/roles/${roleId}/permissions`), pane.getByRole('button', { name: 'حفظ التغييرات' }).click()]);
  const granted = (await lib.api('GET', `/api/roles/${roleId}`, admin)).permissions;
  proof.check('Admin: one HR permission granted in the matrix (= the API), no Finance claim', rp.status() < 300 && granted.length > before && granted.every((x) => !x.startsWith('Finance.')), `${before} → ${granted.length}: ${granted.join(',')}`);
  proof.check('Admin: no AccessPolicy, leave, file or password-policy permission is offered',
    (await pane.locator('.ams-pm').innerText()).match(/AccessPolicy|Leaves|Files|PasswordPolicy/) === null);
  numbers.role = `${roleName}: ${before} → ${granted.length} permissions`;
  // the info window
  await pane.locator('[data-testid="role-edit"]').click();
  const ri = adm.page.locator('[data-testid="role-info"]');
  await ri.waitFor();
  await ri.getByLabel('الوصف').fill(`KPROOF-D3 وصف ${tag}`);
  const [ru] = await Promise.all([resp(adm.page, 'PUT', `/api/roles/${roleId}`), ri.getByRole('button', { name: 'حفظ', exact: true }).click()]);
  proof.check('Admin: the role window saves the description (= the API)', ru.status() < 300 && (await lib.api('GET', `/api/roles/${roleId}`, admin)).description === `KPROOF-D3 وصف ${tag}`, `${ru.status()}`);
  await proof.step(adm, 'roles › matrix + info');
  await latin(adm, '/roles', [roleName.split('_')[0], 'KPROOF_D3', roleName]);
  await shoot(adm, 'd3-roles');

  await adm.context.close();
  await hr.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`numbers ${JSON.stringify(numbers)}`);
  proof.rows.push({ numbers });
  proof.finish();
}
