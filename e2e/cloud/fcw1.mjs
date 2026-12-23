// FC W2 (families run) — live proofs of the case-study screens against the API's A2/A3 build.
//
//   1. Admin, Settings «البيانات الأساسية للأسر»: the six case lookups and the needs tree are there; a KPROOF centre is
//      added under a governorate, renamed, deactivated and activated again (never deleted); a KPROOF root and a child are
//      added to the needs tree — the child shows «يرث قواعد الجذر». Arabic only, axe, the responsive sweep.
//   2. InventoryManager, a KPROOF family: «البيانات العامة» shows the stat cards from the stored totals; the address
//      block (governorate → centre) is saved through «تعديل»; «الدخل والمصروفات» adds an income and an expense line —
//      the live total, then the saved total equals the stat card and the API's stored totals (F8); «السكن» and «رأي الباحث
//      والمراجع» save and read back. Zero visible GUIDs; Arabic only; axe; the sweep.
// Test data: KPROOF-FCW1-prefixed; nothing is deleted (BR-007).
import { must } from './api.mjs';
import { clickTid, familyHead, member, openTab, wizardSave, createFamily } from './famlib.mjs';
import { latinWords, launch, log, login, Proof, visibleGuids, visit } from './login.mjs';

const proof = new Proof('fcw1');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FCW1 ${tag}`;
const ALLOW = ['KPROOF', 'FCW1', tag];

const statuses = await must('Admin', 'GET', '/api/families/lookups/social-statuses');
const caseTypes = await must('Admin', 'GET', '/api/families/lookups/case-types');
const governorates = await must('Admin', 'GET', '/api/families/lookups/case/governorates');
const incomeTypes = await must('Admin', 'GET', '/api/families/lookups/case/income-types');
const expenseTypes = await must('Admin', 'GET', '/api/families/lookups/case/expense-types');
log(`governorates ${governorates.length}, income types ${incomeTypes.length}, expense types ${expenseTypes.length}`);

const browser = await launch();
let familyId = null;
try {
  // ─── 1. Settings ──────────────────────────────────────────────────────────────────────────────────────────────────
  const ad = await login(browser, 'Admin');
  // RD2-R4: the six case lookups and the tree are sections of «إعدادات الوحدة» (/beneficiaries/settings/<id>).
  const sections = { governorates: 'gov', centers: 'centers', villages: 'villages', 'income-types': 'inc', 'expense-types': 'exp', 'document-types': 'doc' };
  for (const id of Object.values(sections)) {
    await visit(ad.page, `/beneficiaries/settings/${id}`);
    await ad.page.getByTestId(`ben-settings-${id}`).waitFor({ timeout: 15000 });
  }
  proof.check('six case lookup sections', true);
  await visit(ad.page, '/beneficiaries/settings/tree');
  await ad.page.getByTestId('need-tree-card').waitFor();
  proof.check('the needs tree section', true);
  await proof.step(ad, 'settings «الأسر»');

  await visit(ad.page, '/beneficiaries/settings/centers');
  const centers = ad.page.getByTestId('ben-settings-centers');
  await centers.getByTestId('ben-settings-parent-centers').locator('select').selectOption({ label: governorates[0].nameAr });
  await centers.getByTestId('ben-settings-add-centers').click();
  const centerForm = ad.page.getByTestId('ben-settings-form-centers');
  const centerName = `${TAG} مركز`;
  await centerForm.getByLabel('الاسم بالعربية').fill(centerName);
  const [addRes] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/centers'),
    centerForm.getByTestId('dialog-save').click(),
  ]);
  const sentCenter = JSON.parse(addRes.request().postData() ?? '{}');
  proof.check('centre added under the chosen governorate (POST /api/centers → 201)', addRes.status() === 201 && sentCenter.parentId === governorates[0].id, `${addRes.status()} parent ${sentCenter.parentId === governorates[0].id}`);
  const row = centers.locator('tr', { hasText: centerName });
  await row.waitFor();
  await row.getByRole('button', { name: 'تعديل' }).click();
  await centerForm.getByLabel('الاسم بالعربية').fill(`${centerName} 2`);
  const [renRes] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.startsWith('/api/centers/')),
    centerForm.getByTestId('dialog-save').click(),
  ]);
  proof.check('centre renamed (PUT → 204)', renRes.status() === 204, String(renRes.status()));
  const renamed = centers.locator('tr', { hasText: `${centerName} 2` });
  await renamed.waitFor();
  await renamed.getByRole('button', { name: 'تعطيل' }).click();
  await renamed.getByText('معطّل').waitFor();
  await renamed.getByRole('button', { name: 'تفعيل' }).click();
  await renamed.getByText('مفعّل', { exact: true }).waitFor();
  proof.check('centre deactivated and activated again (no delete button)', (await renamed.getByRole('button', { name: /حذف/ }).count()) === 0);
  const centerId = JSON.parse((await addRes.text()) || '{}').id;

  await visit(ad.page, '/beneficiaries/settings/tree');
  const tree = ad.page.getByTestId('need-tree-card');
  const treeForm = ad.page.getByTestId('need-tree-form');
  await tree.getByTestId('need-add-root').click();
  const rootName = `${TAG} جذر`;
  await treeForm.getByTestId('need-tree-name').locator('input').fill(rootName);
  await treeForm.getByTestId('need-tree-target').locator('select').selectOption('Family');
  const [rootRes] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/need-categories'),
    treeForm.getByTestId('dialog-save').click(),
  ]);
  proof.check('needs tree: root added (201, target Family)', rootRes.status() === 201 && JSON.parse(rootRes.request().postData()).target === 'Family', String(rootRes.status()));
  const rootId = (await rootRes.json()).id;
  await tree.getByTestId(`need-add-child-${rootId}`).click();
  await treeForm.getByTestId('need-tree-name').locator('input').fill(`${TAG} فرع`);
  proof.check('child form has no root rules (no «لمن»)', (await treeForm.getByTestId('need-tree-target').count()) === 0);
  const [childRes] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/need-categories'),
    treeForm.getByTestId('dialog-save').click(),
  ]);
  const childBody = JSON.parse(childRes.request().postData());
  proof.check('needs tree: child added (201, parent = root, no target)', childRes.status() === 201 && childBody.parentId === rootId && childBody.target === null, String(childRes.status()));
  const childId = (await childRes.json()).id;
  const childRow = tree.getByTestId(`need-node-${childId}`);
  await childRow.waitFor();
  proof.check('the child shows «يرث قواعد الجذر»', ((await childRow.textContent()) ?? '').includes('يرث قواعد الجذر'));
  await proof.step(ad, 'settings: centre and tree');
  const words = await latinWords(ad.page, 'main', { allow: ALLOW });
  proof.check('settings: Arabic only', words.length === 0, words.join(', ') || 'none');
  await proof.axe(ad, 'settings «الأسر»');
  await proof.sweep(ad, 'fcw1-settings');

  // ─── 2. a family ──────────────────────────────────────────────────────────────────────────────────────────────────
  familyId = (
    await createFamily((m, p, b) => must('Admin', m, p, b), {
      fullNameAr: `${TAG} أسرة`, phone: null, socialStatusId: statuses.find((s) => s.isActive).id, declaredHouseholdSize: null,
      address: null, notes: 'KPROOF FC-W2', caseTypeIds: [caseTypes.find((c) => c.isActive).id], priorityId: null,
      incomeStatusId: null, monthlyIncome: null, incomeSources: null, head: familyHead(`${TAG} رب`), members: [],
    })
  ).id;
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, `/families/${familyId}`);
  // BRD: the stored totals are the «الأسرة باختصار» card on «الآن».
  await im.page.getByTestId('family-brief').waitFor({ timeout: 15000 });
  proof.check('the totals on «الأسرة باختصار»', (await im.page.getByTestId('brief-members').textContent())?.includes('1') ?? false);

  // RD2: «تعديل بيانات الأسرة» (the header's «المزيد» menu) opens a wizard; the address is its «address» step.
  await im.page.getByTestId('profile-more').click();
  await im.page.getByRole('button', { name: 'تعديل بيانات الأسرة' }).click();
  const info = im.page.getByTestId('family-info-wizard');
  await info.locator('[data-step-key="address"]').click();
  await info.getByTestId('address-governorate').locator('select').selectOption(governorates[0].id);
  await info.getByTestId('address-center').locator('select').selectOption(centerId);
  await info.getByTestId('address-detail').locator('input').fill('شارع المدرسة');
  const [putRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/families/${familyId}`),
    clickTid(info, 'wizard-save-now'),
  ]);
  const putBody = JSON.parse(putRes.request().postData() ?? '{}');
  proof.check('address saved (PUT → 204, governorate + centre)', putRes.status() === 204 && putBody.governorateId === governorates[0].id && putBody.centerId === centerId, String(putRes.status()));
  // BRD: the address is in «كل البيانات», a section of «الآن».
  await openTab(im.page, visit, familyId, 'general');
  const addr = im.page.getByTestId('ben-address');
  // INV3-W: the family is created with a governorate now (`createFamily`), so wait for the new centre, not the governorate.
  await addr.filter({ hasText: `${centerName} 2` }).waitFor({ timeout: 10000 });
  proof.check('address shown «محافظة › مركز — تفاصيل»', ((await addr.textContent()) ?? '').includes(`${governorates[0].nameAr} › ${centerName} 2 — شارع المدرسة`), await addr.textContent());

  // income / expenses
  await openTab(im.page, visit, familyId, 'money');
  const editMoney = async (kind, typeName, amount) => {
    // RD2: the lines are edited in a dialog (`money-dialog-<kind>`), saved with its «حفظ».
    await clickTid(im.page, `money-edit-${kind}`);
    const dlg = im.page.getByTestId(`money-dialog-${kind}`);
    await clickTid(dlg, `money-add-${kind}`);
    const r = dlg.getByTestId('money-row-0');
    await r.getByLabel('النوع').selectOption({ label: typeName });
    await r.getByLabel('المبلغ (جنيه)').fill(String(amount));
    await r.getByLabel('المبلغ (جنيه)').blur();
    const live = (await im.page.getByTestId(`money-live-${kind}`).textContent()) ?? '';
    const [res] = await Promise.all([
      im.page.waitForResponse((x) => x.request().method() === 'PUT' && new URL(x.url()).pathname === `/api/families/${familyId}/${kind}`),
      clickTid(dlg, 'dialog-save'),
    ]);
    return { live, res };
  };
  const inc = await editMoney('incomes', incomeTypes[0].nameAr, 1500);
  proof.check('income: live total before save', inc.live.includes('1,500.00'), inc.live);
  proof.check('income saved (PUT → 200 with totals)', inc.res.status() === 200 && (await inc.res.json()).totalIncome === 1500, String(inc.res.status()));
  const exp = await editMoney('expenses', expenseTypes[0].nameAr, 400.5);
  const expTotals = await exp.res.json();
  proof.check('expense saved; net = 1500 − 400.50', exp.res.status() === 200 && expTotals.netIncome === 1099.5, JSON.stringify(expTotals));
  await im.page.getByTestId('money-total-expenses').filter({ hasText: '400.50' }).waitFor();
  await proof.step(im, 'money saved');
  const stored = await must('Admin', 'GET', `/api/families/${familyId}`);
  proof.check('stored totals = the API (F8)', stored.totals.totalIncome === 1500 && stored.totals.totalExpenses === 400.5 && stored.totals.netIncome === 1099.5, JSON.stringify(stored.totals));
  await openTab(im.page, visit, familyId, 'general');
  await im.page.getByTestId('brief-net').filter({ hasText: '1,099.50' }).waitFor({ timeout: 10000 });
  proof.check('the stat card shows the stored net', true);

  // ERD rule 6: a Left person's line is kept, greyed «لا تُحتسب», and out of the totals.
  const son = (await must('Admin', 'POST', `/api/families/${familyId}/beneficiaries`, member(`${TAG} ابن`, 'Son'))).id;
  const fam1 = await must('Admin', 'GET', `/api/families/${familyId}/incomes`);
  await must('Admin', 'PUT', `/api/families/${familyId}/incomes`, {
    lines: [...fam1.lines.map((l) => ({ id: l.id, beneficiaryId: l.beneficiaryId, typeId: l.typeId, amount: l.amount, note: l.note })),
      { id: null, beneficiaryId: son, typeId: incomeTypes[1].id, amount: 300, note: null }],
  });
  await must('Admin', 'POST', `/api/families/${familyId}/beneficiaries/${son}/status`, { status: 'Left', date: null, reason: 'KPROOF غادر', reasonKind: 'Other' });
  await openTab(im.page, visit, familyId, 'money');
  const greyed = im.page.locator('[data-testid^="money-excluded-"]').first();
  await greyed.waitFor({ timeout: 10000 });
  proof.check('the Left son\'s line: «لا تُحتسب»', ((await greyed.textContent()) ?? '').includes('لا تُحتسب'));
  proof.check('net still 1,099.50 (his 300 not counted)', ((await im.page.getByTestId('money-net').textContent()) ?? '').includes('1,099.50'), await im.page.getByTestId('money-net').textContent());
  // FC-FIX-1 (M6): the card's «الإجمالي» leaves the «لا تُحتسب» line out too, so it agrees with the net.
  const incTotal = (await im.page.getByTestId('money-total-incomes').textContent()) ?? '';
  proof.check('FC-FIX-1 M6: «الإجمالي» 1,500.00, not 1,800.00', incTotal.includes('1,500.00'), incTotal);
  await proof.step(im, 'money with an excluded line');

  // FC-FIX-1 (M5): an open money edit never follows the user to another family (in-app Back / Forward keeps the page).
  const otherId = (
    await createFamily((m, p, b) => must('Admin', m, p, b), {
      fullNameAr: `${TAG} أسرة ثانية`, phone: null, socialStatusId: statuses.find((s) => s.isActive).id, declaredHouseholdSize: null,
      address: null, notes: 'KPROOF FC-FIX-1', caseTypeIds: [caseTypes.find((c) => c.isActive).id], priorityId: null,
      incomeStatusId: null, monthlyIncome: null, incomeSources: null, head: familyHead(`${TAG} رب ثان`), members: [],
    })
  ).id;
  const otherPuts = [];
  im.page.on('request', (r) => { if (r.method() === 'PUT' && r.url().includes(`/api/families/${otherId}/`)) otherPuts.push(r.url()); });
  await clickTid(im.page, 'money-edit-incomes');
  // RD2: the open edit is the dialog `money-dialog-incomes` (was an inline editor with `money-save-incomes`).
  await im.page.getByTestId('money-dialog-incomes').waitFor();
  await im.page.evaluate((id) => { history.pushState({}, '', `/beneficiaries/${id}/money`); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, otherId);
  await im.page.waitForResponse((r) => r.url().includes(`/api/families/${otherId}`), { timeout: 15000 }).catch(() => null);
  await im.page.waitForLoadState('networkidle');
  await im.page.waitForTimeout(500);
  proof.check('FC-FIX-1 M5: on the second family no edit is open', (await im.page.getByTestId('money-dialog-incomes').count()) === 0 && otherPuts.length === 0, `${await im.page.getByTestId('money-dialog-incomes').count()} open dialogs, ${otherPuts.length} PUTs`);

  // housing
  // RD2: «تعديل» opens the wizard `housing-form` (dwelling · condition), saved with its «حفظ» on the last step.
  await openTab(im.page, visit, familyId, 'housing');
  await clickTid(im.page, 'housing-edit');
  const hw = im.page.getByTestId('housing-form');
  await hw.getByTestId('housing-dwellingType').locator('select').selectOption('Apartment');
  await hw.getByTestId('housing-tenure').locator('select').selectOption('Rented');
  await hw.getByTestId('housing-rooms').locator('input').fill('3');
  const [hRes] = await Promise.all([
    im.page.waitForResponse((x) => x.request().method() === 'PUT' && new URL(x.url()).pathname === `/api/families/${familyId}/housing`),
    wizardSave(hw),
  ]);
  proof.check('housing saved (204)', hRes.status() === 204, String(hRes.status()));
  const hv = im.page.getByTestId('housing-view');
  await hv.filter({ hasText: 'إيجار' }).waitFor({ timeout: 10000 });
  proof.check('housing read back in Arabic («شقة», «إيجار», 3 rooms)', /شقة/.test((await hv.textContent()) ?? '') && /3/.test((await hv.textContent()) ?? ''));

  // research
  // RD2: the research tab is «رأي الباحث»; «تعديل» opens the wizard `research-form` (researcher · reviewer).
  await openTab(im.page, visit, familyId, 'research');
  await clickTid(im.page, 'research-edit');
  const rw = im.page.getByTestId('research-form');
  await rw.getByLabel('اسم الباحث').fill(`${TAG} باحث`);
  await rw.getByTestId('research-opinion-select').locator('select').selectOption('Deserving');
  await rw.getByTestId('research-aid-kind').check();
  const [rRes] = await Promise.all([
    im.page.waitForResponse((x) => x.request().method() === 'PUT' && new URL(x.url()).pathname === `/api/families/${familyId}/research`),
    wizardSave(rw),
  ]);
  proof.check('research saved (204)', rRes.status() === 204, String(rRes.status()));
  await im.page.getByTestId('research-opinion').filter({ hasText: 'تستحق' }).waitFor({ timeout: 10000 });
  proof.check('research read back («تستحق»)', true);
  await proof.step(im, 'housing and research');

  for (const [tab, id] of [['البيانات العامة', 'general'], ['الدخل والمصروفات', 'money'], ['السكن', 'housing'], ['رأي الباحث', 'research']]) {
    await openTab(im.page, visit, familyId, id);
    await im.page.waitForLoadState('networkidle');
    const guids = await visibleGuids(im.page);
    const latin = await latinWords(im.page, 'main', { allow: ALLOW });
    proof.check(`«${tab}»: no GUID, Arabic only`, guids.length === 0 && latin.length === 0, [...guids, ...latin].join(', ') || 'clean');
    await proof.axe(im, `family «${tab}»`);
  }
  await proof.sweep(im, 'fcw1-family');
} catch (error) {
  proof.check('crashed', false, String(error?.stack ?? error));
} finally {
  log(`family ${familyId}`);
  await browser.close();
  proof.finish();
}
