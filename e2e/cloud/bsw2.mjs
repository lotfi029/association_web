// BS-W2 live proof (priority and case types, BS-A2), against the API in data/reference/bs-baseline.ts (7f2cadd):
// 1. InventoryManager registers a KPROOF beneficiary through «تسجيل مستفيد»: 0 case types → refused client-side (no POST);
//    the 11th box is disabled at 10; with 2 case types + «عالية» the POST carries `caseTypeIds` (2) + `priorityId`, no `*En`,
//    and psql ben."BeneficiaryCaseTypes" holds exactly those two rows;
// 2. the list's case-type filter, priority filter and «ترتيب حسب الأولوية» show the API's own rows in the API's own order;
// 3. Admin, settings «أولويات المستفيدين»: a rank already taken → the server's 409 text; a new KPROOF priority is added,
//    set on the beneficiary, then deactivated — the profile still shows it, and an unchanged save («تعديل» → «حفظ») sends
//    the held priority + case types back (204) with no English-name key (the edit body bsw0b deferred);
// 4. the Storekeeper has no priorities card (no Settings.View) and its list shows the priority column with 0 × 403.
// Test data: KPROOF- names, Arabic typed by Playwright (UTF-8), nothing deleted (BR-007); the 8 extra KPROOF case types this
// proof needs for the 11-box check are deactivated at the end (and reactivated by the next run).
import { execFileSync } from 'node:child_process';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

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
const ids = (rows) => rows.map((b) => b.beneficiaryNumber);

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
let beneficiaryId = null;
let newPriority = null;
try {
  // --- 1. register through the UI ---------------------------------------------------------------------------------------
  const im = await login(browser, 'InventoryManager');
  const posts = [];
  im.page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/beneficiaries') posts.push(req.postData() ?? '');
  });
  await visit(im.page, '/beneficiaries');
  // FAM-W1: «تسجيل أسرة» is a stepper; step 1 is the family (case types, priority), step 2 its head.
  await im.page.getByRole('button', { name: 'تسجيل أسرة' }).click();
  const group = im.page.getByRole('group', { name: 'نوع الحالة (من 1 إلى 10)' });
  await group.waitFor();
  const step1 = im.page.getByTestId('family-info-form');
  await step1.getByLabel('اسم الأسرة').fill(`KPROOF-أسرة ${tag}`);
  const statusSelect = step1.getByLabel('الحالة الاجتماعية', { exact: true });
  const firstStatus = (await statusSelect.locator('option:not([disabled])').allInnerTexts())[0];
  await statusSelect.selectOption({ label: firstStatus });
  await step1.getByLabel('الأولوية', { exact: true }).selectOption({ label: 'عالية' });
  await im.page.getByTestId('create-next').click();
  const zeroError = await group.getByRole('alert').innerText().catch(() => '');
  proof.check('0 case types: refused client-side, Arabic error, no POST', posts.length === 0 && zeroError.includes('اختر خيارًا واحدًا على الأقل'), `«${zeroError}», POSTs ${posts.length}`);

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
  const words = await latinWords(im.page, '.ams-drawer', { allow: ['KPROOF', tag] });
  proof.check('create form: Arabic only', words.length === 0, words.join(', ') || 'none');

  await im.page.getByTestId('create-next').click();
  const headForm = im.page.getByTestId('member-form-head');
  await headForm.getByLabel('الاسم', { exact: true }).fill(`KPROOF-رب ${tag}`);
  await headForm.getByLabel('النوع', { exact: true }).selectOption({ label: 'ذكر' });
  await im.page.getByTestId('create-next').click();
  await im.page.getByTestId('create-next').click();
  const [res] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/beneficiaries'),
    im.page.getByTestId('create-save').click(),
  ]);
  const body = JSON.parse(res.request().postData() ?? '{}');
  beneficiaryId = (await res.json()).id;
  proof.check(
    'POST /api/beneficiaries → 201, caseTypeIds = the 2 ticked, priorityId = «عالية», no caseTypeId / *En key',
    res.status() === 201 && body.caseTypeIds?.length === 2 && body.priorityId === high.id && !('caseTypeId' in body) && !EN_KEY.test(res.request().postData() ?? ''),
    `${res.status()} ticked [${pickedLabels.join('، ')}] caseTypeIds ${JSON.stringify(body.caseTypeIds)} priorityId ${body.priorityId === high.id ? '= عالية' : body.priorityId}`,
  );
  const rows = psql(`select ct."NameAr" from ben."BeneficiaryCaseTypes" bct join ben."CaseTypes" ct on ct."Id" = bct."CaseTypeId" where bct."BeneficiaryId" = '${beneficiaryId}' order by ct."NameAr"`).split('\n');
  const prio = psql(`select p."NameAr" from ben."Beneficiaries" b join ben."BeneficiaryPriorities" p on p."Id" = b."PriorityId" where b."Id" = '${beneficiaryId}'`);
  const sentNames = caseTypes.filter((c) => body.caseTypeIds.includes(c.id)).map((c) => c.nameAr).sort();
  proof.check('psql ben."BeneficiaryCaseTypes" = the 2 sent, priority «عالية»', JSON.stringify(rows) === JSON.stringify(sentNames.sort((a, b) => a.localeCompare(b))) || (rows.length === 2 && rows.every((r) => sentNames.includes(r))), `psql [${rows.join('، ')}], priority ${prio}`);
  void picked;

  // --- 2. filters and sort = the API -----------------------------------------------------------------------------------
  // FAM-W1: a new family opens its profile — back to the list for the toolbar.
  await im.page.waitForURL((u) => u.pathname === `/beneficiaries/${beneficiaryId}`, { timeout: 10000 }).catch(() => {});
  await visit(im.page, '/beneficiaries');
  // Each toolbar change is read only after the list's own GET (with that parameter) answered and the table re-rendered.
  const listAfter = async (action, param) => {
    const [r] = await Promise.all([
      im.page.waitForResponse((x) => x.request().method() === 'GET' && new URL(x.url()).pathname === '/api/beneficiaries' && x.url().includes(param)),
      action(),
    ]);
    const rows = await r.json();
    await im.page.locator('.loading').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    await im.page.waitForFunction((n) => document.querySelectorAll('tr.ams-table-row').length === n, rows.length, { timeout: 10000 }).catch(() => {});
    return (await im.page.locator('tr.ams-table-row td:first-child').allInnerTexts()).map((t) => plainText(t).trim());
  };
  const typeSelect = im.page.locator('select[aria-label="نوع الحالة"]');
  const prioSelect = im.page.locator('select[aria-label="الأولوية"]');
  const filterType = caseTypes.find((c) => c.id === body.caseTypeIds[0]);
  const byType = await listAfter(() => typeSelect.selectOption({ label: filterType.nameAr }), `caseTypeId=${filterType.id}`);
  const apiByType = ids(await api('GET', `/api/beneficiaries?includeInactive=false&caseTypeId=${filterType.id}&page=0&pageSize=50`));
  proof.check(`filter «نوع الحالة» = «${filterType.nameAr}»: UI rows = API rows, same order, the new one in`, JSON.stringify(byType) === JSON.stringify(apiByType) && byType.length > 0, `UI ${byType.length} [${byType.slice(0, 5).join(', ')}…] API ${apiByType.length}`);
  await listAfter(() => typeSelect.selectOption({ label: 'كل الأنواع' }), 'includeInactive=false');
  const byPrio = await listAfter(() => prioSelect.selectOption({ label: 'عالية' }), `priorityId=${high.id}`);
  const apiByPrio = ids(await api('GET', `/api/beneficiaries?includeInactive=false&priorityId=${high.id}&page=0&pageSize=50`));
  const pills = (await im.page.locator('tr.ams-table-row td:nth-child(7)').allInnerTexts()).map((t) => t.trim());
  proof.check('filter «الأولوية» = «عالية»: UI rows = API rows, every pill «عالية»', JSON.stringify(byPrio) === JSON.stringify(apiByPrio) && byPrio.length > 0 && pills.every((t) => t === 'عالية'), `UI ${byPrio.length} API ${apiByPrio.length}; pills ${[...new Set(pills)].join(',')}`);
  await listAfter(() => prioSelect.selectOption({ label: 'كل الأولويات' }), 'includeInactive=false');
  const sorted = await listAfter(() => im.page.locator('select[aria-label="الترتيب"]').selectOption({ value: 'priorityRank' }), 'sort=priorityRank');
  const apiSorted = await api('GET', '/api/beneficiaries?includeInactive=false&sort=priorityRank&page=0&pageSize=50');
  const ranks = apiSorted.map((b) => b.priority?.rank ?? Infinity);
  proof.check('«ترتيب حسب الأولوية» (sort=priorityRank): UI order = API order, ranks ascending, no priority last', JSON.stringify(sorted) === JSON.stringify(ids(apiSorted)) && ranks.every((r, i) => i === 0 || ranks[i - 1] <= r), `UI ${sorted.length} rows, first ${sorted.slice(0, 3).join(', ')}; ranks ${[...new Set(ranks)].join(' → ')}`);
  await proof.step(im, 'list filtered + sorted');
  await im.context.close();

  // --- 3. Admin: the priorities card --------------------------------------------------------------------------------------
  const ad = await login(browser, 'Admin');
  const puts = [];
  ad.page.on('request', (req) => {
    if (req.method() === 'PUT' && new URL(req.url()).pathname === `/api/beneficiaries/${beneficiaryId}`) puts.push(req.postData() ?? '');
  });
  await visit(ad.page, '/settings?s=ben-lookups');
  const card = ad.page.getByTestId('priorities-card');
  await card.waitFor();
  const seeded = (await card.getByTestId('priority-row').allInnerTexts()).map((t) => plainText(t).replace(/\s+/g, ' ').trim());
  proof.check('settings: «أولويات الأسر» lists the priorities by rank', seeded.length >= 3 && seeded[0].startsWith('1 عالية'), seeded.slice(0, 3).join(' | '));
  await card.getByRole('button', { name: '+ إضافة أولوية' }).click();
  const form = card.getByTestId('priority-form');
  await form.getByLabel('الاسم بالعربية').fill(`KPROOF-أولوية ${tag}`);
  await form.getByLabel('الترتيب').fill('1');
  const [taken] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/beneficiary-priorities'),
    form.getByRole('button', { name: 'حفظ' }).click(),
  ]);
  const takenText = await form.getByRole('alert').innerText();
  const takenBody = await taken.json();
  proof.check('a rank already taken → 409 Priority.RankTaken, the server text shown', taken.status() === 409 && takenText === takenBody.detail, `${taken.status()} «${takenText}»`);
  const freeRank = Math.max(...(await api('GET', '/api/beneficiary-priorities?includeInactive=true')).map((p) => p.rank)) + 1;
  await form.getByLabel('الترتيب').fill(String(freeRank));
  await form.getByLabel('اللون').selectOption({ label: 'أزرق' });
  const preview = await form.locator('.preview .ams-pill').getAttribute('class');
  const [created] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/beneficiary-priorities'),
    form.getByRole('button', { name: 'حفظ' }).click(),
  ]);
  newPriority = (await created.json()).id;
  const stored = psql(`select "NameAr", "Rank", "ColorToken", "IsActive" from ben."BeneficiaryPriorities" where "Id" = '${newPriority}'`);
  proof.check('add a priority (rank free, «أزرق») → 201; psql row', created.status() === 201 && stored === `KPROOF-أولوية ${tag}|${freeRank}|info|t` && preview.includes('ams-pill--info'), `${created.status()} psql ${stored}; preview ${preview}`);
  await proof.step(ad, 'priority added');

  // set it on the beneficiary (API), then deactivate it on the card
  const ben = await api('GET', `/api/beneficiaries/${beneficiaryId}`);
  await api('PUT', `/api/beneficiaries/${beneficiaryId}`, {
    fullNameAr: ben.fullNameAr, phone: ben.phone, socialStatusId: ben.socialStatusId,
    caseTypeIds: ben.caseTypes.map((c) => c.id), priorityId: newPriority, declaredHouseholdSize: ben.declaredHouseholdSize,
    address: ben.address, notes: ben.notes, incomeStatusId: ben.incomeStatus?.id ?? null, monthlyIncome: ben.monthlyIncome,
    incomeSources: ben.incomeSources,
  });
  const row = card.getByTestId('priority-row').filter({ hasText: `KPROOF-أولوية ${tag}` });
  await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/api/beneficiary-priorities/${newPriority}`)),
    row.getByRole('button', { name: 'إلغاء التفعيل' }).click(),
  ]);
  await row.getByText('غير نشط', { exact: true }).waitFor({ timeout: 10000 }).catch(() => {});
  const rowText = plainText(await row.innerText());
  proof.check('deactivate: the row reads «غير نشط», no delete button, psql IsActive = f', rowText.includes('غير نشط') && (await row.getByRole('button', { name: /حذف/ }).count()) === 0 && psql(`select "IsActive" from ben."BeneficiaryPriorities" where "Id" = '${newPriority}'`) === 'f', rowText.replace(/\s+/g, ' '));

  await visit(ad.page, `/beneficiaries/${beneficiaryId}`);
  const pill = ad.page.getByTestId('profile-priority');
  await pill.waitFor();
  const drawerPrio = plainText(await ad.page.getByTestId('ben-priority').innerText()).trim();
  const drawerTypes = plainText(await ad.page.getByTestId('ben-case-types').innerText()).trim();
  proof.check('a deactivated priority is still shown on the beneficiary holding it (header pill + details), case types by name', (await pill.innerText()).trim() === `KPROOF-أولوية ${tag}` && drawerPrio.includes(`KPROOF-أولوية ${tag}`) && sentNames.every((n) => drawerTypes.includes(n)), `pill «${await pill.innerText()}», details «${drawerPrio}», case types «${drawerTypes}»`);
  await ad.page.getByRole('button', { name: 'تعديل', exact: true }).click();
  const editPrio = ad.page.getByTestId('family-info-form').getByLabel('الأولوية', { exact: true });
  const held = await editPrio.locator('option:checked').innerText();
  const [put] = await Promise.all([
    ad.page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/beneficiaries/${beneficiaryId}`),
    ad.page.getByRole('button', { name: 'حفظ', exact: true }).click(),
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
  await visit(sk.page, '/settings?s=ben-lookups');
  const skCards = await sk.page.getByTestId('priorities-card').count();
  proof.check('Storekeeper: no priorities card (no Settings.View)', skCards === 0, new URL(sk.page.url()).pathname + new URL(sk.page.url()).search);
  await proof.step(sk, 'settings refused', { allow403: false });
  await visit(sk.page, '/beneficiaries');
  await sk.page.locator('tr.ams-table-row').first().waitFor({ timeout: 10000 });
  const heads = (await sk.page.locator('thead th').allInnerTexts()).map((t) => t.trim());
  proof.check('Storekeeper list: «الأولوية» and «نوع الحالة» columns, no «+ إضافة أولوية»', heads.includes('الأولوية') && heads.includes('نوع الحالة') && (await sk.page.getByRole('button', { name: '+ إضافة أولوية' }).count()) === 0, heads.join(' | '));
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
  log(`tag ${tag}, beneficiary ${beneficiaryId}, priority ${newPriority}`);
  proof.finish();
}
