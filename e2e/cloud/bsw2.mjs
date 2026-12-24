// BS-W2 live proof (priority and case types, BS-A2), against the API in data/reference/bs-baseline.ts (7f2cadd):
// 1. InventoryManager registers a KPROOF beneficiary through «تسجيل مستفيد»: 0 case types → refused client-side (no POST);
//    the 11th box is disabled at 10; with 2 case types + «عالية» the POST carries `caseTypeIds` (2) + `priorityId`, no `*En`,
//    and psql ben."FamilyCaseTypes" holds exactly those two rows;
// 2. the list's case-type filter, priority filter and «ترتيب حسب الأولوية» show the API's own rows in the API's own order;
// 3. Admin, settings «أولويات المستفيدين»: a rank already taken → the server's 409 text; a new KPROOF priority is added,
//    set on the beneficiary, then deactivated — the profile still shows it, and an unchanged save («تعديل» → «حفظ») sends
//    the held priority + case types back (204) with no English-name key (the edit body bsw0b deferred);
// 4. the Storekeeper has no priorities card (no Settings.View) and its list shows the priority column with 0 × 403.
// Test data: KPROOF- names, Arabic typed by Playwright (UTF-8), nothing deleted (BR-007); the 8 extra KPROOF case types this
// proof needs for the 11-box check are deactivated at the end (and reactivated by the next run).
import { execFileSync } from 'node:child_process';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';
import { clickTid, freshNationalId, pickGovernorate, wizardNext, wizardStep, wizardToEnd } from './famlib.mjs';

