// RETIRED (NOAPP, review 2026-12-16): this proof drove the Monthly sponsorship screens (removed by SPN) and the Finance approve route; those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('spm-z.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// Linux cloud container only. SPM-Z (plan §9): the acceptance walk of «الكفالات بالشهر», steps 1-10, quoting what the screen
// shows at each step (Arabic text and numbers) into the log.
//   AMS_TEST_PASSWORD=… node e2e/cloud/spm-z.mjs
// Writes (BR-007: nothing deleted; synthetic KPROOF data only): two KPROOF-SPMZ needs-tree roots (one sponsorable, one
// sensitive sponsorable «علاج»), two KPROOF-SPMZ donors (A, B), on one KPROOF household: a 1,500 sponsorship line (UI), an
// urgent medical waiting line (API), two monthly sponsorships (A 1,200 - UI convert, B 300 - UI wizard), A's 2,000 payment
// (UI, approved through the API), an 800 balance credit for next month (UI), the Accountant's 50 payment to B (UI; rejected
// afterwards through the API so nothing stays pending).
// The dev role «SPM-DEV-SocialWorker» (owner revision S3, no Members.Health) is ensured through the API's
// scripts/spm/dev-role.mjs and signed in through the real /login form by its user name.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, plainText, Proof, visit, WEB_URL } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'spm-shots');
mkdirSync(SHOTS, { recursive: true });
const API_REPO = process.env.AMS_API_DIR ?? '/home/user/association_api';
const proof = new Proof('spm-z');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const psql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-tAc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } })
    .toString()
    .trim();
const num = (t) => Number((String(t ?? '').match(/-?[\d,]+(?:\.\d+)?/)?.[0] ?? '0').replace(/,/g, '')) || 0;
const r2 = (n) => Math.round(n * 100) / 100;
const txt = async (loc) => ((await loc.count()) ? plainText(await loc.first().innerText()).replace(/\s+/g, ' ').trim() : '');
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const quote = (step, s) => log(`  «${step}» screen: ${s}`);

/** The API with the page's own token. */
const api = (page, method, path, body) =>
  page.evaluate(
    async ({ method, path, body }) => {
      const t = (await window.__amsAccessToken());
      const r = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json; charset=utf-8' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await r.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = text;
      }
      return { status: r.status, total: Number(r.headers.get('X-Total-Count') ?? '0'), json };
    },
    { method, path, body },
  );

async function allWaiting(page) {
  const rows = [];
  for (let p = 1; p < 100; p++) {
    const r = await api(page, 'GET', `/api/finance/sponsorship-needs/waiting?page=${p}&pageSize=100`);
    if (r.status !== 200) return { status: r.status, rows };
    rows.push(...(r.json ?? []));
    if (rows.length >= r.total || !(r.json ?? []).length) break;
  }
  return { status: 200, rows };
}

/** Signs in a user by name through the real /login form (the dev role user is not one of login.mjs's ROLES). */
async function loginUser(browser, userName, label, { viewport = { width: 1440, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, locale: 'ar-EG' });
  const page = await context.newPage();
  const net = [];
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (url.pathname.startsWith('/api/')) net.push({ method: res.request().method(), path: url.pathname + url.search, status: res.status() });
  });
  await page.goto(`${WEB_URL}/login`);
  await page.getByLabel('اسم المستخدم أو البريد الإلكتروني').fill(userName);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(process.env.AMS_TEST_PASSWORD);
  for (let attempt = 1; ; attempt++) {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'دخول' }).click(),
    ]);
    if (res.status() === 429 && attempt <= 5) {
      log(`${label}: login rate limited; waiting 61s`);
      await sleep(61000);
      continue;
    }
    if (res.status() !== 200) throw new Error(`${label}: login -> ${res.status()}`);
    break;
  }
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
  if (page.url().includes('/change-password')) throw new Error(`${label}: must change password`);
  await page.waitForLoadState('networkidle');
  return { context, page, net, role: label };
}

async function findCard(page, name) {
  const search = page.getByTestId('spm-search');
  await search.waitFor({ timeout: 15000 });
  if ((await search.inputValue()) !== name)
    await Promise.all([page.waitForResponse((r) => r.url().includes('/api/finance/sponsorships/month/sponsors') && r.url().includes('search=')), search.fill(name)]);
  await sleep(400);
  const card = page.locator('[data-testid="spm-card"]', { hasText: name }).first();
  await card.waitFor({ timeout: 15000 });
  return card;
}
const cardFigs = async (card) => ({
  required: num(await card.locator('[data-fig="required"]').innerText()),
  households: num(await card.locator('[data-fig="households"]').innerText()),
  paid: num(await card.locator('[data-fig="paid"]').innerText()),
  remaining: num(await card.locator('[data-fig="remaining"]').innerText()),
  balance: num(await card.locator('.spm-sponsor__bal b').innerText()),
  text: await txt(card),
});
const uiKpis = async (page) => {
  const out = {};
  for (const k of ['required', 'available', 'remaining', 'with', 'without']) out[k] = num(await page.locator(`[data-kpi="${k}"] .spm-kpi__num`).innerText());
  out.text = await txt(page.getByTestId('spm-kpis'));
  return out;
};
const detailsKpis = async (dlg) => {
  const out = {};
  for (const k of ['required', 'households', 'paid', 'remaining', 'balance']) out[k] = num(await dlg.locator(`[data-kpi="${k}"] .spm-kpi__num`).innerText());
  return out;
};
async function pickSupplier(page, scope, name) {
  const combo = scope.getByRole('combobox').first();
  await combo.fill(name);
  await page.getByRole('option', { name }).first().click({ timeout: 15000 });
}

