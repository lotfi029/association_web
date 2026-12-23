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
import { execFileSync } from 'node:child_process';
import { api, must } from './api.mjs';
import { clickTid, closeOverlay, familyHead, member, openTab, wizardNext, wizardStep, createFamily } from './famlib.mjs';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

const proof = new Proof('famw2');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FAMW2 ${tag}`;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

const statuses = await must('Admin', 'GET', '/api/families/lookups/social-statuses');
const caseTypes = await must('Admin', 'GET', '/api/families/lookups/case-types');
const statusId = statuses.find((s) => s.isActive).id;
const caseTypeId = caseTypes.find((c) => c.isActive).id;
const family = async (name, head, members = [], { caseTypeIds = [caseTypeId], address = null, phone = null } = {}) =>
  (
    await createFamily((m, p, b) => must('Admin', m, p, b), {
      fullNameAr: name,
      phone,
      socialStatusId: statusId,
      declaredHouseholdSize: null,
      address,
      notes: 'KPROOF FAM-W2',
      caseTypeIds,
      priorityId: null,
      incomeStatusId: null,
      monthlyIncome: null,
      incomeSources: null,
      head,
      members,
    })
  ).id;
const membersOf = (id) => must('Admin', 'GET', `/api/families/${id}/beneficiaries`);
const byName = (list, n) => list.find((m) => m.fullNameAr === n);
const kids = () => [
  member(`${TAG} ابن`, 'Son'),
  member(`${TAG} ابنة`, 'Daughter', { gender: 'Female' }),
];

const openMembers = async (s, id, { table = true } = {}) => {
  await openTab(s.page, visit, id, 'members');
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
  // RD2: «تغيير العائل» is the wizard `head-dialog` (newHead · reason · relations · review); «رب الأسرة» → «العائل».
  await clickTid(im.page, 'restructure-head');
  const hd = im.page.getByTestId('head-dialog');
  await hd.getByTestId('head-new').locator('select').selectOption(byName(hm, `${TAG} زوجة`).id);
  await hd.getByLabel('ماذا يحدث للعائل الحالي').selectOption('Deceased');
  await wizardNext(hd);
  await hd.getByLabel('السبب', { exact: true }).fill('KPROOF وفاة رب الأسرة');
  await wizardNext(hd);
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
  await wizardNext(hd);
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
        r.request().method() === 'POST' && r.url().endsWith(`/api/families/${ids.h}/head`),
    ),
    clickTid(hd, 'wizard-save'),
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
    .getByText('العائل')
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
    '1d. the wife is now «العائل», the old head «متوفى»',
    wifeRow.includes('العائل'),
    wifeRow.replace(/\s+/g, ' '),
  );
  const events = await must('Admin', 'GET', `/api/families/${ids.h}/events`);
  const actor = events.find((e) => e.kind === 'HeadChanged')?.actorNameAr;
  await openTab(im.page, visit, ids.h, 'history');
  const ev = im.page.getByTestId('history-event').filter({ hasText: 'العائل: من' }).first();
  await ev.waitFor({ timeout: 10000 });
  const evText = plainText(await ev.innerText());
  proof.check(
    '1e. «السجل»: the change, from → to, the reason and the actor',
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
      familyId: ids.s,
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
      beneficiaryId: son.id,
    })
  ).id;
  await must('Admin', 'POST', `/api/finance/sponsorships/${spn}/activate`);
  await openMembers(im, ids.s);
  // RD2: «نقل» is the wizard `move-wizard` (members · target · relations · reason · review).
  await clickTid(im.page, `member-move-${son.beneficiaryNumber}`);
  const mw = im.page.getByTestId('move-wizard');
  await mw.locator(`label[data-member-id="${byName(sm, `${TAG} ابنة`).id}"] input`).check();
  await wizardNext(mw);
  await mw.getByLabel('عائل المستفيد الجديد', { exact: true }).selectOption(son.id);
  await mw.getByTestId('move-new-family-summary').waitFor({ timeout: 10000 });
  proof.check(
    '2a1. E1: «بيانات الأسرة الجديدة» is collapsed (nothing dropped): a summary and «تعديل البيانات», no form',
    (await mw.getByTestId('move-new-family-form').count()) === 0 && (await mw.getByTestId('move-new-family-edit').count()) === 1,
    plainText(await mw.getByTestId('move-new-family-summary').innerText()).replace(/\s+/g, ' '),
  );
  await wizardNext(mw);
  const sis = await mw
    .getByTestId('move-relations')
    .locator(`tr[data-member-id="${byName(sm, `${TAG} ابنة`).id}"] select`)
    .first()
    .inputValue();
  proof.check('2a. split prefill: the daughter becomes «أخت» of the son', sis === 'Sister', sis);
  await wizardNext(mw);
  await mw.getByLabel('السبب', { exact: true }).fill('KPROOF استقلال الابن');
  await wizardNext(mw);
  await mw.getByTestId('move-summary').waitFor();
  await proof.step(im, 'split summary');
  const [mr] = await Promise.all([
    im.page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        r.url().endsWith(`/api/families/${ids.s}/members/move`),
    ),
    clickTid(mw, 'wizard-save'),
  ]);
  const moveRes = await mr.json();
  ids.split = moveRes.targetFamilyId;
  const link = im.page.getByTestId('move-result').locator('a');
  await link.waitFor({ timeout: 10000 });
  proof.check(
    '2b. POST /members/move → 200 with the new family; «فتح المستفيد» links it (/beneficiaries/<id>)',
    mr.status() === 200 && (await link.getAttribute('href')) === `/beneficiaries/${ids.split}`,
    `${mr.status()} ${moveRes.targetFamilyNumber}`,
  );
  let followed = null;
  for (let i = 0; i < 30 && followed !== ids.split; i++) {
    followed = (await must('Admin', 'GET', `/api/finance/sponsorships/${spn}`)).familyId;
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
  await clickTid(im.page, 'restructure-move');
  const mw2 = im.page.getByTestId('move-wizard');
  await im.page.waitForTimeout(500);
  for (const m of hm2) await mw2.locator(`label[data-member-id="${m.id}"] input`).check();
  await mw2
    .getByTestId('move-everyone')
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  // RD2: «مراجعة» disabled → the wizard's «التالي» refuses (the step stays, marked «ناقص»).
  await wizardNext(mw2);
  proof.check(
    '3a. everyone selected → «استخدم الدمج», «التالي» refused',
    (await mw2.getByTestId('move-everyone').count()) === 1 && (await wizardStep(mw2)) === 'members' &&
      (await mw2.locator('[data-step-key="members"]').getAttribute('data-step-state')) === 'invalid',
    '',
  );
  // A fresh dialog for 3b: unchecking from «everyone» passes through a one-stayer state, where the only possible new
  // head is picked for the user (ams-field's single-option rule) — a legitimate pick, but not the case being proved.
  await closeOverlay(im.page, mw2);
  await clickTid(im.page, 'restructure-move');
  await im.page.waitForTimeout(500);
  await mw2.locator(`label[data-member-id="${headS.id}"] input`).check();
  await wizardNext(mw2);
  await mw2.getByLabel('نوع النقل').selectOption('existing');
  // RD2: the target step needs a target now (the old drawer let «مراجعة» run without one) — family 2 (ids.s), as 3c.
  await mw2.getByTestId('family-target-picker').getByRole('combobox').fill(`${TAG} أسرة الفصل`);
  await im.page.getByRole('option', { name: new RegExp(`${TAG} أسرة الفصل`) }).first().click();
  await wizardNext(mw2);
  // E2: a move to an EXISTING family starts with the relation unset — chosen here so the step can pass.
  const unsetHead = await mw2.getByTestId('move-relations').locator(`tr[data-member-id="${headS.id}"] select`).first().inputValue();
  await wizardNext(mw2);
  proof.check(
    '3a1. E2: moving to an existing family, the head\'s row starts unset and «التالي» is refused',
    unsetHead === '' && (await wizardStep(mw2)) === 'relations',
    unsetHead,
  );
  await mw2.getByTestId('move-relations').locator(`tr[data-member-id="${headS.id}"] select`).first().selectOption('Sister');
  let sent = false;
  im.page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/members/move')) sent = true;
  });
  await wizardNext(mw2);
  await mw2
    .getByTestId('move-source-head')
    .getByText('اختر العائل الجديد لهذا المستفيد')
    .waitFor({ timeout: 5000 })
    .catch(() => {});
  const srcErr = plainText(await mw2.getByTestId('move-source-head').innerText());
  // RD2: «اختر رب الأسرة الجديد لهذه الأسرة» → «اختر العائل الجديد لهذا المستفيد.».
  proof.check(
    '3b. the head selected, no replacement chosen → inline «اختر العائل الجديد لهذا المستفيد», nothing sent',
    srcErr.includes('اختر العائل الجديد لهذا المستفيد') && !sent && (await wizardStep(mw2)) === 'relations',
    srcErr.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'head move needs replacement');
  await closeOverlay(im.page, mw2);
  const apiRes = await api('Admin', 'POST', `/api/families/${ids.h}/members/move`, {
    beneficiaryIds: [headS.id],
    target: { existingFamilyId: ids.s, newFamily: null },
    relations: [{ beneficiaryId: headS.id, relation: 'Brother', relationOther: null }],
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
  // INV2-S8: a draft distribution is a Draft stock entry (Issue / Family).
  // INV3-W: V3 — a draft distribution is a Draft stock issue (SI, issueTo Family) of a plain KPROOF-INV3 item from the
  // fixture's main warehouse (inv3-seed.mjs, idempotent). The API's merge probe counts it as `draftDistribution`.
  const seedOut = execFileSync('node', [new URL('./inv3-seed.mjs', import.meta.url).pathname], { env: process.env }).toString().trim().split('\n');
  const seed = JSON.parse(seedOut[seedOut.length - 1]);
  const dstHeader = { postingDate: today, sourceWarehouseId: seed.warehouses.main, targetWarehouseId: null, receiptKind: null, supplierId: null,
    issueTo: 'Family', familyId: ids.m, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null, notes: `${TAG}` };
  const dstLines = [{ itemId: seed.items.oil, uomId: null, qty: 1, rate: null, countedQty: null, returnAgainstLineId: null,
    purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null }];
  const dst = (await must('Admin', 'POST', '/api/inventory/stock-issues', { header: dstHeader, lines: dstLines })).id;
  await openMembers(im, ids.m);
  // RD2: «دمج» is the wizard `merge-wizard` (blockers · target · relations · reason · review); «مراجعة» disabled →
  // «التالي» refused on the step.
  await clickTid(im.page, 'restructure-merge');
  const gw = im.page.getByTestId('merge-wizard');
  await gw.getByTestId('merge-blockers').waitFor({ timeout: 10000 });
  const bl = plainText(await gw.getByTestId('merge-blockers').innerText());
  await wizardNext(gw);
  proof.check(
    '4a. the draft distribution is listed as a blocker; «التالي» refused',
    (await gw.locator('[data-code="draftDistribution"]').count()) === 1 && (await wizardStep(gw)) === 'blockers',
    bl.replace(/\s+/g, ' '),
  );
  await proof.step(im, 'merge blocked');
  // INV2-S8: a Draft entry can't be cancelled (only Submitted / InTransit), and is never deleted here (BR-007): the draft
  // is re-pointed to internal use (no family), which takes it off the family exactly as the old cancel did.
  // INV3-W: V3 — the same re-point through the SI header edit (PUT /api/inventory/stock-issues/{id}, issueTo Internal).
  await must('Admin', 'PUT', `/api/inventory/stock-issues/${dst}`, { ...dstHeader, issueTo: 'Internal', familyId: null, reason: 'KPROOF FAM-W2 لإتاحة الدمج' });
  await clickTid(gw, 'merge-recheck');
  await gw.getByTestId('merge-no-blockers').waitFor({ timeout: 10000 });
  await wizardNext(gw);
  await gw.getByTestId('family-target-picker').getByRole('combobox').fill(`${TAG} أسرة الهدف`);
  await im.page
    .getByRole('option', { name: new RegExp(`${TAG} أسرة الهدف`) })
    .first()
    .click();
  // E2: nothing is known about how they relate to the target's head — every row starts unset and is chosen.
  const mMembers = (await membersOf(ids.m)).filter((m) => m.status === 'Active');
  const mHead = mMembers.find((m) => m.isHead);
  const mSon = mMembers.find((m) => m.relation === 'Son');
  const mDau = mMembers.find((m) => m.relation === 'Daughter');
  await wizardNext(gw);
  const relSel = (m) => gw.getByTestId('merge-relations').locator(`tr[data-member-id="${m.id}"] select`).first();
  const unset = await Promise.all(mMembers.map((m) => relSel(m).inputValue()));
  await wizardNext(gw);
  proof.check(
    '4b0. E2: every merge row starts unset, «التالي» refused, «اختر صلة القرابة لكل فرد» shown',
    unset.every((v) => v === '') && (await wizardStep(gw)) === 'relations' && (await gw.getByTestId('merge-relations-hint').count()) === 1,
    unset.join(','),
  );
  await clickTid(gw, `same-relation-${mSon.id}`);
  await relSel(mHead).selectOption('Brother');
  await relSel(mDau).selectOption('Granddaughter');
  const sonRel = await relSel(mSon).inputValue();
  await wizardNext(gw);
  proof.check(
    '4b1. E2: «نفس الصلة» sets the old relation («ابن»); with every row chosen «التالي» goes on',
    sonRel === 'Son' && (await wizardStep(gw)) === 'reason',
    sonRel,
  );
  await gw.getByLabel('السبب', { exact: true }).fill('KPROOF دمج أسرتين');
  await wizardNext(gw);
  await gw.getByTestId('merge-summary').waitFor();
  await proof.step(im, 'merge summary');
  const [gr] = await Promise.all([
    im.page.waitForResponse(
      (r) =>
        r.request().method() === 'POST' && r.url().endsWith(`/api/families/${ids.m}/merge`),
    ),
    clickTid(gw, 'wizard-save'),
  ]);
  await im.page.waitForURL((u) => u.pathname.startsWith(`/beneficiaries/${ids.t}`), { timeout: 10000 });
  const sentRel = Object.fromEntries((JSON.parse(gr.request().postData() ?? '{}').relations ?? []).map((x) => [x.beneficiaryId, x.relation]));
  const tRel = Object.fromEntries((await membersOf(ids.t)).map((x) => [x.id, x.relation]));
  proof.check(
    '4b. after the cancel: «لا شيء يمنع الدمج», POST /merge → 204, the target opens; the target\'s members carry exactly the chosen relations',
    gr.status() === 204 &&
      sentRel[mHead.id] === 'Brother' && sentRel[mSon.id] === 'Son' && sentRel[mDau.id] === 'Granddaughter' &&
      tRel[mHead.id] === 'Brother' && tRel[mSon.id] === 'Son' && tRel[mDau.id] === 'Granddaughter',
    `${gr.status()} sent ${JSON.stringify(Object.values(sentRel))} stored ${[tRel[mHead.id], tRel[mSon.id], tRel[mDau.id]].join(',')}`,
  );
  await openTab(im.page, visit, ids.t, 'history');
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
    // RD2: the banner reads «هذا المستفيد مدمج في مستفيد …» (was «مدمجة في»).
    '4d. the source: banner «مدمج في» the target, no add / restructure / status / delete / move button',
    banner.includes('مدمج في') && writes === 0,
    `«${banner}» writes ${writes}`,
  );
  // RD2: «تعديل» and the status change moved from the info tab to the page header («تغيير الحالة», «المزيد» menu).
  await openTab(im.page, visit, ids.m, 'general');
  const statusBtn = await im.page.getByTestId('family-status-open').count();
  let moreTexts = [];
  if (await im.page.getByTestId('profile-more').count()) {
    await im.page.getByTestId('profile-more').click();
    moreTexts = await im.page.locator('.ams-menu-button__pop button, .ams-menu-button__pop a').allInnerTexts();
    await im.page.keyboard.press('Escape');
  }
  proof.check(
    '4e. the source page: no «تعديل», no «تغيير الحالة»',
    statusBtn === 0 && !moreTexts.some((t) => /تعديل|تفعيل|إيقاف/.test(t)),
    `status ${statusBtn}, more [${moreTexts.join(',')}]`,
  );
  await proof.step(im, 'merged source read-only');

  // ─── 5. E2b: a move to an EXISTING family — rows unset, chosen, stored as chosen ─────────────────────────────────
  ids.x = await family(`${TAG} أسرة تنقل`, familyHead(`${TAG} رب س`), kids());
  ids.y = await family(`${TAG} أسرة تستقبل`, familyHead(`${TAG} رب ص`));
  const xm = (await membersOf(ids.x)).filter((m) => !m.isHead);
  const xSon = xm.find((m) => m.relation === 'Son');
  const xDau = xm.find((m) => m.relation === 'Daughter');
  await openMembers(im, ids.x);
  await clickTid(im.page, `member-move-${xSon.beneficiaryNumber}`);
  const mw3 = im.page.getByTestId('move-wizard');
  await im.page.waitForTimeout(500);
  await mw3.locator(`label[data-member-id="${xDau.id}"] input`).check();
  await wizardNext(mw3);
  await mw3.getByLabel('نوع النقل').selectOption('existing');
  await mw3.getByTestId('family-target-picker').getByRole('combobox').fill(`${TAG} أسرة تستقبل`);
  await im.page.getByRole('option', { name: new RegExp(`${TAG} أسرة تستقبل`) }).first().click();
  await wizardNext(mw3);
  const relSel3 = (m) => mw3.getByTestId('move-relations').locator(`tr[data-member-id="${m.id}"] select`).first();
  const unset5 = [await relSel3(xSon).inputValue(), await relSel3(xDau).inputValue()];
  await wizardNext(mw3);
  proof.check(
    '5a. E2: a move to an existing family — both rows unset, «التالي» refused',
    unset5.every((v) => v === '') && (await wizardStep(mw3)) === 'relations',
    unset5.join(','),
  );
  await clickTid(mw3, `same-relation-${xDau.id}`);
  await relSel3(xSon).selectOption('Grandson');
  await wizardNext(mw3);
  await mw3.getByLabel('السبب', { exact: true }).fill('KPROOF انتقال الأبناء');
  await wizardNext(mw3);
  await mw3.getByTestId('move-summary').waitFor();
  const [mr3] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${ids.x}/members/move`)),
    clickTid(mw3, 'wizard-save'),
  ]);
  const yRel = Object.fromEntries((await membersOf(ids.y)).map((x) => [x.id, x.relation]));
  proof.check(
    '5b. E2: POST /members/move → 200; the receiving family stores exactly the chosen relations (حفيد، ابنة via «نفس الصلة»)',
    mr3.status() === 200 && yRel[xSon.id] === 'Grandson' && yRel[xDau.id] === 'Daughter',
    `${mr3.status()} ${yRel[xSon.id]},${yRel[xDau.id]}`,
  );
  await proof.step(im, 'move to existing with chosen relations');

  // ─── 6. E1: a split whose source holds a case type deactivated since ────────────────────────────────────────────
  const ad = await login(browser, 'Admin');
  const ctA = (await must('Admin', 'POST', '/api/case-types', { nameAr: `KPROOF-FAMW3a نوع أ ${tag}` })).id;
  const ctB = (await must('Admin', 'POST', '/api/case-types', { nameAr: `KPROOF-FAMW3a نوع ب ${tag}` })).id;
  const setCt = (id, n, isActive) => must('Admin', 'PUT', `/api/case-types/${id}`, { nameAr: `KPROOF-FAMW3a نوع ${n} ${tag}`, isActive });
  try {
    ids.e1 = await family(`${TAG} أسرة غير مفعّل`, familyHead(`${TAG} رب ع`), kids(), { caseTypeIds: [ctA], address: 'KPROOF عنوان قديم', phone: '0123456789' });
    await setCt(ctA, 'أ', false);
    const e1Son = (await membersOf(ids.e1)).find((m) => m.relation === 'Son');
    await openMembers(ad, ids.e1);
    await clickTid(ad.page, `member-move-${e1Son.beneficiaryNumber}`);
    const w = ad.page.getByTestId('move-wizard');
    await wizardNext(w);
    await w.getByLabel('عائل المستفيد الجديد', { exact: true }).selectOption(e1Son.id);
    await w.getByTestId('move-dropped').waitFor({ timeout: 10000 });
    const note = plainText(await w.getByTestId('move-dropped').innerText());
    const form = w.getByTestId('move-new-family-form');
    await form.waitFor({ timeout: 10000 }).catch(() => {});
    proof.check(
      '6a. E1: the step opens expanded with «تم استبعاد قيم غير مفعّلة» naming the deactivated case type',
      note.includes('تم استبعاد قيم غير مفعّلة') && note.includes(`نوع أ ${tag}`) && (await form.count()) === 1,
      note,
    );
    await form.getByRole('group', { name: 'نوع الحالة (من 1 إلى 10)' }).locator('input[type="checkbox"]:not([disabled])').first().check();
    await form.getByLabel('العنوان').fill('KPROOF عنوان جديد');
    await form.getByLabel('الهاتف').fill('0111222333');
    await wizardNext(w);
    await wizardNext(w);
    await w.getByLabel('السبب', { exact: true }).fill('KPROOF فصل بقيمة غير مفعّلة');
    await wizardNext(w);
    const diff = plainText(await w.getByTestId('move-diff').innerText());
    proof.check('6b. E1: the summary lists what differs: العنوان، الهاتف، أنواع الحالة', ['العنوان', 'الهاتف', 'أنواع الحالة'].every((x) => diff.includes(x)), diff);
    await proof.step(ad, 'split with a dropped case type');
    const [r6] = await Promise.all([
      ad.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${ids.e1}/members/move`)),
      clickTid(w, 'wizard-save'),
    ]);
    const body6 = JSON.parse(r6.request().postData() ?? '{}').target?.newFamily ?? {};
    const res6 = await r6.json().catch(() => ({}));
    const allCts = await must('Admin', 'GET', '/api/families/lookups/case-types?includeInactive=true');
    const nf = res6.targetFamilyId ? await must('Admin', 'GET', `/api/families/${res6.targetFamilyId}`) : {};
    const src = await must('Admin', 'GET', `/api/families/${ids.e1}`);
    const activeIds = new Set(allCts.filter((c) => c.isActive).map((c) => c.id));
    proof.check(
      '6c. E1: the split succeeds — the new family has only active case types and the new address and phone; the source is unchanged',
      r6.status() === 200 && !body6.caseTypeIds.includes(ctA) && nf.caseTypes.length > 0 && nf.caseTypes.every((c) => activeIds.has(c.id)) &&
        nf.address === 'KPROOF عنوان جديد' && nf.phone === '0111222333' &&
        src.address === 'KPROOF عنوان قديم' && src.phone === '0123456789' && src.caseTypes.map((c) => c.id).join() === ctA,
      `${r6.status()} new ${nf.caseTypes?.map((c) => c.nameAr).join('|')} «${nf.address}» ${nf.phone}; source «${src.address}» ${src.phone}`,
    );

    // E1, the server path: nothing dropped at open, the case type deactivated between «مراجعة» and «تأكيد».
    ids.e2 = await family(`${TAG} أسرة سباق`, familyHead(`${TAG} رب ق`), kids(), { caseTypeIds: [ctB] });
    const e2Son = (await membersOf(ids.e2)).find((m) => m.relation === 'Son');
    await openMembers(ad, ids.e2);
    await clickTid(ad.page, `member-move-${e2Son.beneficiaryNumber}`);
    const w2 = ad.page.getByTestId('move-wizard');
    await wizardNext(w2);
    await w2.getByLabel('عائل المستفيد الجديد', { exact: true }).selectOption(e2Son.id);
    await clickTid(w2, 'move-new-family-edit');
    const form2 = w2.getByTestId('move-new-family-form');
    await form2.getByLabel('العنوان').fill('KPROOF عنوان مكتوب');
    await wizardNext(w2);
    await wizardNext(w2);
    await w2.getByLabel('السبب', { exact: true }).fill('KPROOF سباق إلغاء التفعيل');
    await wizardNext(w2);
    await w2.getByTestId('move-summary').waitFor();
    await setCt(ctB, 'ب', false);
    const [r7] = await Promise.all([
      ad.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${ids.e2}/members/move`)),
      clickTid(w2, 'wizard-save'),
    ]);
    const b7 = await r7.json().catch(() => ({}));
    const stepErr = w2.getByTestId('move-new-family-error');
    await stepErr.waitFor({ timeout: 10000 });
    const se = plainText(await stepErr.innerText());
    proof.check(
      '6d. E1: deactivated between «مراجعة» and «تأكيد» → 409 CaseType.Inactive; the step is open with the server\'s sentence, the typed address kept, no general error',
      r7.status() === 409 && b7.title === 'CaseType.Inactive' && se === plainText(b7.detail ?? '') && (await form2.getByLabel('العنوان').inputValue()) === 'KPROOF عنوان مكتوب' && (await w2.getByTestId('move-error').count()) === 0,
      `${r7.status()} ${b7.title} «${se}»`,
    );
    await proof.step(ad, 'split refused, step shows the sentence');
    await closeOverlay(ad.page, w2);
  } finally {
    await setCt(ctA, 'أ', true);
    await setCt(ctB, 'ب', true);
  }

  // ─── layout and accessibility (390/768/1100/1440, axe 0 serious) ─────────────────────────────────────────────────
  const lay = await login(browser, 'Admin');
  await openMembers(lay, ids.h);
  for (const [btn, name] of [
    ['restructure-head', 'head'],
    ['restructure-move', 'move'],
    ['restructure-merge', 'merge'],
  ]) {
    await lay.page.setViewportSize({ width: 1440, height: 900 });
    await clickTid(lay.page, btn);
    await lay.page.locator('[data-testid="drawer-window"]').last().waitFor();
    await lay.page.waitForTimeout(400);
    await proof.sweep(lay, `famw2-${name}`, { drawer: '[data-testid="drawer-window"]' });
    await proof.axe(lay, `${name} dialog`);
    const latin = await latinWords(lay.page, '[data-testid="drawer-window"]', { allow: ['KPROOF', 'FAMW2', tag] });
    proof.check(`${name} dialog: Arabic only`, latin.length === 0, latin.join(', ') || 'none');
    await closeOverlay(lay.page, lay.page.locator('[data-testid="drawer-window"]'));
  }
  await lay.page.setViewportSize({ width: 1440, height: 900 });
  await openTab(lay.page, visit, ids.h, 'history');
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
