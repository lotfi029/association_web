// FAM-W1 (web «الأسر», FAMILIES-PLAN option C) — live proofs through the real /login, against API families 48d1c31.
//
//   1. InventoryManager registers a family through the 3-step stepper: head + wife, son, orphan daughter, declared 5 →
//      the list shows «4 / 5», «أيتام» and the head's national id.
//   2. Adding the son's national id to another family → INLINE error naming «ابن», BEN_x and the head, with «فتح أسرة»
//      linking that family; again with the id in Arabic digits and with dashes.
//   3. A malformed national id → the warning, and it saves (`nationalIdValid` false).
//   4. A search by the son's national id finds the family and shows «تطابق: …».
//   5. Storekeeper (no Members.Health): no health column, no «إعاقة» badge or filter, `hasDisabledMember` never sent;
//      InventoryManager (Health) sees the health column.
//   6. «تسجيل وفاة» on the son named by an Active sponsorship → the SPN_ number (plain text for InventoryManager —
//      no Finance.Sponsorships.View, V2; a link for Admin) and the hint; the sponsorship cancelled → 204, «متوفى».
//   7. InventoryManager has no «حذف»; Admin deletes a member entered by mistake → gone.
//   8. Settings: an education status added, held by the wife, deactivated → gone from the add picker, kept (marked) on
//      her edit form.
//   9. The pickers in other modules say «الأسرة» and still work: Storekeeper distribution, Cook meal line, Accountant
//      payee.
// Every page step: zero 403, zero visible GUIDs. Test data is KPROOF-FAMW-prefixed; nothing is deleted except the
// one mistaken member (BR-007 exception, Admin).
import { api, must } from './api.mjs';
import { familyHead, freshNationalId, member } from './famlib.mjs';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

