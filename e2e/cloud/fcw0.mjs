// FC W1 (families run, web part of RELEASE 1) — live proofs through the real /login against the API's A1 build.
//
//   1. InventoryManager opens «تسجيل أسرة جديدة» on /families: ONE form (no stepper) with the family part and the head
//      part; the national id shows «تاريخ الميلاد … — السن … — النوع …» as typed; an invalid one shows the failing part
//      and blocks the save; one request registers the family (201) and the list shows it.
//   2. The duplicate national id: another family's head with that id → the server's inline message under the field.
//   3. A son is added from «المستفيدون»; waiting on (reason) → «قائمة انتظار» pill; waiting off → gone.
//   4. «تغيير حالة الأسرة» → Suspended with a reason → the status pill «موقوفة».
//   5. Old links: /beneficiaries → /families, /beneficiaries/<id> → /families/<id>, /beneficiaries/list → /families.
//   6. The families list for every role that holds Inventory.Beneficiaries.View: zero 403, zero visible GUIDs; axe and
//      the responsive sweep (390/768/1440) on the list, the registration form and the family page.
// Test data: KPROOF-FCW0-prefixed; nothing is deleted.
import { must } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { clickTid, openTab, pickGovernorate, wizardNext, wizardSave, wizardStep, wizardToEnd } from './famlib.mjs';

const proof = new Proof('fcw0');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const TAG = `KPROOF-FCW0 ${tag}`;

/** A valid Egyptian national id (century 2, a real date, governorate 01), fresh per call. */
let n = 0;
function nid(gender = 'Male') {
  const s = String(Date.now() * 10 + (n++ % 10));
  const month = String(1 + (Number(s.slice(-3)) % 12)).padStart(2, '0');
  const day = String(1 + (Number(s.slice(-5, -3)) % 28)).padStart(2, '0');
  const g = gender === 'Female' ? 2 : 1;
  return `285${month}${day}01${s.slice(-3)}${g}${s.slice(-1)}`.slice(0, 14);
}

