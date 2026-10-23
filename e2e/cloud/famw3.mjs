// FAM-W3 (web «الأسر» — sponsorships name a member) — live proofs through the real /login, against API families 48d1c31.
//
//   1. Admin (Inventory.Beneficiaries.View): the create form's «الفرد المكفول» lists the family's active members, the
//      orphan first with «يتيم»; choosing another family clears it; POST carries memberId; the detail shows the member.
//   2. The list shows «الأسرة — الفرد (صلة)» + «يتيم»; a family filter offers «الفرد المكفول», which sends ?memberId=.
//   3. Accountant (no Beneficiaries.View — FAM-A6 still missing, V1): the form shows «الأسرة كلها» and the note, never
//      calls the family's member list (zero 403), sends memberId null.
//   4. A Draft naming a member who left → «حفظ» → 409 `Sponsorship.MemberInactive`, INLINE under the member field.
//   5. A sponsored son split into a new family → the detail's «سجل الأسرة / النقل» says it moved, both families named.
//   6. The family's «الكفالات» tab names the member; the global search shows the matched member in its detail line.
// Every page step: zero 403, zero visible GUIDs. KPROOF-FAMW3-prefixed data; nothing deleted (BR-007).
import { api, must } from './api.mjs';
import { familyHead, member } from './famlib.mjs';
import { fillDate, launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

const proof = new Proof('famw3');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FAMW3 ${tag}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const text = async (loc) =>
  plainText(await loc.innerText())
    .replace(/\s+/g, ' ')
    .trim();
const field = (scope, label) =>
  scope
    .locator('ams-field')
    .filter({
      has: scope
        .page()
        .locator('label', { hasText: new RegExp(`^\\s*${label.replace(/[()]/g, '\\$&')}\\s*$`) }),
    })
    .first();
const pick = async (scope, search) => {
  const clear = scope.locator('.ams-entity-picker__clear');
  if (await clear.count()) await clear.first().click();
  await scope.locator('.ams-entity-picker__input').first().fill(search);
  const option = scope.locator('[role="option"]', { hasText: search }).first();
  await option.waitFor({ timeout: 10000 });
  await option.click();
};
const res = (page, method, suffix) =>
  page.waitForResponse(
    (r) => r.request().method() === method && new URL(r.url()).pathname.endsWith(suffix),
  );

const statuses = await must('Admin', 'GET', '/api/beneficiaries/lookups/social-statuses');
const caseTypes = await must('Admin', 'GET', '/api/beneficiaries/lookups/case-types');
const statusId = statuses.find((s) => s.isActive).id;
const caseTypeId = caseTypes.find((c) => c.isActive).id;
const family = async (name, head, members = []) =>
  (
    await must('Admin', 'POST', '/api/beneficiaries', {
      fullNameAr: name,
      phone: null,
      socialStatusId: statusId,
      declaredHouseholdSize: null,
      address: null,
      notes: 'KPROOF FAM-W3',
      caseTypeIds: [caseTypeId],
      priorityId: null,
      incomeStatusId: null,
      monthlyIncome: null,
      incomeSources: null,
      head,
      members,
    })
  ).id;
const membersOf = (id) => must('Admin', 'GET', `/api/beneficiaries/${id}/members`);
const byName = (list, n) => list.find((m) => m.fullNameAr === n);
const donor = (await must('Admin', 'GET', '/api/suppliers/lookup?type=Donor&activeOnly=true'))[0];
const spnBody = (beneficiaryId, memberId, purpose) => ({
  sponsorSupplierId: donor.id,
  beneficiaryId,
  fundId: null,
  categoryId: null,
  amount: 250,
  preset: 'Monthly',
  intervalUnit: null,
  intervalCount: null,
  startDate: today,
  endDate: null,
  purpose,
  notes: null,
  memberId,
});

const browser = await launch();
const ids = {};
try {
  ids.f = await family(`${TAG} أسرة أ`, familyHead(`${TAG} رب`), [
    member(`${TAG} ابن`, 'Son'),
    member(`${TAG} ابنة يتيمة`, 'Daughter', { gender: 'Female', isOrphan: true }),
  ]);
  ids.g = await family(`${TAG} أسرة ب`, familyHead(`${TAG} رب ب`));
  const fm = await membersOf(ids.f);
  const son = byName(fm, `${TAG} ابن`);
  const daughter = byName(fm, `${TAG} ابنة يتيمة`);

  // ─── 1. Admin: create with a member ──────────────────────────────────────────────────────────────────────────────
  const ad = await login(browser, 'Admin');
  await visit(ad.page, '/finance/sponsorships?tab=sponsorships');
  await ad.page.getByRole('button', { name: 'كفالة جديدة' }).click();
  const form = ad.page.locator('[data-testid="sponsorship-form"]');
  await form.waitFor();
  await pick(form.locator('ams-supplier-lookup-picker'), donor.nameAr);
  await pick(form.locator('app-finance-beneficiary-picker'), `${TAG} أسرة أ`);
  const memberSel = form.getByTestId('sponsorship-member').locator('select');
  await memberSel
    .locator(`option[value="${son.id}"]`)
    .waitFor({ state: 'attached', timeout: 10000 });
  const opts = await memberSel.locator('option').allInnerTexts();
  proof.check(
    '1a. «الفرد المكفول»: «الأسرة كلها» first, then the orphan with «يتيم», then the others (the head included)',
    opts[0].includes('الأسرة كلها') &&
      opts[1].includes('ابنة يتيمة') &&
      opts[1].includes('يتيم') &&
      opts.some((o) => o.includes(`${TAG} ابن (`)),
    opts.join(' | '),
  );
  await memberSel.selectOption(son.id);
  await pick(form.locator('app-finance-beneficiary-picker'), `${TAG} أسرة ب`);
  await ad.page.waitForTimeout(400);
  proof.check(
    '1b. choosing another family clears the member',
    (await memberSel.inputValue()) === '',
    await memberSel.inputValue(),
  );
  await pick(form.locator('app-finance-beneficiary-picker'), `${TAG} أسرة أ`);
  await memberSel
    .locator(`option[value="${son.id}"]`)
    .waitFor({ state: 'attached', timeout: 10000 });
  await memberSel.selectOption(son.id);
  await field(form, 'المبلغ لكل فترة').locator('input').fill('250');
  await fillDate(field(form, 'تبدأ من'), today);
  await field(form, 'الغرض (اختياري)').locator('input').fill(`${TAG} كفالة الابن`);
  await proof.step(ad, 'create form with a member');
  const [cr] = await Promise.all([
    res(ad.page, 'POST', '/api/finance/sponsorships'),
    ad.page.getByRole('button', { name: 'إنشاء الكفالة' }).click(),
  ]);
  const cb = JSON.parse(cr.request().postData() ?? '{}');
  ids.spn1 = (await cr.json()).id;
  const memberCell = ad.page.locator('.ams-drawer').first().getByTestId('sponsorship-member');
  await memberCell.waitFor({ timeout: 10000 });
  const mc = await text(memberCell);
  proof.check(
    '1c. POST → 201 with memberId = the son; the detail shows «الفرد المكفول» with his relation and number',
    cr.status() === 201 &&
      cb.memberId === son.id &&
      mc.includes(`${TAG} ابن`) &&
      mc.includes('ابن') &&
      mc.includes(son.memberNumber),
    `${cr.status()} «${mc}»`,
  );
  await proof.step(ad, 'detail names the member');

  // ─── 2. list: the member shown, and the member filter ────────────────────────────────────────────────────────────
  ids.spn2 = await must(
    'Admin',
    'POST',
    '/api/finance/sponsorships',
    spnBody(ids.f, daughter.id, `${TAG} كفالة اليتيمة`),
  ).then((r) => r.id);
  await visit(ad.page, '/finance/sponsorships?tab=sponsorships');
  await pick(
    ad.page.getByTestId('sponsorship-filters').locator('app-finance-beneficiary-picker'),
    `${TAG} أسرة أ`,
  );
  const mf = ad.page.getByTestId('member-filter').locator('select');
  await mf.locator(`option[value="${daughter.id}"]`).waitFor({ state: 'attached', timeout: 10000 });
  const rowsBefore = await ad.page.locator('tr.ams-table-row').count();
  const [lr] = await Promise.all([
    ad.page.waitForResponse(
      (r) =>
        r.url().includes('/api/finance/sponsorships?') &&
        r.url().includes(`memberId=${daughter.id}`),
    ),
    mf.selectOption(daughter.id),
  ]);
  await ad.page.waitForTimeout(500);
  const rowsAfter = await ad.page.locator('tr.ams-table-row').allInnerTexts();
  proof.check(
    '2a. a family filter offers «الفرد المكفول»; picking the orphan sends ?memberId= and leaves her row only',
    lr.status() === 200 &&
      rowsBefore === 2 &&
      rowsAfter.length === 1 &&
      plainText(rowsAfter[0]).includes('ابنة يتيمة'),
    `${rowsBefore} → ${rowsAfter.length}`,
  );
  const row = plainText(rowsAfter[0]).replace(/\s+/g, ' ');
  proof.check(
    '2b. the row reads «الأسرة — الفرد (صلة)» with «يتيم»',
    row.includes(`${TAG} أسرة أ — ${TAG} ابنة يتيمة (ابنة)`) && row.includes('يتيم'),
    row,
  );
  await proof.step(ad, 'list filtered by member');

  // ─── 3. Accountant: no family read, no member choice ─────────────────────────────────────────────────────────────
  const acc = await login(browser, 'Accountant');
  await visit(acc.page, '/finance/sponsorships?tab=sponsorships');
  await acc.page.getByRole('button', { name: 'كفالة جديدة' }).click();
  const af = acc.page.locator('[data-testid="sponsorship-form"]');
  await pick(af.locator('ams-supplier-lookup-picker'), donor.nameAr);
  await pick(af.locator('app-finance-beneficiary-picker'), `${TAG} أسرة أ`);
  const am = await text(af.getByTestId('sponsorship-member'));
  await field(af, 'المبلغ لكل فترة').locator('input').fill('100');
  await fillDate(field(af, 'تبدأ من'), today);
  const [ar] = await Promise.all([
    res(acc.page, 'POST', '/api/finance/sponsorships'),
    acc.page.getByRole('button', { name: 'إنشاء الكفالة' }).click(),
  ]);
  const ab = JSON.parse(ar.request().postData() ?? '{}');
  ids.spn3 = (await ar.json()).id;
  const membersCalls = acc.net.filter((n) => /\/api\/beneficiaries\/[^/]+\/members/.test(n.path));
  proof.check(
    '3. Accountant: «الأسرة كلها» + «يحتاج صلاحية عرض الأسر», no member-list call, POST memberId null',
    am.includes('الأسرة كلها') &&
      am.includes('صلاحية عرض الأسر') &&
      membersCalls.length === 0 &&
      ar.status() === 201 &&
      ab.memberId === null,
    `«${am}» calls ${membersCalls.length}`,
  );
  await proof.step(acc, 'accountant create without member choice');

  // ─── 4. inline Sponsorship.MemberInactive ────────────────────────────────────────────────────────────────────────
  ids.h = await family(`${TAG} أسرة ج`, familyHead(`${TAG} رب ج`), [member(`${TAG} مغادر`, 'Son')]);
  const leaver = byName(await membersOf(ids.h), `${TAG} مغادر`);
  // A Draft (or live) sponsorship naming a member stops them leaving (FamilyMember.HasLiveSponsorship), so the refusal
  // is reached the way it happens for real: the member is chosen on screen, and leaves before «حفظ».
  ids.spn4 = (
    await must(
      'Admin',
      'POST',
      '/api/finance/sponsorships',
      spnBody(ids.h, null, `${TAG} كفالة المغادر`),
    )
  ).id;
  await visit(ad.page, `/finance/sponsorships?tab=sponsorships&open=${ids.spn4}`);
  const dr = ad.page.locator('.ams-drawer').first();
  await dr.getByRole('button', { name: 'تعديل' }).click();
  const esel = dr.getByTestId('sponsorship-member').locator('select');
  await esel.locator(`option[value="${leaver.id}"]`).waitFor({ state: 'attached', timeout: 10000 });
  await esel.selectOption(leaver.id);
  await must('Admin', 'POST', `/api/beneficiaries/${ids.h}/members/${leaver.id}/status`, {
    status: 'Left',
    date: today,
    reason: 'KPROOF ترك الأسرة',
    reasonKind: 'Other',
  });
  const [er] = await Promise.all([
    res(ad.page, 'PUT', `/api/finance/sponsorships/${ids.spn4}`),
    dr.getByRole('button', { name: 'حفظ', exact: true }).click(),
  ]);
  const inline = dr.getByTestId('sponsorship-member-error');
  await inline.waitFor({ timeout: 10000 });
  const it = await text(inline);
  const general = await dr.getByTestId('sponsorship-form-error').count();
  proof.check(
    '4. PUT → 409 Sponsorship.MemberInactive, its Arabic detail under «الفرد المكفول», not below the form; the held member stays selected',
    er.status() === 409 &&
      it.length > 0 &&
      general === 0 &&
      (await dr.getByTestId('sponsorship-member').locator('select').inputValue()) === leaver.id,
    `${er.status()} «${it}»`,
  );
  await proof.step(ad, 'member inactive inline');

  // ─── 5. history: the sponsorship followed the son ────────────────────────────────────────────────────────────────
  ids.k = await family(`${TAG} أسرة د`, familyHead(`${TAG} رب د`), [member(`${TAG} ابن د`, 'Son')]);
  const sonK = byName(await membersOf(ids.k), `${TAG} ابن د`);
  ids.spn5 = (
    await must(
      'Admin',
      'POST',
      '/api/finance/sponsorships',
      spnBody(ids.k, sonK.id, `${TAG} كفالة تنتقل`),
    )
  ).id;
  await must('Admin', 'POST', `/api/finance/sponsorships/${ids.spn5}/activate`);
  const moved = await must('Admin', 'POST', `/api/beneficiaries/${ids.k}/members/move`, {
    memberIds: [sonK.id],
    relations: [],
    sourceNewHeadId: null,
    sourceRelations: null,
    reasonKind: 'Marriage',
    reasonText: 'KPROOF استقلال',
    target: {
      existingFamilyId: null,
      newFamily: {
        fullNameAr: `${TAG} أسرة جديدة`,
        phone: null,
        socialStatusId: statusId,
        declaredHouseholdSize: null,
        address: null,
        notes: null,
        caseTypeIds: [caseTypeId],
        priorityId: null,
        incomeStatusId: null,
        monthlyIncome: null,
        incomeSources: null,
        headMemberId: sonK.id,
      },
    },
  });
  let hist = [];
  for (let i = 0; i < 30 && !hist.length; i++) {
    hist = (await must('Admin', 'GET', `/api/finance/sponsorships/${ids.spn5}`)).history ?? [];
    if (!hist.length) await new Promise((r) => setTimeout(r, 1000));
  }
  await visit(ad.page, `/finance/sponsorships?tab=sponsorships&open=${ids.spn5}`);
  const hl = ad.page.locator('.ams-drawer').first().getByTestId('sponsorship-history');
  await hl.waitFor({ timeout: 10000 });
  const ht = await text(hl);
  const links = await hl.locator('a').count();
  proof.check(
    '5. «سجل الأسرة / النقل»: «انتقلت الكفالة من» the old family «إلى» the new one, both linked for Admin',
    ht.includes('انتقلت الكفالة من') &&
      ht.includes(`${TAG} أسرة د`) &&
      ht.includes(`${TAG} أسرة جديدة`) &&
      links === 2 &&
      moved.targetFamilyNumber,
    `«${ht}»`,
  );
  await proof.step(ad, 'sponsorship history');

  // ─── 6. the family's sponsorships tab, the global search ─────────────────────────────────────────────────────────
  await visit(ad.page, `/beneficiaries/${ids.f}`);
  await ad.page.locator('[role="tab"]', { hasText: 'الكفالات' }).click();
  await ad.page.getByTestId('beneficiary-sponsorships').waitFor({ timeout: 10000 });
  const bs = (await ad.page.getByTestId('bs-member').allInnerTexts()).map(plainText).join(' | ');
  proof.check(
    "6a. the family's «الكفالات» tab names each member (the orphan with «يتيم»)",
    bs.includes(`${TAG} ابن (ابن)`) && bs.includes('ابنة يتيمة') && bs.includes('يتيم'),
    bs,
  );
  await proof.step(ad, 'family sponsorships tab');
  await ad.page.locator('[data-testid="search-open"]').click();
  await ad.page.getByTestId('search-dialog').waitFor();
  await ad.page.getByTestId('search-dialog').locator('input').fill(`${TAG} ابنة يتيمة`);
  const hit = ad.page
    .getByTestId('search-dialog')
    .locator('small', { hasText: daughter.memberNumber })
    .first();
  await hit.waitFor({ timeout: 10000 }).catch(() => {});
  const ht2 = (await hit.count()) ? await text(hit) : '';
  proof.check(
    "6b. global search by a member's name: the family hit's detail line names the matched member (the API's detailAr)",
    ht2.includes(`${TAG} ابنة يتيمة`) && ht2.includes(daughter.memberNumber),
    `«${ht2}»`,
  );
  await proof.step(ad, 'global search member match');
  await ad.page.keyboard.press('Escape');

  // ─── layout and accessibility ────────────────────────────────────────────────────────────────────────────────────
  await visit(ad.page, '/finance/sponsorships?tab=sponsorships');
  await ad.page.getByRole('button', { name: 'كفالة جديدة' }).click();
  await ad.page.locator('[data-testid="sponsorship-form"]').waitFor();
  await proof.sweep(ad, 'famw3-sponsorships', { table: true });
  await proof.axe(ad, 'sponsorships page with the form');
  await ad.page.setViewportSize({ width: 1440, height: 900 });
  await visit(ad.page, `/finance/sponsorships?tab=sponsorships&open=${ids.spn5}`);
  await ad.page.locator('.ams-drawer').first().getByTestId('sponsorship-history').waitFor();
  await proof.sweep(ad, 'famw3-detail', { drawer: '.ams-drawer' });
  await proof.axe(ad, 'sponsorship detail');
  const latin = await latinWords(ad.page, '.ams-drawer', { allow: ['KPROOF', 'FAMW3', tag] });
  proof.check('sponsorship detail: Arabic only', latin.length === 0, latin.join(', ') || 'none');
  await proof.step(ad, 'layout sweep');
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  // Tidy: the proof's Draft / Active sponsorships cancelled (a status, never a delete).
  for (const k of ['spn1', 'spn2', 'spn3', 'spn4', 'spn5'])
    if (ids[k])
      await api('Admin', 'POST', `/api/finance/sponsorships/${ids[k]}/cancel`, {
        reason: 'KPROOF FAM-W3 نهاية الإثبات',
      });
  log(`data ${JSON.stringify(ids)}`);
  proof.finish();
}