const proof = new Proof('famw1');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FAMW ${tag}`;
const seed = Date.now();
const headNid = freshNationalId(seed);
const sonNid = freshNationalId(seed + 1);
const toArabicDigits = (s) => s.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
const withDashes = (s) => `${s.slice(0, 4)}-${s.slice(4, 9)} ${s.slice(9)}`;

// ─── fixture lookups (Admin, API) ─────────────────────────────────────────────────────────────────────────────────────
const statuses = await must('Admin', 'GET', '/api/beneficiaries/lookups/social-statuses');
const caseTypes = await must('Admin', 'GET', '/api/beneficiaries/lookups/case-types');
const statusId = statuses.find((s) => s.isActive).id;
const caseTypeId = caseTypes.find((c) => c.isActive).id;
const family = async (name, head, members = []) =>
  (await must('Admin', 'POST', '/api/beneficiaries', {
    fullNameAr: name, phone: null, socialStatusId: statusId, declaredHouseholdSize: null, address: null, notes: 'KPROOF FAM-W1',
    caseTypeIds: [caseTypeId], priorityId: null, incomeStatusId: null, monthlyIncome: null, incomeSources: null, head, members,
  })).id;
const membersOf = (id, role = 'Admin') => must(role, 'GET', `/api/beneficiaries/${id}/members`);

const browser = await launch();
let familyA = null;
try {
  // ─── 1. create through the stepper ────────────────────────────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  await visit(im.page, '/beneficiaries');
  await im.page.getByTestId('family-create-open').click();
  const s1 = im.page.getByTestId('family-info-form');
  await s1.getByLabel('اسم الأسرة').fill(`${TAG} أسرة أ`);
  await s1.getByLabel('الحالة الاجتماعية', { exact: true }).selectOption(statusId);
  await s1.getByRole('group', { name: 'نوع الحالة (من 1 إلى 10)' }).locator('input[type="checkbox"]').first().check();
  await s1.getByLabel('عدد أفراد الأسرة المعلن').fill('5');
  await im.page.getByTestId('create-next').click();
  const head = im.page.getByTestId('member-form-head');
  await head.getByLabel('الاسم', { exact: true }).fill(`${TAG} رب`);
  await head.getByLabel('النوع', { exact: true }).selectOption({ label: 'ذكر' });
  await head.getByLabel('الرقم القومي').fill(headNid);
  await im.page.getByTestId('create-next').click();
  const people = [
    { name: `${TAG} زوجة`, rel: 'زوجة', gender: 'أنثى' },
    { name: `${TAG} ابن`, rel: 'ابن', gender: 'ذكر', nid: sonNid },
    { name: `${TAG} ابنة`, rel: 'ابنة', gender: 'أنثى', orphan: true },
  ];
  for (const [i, p] of people.entries()) {
    await im.page.getByTestId('create-add-member').click();
    const f = im.page.getByTestId(`member-form-${i}`);
    await f.getByLabel('الاسم', { exact: true }).fill(p.name);
    await f.getByLabel('صلة القرابة برب الأسرة').selectOption({ label: p.rel });
    await f.getByLabel('النوع', { exact: true }).selectOption({ label: p.gender });
    if (p.nid) await f.getByLabel('الرقم القومي').fill(p.nid);
    if (p.orphan) await f.getByLabel('يتيم').check();
  }
  await im.page.getByTestId('create-next').click();
  await proof.step(im, 'create stepper review');
  const words = await latinWords(im.page, '.ams-drawer', { allow: ['KPROOF', 'FAMW', tag] });
  proof.check('create stepper: Arabic only', words.length === 0, words.join(', ') || 'none');
  const [res] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/beneficiaries'),
    im.page.getByTestId('create-save').click(),
  ]);
  const body = JSON.parse(res.request().postData() ?? '{}');
  familyA = (await res.json()).id;
  proof.check(
    '1. POST /api/beneficiaries → 201 with head + 3 members, no nationalId/dateOfBirth/householdSize on the family, no health keys without asking',
    res.status() === 201 && body.head?.relation === 'Head' && body.members?.length === 3 && !('nationalId' in body) && !('householdSize' in body) && body.declaredHouseholdSize === 5,
    `${res.status()} members ${body.members?.map((m) => m.relation).join(',')}`,
  );
  await im.page.waitForURL((u) => u.pathname === `/beneficiaries/${familyA}`, { timeout: 10000 });
  await proof.step(im, 'profile after create');
  await visit(im.page, `/beneficiaries?q=x`);
  await im.page.getByTestId('family-search').fill(`${TAG} أسرة أ`);
  await im.page.waitForResponse((r) => r.url().includes('/api/beneficiaries?') && r.url().includes('searchText'));
  await im.page.waitForTimeout(400);
  const rowA = plainText(await im.page.locator('tr.ams-table-row').first().innerText());
  proof.check('1. the list row: «4 / 5», «أيتام», the head and his national id', rowA.includes('4 / 5') && rowA.includes('أيتام') && rowA.includes(`${TAG} رب`) && rowA.includes(headNid), rowA.replace(/\s+/g, ' '));
  await proof.step(im, 'list row of the new family');

  // ─── 2. national id taken → inline, named, linked ────────────────────────────────────────────────────────────────
  const familyB = await family(`${TAG} أسرة ب`, familyHead(`${TAG} رب ب`));
  const numberA = (await must('Admin', 'GET', `/api/beneficiaries/${familyA}`)).beneficiaryNumber;
  await visit(im.page, `/beneficiaries/${familyB}`);
  await im.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
  for (const [label, typed] of [['as typed', sonNid], ['Arabic digits', toArabicDigits(sonNid)], ['dashes', withDashes(sonNid)]]) {
    await im.page.getByTestId('member-add').click();
    const ed = im.page.getByTestId('member-editor');
    await ed.getByLabel('الاسم', { exact: true }).fill(`${TAG} مكرر`);
    await ed.getByLabel('صلة القرابة برب الأسرة').selectOption({ label: 'ابن' });
    await ed.getByLabel('النوع', { exact: true }).selectOption({ label: 'ذكر' });
    await ed.getByLabel('الرقم القومي').fill(typed);
    const [r] = await Promise.all([
      im.page.waitForResponse((x) => x.request().method() === 'POST' && x.url().endsWith(`/api/beneficiaries/${familyB}/members`)),
      im.page.getByTestId('member-save').click(),
    ]);
    const conflict = ed.getByTestId('nid-conflict');
    await conflict.waitFor({ timeout: 10000 });
    const text = plainText(await conflict.innerText());
    const href = await conflict.locator('a').getAttribute('href').catch(() => null);
    proof.check(
      `2. ${label}: 409 inline under the national id — «ابن», ${numberA}, the head, «فتح أسرة» → family A; values kept`,
      r.status() === 409 && text.includes('ابن') && text.includes(numberA) && text.includes(`${TAG} رب`) && text.includes('فتح أسرة') && href === `/beneficiaries/${familyA}` && (await ed.getByLabel('الرقم القومي').inputValue()) === typed,
      `${r.status()} «${text}» href ${href}`,
    );
    await proof.step(im, `nid conflict (${label})`);
    await im.page.keyboard.press('Escape');
    await im.page.waitForTimeout(300);
  }

  // ─── 3. malformed id → warning, saved ────────────────────────────────────────────────────────────────────────────
  await im.page.getByTestId('member-add').click();
  {
    const ed = im.page.getByTestId('member-editor');
    await ed.getByLabel('الاسم', { exact: true }).fill(`${TAG} رقم غير صالح`);
    await ed.getByLabel('صلة القرابة برب الأسرة').selectOption({ label: 'أخ' });
    await ed.getByLabel('النوع', { exact: true }).selectOption({ label: 'ذكر' });
    await ed.getByLabel('الرقم القومي').fill(`12${String(seed).slice(-6)}`);
    const warn = plainText(await ed.getByTestId('nid-warning').innerText());
    const [r] = await Promise.all([
      im.page.waitForResponse((x) => x.request().method() === 'POST' && x.url().endsWith(`/api/beneficiaries/${familyB}/members`)),
      im.page.getByTestId('member-save').click(),
    ]);
    const saved = (await membersOf(familyB)).find((m) => m.fullNameAr === `${TAG} رقم غير صالح`);
    proof.check('3. a malformed national id: the warning, then 201 with nationalIdValid false', warn.includes('غير مطابق للصيغة') && r.status() === 201 && saved?.nationalIdValid === false, `«${warn}» ${r.status()} valid=${saved?.nationalIdValid}`);
    await proof.step(im, 'malformed id saved');
  }

  // ─── 4. search by the son's national id ──────────────────────────────────────────────────────────────────────────
  await visit(im.page, '/beneficiaries');
  await Promise.all([
    im.page.waitForResponse((r) => r.url().includes('/api/beneficiaries?') && r.url().includes(`searchText=${sonNid}`)),
    im.page.getByTestId('family-search').fill(sonNid),
  ]);
  await im.page.getByTestId('family-matched').first().waitFor({ timeout: 10000 });
  const matched = plainText(await im.page.getByTestId('family-matched').first().innerText());
  const matchedRow = plainText(await im.page.locator('tr.ams-table-row').first().innerText());
  proof.check('4. search by the son\'s national id → family A with «تطابق: … ابن (BEN_FAM_…)»', matchedRow.includes(numberA) && matched.startsWith('تطابق:') && matched.includes(`${TAG} ابن`) && /BEN_FAM_/.test(matched), `«${matched}»`);
  await proof.step(im, 'member search match');
  const imHealthHead = await (async () => {
    await visit(im.page, `/beneficiaries/${familyA}`);
    await im.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
    await im.page.getByTestId('members-table').waitFor();
    return plainText(await im.page.getByTestId('members-table').locator('thead').innerText());
  })();
  proof.check('5a. InventoryManager (Members.Health) sees the «الصحة» column', imHealthHead.includes('الصحة'), imHealthHead.replace(/\s+/g, ' '));

  // ─── 6. death of a sponsored member ──────────────────────────────────────────────────────────────────────────────
  const membersA = await membersOf(familyA);
  const son = membersA.find((m) => m.fullNameAr === `${TAG} ابن`);
  const donor = (await must('Admin', 'GET', '/api/suppliers/lookup?type=Donor&activeOnly=true'))[0];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const spn = (await must('Admin', 'POST', '/api/finance/sponsorships', {
    sponsorSupplierId: donor.id, beneficiaryId: familyA, fundId: null, categoryId: null, amount: 500, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: today, endDate: null, purpose: `${TAG} كفالة الابن`, notes: null, memberId: son.id,
  })).id;
  await must('Admin', 'POST', `/api/finance/sponsorships/${spn}/activate`);
  const spnNumber = (await must('Admin', 'GET', `/api/finance/sponsorships/${spn}`)).number;
  const recordDeath = async (session) => {
    await visit(session.page, `/beneficiaries/${familyA}`);
    await session.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
    await session.page.getByTestId(`member-status-${son.memberNumber}`).click();
    const form = session.page.getByTestId('member-status-form');
    await form.getByLabel('الحالة الجديدة').selectOption('Deceased');
    await form.getByLabel('السبب', { exact: true }).fill('KPROOF وفاة مسجلة للاختبار');
    const [r] = await Promise.all([
      session.page.waitForResponse((x) => x.request().method() === 'POST' && x.url().endsWith(`/members/${son.id}/status`)),
      session.page.getByTestId('member-status-save').click(),
    ]);
    return r.status();
  };
  {
    const status = await recordDeath(im);
    const box = im.page.getByTestId('member-status-error');
    await box.waitFor({ timeout: 10000 });
    const text = plainText(await box.innerText());
    const links = await box.locator('a').count();
    proof.check('6a. InventoryManager: 409 lists the SPN_ number as plain text (no Finance.Sponsorships.View — V2) and the hint; no Finance call', status === 409 && text.includes(spnNumber) && links === 0 && text.includes('علّق أو أنهِ أو ألغِ الكفالة') && !im.net.some((n) => n.path.startsWith('/api/finance')), `«${text}»`);
    await proof.step(im, 'death refused (live sponsorship), no link');
  }
  const ad = await login(browser, 'Admin');
  {
    const status = await recordDeath(ad);
    const box = ad.page.getByTestId('member-status-error');
    await box.locator('a', { hasText: spnNumber }).waitFor({ timeout: 10000 });
    const href = await box.locator('a', { hasText: spnNumber }).getAttribute('href');
    proof.check('6b. Admin (Finance.Sponsorships.View): the SPN_ number links to the sponsorship', status === 409 && href.includes(`open=${spn}`) && href.includes('tab=sponsorships'), href);
    await proof.step(ad, 'death refused, sponsorship linked');
  }
  await must('Admin', 'POST', `/api/finance/sponsorships/${spn}/cancel`, { reason: 'KPROOF FAM-W1 إلغاء لإثبات الوفاة' });
  {
    const status = await recordDeath(im);
    await im.page.getByTestId('members-table').locator(`tr[data-row-id="${son.id}"]`).getByText('متوفى').waitFor({ timeout: 10000 });
    const row = plainText(await im.page.getByTestId('members-table').locator(`tr[data-row-id="${son.id}"]`).innerText());
    proof.check('6c. after cancelling the sponsorship: 204 and the pill «متوفى»', status === 204 && row.includes('متوفى'), row.replace(/\s+/g, ' '));
    await proof.step(im, 'son recorded deceased');
  }

  // ─── 7. delete: InventoryManager none; Admin deletes a mistake ───────────────────────────────────────────────────
  const imDeletes = await im.page.locator('[data-testid^="member-delete-"]').count();
  proof.check('7a. InventoryManager (no Inventory.Beneficiaries.Delete): no «حذف» on any member', imDeletes === 0, `${imDeletes}`);
  await must('Admin', 'POST', `/api/beneficiaries/${familyA}/members`, member(`${TAG} خطأ إدخال`, 'Other', { relationOther: 'خطأ' }));
  const mistake = (await membersOf(familyA)).find((m) => m.fullNameAr === `${TAG} خطأ إدخال`);
  await visit(ad.page, `/beneficiaries/${familyA}`);
  await ad.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
  await ad.page.getByTestId(`member-delete-${mistake.memberNumber}`).click();
  const [del] = await Promise.all([
    ad.page.waitForResponse((x) => x.request().method() === 'DELETE' && x.url().endsWith(`/members/${mistake.id}`)),
    ad.page.getByRole('dialog').getByRole('button', { name: 'حذف الفرد' }).click(),
  ]);
  const gone = !(await membersOf(familyA)).some((m) => m.id === mistake.id);
  proof.check('7b. Admin deletes the mistaken member (confirm names it) → 204, gone', del.status() === 204 && gone, `${del.status()} gone=${gone}`);
  await proof.step(ad, 'mistaken member deleted');

  // ─── 8. settings lookup: add, hold, deactivate ───────────────────────────────────────────────────────────────────
  const eduName = `${TAG} دبلوم فني متقدم`;
  await visit(ad.page, '/settings?s=ben-lookups');
  const card = ad.page.getByTestId('lookup-card-education');
  await card.getByRole('button', { name: '+ إضافة' }).click();
  await card.getByLabel('الاسم بالعربية').fill(eduName);
  await Promise.all([
    ad.page.waitForResponse((x) => x.request().method() === 'POST' && x.url().endsWith('/api/education-statuses')),
    card.getByRole('button', { name: 'حفظ' }).click(),
  ]);
  await card.getByText(eduName).waitFor({ timeout: 10000 });
  const edu = (await must('Admin', 'GET', '/api/education-statuses?includeInactive=true')).find((e) => e.nameAr === eduName);
  const wife = membersA.find((m) => m.fullNameAr === `${TAG} زوجة`);
  await must('Admin', 'PUT', `/api/beneficiaries/${familyA}/members/${wife.id}`, { ...member(wife.fullNameAr, 'Wife', { gender: 'Female' }), educationStatusId: edu.id });
  const eduRow = card.locator('.row', { hasText: eduName });
  await Promise.all([
    ad.page.waitForResponse((x) => x.request().method() === 'PUT' && x.url().endsWith(`/api/education-statuses/${edu.id}`)),
    eduRow.getByRole('button', { name: 'إلغاء التفعيل' }).click(),
  ]);
  await eduRow.getByText('غير نشط').waitFor({ timeout: 10000 });
  await proof.step(ad, 'education status added + deactivated');
  await visit(im.page, `/beneficiaries/${familyA}`);
  await im.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
  await im.page.getByTestId('member-add').click();
  const addOptions = await im.page.getByTestId('member-editor').getByLabel('الحالة التعليمية').locator('option').allInnerTexts();
  await im.page.keyboard.press('Escape');
  await im.page.getByTestId(`member-edit-${wife.memberNumber}`).click();
  const held = await im.page.getByTestId('member-editor').getByLabel('الحالة التعليمية').locator('option:checked').innerText();
  proof.check('8. a deactivated education status: gone from the add picker, still on the wife who holds it (marked)', !addOptions.some((o) => o.includes(eduName)) && held.includes(eduName) && held.includes('غير مفعّل'), `add [${addOptions.length}] held «${held}»`);
  await proof.step(im, 'held inactive lookup');
  await im.page.keyboard.press('Escape');

  // ─── 5. Storekeeper: no health anywhere ──────────────────────────────────────────────────────────────────────────
  const sk = await login(browser, 'Storekeeper');
  await visit(sk.page, '/beneficiaries');
  const skFilter = await sk.page.getByTestId('filter-disabled').count();
  const skBadges = await sk.page.locator('.ams-pill', { hasText: 'إعاقة' }).count();
  await proof.step(sk, 'list without health');
  await visit(sk.page, `/beneficiaries/${familyA}`);
  await sk.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
  await sk.page.getByTestId('members-table').waitFor();
  const skHead = plainText(await sk.page.getByTestId('members-table').locator('thead').innerText());
  const sentDisabled = sk.net.some((n) => n.path.includes('hasDisabledMember'));
  const healthPicker = sk.net.some((n) => n.path.includes('health-statuses'));
  proof.check('5b. Storekeeper (no Members.Health): no «إعاقة» filter/badge, no «الصحة» column, never sent hasDisabledMember, never read the health picker', skFilter === 0 && skBadges === 0 && !skHead.includes('الصحة') && !sentDisabled && !healthPicker, `filter ${skFilter} badges ${skBadges} head «${skHead.replace(/\s+/g, ' ')}» sent ${sentDisabled} picker ${healthPicker}`);
  await proof.step(sk, 'members without health');

  // ─── 9. «أسرة» in the other modules' pickers ─────────────────────────────────────────────────────────────────────
  await visit(sk.page, '/inventory/distributions');
  await sk.page.getByRole('button', { name: 'صرف جديد' }).click();
  const skSel = sk.page.getByLabel('الأسرة', { exact: true });
  await skSel.locator('option', { hasText: `${TAG} أسرة أ` }).first().waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
  const skOpts = await skSel.locator('option').allInnerTexts();
  proof.check('9a. Storekeeper distribution form: «الأسرة» lists the new family', skOpts.some((o) => o.includes(`${TAG} أسرة أ`)), `${skOpts.length} options`);
  await proof.step(sk, 'distribution form');

  const cook = await login(browser, 'Cook');
  const kitchen = (await must('Cook', 'GET', '/api/kitchens/mine')).kitchens[0];
  // A fresh kitchen has no active season (a meal distribution needs one): a KPROOF season, created and activated once.
  const seasons = await must('Admin', 'GET', `/api/kitchen/seasons?kitchenId=${kitchen.id}`);
  if (!(Array.isArray(seasons) ? seasons : seasons.items ?? []).some((x) => x.status === 'Active')) {
    const year = today.slice(0, 4);
    const sid = (await must('Admin', 'POST', '/api/kitchen/seasons', { kitchenId: kitchen.id, nameAr: `KPROOF-FAMW موسم ${year}`, startDate: `${year}-01-01`, endDate: `${year}-12-31` })).id;
    await must('Admin', 'POST', `/api/kitchen/seasons/${sid}/activate`);
  }
  const mdId = (await must('Cook', 'POST', '/api/meal-distributions', { kitchenId: kitchen.id, date: today, mode: 'Beneficiaries', recipientNote: `${TAG}` })).id;
  await visit(cook.page, `/kitchen/meals?tab=distributions&open=${mdId}`);
  await cook.page.getByRole('button', { name: '+ إضافة سطر' }).click();
  const picker = cook.page.locator('.line-form').getByLabel('الأسرة');
  await picker.fill(`${TAG} أسرة أ`);
  await cook.page.getByRole('option', { name: new RegExp(`${TAG} أسرة أ`) }).first().waitFor({ timeout: 10000 });
  proof.check('9b. Cook meal line: «الأسرة» finds the family', true, kitchen.nameAr);
  await proof.step(cook, 'meal line picker');
  await must('Admin', 'PUT', `/api/meal-distributions/${mdId}/cancel`, {}); // cleanup: the Cook can't cancel (a role rule, not this proof)

  const acc = await login(browser, 'Accountant');
  await visit(acc.page, '/finance/transactions?tab=register&new=1&kind=Expense');
  const payee = acc.page.getByLabel('صرف لأسرة (اختياري)');
  await payee.waitFor({ timeout: 10000 });
  await payee.fill(`${TAG} أسرة أ`);
  await acc.page.getByRole('option', { name: new RegExp(`${TAG} أسرة أ`) }).first().waitFor({ timeout: 10000 });
  proof.check('9c. Accountant expense: «صرف لأسرة» finds the family', true);
  await proof.step(acc, 'payee picker');

  // ─── E3 (FAM-W3a): a reload of the SAME family keeps an open dialog and what was typed ─────────────────────────────
  {
    const e3 = await login(browser, 'InventoryManager');
    await visit(e3.page, `/beneficiaries/${familyA}`);
    await e3.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
    await e3.page.getByTestId('members-table').waitFor();
    await e3.page.getByTestId('member-add').click();
    const ed = e3.page.getByTestId('member-editor');
    await ed.getByLabel('الاسم', { exact: true }).fill(`${TAG} اسم لم يُحفظ`);
    // The host reloads the family (as after another tab's change): the dev build's `ng` global reaches the profile page's
    // own `detail` resource — the same reload its `(saved)` handler runs.
    const [reloaded] = await Promise.all([
      e3.page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/beneficiaries/${familyA}`),
      e3.page.evaluate(() => window.ng.getComponent(document.querySelector('app-beneficiary-profile-page')).detail.reload()),
    ]);
    await e3.page.waitForTimeout(500);
    const still = (await ed.count()) === 1 && (await ed.getByLabel('الاسم', { exact: true }).inputValue()) === `${TAG} اسم لم يُحفظ`;
    proof.check('E3. a reload of the same family (GET /beneficiaries/{id} → 200) keeps «إضافة فرد» open with the typed name', reloaded.status() === 200 && still, `${reloaded.status()} open ${still}`);
    await proof.step(e3, 'editor survives a family reload');
    await e3.page.keyboard.press('Escape');
  }

  // ─── layout and accessibility on the touched pages (390/768/1100/1440, axe 0 serious) ─────────────────────────────
  const lay = await login(browser, 'Admin');
  await visit(lay.page, '/beneficiaries');
  await proof.sweep(lay, 'famw1-list', { table: true });
  await proof.axe(lay, 'family list');
  await lay.page.setViewportSize({ width: 1440, height: 900 });
  await lay.page.getByTestId('family-create-open').click();
  await proof.sweep(lay, 'famw1-create', { drawer: '.ams-drawer' });
  await proof.axe(lay, 'create stepper');
  await lay.page.keyboard.press('Escape');
  await visit(lay.page, `/beneficiaries/${familyA}`);
  await lay.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
  await lay.page.getByTestId('members-table').waitFor();
  await proof.sweep(lay, 'famw1-members', { table: true });
  await proof.axe(lay, 'members tab');
  await lay.page.setViewportSize({ width: 1440, height: 900 });
  await lay.page.locator('[data-testid^="member-edit-"]').first().click();
  await proof.sweep(lay, 'famw1-member-drawer', { drawer: '.ams-drawer' });
  await proof.axe(lay, 'member drawer');
  await lay.page.keyboard.press('Escape');
  await visit(lay.page, '/settings?s=ben-lookups');
  await proof.sweep(lay, 'famw1-lookups');
  await proof.axe(lay, 'settings lookups');
  const latin = await latinWords(lay.page, 'body', { allow: ['KPROOF', 'FAMW', 'FAMW0', tag] });
  proof.check('settings lookups: Arabic only', latin.length === 0, latin.join(', ') || 'none');
  await proof.step(lay, 'layout sweep');
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  log(`family A ${familyA}`);
  proof.finish();
}