// ─── fixtures (psql reads) ──────────────────────────────────────────────────────────────────────────────────────────
const family = psql(`
  with recursive tree as (select "Id", "Id" root from ben."NeedCategories" where "ParentId" is null
    union all select c."Id", t.root from ben."NeedCategories" c join tree t on c."ParentId" = t."Id")
  select f."Id" || '|' || f."FamilyNumber" || '|' || f."NameAr" from ben."Families" f
  where f."NameAr" like 'KPROOF-%' and f."Status" = 1 and f."MergedIntoId" is null and f."IsActive"
    and exists (select 1 from ben."Beneficiaries" b where b."FamilyId" = f."Id" and b."IsHead" and b."Status" = 1)
    and not exists (select 1 from fin."Sponsorships" s where s."FamilyId" = f."Id" and s."Status" in (1, 2, 3))
    and not exists (select 1 from ben."Needs" n join ben."NeedLines" l on l."NeedId" = n."Id" join tree t on t."Id" = l."CategoryId"
      join ben."NeedCategories" r on r."Id" = t.root where n."FamilyId" = f."Id" and r."IsSponsorable" and l."Status" <> 5)
  order by f."FamilyNumber" desc limit 1`);
const [familyId, familyNumber, familyName] = family.split('|');
const account = psql(`select "Id" from fin."FinancialAccounts" where "IsActive" and "NameAr" like 'KPROOF-BS خزينة%' limit 1`);
const today = psql(`select to_char((now() at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD')`);
const curMonth = `${today.slice(0, 7)}-01`;
const nextMonth = (() => {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
})();
const day21 = `${today.slice(0, 7)}-21`;
// A legacy sponsorship WITH installments: a model-1 Draft has none and rightly shows «يُولَّد الجدول عند تفعيل الكفالة».
const legacyId = psql(`select s."Id" from fin."Sponsorships" s where s."Model" = 1
  and exists (select 1 from fin."SponsorshipInstallments" i where i."SponsorshipId" = s."Id") order by s."CreatedAtUtc" limit 1`);
if (!familyId || !account || !legacyId) throw new Error(`fixtures missing: family ${familyId || '-'} account ${account || '-'} legacy ${legacyId || '-'}`);
const catName = `KPROOF-SPMZ كفالة ${tag}`;
const medName = `KPROOF-SPMZ علاج ${tag}`;
const nameA = `KPROOF-SPMZ كافل A ${tag}`;
const nameB = `KPROOF-SPMZ كافل B ${tag}`;
log(`household ${familyNumber} «${familyName}» (${familyId}), today ${today}, tag ${tag}`);

// The dev role (owner revision S3), runtime-only.
const devOut = execFileSync(process.execPath, ['scripts/spm/dev-role.mjs'], {
  cwd: API_REPO,
  env: { ...process.env, AMS_KPROOF_DB: 'ams_modular', AMS_KPROOF_CONFIRM: 'ams_modular' },
}).toString();
const devUser = devOut.match(/dev role user: (\S+)/)?.[1];
if (!devUser) throw new Error('dev role user not printed');
log(`dev role user ${devUser}`);

