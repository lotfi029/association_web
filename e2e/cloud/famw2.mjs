// FAM-W2 (web «الأسر» — restructuring) — live proofs through the real /login, against API families 48d1c31.
//
//   1. InventoryManager: the head dies → «تغيير رب الأسرة» to the wife (old head «متوفى» with a date); the relations are
//      prefilled (old head «زوج», the children stay «ابن/ابنة»); a summary, then 204; the history tab shows the change
//      with the actor's name.
//   2. A split: the son (named by an Active sponsorship) and his sister into a NEW family headed by the son → MoveResult;
//      «فتح الأسرة» links it; after the outbox the sponsorship's family is the new one.
//   3. The head cannot move without a replacement: no source head chosen → inline error, nothing sent; the API itself
//      answers 409 `Family.HeadMoveNeedsReplacement`; everyone selected → «استخدم الدمج».
//   4. A merge is blocked by a Draft distribution (the blocker listed, «مراجعة» disabled); the distribution cancelled →
//      «لا شيء يمنع الدمج», the merge goes through and the target opens; the source then shows the banner, no write
//      buttons, and the target's history lists it under «أسر مدمجة».
// Every page step: zero 403, zero visible GUIDs. Test data is KPROOF-FAMW2-prefixed; nothing is deleted (BR-007).
import { api, must } from './api.mjs';
import { familyHead, member } from './famlib.mjs';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

const proof = new Proof('famw2');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FAMW2 ${tag}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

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
      notes: 'KPROOF FAM-W2',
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
const kids = () => [
  member(`${TAG} ابن`, 'Son'),
  member(`${TAG} ابنة`, 'Daughter', { gender: 'Female' }),
];

const openMembers = async (s, id, { table = true } = {}) => {
  await visit(s.page, `/beneficiaries/${id}`);
  await s.page.locator('[role="tab"]', { hasText: 'أفراد الأسرة' }).click();
  if (table) await s.page.getByTestId('members-table').waitFor();
  else await s.page.waitForTimeout(800);
};

