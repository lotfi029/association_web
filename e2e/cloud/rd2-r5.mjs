// RETIRED (BEN-A, design A): this proof checked the RD2 filter layout of the families list - the left facet panel at 1440, the
// inline filter bar at 1100 and the bottom sheet at 390. Design A replaced all three with one «الفلاتر» window and status
// chips, and the page size now fits the screen. Kept as history; it exits without running.
console.log('rd2-r5.mjs is retired (BEN-A design A).');
process.exit(0);
// Linux cloud container only. RD2-R5 (redesign v2): the beneficiaries screens and their forms, through the real /login.
//   node e2e/cloud/rd2-r5.mjs
// Writes one KPROOF-RD2 household per run (BR-007: never deleted). Proves:
//   - the facet filters: 1440 (left panel) / 1100 (inline selects + «فلاتر») / 390 (sheet) - the same URL gives the same rows;
//     one list request and one facets request per change (M3);
//   - «تسجيل مستفيد جديد» (M6): an empty step marked «ناقص»; a duplicate national id lands on «العائل» with the server's
//     sentence under the field (M7); a valid save is ONE POST and opens /beneficiaries/<id>/general with the toast;
//   - every form of the household page opens as a wizard (M6) or a centred dialog (M1) at 1440 and 390, shows its field
//     errors on an empty save, and Escape closes it with the focus back on the opener;
//   - the page's tabs (a URL each, a select on phones), the crumb's returnUrl (S3);
//   - a role without Members.Health (the Storekeeper) asks for no health data;
//   - the sweep at 390 / 768 / 1100 / 1440.
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'redesign-shots', 'r5');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('rd2-r5');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const psql = (q) => execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-tAc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();

function freshNid() {
  for (let i = 0; i < 300; i++) {
    const r = (n) => Math.floor(Math.random() * n);
    const nid = `2${String(60 + r(40)).padStart(2, '0')}${String(1 + r(12)).padStart(2, '0')}${String(1 + r(28)).padStart(2, '0')}01${String(r(1000)).padStart(3, '0')}${2 * r(5) + 1}${r(10)}`;
    if (psql(`select count(*) from ben."Beneficiaries" where "NationalId" = '${nid}'`) === '0') return nid;
  }
  throw new Error('no free national id');
}

const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const total = async (page) => Number((await page.getByTestId('families-count').innerText()).replace(/[^\d]/g, ''));
const waitList = (page) => page.waitForResponse((r) => new URL(r.url()).pathname === '/api/families' && r.request().method() === 'GET', { timeout: 15000 });