const browser = await launch();
const created = {};
try {
  const s = await login(browser, 'Admin');
  const P = s.page;
  await visit(P, '/home');

  // Fixtures through the API: the two roots, the donors, the urgent medical waiting line on the household (it puts the
  // household in «بلا كافل» before step 1 - so step 3's −1 is measured against "before step 1").
  const root = await api(P, 'POST', '/api/need-categories', {
    parentId: null, nameAr: catName, target: 'Family', isSensitive: false, minAge: null, socialStatusIds: null, isSelectable: true, defaultUnit: null, defaultUnitCost: null, sortOrder: null, isSponsorable: true,
  });
  const med = await api(P, 'POST', '/api/need-categories', {
    parentId: null, nameAr: medName, target: 'Family', isSensitive: true, minAge: null, socialStatusIds: null, isSelectable: true, defaultUnit: null, defaultUnitCost: null, sortOrder: null, isSponsorable: true,
  });
  proof.check('fixture: sponsorable root + sensitive sponsorable root «علاج»', root.status === 201 && med.status === 201, `${root.status}/${med.status} ${JSON.stringify(med.json).slice(0, 120)}`);
  const rootId = root.json?.id;
  const medId = med.json?.id;
  const supA = await api(P, 'POST', '/api/suppliers', { nameAr: nameA, supplierType: 'DonorIndividual', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: null });
  const supB = await api(P, 'POST', '/api/suppliers', { nameAr: nameB, supplierType: 'DonorIndividual', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: null });
  const A = supA.json?.id;
  const B = supB.json?.id;
  proof.check('fixture: donors A and B', supA.status === 201 && supB.status === 201, `${supA.status}/${supB.status}`);
  const medLine = await api(P, 'POST', `/api/families/${familyId}/sponsorship-needs`, { categoryId: medId, beneficiaryId: null, monthlyAmount: 500, priority: 'Urgent' });
  proof.check('fixture: urgent medical waiting line on the household', medLine.status === 201, `${medLine.status} ${JSON.stringify(medLine.json).slice(0, 160)}`);
  Object.assign(created, { rootId, medId, A, B, medLineId: medLine.json?.lineId });

  // ═══ before step 1 ═══
  const dash0 = (await api(P, 'GET', '/api/finance/sponsorships/month')).json;
  log(`before step 1: API month ${dash0.monthAr} with ${dash0.householdsWithSponsors} without ${dash0.householdsWithoutSponsor} available ${dash0.available}`);

  // ═══ 1. household → «+ بند كفالة» 1,500 → «تحويل إلى كفالة» → A, 1,200 ═══
  await visit(P, `/beneficiaries/${familyId}/needs`);
  const section = P.getByTestId('sponsorship-needs');
  await section.waitFor({ timeout: 15000 });
  await section.getByTestId('spn-add').locator('button').first().click();
  const addDlg = P.getByTestId('spn-add-dialog');
  await addDlg.getByTestId('spn-category').locator('select').selectOption(rootId);
  await addDlg.getByTestId('spn-amount').locator('input').fill('1500');
  const [addRes] = await Promise.all([
    P.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/families\/[^/]+\/sponsorship-needs$/.test(new URL(r.url()).pathname)),
    addDlg.getByTestId('dialog-save').locator('button').first().click(),
  ]);
  const lineId = (await addRes.json()).lineId;
  created.lineId = lineId;
  await P.getByTestId(`spn-status-${lineId}`).waitFor({ timeout: 10000 });
  const s1status0 = await txt(P.getByTestId(`spn-status-${lineId}`));
  quote('1 add', `${await txt(P.getByTestId(`spn-card-${lineId}`))}`);
  proof.check('1 Admin: «+ بند كفالة» 1,500 saved «انتظار»', addRes.status() === 201 && s1status0 === 'انتظار', `${addRes.status()} ${s1status0}`);
  // KPIs right after the line was saved (the household already counted «بلا كافل» thanks to the medical line).
  const dashLine = (await api(P, 'GET', '/api/finance/sponsorships/month')).json;
  await P.getByTestId(`spn-convert-${lineId}`).locator('button').first().click();
  await P.waitForURL((u) => u.pathname === '/finance/sponsorships', { timeout: 10000 });
  const cq = new URL(P.url()).searchParams;
  proof.check('1 Admin: «تحويل إلى كفالة» → Finance dashboard preset (?tab=dashboard&convert=&familyId=)', cq.get('tab') === 'dashboard' && cq.get('convert') === lineId && cq.get('familyId') === familyId, P.url());
  const cd = P.getByTestId('spm-convert-dialog');
  await cd.getByTestId('spm-convert-summary').waitFor({ timeout: 15000 });
  await sleep(500);
  quote('1 convert summary', await txt(cd.getByTestId('spm-convert-summary')));
  await pickSupplier(P, cd, nameA);
  await cd.locator('[data-option="other"]').click();
  await cd.getByTestId('spm-convert-other').locator('input').fill('1200');
  const markOn = await cd.getByTestId('spm-convert-mark').isChecked();
  await P.screenshot({ path: join(SHOTS, 'z-1-convert.png') });
  const [convRes] = await Promise.all([
    P.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/finance/sponsorships'),
    cd.getByTestId('dialog-save').locator('button').click(),
  ]);
  const conv = await convRes.json().catch(() => ({}));
  const convBody = JSON.parse(convRes.request().postData() ?? '{}');
  created.spnA = conv.number;
  proof.check('1 Admin: convert → 201, model 2, A, 1,200, needLineId, mark «مكفول» ticked', convRes.status() === 201 && convBody.model === 2 && convBody.sponsorSupplierId === A && convBody.monthlyAmount === 1200 && convBody.needLineId === lineId && markOn && convBody.markNeedSponsored === true, `${convRes.status()} ${conv.number}`);
  await proof.step(s, '1 convert');
  // Back on the household: the status arrives through the outbox (wait/reload ≤ ~10 s).
  let covered1 = '';
  let status1 = '';
  for (let i = 0; i < 6; i++) {
    await visit(P, `/beneficiaries/${familyId}/needs`);
    await P.getByTestId(`spn-card-${lineId}`).waitFor({ timeout: 15000 });
    covered1 = await txt(P.getByTestId(`spn-covered-${lineId}`));
    status1 = await txt(P.getByTestId(`spn-status-${lineId}`));
    if (status1 === 'مكفول') break;
    await sleep(2000);
  }
  quote('1 household line', await txt(P.getByTestId(`spn-card-${lineId}`)));
  const c1 = covered1.match(/[\d,]+\.\d+/g)?.map(num) ?? [];
  proof.check('1 Admin: the line reads «مغطّى 1,200 من 1,500» and «مكفول»', c1[0] === 1200 && c1[1] === 1500 && status1 === 'مكفول', `«${covered1}» «${status1}»`);
  await P.screenshot({ path: join(SHOTS, 'z-1-household.png'), fullPage: true });
  await proof.step(s, '1 household after convert');

  // ═══ 2. dashboard → «+ إضافة مستفيد لكافل» → B → same household → «غير مغطّى 300» → keep → 100 % ═══
  await visit(P, '/finance/sponsorships?tab=dashboard');
  await P.getByTestId('spm-head-add').locator('button').click();
  const wz = P.getByTestId('spm-add-wizard');
  await wz.waitFor();
  await pickSupplier(P, wz, nameB);
  await Promise.all([
    P.waitForResponse((r) => r.url().includes('/api/finance/lookups/beneficiaries') && r.url().includes('search=')),
    wz.getByTestId('spm-wiz-search').fill(familyNumber),
  ]);
  const result = wz.locator('[data-testid="spm-wiz-result"]', { hasText: familyNumber }).first();
  await result.waitFor({ timeout: 15000 });
  await sleep(500);
  quote('2 search result', await txt(result));
  await result.click();
  await wz.getByTestId('wizard-next').locator('button').click();
  const lineOpt = wz.locator(`[data-line="${lineId}"]`);
  await lineOpt.waitFor({ timeout: 15000 });
  if ((await lineOpt.getAttribute('aria-checked')) !== 'true') await lineOpt.click();
  await sleep(400);
  const optText = await txt(lineOpt);
  quote('2 step 2 line', optText);
  const amountOn = await txt(wz.getByTestId('spm-wiz-amount').locator('[aria-checked="true"]'));
  quote('2 step 2 amount (default)', amountOn);
  const unc = optText.match(/غير مغطّى\s*([\d,]+\.\d+)/)?.[1];
  proof.check('2 Admin: step 2 shows «غير مغطّى 300» on the line; default amount = 300', num(unc) === 300 && num(amountOn) === 300, `«${optText}» / «${amountOn}»`);
  await P.screenshot({ path: join(SHOTS, 'z-2-wizard-step2.png') });
  await wz.getByTestId('wizard-next').locator('button').click();
  await wz.getByTestId('spm-wiz-review').waitFor();
  quote('2 review', await txt(wz.getByTestId('spm-wiz-review')));
  const [wres] = await Promise.all([
    P.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/finance/sponsorships'),
    wz.getByTestId('wizard-save').locator('button').click(),
  ]);
  const wb = await wres.json().catch(() => ({}));
  const wBody = JSON.parse(wres.request().postData() ?? '{}');
  created.spnB = wb.number;
  proof.check('2 Admin: wizard save → 201 (B, 300, the same line)', wres.status() === 201 && wBody.sponsorSupplierId === B && wBody.monthlyAmount === 300 && wBody.needLineId === lineId, `${wres.status()} ${wb.number}`);
  await proof.step(s, '2 wizard');
  let covered2 = '';
  for (let i = 0; i < 5; i++) {
    await visit(P, `/beneficiaries/${familyId}/needs`);
    await P.getByTestId(`spn-card-${lineId}`).waitFor({ timeout: 15000 });
    covered2 = await txt(P.getByTestId(`spn-covered-${lineId}`).locator('xpath=..'));
    if (covered2.includes('100%')) break;
    await sleep(1500);
  }
  quote('2 household line', covered2);
  const c2 = covered2.match(/[\d,]+\.\d+/g)?.map(num) ?? [];
  proof.check('2 Admin: the line reads «مغطّى 1,500 من 1,500» 100%', c2[0] === 1500 && c2[1] === 1500 && covered2.includes('100%'), covered2);

  // ═══ 3. dashboard KPIs vs before step 1; the line left «احتياجات بانتظار كافل» ═══
  await visit(P, '/finance/sponsorships?tab=dashboard');
  await P.getByTestId('spm-kpis').waitFor({ timeout: 15000 });
  const dash3 = (await api(P, 'GET', '/api/finance/sponsorships/month')).json;
  const k3 = await uiKpis(P);
  quote('3 KPIs', k3.text);
  log(`  before step 1: with ${dash0.householdsWithSponsors} / without ${dash0.householdsWithoutSponsor}; after the line: without ${dashLine.householdsWithoutSponsor}; now: with ${dash3.householdsWithSponsors} / without ${dash3.householdsWithoutSponsor}`);
  proof.check('3 Admin: «مستفيدون لهم كفلاء» +1 vs before step 1 (UI = API)', dash3.householdsWithSponsors === dash0.householdsWithSponsors + 1 && k3.with === dash3.householdsWithSponsors, `${dash0.householdsWithSponsors} → ${dash3.householdsWithSponsors} (ui ${k3.with})`);
  proof.check('3 Admin: «مستفيدون بلا كافل» −1 vs before step 1 (UI = API)', dash3.householdsWithoutSponsor === dash0.householdsWithoutSponsor - 1 && k3.without === dash3.householdsWithoutSponsor, `${dash0.householdsWithoutSponsor} → ${dash3.householdsWithoutSponsor} (ui ${k3.without})`);
  const w3 = await allWaiting(P);
  const waitText = await txt(P.getByTestId('spm-waiting'));
  proof.check('3 Admin: the line is not in «احتياجات بانتظار كافل» (API all pages + screen)', !w3.rows.some((r) => r.lineId === lineId) && !waitText.includes(catName), `${w3.rows.length} waiting rows`);
  proof.check('3 Admin (control): the urgent medical line IS in the waiting list for Admin (Health)', w3.rows.some((r) => r.lineId === created.medLineId) && waitText.includes(medName));
  await P.screenshot({ path: join(SHOTS, 'z-3-dashboard.png'), fullPage: true });
  await proof.step(s, '3 dashboard');

  // ═══ 4. A pays 2,000: 1,200 for the month, 800 to the balance ═══
  await P.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  let cardA = await findCard(P, nameA);
  const before4 = await cardFigs(cardA);
  quote('4 card A before', before4.text);
  const dashBeforePay = (await api(P, 'GET', '/api/finance/sponsorships/month')).json;
  await cardA.getByTestId('spm-card-pay').locator('button').click();
  const pd = P.getByTestId('spm-payment-dialog');
  await pd.waitFor();
  await sleep(800);
  await pd.getByTestId('spm-pay-amount').locator('input').fill('2000');
  await pd.getByTestId('spm-pay-account').locator('select').selectOption(account);
  const refInput = pd.getByLabel('المرجع');
  if (await refInput.count()) await refInput.first().fill(`KPROOF-SPMZ-${tag}`);
  await sleep(400);
  const monthPart = Number(await pd.getByTestId('spm-pay-month-amount').locator('input').inputValue());
  const live = await txt(pd.getByTestId('spm-pay-live'));
  quote('4 payment summary', await txt(pd.getByTestId('spm-payment-summary')));
  quote('4 live line', live);
  proof.check('4 Admin: month part defaults to 1,200; live line «… · يُضاف للرصيد: 800.00»', monthPart === 1200 && live.includes('يُضاف للرصيد') && live.includes('800.00'), `${monthPart} «${live}»`);
  await P.screenshot({ path: join(SHOTS, 'z-4-payment.png') });
  const [payRes] = await Promise.all([
    P.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/finance/sponsors/${A}/payments`)),
    pd.getByTestId('dialog-save').locator('button').click(),
  ]);
  const pay = await payRes.json().catch(() => ({}));
  const payBody = JSON.parse(payRes.request().postData() ?? '{}');
  created.paymentTx = pay.transactionId;
  proof.check('4 Admin: «تسجيل دفعة» → 201 (2,000, 1,200 for the month)', payRes.status() === 201 && payBody.amount === 2000 && payBody.monthAmount === 1200 && payBody.month === curMonth, `${payRes.status()} ${JSON.stringify(payBody).slice(0, 200)}`);
  await sleep(1200);
  cardA = await findCard(P, nameA);
  const pending4 = await cardFigs(cardA);
  const pendTxt = await txt(cardA.getByTestId('spm-pending'));
  quote('4 card A pending', pending4.text);
  proof.check('4 Admin: before approval the card shows «قيد الاعتماد 2,000» and paid unchanged (0)', pendTxt.includes('قيد الاعتماد') && num(pendTxt) === 2000 && pending4.paid === before4.paid && pending4.paid === 0, `«${pendTxt}» paid ${pending4.paid}`);
  let appr = await api(P, 'POST', `/api/finance/transactions/${pay.transactionId}/approve`, {});
  let approver = 'Admin';
  if (appr.status !== 200 && appr.status !== 204) {
    log(`self-approval refused (${appr.status}); approving as FinanceManager`);
    const fm = await login(browser, 'FinanceManager');
    appr = await api(fm.page, 'POST', `/api/finance/transactions/${pay.transactionId}/approve`, {});
    approver = 'FinanceManager';
    await fm.context.close();
  }
  proof.check(`4 ${approver}: payment approved through the API`, appr.status === 200 || appr.status === 204, String(appr.status));
  await visit(P, '/finance/sponsorships?tab=dashboard');
  await P.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  cardA = await findCard(P, nameA);
  const after4 = await cardFigs(cardA);
  quote('4 card A approved', after4.text);
  proof.check('4 Admin: card A المطلوب 1,200 · المدفوع 1,200 · المتبقي 0 · الرصيد 800', after4.required === 1200 && after4.paid === 1200 && after4.remaining === 0 && after4.balance === 800, JSON.stringify({ ...after4, text: undefined }));
  const dash4 = (await api(P, 'GET', '/api/finance/sponsorships/month')).json;
  const k4 = await uiKpis(P);
  quote('4 KPIs', k4.text);
  proof.check('4 Admin: «المتاح» +2,000 (API, and the KPI on screen = API)', r2(dash4.available - dashBeforePay.available) === 2000 && k4.available === dash4.available, `${dashBeforePay.available} → ${dash4.available} (ui ${k4.available})`);
  await P.screenshot({ path: join(SHOTS, 'z-4-card-approved.png'), fullPage: true });
  await proof.step(s, '4 payment approved');

  // ═══ 5. the 21st rule (real clock - API Development-only ?today=) ═══
  const a21 = (await api(P, 'GET', `/api/finance/sponsors/${A}/month?today=${day21}`)).json?.sponsor;
  const b21 = (await api(P, 'GET', `/api/finance/sponsors/${B}/month?today=${day21}`)).json?.sponsor;
  const d21 = (await api(P, 'GET', `/api/finance/sponsorships/month?today=${day21}`)).json;
  log(`  5 A@21: ${a21?.monthKind} ${a21?.monthAr} «${a21?.reasonAr}» paidMonth «${a21?.paidMonthAr}»`);
  log(`  5 B@21: ${b21?.monthKind} ${b21?.monthAr} «${b21?.reasonAr}»`);
  log(`  5 dashboard@21: ${d21?.kind} ${d21?.monthAr} «${d21?.reasonAr}»`);
  proof.check('5 Admin (API ?today=21): A (paid) → Next, next month, reason «يُعرض …»', a21?.monthKind === 'Next' && a21?.month === nextMonth && a21?.reasonAr?.startsWith('يُعرض'), `${a21?.monthKind} ${a21?.month}`);
  proof.check('5 Admin (API ?today=21): B (unpaid) → Stay, current month, reason «يبقى …»', b21?.monthKind === 'Stay' && b21?.month === curMonth && b21?.reasonAr?.startsWith('يبقى'), `${b21?.monthKind} ${b21?.month}`);
  proof.check('5 Admin (API ?today=21): dashboard Stay (someone unpaid), reason «يبقى …»', d21?.kind === 'Stay' && d21?.month === curMonth && d21?.reasonAr?.startsWith('يبقى'), `${d21?.kind} ${d21?.month}`);

  // ═══ 6. «خصم من الرصيد» 800 for next month on A ═══
  await Promise.all([P.waitForResponse((r) => r.url().includes('/api/finance/sponsorships/month?') && r.url().includes('month=')), P.getByTestId('spm-next').click()]);
  await sleep(800);
  quote('6 month bar (manual)', await txt(P.getByTestId('spm-monthbar')));
  cardA = await findCard(P, nameA);
  quote('6 card A next month before', (await cardFigs(cardA)).text);
  await cardA.getByTestId('spm-card-details').locator('button').click();
  let det = P.getByTestId('spm-details');
  await det.getByTestId('spm-details-body').waitFor({ timeout: 15000 });
  await det.getByTestId('spm-details-balance').locator('button').click();
  const bd = P.getByTestId('spm-balance-dialog');
  await bd.waitFor();
  await sleep(800);
  const balMonth = await txt(bd.getByTestId('spm-bal-month'));
  const balDefault = Number(await bd.getByTestId('spm-bal-amount').locator('input').inputValue());
  quote('6 balance dialog', await txt(bd));
  if (balDefault !== 800) await bd.getByTestId('spm-bal-amount').locator('input').fill('800');
  const [balRes] = await Promise.all([
    P.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/finance/sponsors/${A}/apply-balance`)),
    bd.getByTestId('dialog-save').locator('button').click(),
  ]);
  const balBody = JSON.parse(balRes.request().postData() ?? '{}');
  created.creditId = (await balRes.json().catch(() => ({}))).id;
  proof.check('6 Admin: «خصم من الرصيد» 800 for next month → 201 (default 800)', balRes.status() === 201 && balBody.month === nextMonth && balBody.amount === 800 && balDefault === 800, `${balRes.status()} ${JSON.stringify(balBody)} month field «${balMonth}»`);
  await sleep(1000);
  await visit(P, `/finance/sponsorships?tab=dashboard&sponsor=${A}`);
  // the details preset opens for the shown (current) month; switch the dashboard to next month and open A's details.
  if (await P.getByTestId('spm-details').count()) {
    await P.keyboard.press('Escape');
    await sleep(400);
  }
  await Promise.all([P.waitForResponse((r) => r.url().includes('/api/finance/sponsorships/month?') && r.url().includes('month=')), P.getByTestId('spm-next').click()]);
  await sleep(800);
  cardA = await findCard(P, nameA);
  const a6card = await cardFigs(cardA);
  quote('6 card A next month after', a6card.text);
  await cardA.getByTestId('spm-card-details').locator('button').click();
  det = P.getByTestId('spm-details');
  await det.getByTestId('spm-details-body').waitFor({ timeout: 15000 });
  const a6 = await detailsKpis(det);
  quote('6 details A next month', (await txt(det.getByTestId('spm-details-body'))).slice(0, 400));
  proof.check('6 Admin: A next month المدفوع 800, المتبقي 400 (card and details)', a6card.paid === 800 && a6card.remaining === 400 && a6.paid === 800 && a6.remaining === 400, JSON.stringify(a6));
  await P.screenshot({ path: join(SHOTS, 'z-6-details-next.png') });
  await P.keyboard.press('Escape');
  await sleep(400);
  await proof.step(s, '6 apply balance');

  // ═══ 7. «التفاصيل» on A (current month) = the card; households total = المطلوب ═══
  await visit(P, '/finance/sponsorships?tab=dashboard');
  await P.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  cardA = await findCard(P, nameA);
  const c7 = await cardFigs(cardA);
  await cardA.getByTestId('spm-card-details').locator('button').click();
  det = P.getByTestId('spm-details');
  await det.getByTestId('spm-details-body').waitFor({ timeout: 15000 });
  await sleep(500);
  const d7 = await detailsKpis(det);
  const totalLine = await txt(det.locator('.spmd-total'));
  const hhText = await txt(det.locator('section[aria-label="المستفيدون"]'));
  quote('7 details A', (await txt(det.getByTestId('spm-details-body'))).slice(0, 600));
  proof.check('7 Admin: details = card (المطلوب/المستفيدون/المدفوع/المتبقي/الرصيد)', d7.required === c7.required && d7.households === c7.households && d7.paid === c7.paid && d7.remaining === c7.remaining && d7.balance === c7.balance, `${JSON.stringify(d7)} vs ${JSON.stringify({ ...c7, text: undefined })}`);
  proof.check('7 Admin: households table «الإجمالي» = المطلوب (1,200), the household listed', num(totalLine) === d7.required && d7.required === 1200 && hhText.includes(familyNumber), `«${totalLine}»`);
  await P.screenshot({ path: join(SHOTS, 'z-7-details.png') });
  await P.keyboard.press('Escape');
  await proof.step(s, '7 details');

  // ═══ 8. roles ═══
  // Accountant: the dashboard + a payment.
  const acc = await login(browser, 'Accountant');
  await visit(acc.page, '/finance/sponsorships?tab=dashboard');
  await acc.page.getByTestId('spm-kpis').waitFor({ timeout: 15000 });
  quote('8 Accountant KPIs', await txt(acc.page.getByTestId('spm-kpis')));
  await acc.page.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  const cardBacc = await findCard(acc.page, nameB);
  await cardBacc.getByTestId('spm-card-pay').locator('button').click();
  const pdAcc = acc.page.getByTestId('spm-payment-dialog');
  await pdAcc.waitFor();
  await sleep(800);
  await pdAcc.getByTestId('spm-pay-amount').locator('input').fill('50');
  await pdAcc.getByTestId('spm-pay-account').locator('select').selectOption(account);
  const refAcc = pdAcc.getByLabel('المرجع');
  if (await refAcc.count()) await refAcc.first().fill(`KPROOF-SPMZ-ACC-${tag}`);
  await sleep(300);
  const [accRes] = await Promise.all([
    acc.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/finance/sponsors/${B}/payments`)),
    pdAcc.getByTestId('dialog-save').locator('button').click(),
  ]);
  const accPay = await accRes.json().catch(() => ({}));
  proof.check('8 Accountant: sees «لوحة الكفالات» and records a payment (201)', accRes.status() === 201, String(accRes.status()));
  await proof.step(acc, '8 accountant dashboard + payment');
  await acc.context.close();
  if (accPay.transactionId) {
    const rej = await api(P, 'POST', `/api/finance/transactions/${accPay.transactionId}/reject`, { reason: 'KPROOF-SPMZ دفعة اختبار' });
    log(`  the Accountant's 50 payment rejected by Admin (cleanup, no delete): ${rej.status}`);
    created.accPaymentTx = accPay.transactionId;
  }

  // Dev social worker (no Members.Health): household needs; no medical name in the waiting lists.
  const dev = await loginUser(browser, devUser, 'SPM-DEV-SocialWorker');
  await visit(dev.page, `/beneficiaries/${familyId}/needs`);
  await dev.page.getByTestId('sponsorship-needs').waitFor({ timeout: 15000 });
  const devNeeds = await txt(dev.page.getByTestId('sponsorship-needs'));
  quote('8 dev «بنود الكفالة»', devNeeds.slice(0, 300));
  proof.check('8 dev social worker: sees the household «بنود الكفالة» (the 1,500 line), no medical name', devNeeds.includes(catName) && !devNeeds.includes(medName) && !devNeeds.includes('علاج'), devNeeds.slice(0, 200));
  await proof.step(dev, '8 dev household needs');
  await visit(dev.page, '/finance/sponsorships?tab=dashboard');
  await dev.page.getByTestId('spm-waiting').waitFor({ timeout: 15000 });
  await sleep(800);
  const devWaitUi = await txt(dev.page.getByTestId('spm-waiting'));
  const devWait = await allWaiting(dev.page);
  quote('8 dev waiting list (page 1)', devWaitUi.slice(0, 300));
  proof.check(
    '8 dev social worker: no medical category name in «احتياجات بانتظار كافل» (screen + API every page)',
    devWait.status === 200 && !devWait.rows.some((r) => r.lineId === created.medLineId || String(r.categoryNameAr ?? '').includes(medName)) && !devWaitUi.includes(medName),
    `${devWait.status}, ${devWait.rows.length} rows`,
  );
  const devBody = await dev.page.evaluate(() => document.body.innerText);
  proof.check('8 dev social worker: «علاج» name nowhere on the dashboard', !devBody.includes(medName));
  await proof.step(dev, '8 dev dashboard');
  await dev.context.close();

  // Storekeeper: no «لوحة الكفالات»; the sponsors list without money.
  const sk = await login(browser, 'Storekeeper');
  await sk.page.goto(`${WEB_URL}/finance/sponsorships?tab=dashboard`);
  await sk.page.waitForLoadState('networkidle');
  await sleep(800);
  const skUrl = new URL(sk.page.url()).pathname;
  const skDash = await sk.page.getByTestId('sponsorship-dashboard').count();
  quote('8 Storekeeper URL', `${skUrl} ${(await txt(sk.page.locator('main'))).slice(0, 120)}`);
  proof.check('8 Storekeeper: no «لوحة الكفالات» (redirected / not authorized)', skDash === 0 && skUrl !== '/finance/sponsorships', skUrl);
  await visit(sk.page, '/sponsors');
  await sk.page.getByTestId('sponsors-table').waitFor({ timeout: 15000 }).catch(() => {});
  await sleep(800);
  const skList = await txt(sk.page.locator('main'));
  quote('8 Storekeeper sponsors list', skList.slice(0, 300));
  const moneyCalls = sk.net.filter((c) => c.path.includes('/sponsorships/month'));
  proof.check('8 Storekeeper: the sponsors list shows no money (no «ج.م.»)', !skList.includes('ج.م.') && skList.length > 0, skList.slice(0, 150));
  proof.check('8 Storekeeper: no monthly money read was called', moneyCalls.length === 0, moneyCalls.map((c) => c.path).join(','));
  await proof.step(sk, '8 storekeeper sponsors list', { allow403: false });
  await sk.context.close();

  // ═══ 9. a legacy (model 1) sponsorship opens read-only ═══
  await visit(P, `/finance/sponsorships/${legacyId}`);
  await P.getByRole('tab', { name: 'جدول الشهور' }).first().click({ timeout: 15000 });
  await sleep(800);
  const grid = (await P.getByTestId('month-grid').count()) + (await P.getByTestId('schedule').count());
  const legacyText = await txt(P.locator('main'));
  quote('9 legacy sponsorship', legacyText.slice(0, 300));
  const monthActions = (await P.getByTestId('spm-amend').count()) + (await P.getByTestId('spm-pause').count()) + (await P.getByTestId('spm-end').count()) + (await P.getByTestId('spm-resume').count());
  await P.getByRole('tab', { name: 'الكفالة' }).first().click();
  await sleep(500);
  const monthActionsInfo = (await P.getByTestId('spm-amend').count()) + (await P.getByTestId('spm-pause').count()) + (await P.getByTestId('spm-end').count()) + (await P.getByTestId('spm-resume').count());
  proof.check('9 Admin: legacy model-1 sponsorship renders its installments (month grid) with no month actions', grid > 0 && monthActions === 0 && monthActionsInfo === 0, `grid ${grid}, month actions ${monthActions}/${monthActionsInfo}`);
  await P.screenshot({ path: join(SHOTS, 'z-9-legacy.png'), fullPage: true });
  await proof.step(s, '9 legacy sponsorship');

  // ═══ 10. phone 390 ═══
  await P.setViewportSize({ width: 390, height: 844 });
  await visit(P, '/finance/sponsorships?tab=dashboard');
  await P.getByTestId('spm-view').locator('[data-segment="cards"]').click();
  await P.locator('[data-testid="spm-card"]').first().waitFor({ timeout: 15000 });
  await sleep(600);
  const boxes = await P.locator('[data-testid="spm-card"]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), y: Math.round(r.y) }; }));
  const sameW = boxes.every((b) => Math.abs(b.w - boxes[0].w) <= 1);
  const oneCol = boxes.every((b) => Math.abs(b.x - boxes[0].x) <= 1) && new Set(boxes.map((b) => b.y)).size === boxes.length;
  const o1 = await overflow(P);
  log(`  10 cards @390: ${boxes.length} cards, widths ${[...new Set(boxes.map((b) => b.w))].join('/')}, x ${[...new Set(boxes.map((b) => b.x))].join('/')}`);
  proof.check('10 @390: dashboard one card per row, equal widths, no horizontal scroll', boxes.length > 0 && sameW && oneCol && o1 <= 0, `${boxes.length} cards, overflow ${o1}`);
  await P.screenshot({ path: join(SHOTS, 'z-10-dashboard-390.png'), fullPage: true });
  cardA = await findCard(P, nameA);
  await cardA.getByTestId('spm-card-details').locator('button').click();
  det = P.getByTestId('spm-details');
  await det.getByTestId('spm-details-body').waitFor({ timeout: 15000 });
  await sleep(600);
  const dBox = await det.first().evaluate((e) => {
    const el = e.closest('dialog, [role="dialog"]') ?? e;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight };
  });
  const o2 = await overflow(P);
  log(`  10 details @390: ${JSON.stringify(dBox)}`);
  proof.check('10 @390: «التفاصيل» full width (bottom sheet), no horizontal scroll', dBox.w >= dBox.vw - 2 && o2 <= 0, `${JSON.stringify(dBox)} overflow ${o2}`);
  await P.screenshot({ path: join(SHOTS, 'z-10-details-390.png') });
  await P.keyboard.press('Escape');
  await sleep(400);
  await P.getByTestId('spm-head-add').locator('button').click();
  const wz10 = P.getByTestId('spm-add-wizard');
  await wz10.waitFor();
  await sleep(600);
  const wBox = await wz10.first().evaluate((e) => {
    const el = e.closest('dialog, [role="dialog"]') ?? e;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight };
  });
  const o3 = await overflow(P);
  log(`  10 wizard @390: ${JSON.stringify(wBox)}`);
  proof.check('10 @390: the wizard is full screen, no horizontal scroll', wBox.w >= wBox.vw - 2 && wBox.h >= wBox.vh * 0.9 && o3 <= 0, `${JSON.stringify(wBox)} overflow ${o3}`);
  await P.screenshot({ path: join(SHOTS, 'z-10-wizard-390.png') });
  await P.keyboard.press('Escape');
  await proof.step(s, '10 phone 390');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  log(`data created: ${JSON.stringify({ familyId, familyNumber, catName, medName, nameA, nameB, ...created })}`);
  await browser.close();
  proof.finish();
}