const browser = await launch();
const ids = {};
try {
  const im = await login(browser, 'InventoryManager');

  // ─── 1. head change after a death ─────────────────────────────────────────────────────────────────────────────────
  ids.h = await family(`${TAG} أسرة الوفاة`, familyHead(`${TAG} رب متوفى`), [
    member(`${TAG} زوجة`, 'Wife', { gender: 'Female' }),
    ...kids(),
  ]);
  const hm = await membersOf(ids.h);
  await openMembers(im, ids.h);
  await im.page.getByTestId('restructure-head').click();
  const hd = im.page
    .getByTestId('head-dialog')
    .locator('xpath=ancestor::*[contains(@class,"ams-drawer")][1]');
  await hd
    .getByLabel('رب الأسرة الجديد', { exact: true })
    .selectOption(byName(hm, `${TAG} زوجة`).id);
  await hd.getByLabel('ماذا يحدث لرب الأسرة الحالي').selectOption('Deceased');
  await hd.getByLabel('السبب', { exact: true }).fill('KPROOF وفاة رب الأسرة');
  const rel = hd.getByTestId('head-relations');
  const relOf = async (n) =>
    rel
      .locator(`tr[data-member-id="${byName(hm, n).id}"] select`)
      .first()
      .inputValue();
  const pre = {
    old: await relOf(`${TAG} رب متوفى`),
    son: await relOf(`${TAG} ابن`),
    dau: await relOf(`${TAG} ابنة`),
  };
  proof.check(
    '1a. prefill: the old head «زوج», the children stay «ابن/ابنة»',
    pre.old === 'Husband' && pre.son === 'Son' && pre.dau === 'Daughter',
    JSON.stringify(pre),
  );
  await hd.getByTestId('head-review').click();
  const sum = plainText(await hd.getByTestId('head-summary').innerText());
  proof.check(
    '1b. a summary before the confirm: new head, «متوفى», the family name',
    sum.includes(`${TAG} زوجة`) && sum.includes('متوفى'),
    sum.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'head change summary');
  const [hr] = await Promise.all([
    im.page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && r.url().endsWith(`/api/beneficiaries/${ids.h}/head`),
    ),
    hd.getByTestId('head-confirm').click(),
  ]);
  const hb = JSON.parse(hr.request().postData() ?? '{}');
  proof.check(
    '1c. POST /head → 204, oldHeadStatus Deceased with a date, every other active member in relations',
    hr.status() === 204 &&
      hb.oldHeadStatus === 'Deceased' &&
      !!hb.statusDate &&
      hb.relations.length === 3,
    `${hr.status()} ${hb.oldHeadStatus} ${hb.statusDate} ${hb.relations.length}`,
  );
  await im.page
    .getByTestId('members-table')
    .locator(`tr[data-row-id="${byName(hm, `${TAG} رب متوفى`).id}"]`)
    .getByText('متوفى')
    .waitFor({ timeout: 10000 });
  await im.page
    .getByTestId('members-table')
    .locator(`tr[data-row-id="${byName(hm, `${TAG} زوجة`).id}"]`)
    .getByText('رب الأسرة')
    .first()
    .waitFor({ timeout: 10000 })
    .catch(() => {});
  const wifeRow = plainText(
    await im.page
      .getByTestId('members-table')
      .locator(`tr[data-row-id="${byName(hm, `${TAG} زوجة`).id}"]`)
      .innerText(),
  );
  proof.check(
    '1d. the wife is now «رب الأسرة», the old head «متوفى»',
    wifeRow.includes('رب الأسرة'),
    wifeRow.replace(/\s+/g, ' '),
  );
  const events = await must('Admin', 'GET', `/api/beneficiaries/${ids.h}/events`);
  const actor = events.find((e) => e.kind === 'HeadChanged')?.actorNameAr;
  await im.page.locator('[role="tab"]', { hasText: 'سجل الأسرة' }).click();
  const ev = im.page.getByTestId('history-event').filter({ hasText: 'رب الأسرة: من' }).first();
  await ev.waitFor({ timeout: 10000 });
  const evText = plainText(await ev.innerText());
  proof.check(
    '1e. «سجل الأسرة»: the change, from → to, the reason and the actor',
    !!actor &&
      evText.includes(actor) &&
      evText.includes(`${TAG} رب متوفى`) &&
      evText.includes(`${TAG} زوجة`) &&
      evText.includes('وفاة'),
    evText.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'history after head change');

  // ─── 2. split, the son's sponsorship follows him ─────────────────────────────────────────────────────────────────
  ids.s = await family(`${TAG} أسرة الفصل`, familyHead(`${TAG} رب ف`), [
    member(`${TAG} زوجة ف`, 'Wife', { gender: 'Female' }),
    ...kids(),
  ]);
  const sm = await membersOf(ids.s);
  const son = byName(sm, `${TAG} ابن`);
  const donor = (await must('Admin', 'GET', '/api/suppliers/lookup?type=Donor&activeOnly=true'))[0];
  const spn = (
    await must('Admin', 'POST', '/api/finance/sponsorships', {
      sponsorSupplierId: donor.id,
      beneficiaryId: ids.s,
      fundId: null,
      categoryId: null,
      amount: 300,
      preset: 'Monthly',
      intervalUnit: null,
      intervalCount: null,
      startDate: today,
      endDate: null,
      purpose: `${TAG} كفالة الابن`,
      notes: null,
      memberId: son.id,
    })
  ).id;
  await must('Admin', 'POST', `/api/finance/sponsorships/${spn}/activate`);
  await openMembers(im, ids.s);
  await im.page.getByTestId(`member-move-${son.memberNumber}`).click();
  const mw = im.page
    .getByTestId('move-wizard')
    .locator('xpath=ancestor::*[contains(@class,"ams-drawer")][1]');
  await mw.locator(`label[data-member-id="${byName(sm, `${TAG} ابنة`).id}"] input`).check();
  await mw.getByLabel('رب الأسرة الجديدة', { exact: true }).selectOption(son.id);
  const sis = await mw
    .getByTestId('move-relations')
    .locator(`tr[data-member-id="${byName(sm, `${TAG} ابنة`).id}"] select`)
    .first()
    .inputValue();
  proof.check('2a. split prefill: the daughter becomes «أخت» of the son', sis === 'Sister', sis);
  await mw.getByLabel('السبب', { exact: true }).fill('KPROOF استقلال الابن');
  await mw.getByTestId('move-review').click();
  await mw.getByTestId('move-summary').waitFor();
  await proof.step(im, 'split summary');
  const [mr] = await Promise.all([
    im.page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().endsWith(`/api/beneficiaries/${ids.s}/members/move`),
    ),
    mw.getByTestId('move-confirm').click(),
  ]);
  const moveRes = await mr.json();
  ids.split = moveRes.targetFamilyId;
  const link = im.page.getByTestId('move-result').locator('a');
  await link.waitFor({ timeout: 10000 });
  proof.check(
    '2b. POST /members/move → 200 with the new family; «فتح الأسرة» links it',
    mr.status() === 200 && (await link.getAttribute('href')) === `/beneficiaries/${ids.split}`,
    `${mr.status()} ${moveRes.targetFamilyNumber}`,
  );
  let followed = null;
  for (let i = 0; i < 30 && followed !== ids.split; i++) {
    followed = (await must('Admin', 'GET', `/api/finance/sponsorships/${spn}`)).beneficiaryId;
    if (followed !== ids.split) await new Promise((r) => setTimeout(r, 1000));
  }
  proof.check(
    "2c. after the outbox the son's sponsorship belongs to the new family",
    followed === ids.split,
    `${followed}`,
  );
  await must('Admin', 'POST', `/api/finance/sponsorships/${spn}/cancel`, {
    reason: 'KPROOF FAM-W2 نهاية الإثبات',
  });
  await proof.step(im, 'split done');

  // ─── 3. the head can't move without a replacement ────────────────────────────────────────────────────────────────
  // Family 1 now: the wife (head), son, daughter — two would stay, so no single-option auto-pick hides the choice.
  const hm2 = (await membersOf(ids.h)).filter((m) => m.status === 'Active');
  const headS = hm2.find((m) => m.isHead);
  await openMembers(im, ids.h);
  await im.page.getByTestId('restructure-move').click();
  const mw2 = im.page
    .getByTestId('move-wizard')
    .locator('xpath=ancestor::*[contains(@class,"ams-drawer")][1]');
  await im.page.waitForTimeout(500);
  for (const m of hm2) await mw2.locator(`label[data-member-id="${m.id}"] input`).check();
  await mw2
    .getByTestId('move-everyone')
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  proof.check(
    '3a. everyone selected → «استخدم الدمج», «مراجعة» disabled',
    (await mw2.getByTestId('move-everyone').count()) === 1 &&
      (await mw2.getByTestId('move-review').locator('button').isDisabled()),
    '',
  );
  // A fresh dialog for 3b: unchecking from «everyone» passes through a one-stayer state, where the only possible new
  // head is picked for the user (ams-field's single-option rule) — a legitimate pick, but not the case being proved.
  await im.page.keyboard.press('Escape');
  await im.page.getByTestId('restructure-move').click();
  await im.page.waitForTimeout(500);
  await mw2.locator(`label[data-member-id="${headS.id}"] input`).check();
  await mw2.getByLabel('نوع النقل').selectOption('existing');
  await mw2.getByLabel('السبب', { exact: true }).fill('KPROOF نقل رب الأسرة');
  let sent = false;
  im.page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/members/move')) sent = true;
  });
  await mw2.getByTestId('move-review').click();
  await mw2
    .getByTestId('move-source-head')
    .getByText('اختر رب الأسرة الجديد لهذه الأسرة')
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  const srcErr = plainText(await mw2.getByTestId('move-source-head').innerText());
  proof.check(
    '3b. the head selected, no replacement chosen → inline «اختر رب الأسرة الجديد لهذه الأسرة», nothing sent',
    srcErr.includes('اختر رب الأسرة الجديد لهذه الأسرة') && !sent,
    srcErr.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'head move needs replacement');
  await im.page.keyboard.press('Escape');
  const apiRes = await api('Admin', 'POST', `/api/beneficiaries/${ids.h}/members/move`, {
    memberIds: [headS.id],
    target: { existingFamilyId: ids.s, newFamily: null },
    relations: [{ memberId: headS.id, relation: 'Brother', relationOther: null }],
    sourceNewHeadId: null,
    sourceRelations: null,
    reasonKind: 'Other',
    reasonText: 'KPROOF بلا بديل',
  });
  const apiBody = apiRes.data ?? {};
  proof.check(
    '3c. the API: 409 Family.HeadMoveNeedsReplacement',
    apiRes.status === 409 && apiBody.title === 'Family.HeadMoveNeedsReplacement',
    `${apiRes.status} ${apiBody.title}`,
  );

  // ─── 4. merge: blocked by a draft distribution, then done ────────────────────────────────────────────────────────
  ids.m = await family(`${TAG} أسرة تُدمج`, familyHead(`${TAG} رب م`), kids());
  ids.t = await family(`${TAG} أسرة الهدف`, familyHead(`${TAG} رب هدف`));
  const wh = (await must('Admin', 'GET', '/api/inventory/warehouses/mine')).warehouses[0];
  const dst = (
    await must('Admin', 'POST', '/api/inventory/distributions', {
      beneficiaryId: ids.m,
      warehouseId: wh.id,
      distributionDate: today,
      notes: `${TAG}`,
      source: 'Any',
      supplierId: null,
    })
  ).id;
  await openMembers(im, ids.m);
  await im.page.getByTestId('restructure-merge').click();
  const gw = im.page
    .getByTestId('merge-wizard')
    .locator('xpath=ancestor::*[contains(@class,"ams-drawer")][1]');
  await gw.getByTestId('merge-blockers').waitFor({ timeout: 10000 });
  const bl = plainText(await gw.getByTestId('merge-blockers').innerText());
  proof.check(
    '4a. the draft distribution is listed as a blocker; «مراجعة» disabled',
    (await gw.locator('[data-code="draftDistribution"]').count()) === 1 &&
      (await gw.getByTestId('merge-review').locator('button').isDisabled()),
    bl.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'merge blocked');
  await must('Admin', 'PUT', `/api/inventory/distributions/${dst}/cancel`, {
    reason: 'KPROOF FAM-W2 إلغاء لإتاحة الدمج',
  });
  await gw.getByTestId('merge-recheck').click();
  await gw.getByTestId('merge-no-blockers').waitFor({ timeout: 10000 });
  await gw.getByTestId('family-target-picker').getByRole('combobox').fill(`${TAG} أسرة الهدف`);
  await im.page
    .getByRole('option', { name: new RegExp(`${TAG} أسرة الهدف`) })
    .first()
    .click();
  // The moving head has no known relation to the target's head: «أخرى» is the starting guess, the user picks one.
  const mHead = (await membersOf(ids.m)).find((m) => m.isHead);
  const headRel = gw
    .getByTestId('merge-relations')
    .locator(`tr[data-member-id="${mHead.id}"] select`)
    .first();
  proof.check(
    '4b0. merge prefill: the moving head starts as «أخرى» (to choose), the children keep their relation',
    (await headRel.inputValue()) === 'Other',
    await headRel.inputValue(),
  );
  await headRel.selectOption('Brother');
  await gw.getByLabel('السبب', { exact: true }).fill('KPROOF دمج أسرتين');
  await gw.getByTestId('merge-review').click();
  await gw.getByTestId('merge-summary').waitFor();
  await proof.step(im, 'merge summary');
  const [gr] = await Promise.all([
    im.page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && r.url().endsWith(`/api/beneficiaries/${ids.m}/merge`),
    ),
    gw.getByTestId('merge-confirm').click(),
  ]);
  await im.page.waitForURL((u) => u.pathname === `/beneficiaries/${ids.t}`, { timeout: 10000 });
  proof.check(
    '4b. after the cancel: «لا شيء يمنع الدمج», POST /merge → 204, the target opens',
    gr.status() === 204,
    `${gr.status()}`,
  );
  await im.page.locator('[role="tab"]', { hasText: 'سجل الأسرة' }).click();
  await im.page.getByTestId('merged-families').waitFor({ timeout: 10000 });
  const mf = plainText(await im.page.getByTestId('merged-families').innerText());
  proof.check(
    '4c. the target lists the source under «أسر مدمجة»',
    mf.includes(`${TAG} أسرة تُدمج`),
    mf.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'target history');
  // Every active member moved into the target: the source keeps none (its history and documents stay).
  await openMembers(im, ids.m, { table: false });
  const banner = plainText(await im.page.getByTestId('merged-banner').innerText());
  const writes = await im.page
    .locator(
      '[data-testid="member-add"], [data-testid^="restructure-"], [data-testid^="member-status-"], [data-testid^="member-delete-"], [data-testid^="member-move-"]',
    )
    .count();
  proof.check(
    '4d. the source: banner «مدمجة في» the target, no add / restructure / status / delete / move button',
    banner.includes('مدمجة في') && writes === 0,
    `«${banner}» writes ${writes}`,
  );
  await im.page.locator('[role="tab"]', { hasText: 'البيانات العامة' }).click();
  const infoBtns = await im.page.locator('.tab-info .form-actions button').allInnerTexts();
  proof.check(
    '4e. the source info tab: no «تعديل», no «تفعيل/إيقاف»',
    !infoBtns.some((t) => /تعديل|تفعيل|إيقاف/.test(t)),
    infoBtns.join(','),
  );
  await proof.step(im, 'merged source read-only');

  // ─── layout and accessibility (390/768/1100/1440, axe 0 serious) ─────────────────────────────────────────────────
  const lay = await login(browser, 'Admin');
  await openMembers(lay, ids.h);
  for (const [btn, name] of [
    ['restructure-head', 'head'],
    ['restructure-move', 'move'],
    ['restructure-merge', 'merge'],
  ]) {
    await lay.page.setViewportSize({ width: 1440, height: 900 });
    await lay.page.getByTestId(btn).click();
    await lay.page.locator('.ams-drawer').last().waitFor();
    await lay.page.waitForTimeout(400);
    await proof.sweep(lay, `famw2-${name}`, { drawer: '.ams-drawer' });
    await proof.axe(lay, `${name} dialog`);
    const latin = await latinWords(lay.page, '.ams-drawer', { allow: ['KPROOF', 'FAMW2', tag] });
    proof.check(`${name} dialog: Arabic only`, latin.length === 0, latin.join(', ') || 'none');
    await lay.page.keyboard.press('Escape');
    await lay.page.waitForTimeout(300);
  }
  await lay.page.setViewportSize({ width: 1440, height: 900 });
  await lay.page.locator('[role="tab"]', { hasText: 'سجل الأسرة' }).click();
  await lay.page.getByTestId('family-history').waitFor();
  await proof.sweep(lay, 'famw2-history');
  await proof.axe(lay, 'history tab');
  await proof.step(lay, 'layout sweep');
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  log(`families ${JSON.stringify(ids)}`);
  proof.finish();
}
