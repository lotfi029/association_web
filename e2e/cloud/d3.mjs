// D3 live proof (design v2: HR — docs/DESIGN-V2-PLAN.md §2 D3, D-4), through the real /login; KPROOF data made through the
// UI (the browser sends UTF-8) or the API (Node fetch, UTF-8).
//   1. HrEmployees — «موظف جديد» opens the «إضافة موظف» drawer; an employee is created there (HR, or Admin while HR's
//      lookups are refused — the pre-existing create-form rule); a row opens «ملف الموظف» at /employees/:id.
//   2. HrEmployee — the profile page: header (name, status, department · title · number), every tab of today's drawer
//      inline (+ «الصلاحيات الخاصة» for HR.Employees.AssignPermissions); HR edits the address there (= the API);
//      HR's «المطابخ» tab lists the KitchenManager's kitchen; Admin's overrides tab opens on this employee (D-4);
//      `/employees?open=` still opens the drawer (old deep links).
//   3. HrLeave — Admin requests a leave in the «طلب إجازة أو إذن» drawer; HR approves it in «بانتظار قرارك» (= Approved);
//      another (API) leave is approved from Home; the policy line links to Settings › «سياسة الإجازات», which opens.
//   4. HrOrg — a KPROOF department created in the drawer; its card sets a manager (= the API).
//   5. HrRoles — two panes; a KPROOF role created in the drawer lands in the pane; one permission granted in its matrix
//      and saved (= the API).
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

  // ─── 1. create an employee in the drawer ──────────────────────────────────────────────────────────────────────────
  let creator = hr;
  await visit(hr.page, '/employees');
  await hr.page.getByRole('button', { name: 'موظف جديد' }).click();
  // FW: «موظف جديد» opens the floating window «إضافة موظف» (the one create form, compact).
  const hrDrawer = hr.page.locator('[role="dialog"]:has(.qc)');
  await hrDrawer.waitFor();
  proof.check('HR: «موظف جديد» opens the «إضافة موظف» window', (await hrDrawer.innerText()).includes('إضافة موظف'));
  await hr.page.waitForLoadState('networkidle');
  if (await hrDrawer.locator('.create-form__blocked').count()) {
    numbers.creator = 'Admin (HR lacks Settings.View for the job-title / contract lookups — the pre-existing create-form rule)';
    proof.check('HR: the create drawer shows the lookups notice (pre-existing rule), not a broken form', true, numbers.creator);
    await proof.step(hr, 'employees › create drawer (HR, lookups refused)');
    await hr.page.keyboard.press('Escape');
    creator = adm;
    await visit(adm.page, '/employees');
    await adm.page.getByRole('button', { name: 'موظف جديد' }).click();
  } else numbers.creator = 'HR';
  const d = creator.page.locator('[role="dialog"]:has(.qc)');
  await d.locator('#create-department option').nth(1).waitFor({ state: 'attached' });
  const first = `KPROOF-D3`;
  const last = `موظف ${tag}`;
  // a well-formed Egyptian national id (century 2, a real date, governorate 01) — `EgyptianNationalId.TryParse`
  const t = String(Date.now());
  const nationalId = `290${String(1 + (Number(t.slice(-4)) % 12)).padStart(2, '0')}${String(1 + (Number(t.slice(-6, -4)) % 28)).padStart(2, '0')}01${t.slice(-5)}`;
  await d.getByLabel('الاسم الأول بالعربية').fill(first);
  await d.getByLabel('اسم العائلة بالعربية').fill(last);
  await d.getByLabel('الرقم القومي').fill(nationalId);
  await d.getByLabel('تاريخ التعيين').fill(lib.today());
  for (const id of ['#create-department', '#create-job-title', '#create-contract-type']) {
    const v = await d.locator(`${id} option`).nth(1).getAttribute('value');
    await d.locator(id).selectOption(v);
  }
  const [created] = await Promise.all([resp(creator.page, 'POST', '/api/employees'), d.getByRole('button', { name: 'إنشاء الموظف' }).click()]);
  const empId = (await created.json()).id;
  proof.check(`${creator.role}: the employee is created in the window`, created.status() === 201 && !!empId, `${created.status()}`);
  await creator.page.waitForTimeout(800);
  proof.check(`${creator.role}: the window closes after the save`, (await creator.page.locator('.qc').count()) === 0);
  numbers.employee = (await lib.api('GET', `/api/employees/${empId}`, admin)).employeeNumber;
  await proof.step(creator, 'employees › created');

  // a row opens the profile
  await visit(hr.page, '/employees');
  await hr.page.locator('input[placeholder="بحث بالاسم أو الرقم الوظيفي…"]').fill(numbers.employee);
  const row = hr.page.locator('tr.ams-table-row', { hasText: numbers.employee }).first();
  await row.waitFor({ timeout: 10000 });
  proof.check('HR: the list shows the initials avatar + name + number cell', (await row.locator('.emp__avatar').count()) === 1);
  await row.click();
  await hr.page.waitForURL(new RegExp(`/employees/${empId}$`));
  proof.check('HR: a row opens «ملف الموظف» /employees/:id', true, new URL(hr.page.url()).pathname.replace(empId, ':id'));
  await shoot(hr, 'd3-employees-list');

  // ─── 2. the profile page ───────────────────────────────────────────────────────────────────────────────────────────
  const head = hr.page.locator('[data-testid="employee-profile"]');
  await head.waitFor();
  const headText = await head.innerText();
  proof.check('HR profile: header = name, status, department · title · number', headText.includes(first) && headText.includes(last) && headText.includes(numbers.employee) && headText.includes('·'), headText.replace(/\n/g, ' / '));
  const tabs = await hr.page.locator('.ams-drawer--page [role="tab"]').allInnerTexts();
  const wantTabs = ['البيانات', 'صلاحية الدخول', 'الملفات', 'الإجازات', 'المطابخ', ...(has(hrClaims, 'HR.Employees.AssignPermissions') ? ['الصلاحيات الخاصة'] : [])];
  proof.check('HR profile: the tabs of today\'s drawer, inline', JSON.stringify(tabs.map((t) => t.trim())) === JSON.stringify(wantTabs), tabs.join(' | '));
  proof.check('HR profile: rendered as a page (no scrim)', (await hr.page.locator('.ams-scrim').count()) === 0);
  for (const t of wantTabs.slice(1)) {
    await hr.page.locator('.ams-drawer--page [role="tab"]', { hasText: t }).click();
    await hr.page.waitForLoadState('networkidle');
    await hr.page.waitForTimeout(250);
    await proof.step(hr, `profile › ${t}`);
  }
  await hr.page.locator('.ams-drawer--page [role="tab"]', { hasText: 'البيانات' }).click();
  if (has(hrClaims, 'HR.Employees.Update')) {
    await hr.page.locator('.ams-drawer--page').getByRole('button', { name: 'تعديل', exact: true }).click();
    const address = `KPROOF-D3 عنوان ${tag}`;
    await hr.page.locator('.ams-drawer--page').getByLabel('العنوان').fill(address);
    const [put] = await Promise.all([resp(hr.page, 'PUT', `/api/employees/${empId}`), hr.page.locator('.ams-drawer--page').getByRole('button', { name: 'حفظ', exact: true }).click()]);
    const after = await lib.api('GET', `/api/employees/${empId}`, admin);
    proof.check('HR profile: an edit saved on the page = the API', put.status() < 300 && after.address === address, `${put.status()} → ${after.address}`);
  } else proof.fail('HR lacks HR.Employees.Update — the edit could not be proved');
  await proof.step(hr, 'profile › edit');
  await latin(hr, 'the profile page');
  await shoot(hr, 'd3-employee-profile');

  // HR «المطابخ» on the KitchenManager's profile
  await visit(hr.page, `/employees/${f.users.km.id}`);
  await hr.page.locator('.ams-drawer--page [role="tab"]', { hasText: 'المطابخ' }).click();
  const kitchensOk = await hr.page.locator('.ams-drawer--page tr, .ams-drawer--page .row', { hasText: kitchenName }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('HR profile «المطابخ»: the KitchenManager\'s kitchen is listed', kitchensOk, kitchenName);
  await proof.step(hr, 'profile › kitchens (KitchenManager)');

  // old deep link: ?open= still opens the drawer
  await visit(hr.page, `/employees?open=${f.users.km.id}`);
  const overlay = await hr.page.locator('.ams-scrim .ams-drawer').waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('HR: /employees?open=<id> still opens the drawer (old deep links)', overlay);
  await proof.step(hr, 'employees ?open= drawer');
  await hr.page.keyboard.press('Escape');

  // Admin: the overrides tab on the new employee (D-4)
  await visit(adm.page, `/employees/${empId}`);
  await adm.page.locator('.ams-drawer--page [role="tab"]', { hasText: 'الصلاحيات الخاصة' }).click();
  const matrix = await adm.page.locator('.ams-drawer--page .ams-pm__module').first().waitFor({ timeout: 15000 }).then(() => true, () => false);
  const picked = await adm.page.locator('.ams-drawer--page').getByLabel('الموظف', { exact: true }).inputValue().catch(() => '');
  proof.check('Admin profile «الصلاحيات الخاصة»: the overrides screen opens on this employee (D-4)', matrix && picked === empId, `matrix ${matrix}, picker ${picked === empId ? 'this employee' : picked}`);
  await proof.step(adm, 'profile › overrides');

  // ─── 3. leaves ───────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(adm.page, '/leaves');
  await adm.page.getByRole('button', { name: 'طلب إجازة' }).click();
  const ld = adm.page.locator('[role="dialog"]:has(.qc)');
  await ld.waitFor();
  proof.check('Admin: «طلب إجازة» opens the «طلب إجازة أو إذن» window', (await ld.innerText()).includes('طلب إجازة أو إذن'));
  await ld.locator('[data-testid="quick-more"] button').click(); // FW: the reason is under «المزيد من التفاصيل»
  let leaveId = null;
  for (let i = 0; i < 6 && !leaveId; i++) {
    const day = lib.dayOffset(60 + Math.floor(Math.random() * 250));
    await ld.getByRole('button', { name: 'إجازة بدون أجر' }).click();
    await ld.getByLabel('تاريخ البداية').fill(day);
    await ld.getByLabel('تاريخ النهاية').fill(day);
    await ld.getByLabel('السبب (اختياري)').fill(`KPROOF-D3 طلب من الدرج ${tag}`);
    const [r] = await Promise.all([resp(adm.page, 'POST', '/api/leaves/requests'), ld.getByRole('button', { name: 'إرسال الطلب' }).click()]);
    if (r.status() === 201 || r.status() === 200) leaveId = (await r.json()).id;
  }
  proof.check('Admin: a leave requested in the drawer', !!leaveId, leaveId ? 'created' : 'no free day');
  await proof.step(adm, 'leaves › request drawer', { allow403: false });
  await visit(hr.page, '/leaves');
  const pend = hr.page.locator(`[data-testid="leave-pending"] [data-attention-id="${leaveId}"]`);
  await pend.waitFor({ timeout: 10000 });
  const [ap] = await Promise.all([resp(hr.page, 'POST', `/api/leaves/requests/${leaveId}/approve`), pend.getByRole('button', { name: 'اعتماد', exact: true }).click()]);
  await hr.page.waitForTimeout(600);
  const leaveStatus = async (id) => (await lib.api('GET', '/api/leaves/requests?status=Approved&page=0&pageSize=200', admin)).items.find((l) => l.id === id)?.status;
  proof.check('HR: approved in «بانتظار قرارك» on the leaves page (= Approved)', ap.status() === 204 && (await leaveStatus(leaveId)) === 'Approved', `${ap.status()}`);
  proof.check('HR: the approved request leaves «بانتظار قرارك»', (await pend.count()) === 0);
  await proof.step(hr, 'leaves › approve on the page');
  await shoot(hr, 'd3-leaves');
  // … and one from Home
  let homeLeave = null;
  for (let i = 0; i < 8 && !homeLeave; i++) {
    const day = lib.dayOffset(60 + Math.floor(Math.random() * 250));
    const r = await lib.request('POST', '/api/leaves/requests/for-employee', { token: admin, body: { employeeId: f.users.cook.id, kind: 'UnpaidVacation', startDate: day, endDate: day, startTime: null, endTime: null, reason: `KPROOF-D3 من الرئيسية ${tag}` } });
    if (r.status < 300) homeLeave = r.data?.id ?? r.body?.id ?? r.json?.id;
  }
  await visit(hr.page, '/home');
  const hrow = hr.page.locator(`[data-attention-id="leave:${homeLeave}"]`);
  await hrow.waitFor({ timeout: 10000 });
  const [hap] = await Promise.all([resp(hr.page, 'POST', `/api/leaves/requests/${homeLeave}/approve`), hrow.getByRole('button', { name: 'اعتماد', exact: true }).click()]);
  await hr.page.waitForTimeout(500);
  proof.check('HR: approved on Home (= Approved)', hap.status() === 204 && (await leaveStatus(homeLeave)) === 'Approved');
  await proof.step(hr, 'home › approve leave');
  // … and one rejected in «بانتظار قرارك» on the leaves page, through the reason dialog
  let rejLeave = null;
  for (let i = 0; i < 8 && !rejLeave; i++) {
    const day = lib.dayOffset(60 + Math.floor(Math.random() * 250));
    const r = await lib.request('POST', '/api/leaves/requests/for-employee', { token: admin, body: { employeeId: f.users.cook.id, kind: 'UnpaidVacation', startDate: day, endDate: day, startTime: null, endTime: null, reason: `KPROOF-D3 للرفض ${tag}` } });
    if (r.status < 300) rejLeave = r.data?.id ?? r.body?.id ?? r.json?.id;
  }
  await visit(hr.page, '/leaves');
  const rrow = hr.page.locator(`[data-testid="leave-pending"] [data-attention-id="${rejLeave}"]`);
  await rrow.waitFor({ timeout: 10000 });
  await rrow.getByRole('button', { name: 'رفض', exact: true }).click();
  const rdlg = hr.page.getByRole('dialog', { name: 'رفض الطلب' });
  const dlgOk = await rdlg.waitFor({ timeout: 5000 }).then(() => true, () => false);
  proof.check('HR: «رفض» in «بانتظار قرارك» asks for the reason', dlgOk);
  if (dlgOk) {
    await rdlg.locator('textarea').fill(`KPROOF-D3 سبب الرفض ${tag}`);
    const [rj] = await Promise.all([resp(hr.page, 'POST', `/api/leaves/requests/${rejLeave}/reject`), rdlg.getByRole('button', { name: 'رفض', exact: true }).click()]);
    await hr.page.waitForTimeout(600);
    const rejStatus = (await lib.api('GET', '/api/leaves/requests?status=Rejected&page=0&pageSize=200', admin)).items.find((l) => l.id === rejLeave)?.status;
    proof.check('HR: rejected with its reason (= Rejected) and the row leaves «بانتظار قرارك»', rj.status() === 204 && rejStatus === 'Rejected' && (await rrow.count()) === 0, `${rj.status()} ${rejStatus}`);
  }
  await proof.step(hr, 'leaves › reject on the page');
  // the policy line → Settings › «سياسة الإجازات» (Admin holds Settings.View)
  await visit(adm.page, '/leaves');
  const line = adm.page.locator('[data-testid="leave-policy-line"]');
  await line.waitFor({ timeout: 10000 });
  await line.getByRole('link').click();
  await adm.page.waitForURL(/\/settings\?s=leave-policy/);
  const policyOk = await adm.page.locator('.hub__panel--side').getByText('الرصيد السنوي الافتراضي').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
  proof.check('Admin: the policy line opens Settings › «سياسة الإجازات» (the policy moved there)', policyOk);
  await proof.step(adm, 'settings › leave policy');

  // ─── 4. departments ─────────────────────────────────────────────────────────────────────────────────────────────
  const orgActor = has(hrClaims, 'HR.Departments.Create') && has(hrClaims, 'HR.Departments.AssignManager') ? hr : adm;
  numbers.orgActor = orgActor.role;
  await visit(orgActor.page, '/departments');
  proof.check(`${orgActor.role}: departments render as cards (HrOrg)`, (await orgActor.page.locator('.org-card').count()) > 0);
  await orgActor.page.getByRole('button', { name: 'قسم جديد' }).click();
  const od = orgActor.page.locator('[role="dialog"]:has(.qc)');
  await od.waitFor();
  const code = `KPROOF-D3-${tag}`;
  await od.getByLabel('الرمز').fill(code);
  await od.getByLabel('الاسم بالعربية').fill(`KPROOF-D3 قسم ${tag}`);
  const [dc] = await Promise.all([resp(orgActor.page, 'POST', '/api/departments'), od.getByRole('button', { name: 'حفظ', exact: true }).click()]);
  proof.check(`${orgActor.role}: a department created in the drawer`, dc.status() === 201, `${dc.status()}`);
  const card = orgActor.page.locator(`.org-card[data-dept-id="${code}"]`);
  await card.waitFor({ timeout: 10000 });
  await card.getByRole('button', { name: 'تعيين مدير' }).click();
  const sel = card.getByLabel('مدير القسم');
  await sel.waitFor({ timeout: 10000 });
  await sel.selectOption(empId);
  const [mg] = await Promise.all([resp(orgActor.page, 'PUT', '/manager'), card.getByRole('button', { name: 'حفظ', exact: true }).click()]);
  await orgActor.page.waitForTimeout(600);
  const dept = (await lib.api('GET', '/api/departments?includeInactive=true', admin)).find((x) => x.code === code);
  proof.check(`${orgActor.role}: the card sets the manager (= the API)`, mg.status() < 300 && dept?.managerId === empId, `${mg.status()} → ${dept?.managerName}`);
  proof.check(`${orgActor.role}: the card shows the manager's name`, (await card.innerText()).includes(first));
  await proof.step(orgActor, 'departments › manager');
  await shoot(orgActor, 'd3-departments');

  // ─── 5. roles ────────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(adm.page, '/roles');
  proof.check('Admin: roles in two panes (list | the chosen role inline)', (await adm.page.locator('.roles-list__item').count()) > 0 && (await adm.page.locator('.roles-pane .ams-drawer--page').count()) === 1);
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
  proof.check('Admin: the new role lands in the pane', (await adm.page.locator(`.roles-list__item[data-role-id="${roleName}"][aria-current="true"]`).count()) === 1);
  const pane = adm.page.locator('.roles-pane .ams-drawer--page');
  await pane.locator('[role="tab"]', { hasText: 'الصلاحيات' }).click();
  // an HR permission (never a Finance one — fin1 asserts no other role holds a Finance claim)
  const hrModule = pane.locator('.ams-pm__module', { has: adm.page.locator('h3', { hasText: 'الموارد البشرية' }) });
  const box = hrModule.locator('button.ams-pm__check[aria-checked="false"]').first();
  await box.waitFor({ timeout: 15000 });
  const before = (await lib.api('GET', `/api/roles/${roleId}`, admin)).permissions.length;
  await box.click();
  const [rp] = await Promise.all([resp(adm.page, 'PUT', `/api/roles/${roleId}/permissions`), pane.getByRole('button', { name: 'حفظ الصلاحيات' }).click()]);
  const afterPerms = (await lib.api('GET', `/api/roles/${roleId}`, admin)).permissions.length;
  const granted = (await lib.api('GET', `/api/roles/${roleId}`, admin)).permissions;
  proof.check('Admin: one HR permission granted in the pane\'s matrix (= the API), no Finance claim', rp.status() < 300 && afterPerms > before && granted.every((x) => !x.startsWith('Finance.')), `${before} → ${afterPerms}: ${granted.join(',')}`);
  numbers.role = `${roleName}: ${before} → ${afterPerms} permissions`;
  await proof.step(adm, 'roles › matrix');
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