const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
const EN_KEY = /"(nameEn|NameEn|fullNameEn|firstNameEn|lastNameEn|labelEn)"\s*:/;
const proof = new Proof('bsw2');
const token = await loginAdmin();
const api = async (method, path, body) => {
  const r = await fetch(API_URL + path, {
    method,
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 200)}`);
  return data;
};
const psql = (sql) =>
  execFileSync('psql', ['-h', 'localhost', '-p', process.env.AMS_PG_PORT ?? '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-F', '|', '-c', sql], {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
    encoding: 'utf8',
  }).trim();
const tag = `BS2${Date.now().toString(36).slice(-4).toUpperCase()}`;
const ids = (rows) => rows.map((b) => b.familyNumber);

// --- data: at least 11 active case types (8 KPROOF ones, reused across runs) -------------------------------------------------
let caseTypes = await api('GET', '/api/case-types?includeInactive=true');
const extras = caseTypes.filter((c) => c.nameAr.startsWith('KPROOF-نوع BS2-'));
for (const c of extras.filter((x) => !x.isActive)) await api('PUT', `/api/case-types/${c.id}`, { nameAr: c.nameAr, isActive: true });
for (let i = extras.length + 1; i <= 8; i++) await api('POST', '/api/case-types', { nameAr: `KPROOF-نوع BS2-${i}` });
// FAM-W1: a fresh cloud database has no seeded (real) case types — top the KPROOF ones up until 11 are active.
{
  const active = (await api('GET', '/api/case-types?includeInactive=true')).filter((c) => c.isActive).length;
  for (let i = 9; i <= 8 + Math.max(0, 11 - active); i++) await api('POST', '/api/case-types', { nameAr: `KPROOF-نوع BS2-${i}` });
}
caseTypes = (await api('GET', '/api/case-types?includeInactive=true')).filter((c) => c.isActive);
const realTypes = caseTypes.filter((c) => !c.nameAr.startsWith('KPROOF-'));
log(`active case types: ${caseTypes.length} (${realTypes.map((c) => c.nameAr).join('، ')} + KPROOF)`);
const priorities = await api('GET', '/api/beneficiary-priorities?includeInactive=true');
const high = priorities.find((p) => p.nameAr === 'عالية' && p.isActive);

const browser = await launch();
let familyId = null;
let newPriority = null;
try {
  // --- 1. register through the UI ---------------------------------------------------------------------------------------
  const im = await login(browser, 'InventoryManager');
  const posts = [];
  im.page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/families') posts.push(req.postData() ?? '');
  });
  await visit(im.page, '/families');
  // RD2: «تسجيل مستفيد» is the wizard `family-create` (address · family · head · headData · members · review); the case
  // types and the priority are on «family», checked by its «التالي».
  await clickTid(im.page, 'family-create-open');
  const wz = im.page.getByTestId('family-create');
  await pickGovernorate(wz);
  await wizardNext(wz);
  const group = wz.getByRole('group', { name: 'نوع الحالة (من 1 إلى 10)' });
  await group.waitFor();
  const step1 = wz.getByTestId('create-step-family');
  await step1.getByLabel('اسم المستفيد').fill(`KPROOF-أسرة ${tag}`);
  await step1.getByLabel('الأولوية', { exact: true }).selectOption({ label: 'عالية' });
  await wizardNext(wz);
  const zeroError = await group.getByRole('alert').innerText().catch(() => '');
  proof.check('0 case types: refused client-side, Arabic error, no POST', posts.length === 0 && (await wizardStep(wz)) === 'family' && zeroError.includes('اختر خيارًا واحدًا على الأقل'), `«${zeroError}», POSTs ${posts.length}`);

  const boxes = group.locator('input[type="checkbox"]');
  const total = await boxes.count();
  for (let i = 0; i < 10; i++) await boxes.nth(i).check();
  // Zoneless change detection runs after the click resolves: wait for the hint before reading the disabled boxes.
  await group.locator('.ams-checks__hint', { hasText: '10 من 10' }).waitFor({ timeout: 5000 });
  const disabledAt10 = [];
  for (let i = 10; i < total; i++) disabledAt10.push(await boxes.nth(i).isDisabled());
  const hint = await group.locator('.ams-checks__hint').innerText();
  proof.check('at 10 case types the 11th box is disabled (an 11th can never be sent)', total >= 11 && disabledAt10.every(Boolean) && hint.includes('10 من 10'), `${total} boxes, disabled after 10: ${disabledAt10.join(',')}; «${hint}»`);
  for (let i = 2; i < 10; i++) await boxes.nth(i).uncheck();
  await group.locator('.ams-checks__hint', { hasText: '2 من 10' }).waitFor({ timeout: 5000 });
  const picked = [realTypes[0], realTypes[1]].filter(Boolean);
  const pickedLabels = (await group.locator('label').filter({ has: im.page.locator('input:checked') }).allInnerTexts()).map((t) => t.trim());
  await proof.step(im, 'create form, 2 case types');
  const words = await latinWords(im.page, '.ams-wizard', { allow: ['KPROOF', tag] });
  proof.check('create form: Arabic only', words.length === 0, words.join(', ') || 'none');

  await wizardNext(wz);
  const headForm = wz.getByTestId('create-step-head');
  await headForm.getByLabel('الاسم', { exact: true }).fill(`KPROOF-رب ${tag}`);
  await headForm.getByLabel('الرقم القومي').fill(freshNationalId());
  await wizardToEnd(wz);
  const [res] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/families'),
    clickTid(wz, 'wizard-save'),
  ]);
  const body = JSON.parse(res.request().postData() ?? '{}').family ?? {};
  familyId = (await res.json()).id;
  proof.check(
    'POST /api/families → 201, caseTypeIds = the 2 ticked, priorityId = «عالية», no caseTypeId / *En key',
    res.status() === 201 && body.caseTypeIds?.length === 2 && body.priorityId === high.id && !('caseTypeId' in body) && !EN_KEY.test(res.request().postData() ?? ''),
    `${res.status()} ticked [${pickedLabels.join('، ')}] caseTypeIds ${JSON.stringify(body.caseTypeIds)} priorityId ${body.priorityId === high.id ? '= عالية' : body.priorityId}`,
  );
  const rows = psql(`select ct."NameAr" from ben."FamilyCaseTypes" bct join ben."CaseTypes" ct on ct."Id" = bct."CaseTypeId" where bct."FamilyId" = '${familyId}' order by ct."NameAr"`).split('\n');
  const prio = psql(`select p."NameAr" from ben."Families" b join ben."BeneficiaryPriorities" p on p."Id" = b."PriorityId" where b."Id" = '${familyId}'`);
  const sentNames = caseTypes.filter((c) => body.caseTypeIds.includes(c.id)).map((c) => c.nameAr).sort();
  proof.check('psql ben."FamilyCaseTypes" = the 2 sent, priority «عالية»', JSON.stringify(rows) === JSON.stringify(sentNames.sort((a, b) => a.localeCompare(b))) || (rows.length === 2 && rows.every((r) => sentNames.includes(r))), `psql [${rows.join('، ')}], priority ${prio}`);
  void picked;

  // --- 2. filters and sort = the API -----------------------------------------------------------------------------------
  // RD2: a new household opens /beneficiaries/<id>/general — back to the list. The toolbar selects «نوع الحالة» /
  // «الأولوية» are facets now (the panel at 1440: `[data-facet-group] input[data-facet-value]`, a collapsed group opened by
  // its summary); the API compare uses the UI's own query (page size 20 since RD2) in an independent Admin call; a row's
  // number is read from its «المستفيد» cell (BEN_…), the priority pill is column 3.
  await im.page.waitForURL((u) => u.pathname.startsWith(`/beneficiaries/${familyId}`), { timeout: 10000 }).catch(() => {});
  await im.page.setViewportSize({ width: 1440, height: 900 });
  await visit(im.page, '/families');
  // BEN-A: the facets live in the «الفلاتر» window.
  await im.page.getByTestId('filters-open').click();
  await im.page.getByTestId('facet-panel').waitFor();
  // Each change is read only after the list's own GET (matching `want`) answered and the table re-rendered.
  const listAfter = async (action, want) => {
    const [r] = await Promise.all([
      im.page.waitForResponse((x) => x.request().method() === 'GET' && new URL(x.url()).pathname === '/api/families' && want(new URL(x.url()).searchParams)),
      action(),
    ]);
    const rows = await r.json();
    await im.page.locator('.loading').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    // The table re-rendered with exactly this response's rows (a same-length page would pass a count-only wait).
    await im.page.waitForFunction((nums) => {
      const got = [...document.querySelectorAll('tr.ams-table-row td:first-child')].map((td) => /BEN_\d+/.exec(td.textContent)?.[0]);
      return got.length === nums.length && got.every((g, i) => g === nums[i]);
    }, rows.map((b) => b.familyNumber), { timeout: 10000 }).catch(() => {});
    const ui = (await im.page.locator('tr.ams-table-row td:first-child').allInnerTexts()).map((t) => /BEN_\d+/.exec(plainText(t))?.[0] ?? plainText(t).trim());
    return { ui, search: new URL(r.url()).search };
  };
  const facet = async (group, value) => {
    const g = im.page.locator(`[data-facet-group="${group}"]`);
    if ((await g.getAttribute('open')) === null) await g.locator('summary').click();
    return g.locator(`input[data-facet-value="${value}"]`);
  };
  const filterType = caseTypes.find((c) => c.id === body.caseTypeIds[0]);
  const typeBox = await facet('caseType', filterType.id);
  const byType = await listAfter(() => typeBox.check(), (q) => q.get('caseTypeId') === filterType.id);
  const apiByType = ids(await api('GET', `/api/families${byType.search}`));
  proof.check(`filter «نوع الحالة» = «${filterType.nameAr}»: UI rows = API rows, same order, the new one in`, JSON.stringify(byType.ui) === JSON.stringify(apiByType) && byType.ui.length > 0, `UI ${byType.ui.length} [${byType.ui.slice(0, 5).join(', ')}…] API ${apiByType.length}`);
  await listAfter(() => typeBox.uncheck(), (q) => !q.has('caseTypeId'));
  const prioBox = await facet('priority', high.id);
  const byPrio = await listAfter(() => prioBox.check(), (q) => q.get('priorityId') === high.id);
  const apiByPrio = ids(await api('GET', `/api/families${byPrio.search}`));
  const pills = (await im.page.locator('tr.ams-table-row td:nth-child(3)').allInnerTexts()).map((t) => t.trim());
  proof.check('filter «الأولوية» = «عالية»: UI rows = API rows, every pill «عالية»', JSON.stringify(byPrio.ui) === JSON.stringify(apiByPrio) && byPrio.ui.length > 0 && pills.every((t) => t === 'عالية'), `UI [${byPrio.ui.join(',')}] API [${apiByPrio.join(',')}] q ${byPrio.search}; pills ${[...new Set(pills)].join(',')}`);
  await listAfter(() => prioBox.uncheck(), (q) => !q.has('priorityId'));
  const sorted = await listAfter(() => im.page.locator('ams-field.sortbox select').selectOption({ value: 'priorityRank' }), (q) => q.get('sort') === 'priorityRank');
  const apiSorted = await api('GET', `/api/families${sorted.search}`);
  const ranks = apiSorted.map((b) => b.priority?.rank ?? Infinity);
  proof.check('«ترتيب حسب الأولوية» (sort=priorityRank): UI order = API order, ranks ascending, no priority last', JSON.stringify(sorted.ui) === JSON.stringify(ids(apiSorted)) && ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), `UI ${sorted.ui.length} rows, first ${sorted.ui.slice(0, 3).join(', ')}; ranks ${[...new Set(ranks)].join(' → ')}`);
  await proof.step(im, 'list filtered + sorted');
  await im.context.close();

  // --- 3. Admin: the priorities card --------------------------------------------------------------------------------------
  const ad = await login(browser, 'Admin');
  const puts = [];
  ad.page.on('request', (req) => {
    if (req.method() === 'PUT' && new URL(req.url()).pathname === `/api/families/${familyId}`) puts.push(req.postData() ?? '');
  });
  // RD2-R4: the priorities are a section of «إعدادات الوحدة»; add/edit opens in the side window.
  await visit(ad.page, '/beneficiaries/settings/prio');
  const card = ad.page.getByTestId('ben-settings-prio');
  await card.waitFor();
  const rowsOf = () => card.locator('tbody tr');
  const seeded = (await rowsOf().allInnerTexts()).map((t) => plainText(t).replace(/\s+/g, ' ').trim());
  proof.check('settings: «الأولويات» lists the priorities by rank', seeded.length >= 3 && seeded[0].startsWith('عالية') && seeded[0].includes(' 1 '), seeded.slice(0, 3).join(' | '));
  await ad.page.getByTestId('ben-settings-add-prio').click();
  const form = ad.page.getByTestId('ben-settings-form-prio');
  await form.getByLabel('الاسم بالعربية').fill(`KPROOF-أولوية ${tag}`);
  await form.getByLabel('الترتيب').fill('1');
  const [taken] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/beneficiary-priorities'),
    form.getByTestId('dialog-save').click(),
  ]);
  const takenText = await form.getByRole('alert').innerText();
  const takenBody = await taken.json();
  proof.check('a rank already taken → 409 Priority.RankTaken, the server text shown', taken.status() === 409 && takenText === takenBody.detail, `${taken.status()} «${takenText}»`);
  const freeRank = Math.max(...(await api('GET', '/api/beneficiary-priorities?includeInactive=true')).map((p) => p.rank)) + 1;
  await form.getByLabel('الترتيب').fill(String(freeRank));
  await form.getByLabel('اللون').selectOption({ label: 'أزرق' });
  const preview = await form.locator('.lookup__preview .ams-pill').getAttribute('class');
  const [created] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/beneficiary-priorities'),
    form.getByTestId('dialog-save').click(),
  ]);
  newPriority = (await created.json()).id;
  const stored = psql(`select "NameAr", "Rank", "ColorToken", "IsActive" from ben."BeneficiaryPriorities" where "Id" = '${newPriority}'`);
  proof.check('add a priority (rank free, «أزرق») → 201; psql row', created.status() === 201 && stored === `KPROOF-أولوية ${tag}|${freeRank}|info|t` && preview.includes('ams-pill--info'), `${created.status()} psql ${stored}; preview ${preview}`);
  await proof.step(ad, 'priority added');

  // set it on the beneficiary (API), then deactivate it on the card
  // INV3-W: the canonical PUT (FamilyInput) - it also writes the address chain and case flags, so they are sent back as read;
  // the social status belongs to the head (S1) and is not part of this body.
  const ben = await api('GET', `/api/families/${familyId}`);
  const addr = ben.standardAddress ?? {};
  await api('PUT', `/api/families/${familyId}`, {
    nameAr: ben.nameAr, phone: ben.phone,
    caseTypeIds: ben.caseTypes.map((c) => c.id), priorityId: newPriority, declaredHouseholdSize: ben.declaredHouseholdSize,
    address: ben.address, notes: ben.notes, incomeStatusId: ben.incomeStatus?.id ?? null, monthlyIncome: ben.monthlyIncome,
    incomeSources: ben.incomeSources, governorateId: addr.governorateId ?? null, centerId: addr.centerId ?? null,
    villageId: addr.villageId ?? null, benefitsFromFoodBank: ben.benefitsFromFoodBank ?? null, hasRationCard: ben.hasRationCard ?? null,
  });
  const row = rowsOf().filter({ hasText: `KPROOF-أولوية ${tag}` }).first();
  await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/api/beneficiary-priorities/${newPriority}`)),
    row.getByRole('button', { name: 'تعطيل' }).click(),
  ]);
  await row.getByText('معطّل', { exact: true }).waitFor({ timeout: 10000 }).catch(() => {});
  const rowText = plainText(await row.innerText());
  proof.check('deactivate: the row reads «معطّل», no delete button, psql IsActive = f', rowText.includes('معطّل') && (await row.getByRole('button', { name: /حذف/ }).count()) === 0 && psql(`select "IsActive" from ben."BeneficiaryPriorities" where "Id" = '${newPriority}'`) === 'f', rowText.replace(/\s+/g, ' '));

  await visit(ad.page, `/families/${familyId}`);
  const pill = ad.page.getByTestId('profile-priority');
  await pill.waitFor();
  const drawerPrio = plainText(await ad.page.getByTestId('ben-priority').innerText()).trim();
  const drawerTypes = plainText(await ad.page.getByTestId('ben-case-types').innerText()).trim();
  proof.check('a deactivated priority is still shown on the beneficiary holding it (header pill + details), case types by name', (await pill.innerText()).trim() === `KPROOF-أولوية ${tag}` && drawerPrio.includes(`KPROOF-أولوية ${tag}`) && sentNames.every((n) => drawerTypes.includes(n)), `pill «${await pill.innerText()}», details «${drawerPrio}», case types «${drawerTypes}»`);
  // RD2: «تعديل» → «المزيد» › «تعديل بيانات المستفيد» (the wizard `family-info-wizard`); «حفظ» → «حفظ الآن».
  await ad.page.getByTestId('profile-more').click();
  await ad.page.getByRole('button', { name: 'تعديل بيانات المستفيد' }).click();
  const infoWz = ad.page.getByTestId('family-info-wizard');
  const editPrio = infoWz.getByLabel('الأولوية', { exact: true });
  const held = await editPrio.locator('option:checked').innerText();
  const [put] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/families/${familyId}`),
    clickTid(infoWz, 'wizard-save-now'),
  ]);
  const putBody = JSON.parse(puts.at(-1) ?? '{}');
  proof.check(
    'unchanged save keeps the held inactive priority + case types: PUT → 204, no caseTypeId / *En key',
    put.status() === 204 && held.includes('(غير مفعّلة)') && putBody.priorityId === newPriority && JSON.stringify([...putBody.caseTypeIds].sort()) === JSON.stringify([...body.caseTypeIds].sort()) && !('caseTypeId' in putBody) && !EN_KEY.test(puts.at(-1) ?? ''),
    `${put.status()} option «${held}», body keys ${Object.keys(putBody).join(',')}`,
  );
  await proof.step(ad, 'profile with inactive priority');
  await ad.context.close();

  // --- 4. the Storekeeper ------------------------------------------------------------------------------------------------
  const sk = await login(browser, 'Storekeeper');
  await visit(sk.page, '/beneficiaries/settings/prio');
  const skCards = await sk.page.getByTestId('ben-settings-prio').count();
  proof.check('Storekeeper: no priorities card (no Settings.View)', skCards === 0, new URL(sk.page.url()).pathname + new URL(sk.page.url()).search);
  await proof.step(sk, 'settings refused', { allow403: false });
  await visit(sk.page, '/families');
  await sk.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
  const heads = (await sk.page.locator('thead th').allInnerTexts()).map((t) => t.trim());
  // RD2: the column is «أنواع الحالة» (was «نوع الحالة»).
  proof.check('Storekeeper list: «الأولوية» and «أنواع الحالة» columns, no «أولوية جديدة»', heads.includes('الأولوية') && heads.includes('أنواع الحالة') && (await sk.page.getByRole('button', { name: 'أولوية جديدة' }).count()) === 0, heads.join(' | '));
  await proof.step(sk, 'beneficiary list');
  await sk.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  // Leave the pickers as they were: the 8 KPROOF case types go inactive (never deleted).
  for (const c of (await api('GET', '/api/case-types?includeInactive=true')).filter((x) => x.nameAr.startsWith('KPROOF-نوع BS2-') && x.isActive)) {
    await api('PUT', `/api/case-types/${c.id}`, { nameAr: c.nameAr, isActive: false });
  }
  log(`tag ${tag}, beneficiary ${familyId}, priority ${newPriority}`);
  proof.finish();
}