const browser = await launch();
let familyId = null;
try {
  const im = await login(browser, 'InventoryManager');
  // ─── 1. one form ──────────────────────────────────────────────────────────────────────────────────────────────────
  await visit(im.page, '/families');
  await proof.step(im, 'families list', { expectUrl: '/families' });
  await clickTid(im.page, 'family-create-open');
  // RD2: the registration is a wizard (`family-create`) — the family and head parts are its «family» / «head» steps
  // (no longer one drawer form); still ONE POST /api/families.
  const form = im.page.getByTestId('family-create');
  await form.waitFor();
  proof.check('one request form: a wizard with the family and head steps', (await form.locator('[data-step-key="family"]').count()) === 1 && (await form.locator('[data-step-key="head"]').count()) === 1, 'family + head steps');
  await pickGovernorate(form);
  await wizardNext(form);
  proof.check('one form: family and head parts together', await form.getByTestId('create-step-family').isVisible());
  await form.getByLabel('اسم المستفيد').fill(`${TAG} أسرة`);
  await form.getByRole('group', { name: 'نوع الحالة (من 1 إلى 10)' }).locator('input[type="checkbox"]').first().check();
  await wizardNext(form);
  const head = form.getByTestId('create-step-head');
  await head.getByLabel('الاسم', { exact: true }).fill(`${TAG} رب`);
  const headNid = nid();
  await head.getByTestId('member-nid').locator('input').fill('29913310112345');
  const bad = await head.getByTestId('nid-live-error').textContent();
  proof.check('invalid id names the failing part (30 Feb-style date)', /تاريخ الميلاد داخل الرقم غير صحيح/.test(bad ?? ''), bad ?? '');
  await head.getByTestId('member-nid').locator('input').fill('12345');
  proof.check('invalid id: length', /14 رقمًا/.test((await head.getByTestId('nid-live-error').textContent()) ?? ''));
  await wizardNext(form);
  const blocked = await head.getByTestId('nid-error').waitFor({ timeout: 5000 }).then(() => true, () => false);
  proof.check('save blocked while the id is invalid', blocked && (await wizardStep(form)) === 'head');
  await head.getByTestId('member-nid').locator('input').fill(headNid);
  const derived = (await head.getByTestId('nid-derived').textContent()) ?? '';
  log(`derived: ${derived}`);
  proof.check('live derived DOB, age, gender', /تاريخ الميلاد .+ — السن \d+ — النوع ذكر/.test(derived), derived);
  await proof.sweep(im, 'fcw0-register', { drawer: '.ams-wizard' });
  await proof.axe(im, 'registration form');
  await im.page.setViewportSize({ width: 1440, height: 900 });
  await wizardToEnd(form);
  const created = im.page.waitForResponse((r) => r.url().endsWith('/api/families') && r.request().method() === 'POST');
  await clickTid(form, 'wizard-save');
  const res = await created;
  proof.check('one POST /api/families → 201', res.status() === 201, String(res.status()));
  familyId = (await res.json()).id;
  const sent = JSON.parse(res.request().postData() ?? '{}');
  proof.check('the body is {family, head, beneficiaries}', !!sent.family && !!sent.head && Array.isArray(sent.beneficiaries), Object.keys(sent).join(','));
  await im.page.waitForURL(`**/beneficiaries/${familyId}/general`, { timeout: 15000 });
  await proof.step(im, 'registered');

  // ─── 2. duplicate id ──────────────────────────────────────────────────────────────────────────────────────────────
  await visit(im.page, '/families');
  await clickTid(im.page, 'family-create-open');
  await form.waitFor();
  // RD2: the governorate is checked on the «العنوان» step's «التالي» (was the drawer's save); checked on this second
  // run so the first run's live id messages show before any «tried» state.
  await wizardNext(form);
  const govError = await form.getByTestId('address-block').getByText('اختر المحافظة.').isVisible().catch(() => false);
  proof.check('FC W2: save blocked without a governorate (D6), Arabic error', govError && (await wizardStep(form)) === 'address');
  await pickGovernorate(form);
  await wizardNext(form);
  await form.getByLabel('اسم المستفيد').fill(`${TAG} مكررة`);
  await form.getByRole('group', { name: 'نوع الحالة (من 1 إلى 10)' }).locator('input[type="checkbox"]').first().check();
  await wizardNext(form);
  await head.getByLabel('الاسم', { exact: true }).fill(`${TAG} رب مكرر`);
  await head.getByTestId('member-nid').locator('input').fill(headNid);
  await wizardToEnd(form);
  await clickTid(form, 'wizard-save');
  const conflict = form.getByTestId('nid-conflict');
  await conflict.waitFor({ timeout: 10000 });
  const text = (await conflict.textContent()) ?? '';
  log(`duplicate: ${text}`);
  // RD2: the head is «العائل» in the server's sentence (was «رب الأسرة»).
  proof.check('duplicate id: the server message inline, naming the holder and family', text.includes('العائل') || text.includes(`${TAG} رب`), text);
  await proof.step(im, 'duplicate id refused');
  await im.page.keyboard.press('Escape');
  await im.page.waitForTimeout(300);
  if (await im.page.getByTestId('wizard-discard').count()) await im.page.getByTestId('wizard-discard').getByRole('button', { name: 'تجاهل' }).click();

  // ─── 3. add a son, waiting on/off ─────────────────────────────────────────────────────────────────────────────────
  // RD2: the members tab is its own URL on the household page.
  await openTab(im.page, visit, familyId, 'members');
  await clickTid(im.page, 'member-add');
  const add = im.page.getByTestId('member-editor');
  await add.getByLabel('الاسم', { exact: true }).fill(`${TAG} ابن`);
  await add.getByLabel('الصلة بالعائل').selectOption('Son');
  await wizardNext(add);
  await add.getByTestId('member-nid').locator('input').fill(nid());
  await wizardSave(add);
  await add.waitFor({ state: 'detached', timeout: 10000 });
  await im.page.waitForLoadState('networkidle');
  const people = await must('Admin', 'GET', `/api/families/${familyId}/beneficiaries`);
  const son = people.find((p) => p.fullNameAr === `${TAG} ابن`);
  proof.check('son added', !!son, people.map((p) => p.fullNameAr).join(' | '));
  await clickTid(im.page, `member-wait-${son.beneficiaryNumber}`);
  await im.page.locator('.ams-reason-dialog textarea').fill('لا يتوفر جهاز حاليًا');
  await im.page.locator('.ams-reason-dialog').getByRole('button', { name: 'نقل إلى الانتظار' }).click();
  await im.page.getByTestId(`member-waiting-${son.beneficiaryNumber}`).waitFor();
  proof.check('waiting pill', true);
  await clickTid(im.page, `member-unwait-${son.beneficiaryNumber}`);
  await im.page.getByTestId(`member-waiting-${son.beneficiaryNumber}`).waitFor({ state: 'detached' });
  proof.check('waiting cleared', true);
  await proof.sweep(im, 'fcw0-family', { table: true });
  await proof.axe(im, 'family page');
  await im.page.setViewportSize({ width: 1440, height: 900 });

  // ─── 4. family status ─────────────────────────────────────────────────────────────────────────────────────────────
  await openTab(im.page, visit, familyId, 'general');
  await clickTid(im.page, 'family-status-open');
  const panel = im.page.getByTestId('family-status-panel');
  // RD2: the status is a segmented radiogroup in a dialog; save is the dialog's «حفظ الحالة».
  await panel.getByRole('radio', { name: 'موقوفة' }).click();
  await panel.getByTestId('family-status-reason').locator('textarea').fill('استكمال المستندات');
  const statusRes = im.page.waitForResponse((r) => r.url().includes(`/api/families/${familyId}/status`));
  await clickTid(panel, 'dialog-save');
  proof.check('POST status → 204', (await statusRes).status() === 204, String((await statusRes).status()));
  await im.page.getByTestId('ben-status-pill').filter({ hasText: 'موقوفة' }).first().waitFor({ timeout: 8000 }).catch(() => {});
  const pill = (await im.page.getByTestId('ben-status-pill').first().textContent())?.trim();
  proof.check('status pill «موقوفة»', pill === 'موقوفة', pill ?? '');
  await proof.step(im, 'family suspended');
  await must('Admin', 'POST', `/api/families/${familyId}/status`, { status: 'Active', reason: null });

  // ─── 5. old links ─────────────────────────────────────────────────────────────────────────────────────────────────
  // RD2 (P10): the household list is /beneficiaries again; the FC-era /families URLs redirect there (reversed direction).
  for (const [from, to] of [['/families', '/beneficiaries'], [`/families/${familyId}`, `/beneficiaries/${familyId}`], ['/beneficiaries/list', '/beneficiaries']]) {
    const landed = await visit(im.page, from);
    proof.check(`old link ${from.replace(familyId, '<id>')} → ${to.replace(familyId, '<id>')}`, landed.split('?')[0].startsWith(to), landed.replace(familyId, '<id>'));
  }
  await im.context.close();

  // ─── 6. the list for every role that holds Beneficiaries.View ─────────────────────────────────────────────────────
  for (const role of ['Admin', 'InventoryManager', 'Storekeeper']) {
    const s = await login(browser, role);
    await visit(s.page, '/families');
    await proof.step(s, 'families list', { expectUrl: '/families' });
    if (role === 'Storekeeper') {
      await proof.sweep(s, 'fcw0-list', { table: true });
      await proof.axe(s, 'families list');
    }
    await s.context.close();
  }
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  await browser.close();
  log(`family ${familyId}`);
  proof.finish();
}
