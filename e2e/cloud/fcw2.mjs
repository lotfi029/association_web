// RETIRED (NWF N5, 2026-12-21): this proof drove need LINES - «+ بند احتياج» (the need-drawer wizard), POST
// /api/families/{id}/need-lines, a line → «انتظار» moving the family, the list's «لها بنود في الانتظار» facet - all gone in
// NWF N1 (the routes answer 410; one need = one item with a type). Its flows live on in e2e/cloud/nwf.mjs (the needs tab,
// the need window, documents, the waiting list's need kind, the health rule for Storekeeper and NwfBen, axe and the sweep)
// and fcz.mjs §9.4-§9.5. Kept as history; it exits without running.
console.log('fcw2.mjs is retired (NWF N5) - the need-line screens it drove were replaced; see nwf.mjs.');
process.exit(0);
// FC W3 (families run) — live proofs of the needs screens, the waiting list and the health rule (F4), against the A3+ API.
//
//   1. InventoryManager, a KPROOF family, «الاحتياجات»: «+ بند احتياج» under «أجهزة» (a family root) — the item's path,
//      quantity × unit cost → the line total; the card shows NED_…, «مفتوح» and the cost; the stat card «الاحتياجات
//      المفتوحة» = 1. The line → «انتظار» with a reason and «نقل الأسرة إلى قائمة الانتظار»: the pill, and the family's
//      status «قائمة انتظار» (API). A need document (PNG) is uploaded and listed.
//   2. «قائمة الانتظار» (/families?tab=waiting): the family under «أسر», the line under «بنود احتياج»; the bell carries
//      the waiting count; a line row opens the family on «الاحتياجات».
//   3. The families list: «لها بنود في الانتظار» sends `hasWaitingLines=true` and the family is listed.
//   4. F4 (health): Admin adds a medical («طبي», sensitive) line for the head and uploads a document to it through the
//      API. Storekeeper (View + Attachments.View, no Members.Health): no «طبي» need in «الاحتياجات», no medical document
//      in «المرفقات», and «سجل التغييرات» shows «بيانات صحية مخفية»; InventoryManager (Health) sees the medical need.
//   5. Every screen: zero GUIDs, Arabic only, axe 0 serious, the 390/768/1100/1440 sweep.
// Test data: KPROOF-FCW2-prefixed; nothing is deleted (BR-007).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { client, must, tokenFor } from './api.mjs';
import { clickTid, closeOverlay, familyHead, member, openTab, wizardNext, wizardSave, createFamily } from './famlib.mjs';
import { latinWords, launch, log, login, Proof, visibleGuids, visit, todaysBell } from './login.mjs';