const browser = await launch();
let familyId = null;
try {
  const s = await login(browser, 'Admin');
  const calls = [];
  s.page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) calls.push({ method: r.method(), path: u.pathname, search: u.search });
  });

  // ─── A. filters at three widths ──────────────────────────────────────────────────────────────────────────────────
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await Promise.all([waitList(s.page), visit(s.page, '/beneficiaries')]);
  await s.page.getByTestId('facet-panel').waitFor();
  await s.page.waitForTimeout(600);
  const before = calls.length;
  await Promise.all([waitList(s.page), s.page.locator('[data-facet-group="status"] input[data-facet-value="Active"]').check()]);
  await s.page.waitForTimeout(500);
  const firstPriority = s.page.locator('[data-facet-group="priority"] input').first();
  const [listRes] = await Promise.all([waitList(s.page), firstPriority.check()]);
  await s.page.waitForTimeout(800);
  const chips = await s.page.getByTestId('facet-chips').locator('.ams-chip').count();
  const n1440 = await total(s.page);
  const header = Number(listRes.headers()['x-total-count']);
  const facetCalls = calls.slice(before).filter((c) => c.path === '/api/families/facets').length;
  const listCalls = calls.slice(before).filter((c) => c.path === '/api/families').length;
  const url = new URL(s.page.url());
  proof.check('1440: two ticks → two chips', chips === 2, String(chips));
  proof.check('1440: the count is the server total (X-Total-Count)', n1440 === header && n1440 > 0, `${n1440} / ${header}`);
  proof.check('M3: one list + one facets request per change (2 changes)', facetCalls === 2 && listCalls === 2, `list ${listCalls}, facets ${facetCalls}`);
  proof.check('the URL carries the filters (f.status, f.priority) and no page', url.searchParams.get('f.status') === 'Active' && !!url.searchParams.get('f.priority') && !url.searchParams.has('page'), url.search);
  const facetRes = await s.page.evaluate(async (search) => {
    const t = JSON.parse(localStorage.getItem('ams.auth.tokens') ?? '{}').accessToken;
    const q = new URLSearchParams(search);
    const p = new URLSearchParams({ includeInactive: 'false', status: q.get('f.status') ?? '', priorityId: q.get('f.priority') ?? '' });
    const r = await fetch(`/api/families/facets?${p}`, { headers: { Authorization: `Bearer ${t}` } });
    return r.json();
  }, url.search);
  proof.check('1440: the count equals the facets total for the same query', facetRes.total === n1440, `${facetRes.total}`);
  await shot(s.page, 'list-1440-filtered');

  await s.page.setViewportSize({ width: 1100, height: 900 });
  await Promise.all([waitList(s.page), s.page.reload()]);
  await s.page.getByTestId('filter-bar').waitFor();
  await s.page.waitForTimeout(800);
  proof.check('1100: no facet panel, the filter bar instead', (await s.page.getByTestId('facet-panel').count()) === 0);
  proof.check('1100: three inline selects', (await s.page.locator('.ams-filter-bar__select').count()) === 3);
  proof.check('1100: the same URL gives the same total', (await total(s.page)) === n1440, String(await total(s.page)));
  await shot(s.page, 'list-1100-filtered');

  await s.page.setViewportSize({ width: 390, height: 844 });
  await Promise.all([waitList(s.page), s.page.reload()]);
  await s.page.getByTestId('filters-open').waitFor();
  await s.page.waitForTimeout(600);
  const facetsBefore = calls.filter((c) => c.path === '/api/families/facets').length;
  await s.page.getByTestId('filters-open').locator('button').first().click();
  await s.page.getByTestId('filters-sheet').waitFor();
  await s.page.waitForTimeout(900);
  const facetsAfter = calls.filter((c) => c.path === '/api/families/facets').length;
  proof.check('390: the facet counts are asked only once the sheet opens (M3)', facetsAfter > facetsBefore, `${facetsBefore} → ${facetsAfter}`);
  const apply = await s.page.getByTestId('filters-apply').innerText();
  proof.check('390: «عرض n نتيجة» shows the same total', apply.replace(/[^\d]/g, '') === String(n1440), apply);
  await shot(s.page, 'list-390-sheet');
  await s.page.getByTestId('filters-apply').locator('button').first().click();
  proof.check('390: the same total after the sheet', (await total(s.page)) === n1440);
  await proof.step(s, 'filters at three widths', { extra: { n1440, url: url.search } });

  // ─── B. register (M6) ────────────────────────────────────────────────────────────────────────────────────────────
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await visit(s.page, '/beneficiaries');
  const opener = s.page.getByTestId('family-create-open');
  await opener.locator('button').click();
  const wz = s.page.getByTestId('family-create');
  await wz.waitFor();
  await wz.getByTestId('wizard-next').locator('button').first().click();
  await s.page.waitForTimeout(300);
  proof.check('register: «التالي» on an empty «العنوان» marks it «ناقص»', (await wz.locator('[data-step-key="address"]').getAttribute('data-step-state')) === 'invalid');
  await shot(s.page, 'register-empty-1440');
  await s.page.keyboard.press('Escape');
  await s.page.waitForTimeout(300);
  proof.check('register: Escape closes (nothing typed)', (await wz.count()) === 0);
  proof.check('register: focus back on «تسجيل مستفيد»', await opener.evaluate((el) => el.contains(document.activeElement)));

  const dupNid = psql(`select "NationalId" from ben."Beneficiaries" where "NationalId" is not null and "Status" = 1 limit 1`);
  await opener.locator('button').click();
  await wz.waitFor();
  await wz.getByTestId('address-governorate').locator('select').selectOption({ index: 1 });
  await wz.getByTestId('wizard-next').locator('button').first().click();
  await wz.getByLabel('اسم المستفيد').fill(`KPROOF-RD2 تسجيل ${tag}`);
  await wz.locator('ams-check-list input[type="checkbox"]').first().check();
  await wz.getByTestId('wizard-next').locator('button').first().click();
  await wz.getByLabel('الاسم', { exact: true }).fill(`KPROOF-RD2 العائل ${tag}`);
  await wz.getByTestId('member-nid').locator('input').fill(dupNid);
  await wz.getByTestId('wizard-next').locator('button').first().click();
  await wz.getByTestId('wizard-next').locator('button').first().click();
  await wz.getByTestId('wizard-next').locator('button').first().click();
  const posts = [];
  s.page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/families') posts.push(r.url());
  });
  const [dupRes] = await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/families'), wz.getByTestId('wizard-save').locator('button').first().click()]);
  await s.page.waitForTimeout(800);
  const dupBody = await dupRes.json().catch(() => ({}));
  const onHead = (await wz.locator('.ams-wizard__pane').getAttribute('data-step')) === 'head';
  const conflict = await wz.getByTestId('nid-conflict').innerText().catch(() => '');
  proof.check('M7: a duplicate national id → 409 FamilyMember.NationalIdTaken', dupRes.status() === 409 && dupBody.title === 'FamilyMember.NationalIdTaken', `${dupRes.status()} ${dupBody.title}`);
  proof.check('M7: the wizard jumps to «العائل», marked «ناقص», the server sentence under the field', onHead && (await wz.locator('[data-step-key="head"]').getAttribute('data-step-state')) === 'invalid' && conflict.includes(dupBody.detail ?? '§'), conflict.slice(0, 120));
  await shot(s.page, 'register-dup-nid-1440');
  await wz.getByTestId('member-nid').locator('input').fill(freshNid());
  // Playwright's stability wait sees the footer button «detached» after the server-error jump (a plain DOM click shows no
  // churn - measured, see PROGRESS RD2-R5); these two clicks are dispatched.
  for (let i = 0; i < 6 && (await wz.getByTestId('wizard-save').count()) === 0; i++) {
    await wz.getByTestId('wizard-next').locator('button').first().dispatchEvent('click');
    await s.page.waitForTimeout(300);
  }
  posts.length = 0;
  const [okRes] = await Promise.all([s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/families'), wz.getByTestId('wizard-save').locator('button').first().dispatchEvent('click')]);
  familyId = (await okRes.json()).id;
  await s.page.waitForURL(`**/beneficiaries/${familyId}/general`, { timeout: 15000 });
  const toast = await s.page.getByText('تم تسجيل المستفيد والعائل').first().isVisible().catch(() => false);
  proof.check('register: ONE POST /api/families → 201', okRes.status() === 201 && posts.length === 1, `${okRes.status()}, ${posts.length} POST`);
  proof.check('register: opens /beneficiaries/<id>/general with the toast', toast, s.page.url());
  await proof.step(s, 'register wizard', { allow403: false });

  // ─── C. tabs ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const TABS = ['general', 'members', 'money', 'needs', 'housing', 'research', 'sponsorships', 'distributions', 'attachments', 'history'];
  for (const t of TABS) {
    await visit(s.page, `/beneficiaries/${familyId}/${t}`);
    await s.page.locator(`.ptab[data-tab="${t}"]`).waitFor({ timeout: 10000 });
  }
  proof.check('every tab is a URL (10 tabs)', true);
  await visit(s.page, `/beneficiaries/${familyId}?section=needs`);
  proof.check('an old ?section=needs opens «الاحتياجات»', (await s.page.locator('.ptab').getAttribute('data-tab')) === 'needs');
  await visit(s.page, `/beneficiaries?open=${familyId}`);
  await s.page.waitForURL(`**/beneficiaries/${familyId}`, { timeout: 10000 });
  proof.check('an old list ?open=<id> lands on the household page (P10)', s.page.url().includes(`/beneficiaries/${familyId}`), s.page.url());
  await visit(s.page, `/beneficiaries?f.status=Active`);
  await s.page.locator('tbody tr').first().click();
  await s.page.waitForURL('**/beneficiaries/*', { timeout: 10000 });
  await s.page.getByTestId('profile-back').click();
  await s.page.waitForURL('**/beneficiaries?f.status=Active', { timeout: 10000 });
  proof.check('S3: the crumb goes back to the list with its filters', s.page.url().endsWith('/beneficiaries?f.status=Active'), s.page.url());
  await proof.step(s, 'tabs and links');

  // ─── D. the forms, at 1440 and 390 ───────────────────────────────────────────────────────────────────────────────
  const results = [];
  async function form(name, path, open, root, { emptySave, expectError, dirty } = {}) {
    await visit(s.page, path);
    const btn = await open();
    const box = s.page.getByTestId(root);
    await box.waitFor({ timeout: 10000 });
    const kind = (await box.evaluate((el) => el.classList.contains('ams-wizard'))) ? 'M6' : 'M1';
    let errOk = true;
    if (emptySave) {
      await emptySave(box);
      await s.page.waitForTimeout(400);
      errOk = await box.getByText(expectError).first().isVisible().catch(() => false);
    }
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(300);
    if (dirty && (await s.page.getByTestId(kind === 'M6' ? 'wizard-discard' : 'dialog-discard').count())) {
      await s.page.getByTestId(kind === 'M6' ? 'wizard-discard' : 'dialog-discard').getByRole('button', { name: 'تجاهل' }).click();
      await s.page.waitForTimeout(300);
    }
    const closed = (await box.count()) === 0;
    const focus = btn ? await btn.evaluate((el) => el.contains(document.activeElement) || el === document.activeElement).catch(() => false) : true;
    const w = s.page.viewportSize().width;
    await shot(s.page, `form-${name}-${w}`);
    results.push({ form: name, width: w, kind, errOk, closed, focus });
    proof.check(`${name} @${w}: ${kind}, empty-save errors ${errOk}, Escape closes ${closed}, focus back ${focus}`, errOk && closed && focus);
  }
  const P = `/beneficiaries/${familyId}`;
  const click = (id) => async () => {
    const b = s.page.getByTestId(id).first();
    await b.waitFor({ timeout: 10000 });
    await b.locator('button').first().click();
    return b;
  };
  for (const width of [1440, 390]) {
    await s.page.setViewportSize(width === 390 ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await form('member-add', `${P}/members`, click('member-add'), 'member-editor', { emptySave: (b) => b.getByTestId('wizard-next').locator('button').first().click(), expectError: 'اسم الفرد مطلوب' });
    await form('status', `${P}/general`, click('family-status-open'), 'family-status-panel', {
      emptySave: async (b) => {
        await b.getByRole('radio', { name: 'موقوف' }).click().catch(() => b.getByText('موقوف').click());
        await b.getByTestId('dialog-save').locator('button').first().click();
      },
      expectError: 'اكتب سبب تغيير حالة المستفيد',
      dirty: true,
    });
    await form('need-add', `${P}/needs`, click('need-add'), 'need-drawer', { emptySave: (b) => b.getByTestId('wizard-next').locator('button').first().click(), expectError: 'اختر الاحتياج' });
    await form('housing', `${P}/housing`, click('housing-edit'), 'housing-form', {});
    await form('research', `${P}/research`, click('research-edit'), 'research-form', {});
    await form('money', `${P}/money`, click('money-edit-incomes'), 'money-dialog-incomes', {});
    await form('head-change', `${P}/members`, click('restructure-head'), 'head-dialog', { emptySave: (b) => b.getByTestId('wizard-next').locator('button').first().click(), expectError: 'اختر العائل الجديد' });
    await form('edit-info', `${P}/general`, async () => {
      const b = s.page.getByTestId('profile-more');
      await b.click();
      await s.page.getByRole('button', { name: 'تعديل بيانات المستفيد' }).click();
      return b;
    }, 'family-info-wizard', {});
    await form('export', `${P}/general`, async () => {
      const b = s.page.getByTestId('family-export');
      await b.click();
      await s.page.getByRole('button', { name: /اختيار الأقسام/ }).click();
      return b;
    }, 'export-dialog', {});
    await form('attachment', `${P}/attachments`, async () => {
      const file = join(tmpdir(), `rd2-${tag}.pdf`);
      writeFileSync(file, '%PDF-1.4\n%KPROOF\n');
      await s.page.locator('.ams-file-drop__input').setInputFiles(file);
      return null;
    }, 'att-upload-dialog', { emptySave: (b) => b.getByTestId('dialog-save').locator('button').first().click(), expectError: 'عنوان المرفق مطلوب' });
  }
  writeFileSync(join(SHOTS, 'forms.json'), JSON.stringify(results, null, 2));
  await proof.step(s, 'forms at 1440 and 390');

  // ─── F. sweep ────────────────────────────────────────────────────────────────────────────────────────────────────
  for (const [name, path] of [
    ['list', '/beneficiaries'],
    ['profile-general', `${P}/general`],
    ['profile-members', `${P}/members`],
    ['profile-needs', `${P}/needs`],
    ['waiting', '/beneficiaries/waiting'],
  ]) {
    await s.page.setViewportSize({ width: 1440, height: 900 });
    await visit(s.page, path);
    await s.page.waitForTimeout(800);
    await proof.sweep(s, `rd2-r5-${name}`, {});
  }
  await s.page.setViewportSize({ width: 390, height: 844 });
  await visit(s.page, `${P}/general`);
  proof.check('390: the tabs are a select', (await s.page.locator('ams-tabs select').count()) === 1);
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await visit(s.page, '/beneficiaries');
  await proof.axe(s, 'beneficiaries list');
  await visit(s.page, `${P}/general`);
  await proof.axe(s, 'household page');
  await s.context.close();

  // ─── E. a role without Members.Health ────────────────────────────────────────────────────────────────────────────
  const k = await login(browser, 'Storekeeper');
  const kcalls = [];
  k.page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) kcalls.push(u.pathname + u.search);
  });
  await visit(k.page, '/beneficiaries');
  await k.page.waitForTimeout(1500);
  await visit(k.page, `${P}/members`);
  await k.page.waitForTimeout(1200);
  await k.page.getByTestId('member-add').locator('button').first().click().catch(() => {});
  await k.page.waitForTimeout(600);
  await visit(k.page, `${P}/needs`);
  await k.page.waitForTimeout(1200);
  const medical = kcalls.filter((c) => /health|hasDisabledMember/i.test(c));
  proof.check('no-Health (Storekeeper): 0 health requests', medical.length === 0, medical.join(' | ') || `${kcalls.length} requests, none medical`);
  await proof.step(k, 'storekeeper (no Health)');
  await k.context.close();
} catch (e) {
  proof.fail(`crashed: ${e.stack ?? e}`);
} finally {
  log(`household ${familyId}`);
  await browser.close();
  proof.finish();
}