const proof = new Proof('fcw2');
// RD2: a wizard opened again after a save must start on its first step. PRODUCT BUG (reported, not fixed here):
// `AmsFormWizard` resets its step only in its own close(); a host that closes it by binding `open` to false after a save
// (need-drawer, members-tab) leaves the step on «المراجعة», so the next opening lands there. Recorded as a failure; the
// step list is then clicked so the rest of the proof still runs.
async function firstStep(wz, label) {
  await wz.waitFor();
  const step = await wz.locator('.ams-wizard__pane').getAttribute('data-step');
  proof.check(`${label}: the wizard opens on its first step («الفئة والفرد»)`, step === 'category', `opened on «${step}»`);
  if (step !== 'category') {
    await wz.locator('[data-step-key="category"]').click();
    await wz.locator('.ams-wizard__pane[data-step="category"]').waitFor();
  }
}
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FCW2 ${tag}`;
const ALLOW = ['KPROOF', 'FCW2', tag];
const ROOT_APPLIANCES = '0f1c0205-0000-7000-8000-000003000000';
const ROOT_MEDICAL = '0f1c0205-0000-7000-8000-000001000000';
const ROOT_MARRIAGE = '0f1c0205-0000-7000-8000-000002000000';
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(OUT, { recursive: true });
// A valid 1×1 PNG (the server checks the signature).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const pngPath = join(OUT, `fcw2-${tag}.png`);
writeFileSync(pngPath, PNG);

const statuses = await must('Admin', 'GET', '/api/families/lookups/social-statuses');
const caseTypes = await must('Admin', 'GET', '/api/families/lookups/case-types');
const tree = await must('Admin', 'GET', '/api/need-categories/tree');
const docTypes = await must('Admin', 'GET', '/api/families/lookups/case/document-types');
const selectable = (root) => {
  const out = [];
  const walk = (n) => {
    if (!n.isActive) return;
    if (n.isSelectable) out.push(n);
    n.children.forEach(walk);
  };
  walk(root);
  return out;
};
const medicalItem = selectable(tree.find((r) => r.id === ROOT_MEDICAL))[0];
log(`roots ${tree.length}, medical item «${medicalItem?.nameAr}», document types ${docTypes.length}`);

todaysBell(); // the counts read below are on that bell (association_docs#293)
const browser = await launch();
let familyId = null;
try {
  familyId = (
    await createFamily((m, p, b) => must('Admin', m, p, b), {
      fullNameAr: `${TAG} أسرة`, phone: null, socialStatusId: statuses.find((s) => s.isActive).id, declaredHouseholdSize: null,
      address: null, notes: 'KPROOF FC-W3', caseTypeIds: [caseTypes.find((c) => c.isActive).id], priorityId: null,
      incomeStatusId: null, monthlyIncome: null, incomeSources: null, head: familyHead(`${TAG} رب`), members: [member(`${TAG} ابن`, 'Son')],
    })
  ).id;
  const people = await must('Admin', 'GET', `/api/families/${familyId}/beneficiaries`);
  const head = people.find((p) => p.isHead) ?? people[0];

  // ─── 1. needs ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const im = await login(browser, 'InventoryManager');
  // RD2: the needs tab is a URL; «+ بند احتياج» opens the wizard `need-drawer` (category · item · qty · review); the line
  // status and the document are dialogs (`need-status-dialog`, `need-document-dialog`).
  await openTab(im.page, visit, familyId, 'needs');
  await clickTid(im.page, 'profile-need-add');
  const drawer = im.page.getByTestId('need-drawer');
  await drawer.getByTestId('need-root').locator('select').selectOption(ROOT_APPLIANCES);
  proof.check('the root rules show («لمن: المستفيد»)', ((await drawer.getByTestId('need-root-rules').textContent()) ?? '').includes('المستفيد'));
  proof.check('a family root asks for no person', (await drawer.getByTestId('need-person').count()) === 0);
  await wizardNext(drawer);
  const catSelect = drawer.getByTestId('need-category').locator('select');
  if (!(await catSelect.inputValue())) await catSelect.selectOption({ index: 1 });
  await wizardNext(drawer);
  // FC-FIX-2 (R-M1, the prototype): «الحالة» offers مفتوح / «انتظار (غير متاح حاليًا)»; Waiting shows the prompt.
  const addStatus = drawer.getByTestId('need-add-status').locator('select');
  const statusTexts = await addStatus.locator('option').allTextContents();
  proof.check('FC-FIX-2: the add form offers «انتظار (غير متاح حاليًا)»', statusTexts.some((t) => t.includes('انتظار (غير متاح حاليًا)')), statusTexts.join(' | '));
  await addStatus.selectOption('Waiting');
  proof.check('FC-FIX-2: choosing Waiting shows the waiting prompt', (await drawer.getByTestId('need-waiting-prompt').count()) === 1);
  await addStatus.selectOption('Open');
  await drawer.getByTestId('need-quantity').locator('input').fill('2');
  await drawer.getByTestId('need-unit-cost').locator('input').fill('500');
  await drawer.getByTestId('need-unit-cost').locator('input').blur();
  proof.check('line total = 2 × 500', ((await drawer.getByTestId('need-line-total').textContent()) ?? '').includes('1,000.00'));
  await proof.axe(im, 'need line drawer');
  const [addRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/families/${familyId}/need-lines`),
    wizardSave(drawer),
  ]);
  const added = await addRes.json();
  proof.check('POST need-lines → 200/201, a new NED_ need', [200, 201].includes(addRes.status()) && added.created && /^NED_/.test(added.needNumber), `${addRes.status()} ${added.needNumber}`);
  const card = im.page.getByTestId(`need-card-${added.needNumber}`);
  await card.waitFor({ timeout: 10000 });
  proof.check('the need card: «مفتوح», 1,000.00 (before the second line)', ((await card.textContent()) ?? '').includes('مفتوح') && ((await card.textContent()) ?? '').includes('1,000.00'));

  // «+ بند» on the card presets the root: the second appliance line joins the same open need (created=false).
  await clickTid(card, `need-add-line-${added.needNumber}`);
  await drawer.waitFor();
  await firstStep(drawer, '«+ بند»');
  proof.check('«+ بند» presets the root', (await drawer.getByTestId('need-root').locator('select').inputValue()) === ROOT_APPLIANCES);
  proof.check('FC-FIX-2: «+ بند» fixes the root (disabled)', await drawer.getByTestId('need-root').locator('select').isDisabled());
  await wizardNext(drawer);
  const cat2 = drawer.getByTestId('need-category').locator('select');
  if (!(await cat2.inputValue())) await cat2.selectOption({ index: 1 });
  await wizardNext(drawer);
  await drawer.getByTestId('need-quantity').locator('input').fill('1');
  await drawer.getByTestId('need-unit-cost').locator('input').fill('250');
  const [joinRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/families/${familyId}/need-lines`),
    wizardSave(drawer),
  ]);
  const joined = await joinRes.json();
  proof.check('the second line joins the open need (created=false, same NED_)', joined.created === false && joined.needNumber === added.needNumber, `${joined.created} ${joined.needNumber}`);
  const toast = await im.page.getByText(`أُضيف البند إلى الاحتياج المفتوح ${added.needNumber}`).first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  proof.check('the toast names the joined need', toast);

  // FC-FIX-2 (R-M1): a line added as Waiting with «نقل الأسرة» → 201, the family becomes «قائمة انتظار» (W-H1 pill).
  await clickTid(im.page, 'profile-need-add');
  await firstStep(drawer, 'a second «+ بند احتياج» on the page');
  await drawer.getByTestId('need-root').locator('select').selectOption(ROOT_APPLIANCES);
  await wizardNext(drawer);
  const catW = drawer.getByTestId('need-category').locator('select');
  if (!(await catW.inputValue())) await catW.selectOption({ index: 2 });
  await wizardNext(drawer);
  await drawer.getByTestId('need-add-status').locator('select').selectOption('Waiting');
  await drawer.getByTestId('need-mark-family').check();
  const [waitRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/families/${familyId}/need-lines`),
    wizardSave(drawer),
  ]);
  const waitBody = JSON.parse(waitRes.request().postData() ?? '{}');
  proof.check('FC-FIX-2: add as Waiting → 201 with the family mark', waitRes.status() === 201 && waitBody.status === 'Waiting' && waitBody.markFamilyWaiting === true, `${waitRes.status()} ${JSON.stringify(waitBody).slice(0, 120)}`);
  await visit(im.page, `/families/${familyId}`);
  const pill = im.page.getByTestId('profile-status');
  await pill.waitFor({ timeout: 10000 });
  proof.check('FC-FIX-2 W-H1: a waiting family\'s pill reads «قائمة انتظار», not «نشطة»', ((await pill.textContent()) ?? '').includes('قائمة انتظار'), await pill.textContent());
  await must('Admin', 'POST', `/api/families/${familyId}/status`, { status: 'Active', reason: null });
  await openTab(im.page, visit, familyId, 'needs');

  // زواج: only the people the root's rules allow; the others are named with the reason.
  await clickTid(im.page, 'profile-need-add');
  await drawer.getByTestId('need-root').locator('select').selectOption(ROOT_MARRIAGE);
  const excluded = (await drawer.getByTestId('need-excluded').textContent().catch(() => '')) ?? '';
  proof.check('«زواج»: ineligible people are named with the reason', /مستبعَد \d+/.test(excluded) && /(أقل من|الحالة الاجتماعية)/.test(excluded), excluded);
  await closeOverlay(im.page, drawer);

  await clickTid(card, `need-line-status-${added.lineId}`);
  const stDlg = im.page.getByTestId('need-status-dialog');
  await stDlg.getByTestId('need-status-select').locator('select').selectOption('Waiting');
  await stDlg.getByTestId('need-waiting-prompt').waitFor();
  proof.check('«انتظار» asks to move the family too', (await stDlg.getByTestId('need-mark-family').count()) === 1);
  await clickTid(stDlg, 'dialog-save');
  proof.check('«انتظار» without a reason → refused client-side', ((await stDlg.getByTestId('need-drawer-error').textContent()) ?? '').includes('السبب'));
  await stDlg.getByTestId('need-status-note').locator('textarea').fill('لا تتوفر ميزانية هذا الشهر');
  await stDlg.getByTestId('need-mark-family').check();
  const [stRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/need-lines/${added.lineId}/status`),
    clickTid(stDlg, 'dialog-save'),
  ]);
  const stBody = JSON.parse(stRes.request().postData() ?? '{}');
  proof.check('status → 204 with markFamilyWaiting', stRes.status() === 204 && stBody.status === 'Waiting' && stBody.markFamilyWaiting === true, String(stRes.status()));
  await card.getByTestId(`need-line-${added.lineId}`).filter({ hasText: 'انتظار' }).waitFor({ timeout: 10000 });
  proof.check('the line pill «انتظار» (the need stays «مفتوح»: its second line is open)', ((await card.getByTestId(`need-status-${added.needNumber}`).textContent()) ?? '').includes('مفتوح'));
  const fam = await must('Admin', 'GET', `/api/families/${familyId}`);
  proof.check('the family moved to «قائمة انتظار» (API)', fam.status === 'Waiting', fam.status);

  await clickTid(card, `need-doc-add-${added.needNumber}`);
  const docDlg = im.page.getByTestId('need-document-dialog');
  await docDlg.locator('input[type="file"]').setInputFiles(pngPath);
  await docDlg.getByTestId('need-doc-type').locator('select').selectOption({ label: docTypes.find((d) => !d.nameAr.includes('طبي')).nameAr });
  const [docRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/documents')),
    clickTid(docDlg, 'dialog-save'),
  ]);
  proof.check('need document uploaded (200)', docRes.status() === 200, String(docRes.status()));
  await card.locator('[data-testid^="need-doc-"]').filter({ hasText: 'fcw2' }).first().waitFor({ timeout: 10000 }).catch(() => null);
  proof.check('the document is listed on the card', (await card.locator('.doc-row').count()) >= 1);
  await proof.step(im, 'needs tab');
  for (const [name, root] of [['needs', 'main']]) {
    const guids = await visibleGuids(im.page);
    const latin = await latinWords(im.page, root, { allow: ALLOW });
    proof.check(`${name}: no GUID, Arabic only`, guids.length === 0 && latin.length === 0, [...guids, ...latin].join(', ') || 'clean');
  }
  await proof.axe(im, 'needs tab');
  await proof.sweep(im, 'fcw2-needs');

  // ─── 2. waiting list ──────────────────────────────────────────────────────────────────────────────────────────────
  await visit(im.page, '/families?tab=waiting');
  const table = im.page.getByTestId('waiting-table');
  await im.page.getByTestId('waiting-search').fill(TAG);
  await table.getByText(`${TAG} أسرة`).first().waitFor({ timeout: 15000 });
  proof.check('«أسر»: the family is waiting', true);
  proof.check('FC-FIX-2: «أسر» has a «الأولوية» column', (await table.getByText('الأولوية', { exact: true }).count()) >= 1);
  // Design A: the waiting kinds are chips (`waiting-kinds`), each with its count.
  await im.page.getByTestId('waiting-kinds').getByRole('button', { name: /بنود احتياج/ }).click();
  // FC-FIX-2: the need has two waiting lines now (the add-as-Waiting step) - the one with this reason.
  const lineRow = table.locator('tr', { hasText: added.needNumber }).filter({ hasText: 'لا تتوفر ميزانية' });
  await lineRow.waitFor({ timeout: 15000 });
  proof.check('«بنود احتياج»: the line, with its reason', ((await lineRow.textContent()) ?? '').includes('لا تتوفر ميزانية'));
  proof.check('FC-FIX-2: the line shows its own priority (عادي / عاجل)', /عادي|عاجل/.test((await lineRow.textContent()) ?? ''), await lineRow.textContent());
  const bell = await im.page.locator('[data-bell-key="waiting"]').count();
  proof.check('the bell carries «قائمة الانتظار»', bell >= 1, String(bell));
  await proof.step(im, 'waiting list');
  const wl = await latinWords(im.page, 'main', { allow: ALLOW });
  proof.check('waiting list: Arabic only, no GUID', wl.length === 0 && (await visibleGuids(im.page)).length === 0, wl.join(', ') || 'clean');
  await proof.axe(im, 'waiting list');
  await proof.sweep(im, 'fcw2-waiting');
  await lineRow.click();
  // RD2: a row opens the household page on its tab (/beneficiaries/<id>/needs?returnUrl=…).
  await im.page.waitForURL(/\/beneficiaries\/[0-9a-f-]+\/needs/, { timeout: 10000 });
  await im.page.getByTestId(`need-card-${added.needNumber}`).waitFor({ timeout: 10000 });
  proof.check('a line row opens the family on «الاحتياجات»', true);

  // ─── 3. list filter ───────────────────────────────────────────────────────────────────────────────────────────────
  // RD2: «لها بنود في الانتظار» is the facet «الاحتياجات › بها انتظار» (`needs=waiting`, the API's comma-list form of
  // the old hasWaitingLines=true); the waiting counts are the list KPI row.
  await visit(im.page, '/families');
  await im.page.getByTestId('families-search').fill(TAG);
  await im.page.waitForTimeout(800);
  const [listRes] = await Promise.all([
    im.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/families' && new URL(r.url()).searchParams.get('needs') === 'waiting'),
    im.page.locator('[data-facet-group="needs"] input[data-facet-value="waiting"]').check(),
  ]);
  const listed = await listRes.json();
  proof.check('«لها بنود في الانتظار» → needs=waiting, the family listed', listed.some((f) => f.id === familyId), String(listed.length));
  await im.page.getByTestId('families-kpis').locator('[data-kpi="waitingPeople"]').waitFor();
  proof.check('the list shows the waiting counts', true);
  await proof.axe(im, 'families list (filters)');

  // ─── 4. health (F4) ───────────────────────────────────────────────────────────────────────────────────────────────
  const med = await must('Admin', 'POST', `/api/families/${familyId}/need-lines`, {
    rootId: ROOT_MEDICAL, beneficiaryId: head.id, categoryId: medicalItem.id, description: 'KPROOF علاج', quantity: 1, unit: null,
    unitCost: 300, frequency: 'Monthly', startDate: null, neededBy: null, providerOrPlace: null, priority: 'Urgent', status: null, notes: null,
  });
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'kproof-medical.png');
  form.append('documentTypeId', docTypes[0].id);
  form.append('title', `${TAG} تقرير طبي`);
  const up = await fetch(`${client.API_URL ?? process.env.AMS_API_URL ?? 'http://localhost:5280'}/api/needs/${med.needId}/documents`, {
    method: 'POST', headers: { Authorization: `Bearer ${await tokenFor('Admin')}` }, body: form,
  });
  proof.check('Admin: medical line + document (API)', up.status === 200, String(up.status));

  const sk = await login(browser, 'Storekeeper');
  await openTab(sk.page, visit, familyId, 'needs');
  await sk.page.getByTestId(`need-card-${added.needNumber}`).waitFor({ timeout: 15000 });
  const hint = ((await sk.page.getByTestId('need-hidden-medical').textContent().catch(() => '')) ?? '');
  proof.check('FC-FIX-2 W-M2: no Health: «1 احتياج طبي مخفي»', hint.includes('احتياج طبي مخفي') && hint.includes('1'), hint || 'absent');
  proof.check('no Health: the medical need is not shown', (await sk.page.getByTestId(`need-card-${med.needNumber}`).count()) === 0 && !((await sk.page.locator('main').textContent()) ?? '').includes('KPROOF علاج'));
  await openTab(sk.page, visit, familyId, 'attachments');
  await sk.page.waitForLoadState('networkidle');
  const attText = (await sk.page.locator('main').textContent()) ?? '';
  proof.check('no Health: no medical document in «المرفقات» (the ordinary one is listed)', !attText.includes(`${TAG} تقرير طبي`) && attText.includes(added.needNumber), attText.includes(added.needNumber) ? 'ordinary listed' : 'ordinary missing');
  await openTab(sk.page, visit, familyId, 'history');
  const redacted = sk.page.getByTestId('audit-redacted').first();
  await redacted.waitFor({ timeout: 15000 });
  proof.check('no Health: the history shows «بيانات صحية مخفية»', ((await redacted.textContent()) ?? '').includes('بيانات صحية مخفية'));
  proof.check('no Health: the history never shows the medical text', !((await sk.page.locator('main').textContent()) ?? '').includes('KPROOF علاج'));
  await proof.step(sk, 'history redacted');
  const skLatin = await latinWords(sk.page, 'main', { allow: ALLOW });
  proof.check('history: Arabic only, no GUID', skLatin.length === 0 && (await visibleGuids(sk.page)).length === 0, skLatin.join(', ') || 'clean');
  await proof.axe(sk, 'history (no Health)');

  await visit(im.page, `/families/${familyId}?section=needs`);
  await im.page.getByTestId(`need-card-${med.needNumber}`).waitFor({ timeout: 15000 });
  proof.check('with Health: the medical need is shown («صحي»)', ((await im.page.getByTestId(`need-card-${med.needNumber}`).textContent()) ?? '').includes('صحي'));
} catch (error) {
  proof.check('crashed', false, String(error?.stack ?? error));
} finally {
  log(`family ${familyId}`);
  await browser.close();
  proof.finish();
}
