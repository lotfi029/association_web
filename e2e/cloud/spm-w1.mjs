// Linux cloud container only. SPM-W1 (UI spec §5; plan §3.1-§3.3): the four monthly forms of «لوحة الكفالات» -
// «تسجيل دفعة من كافل», «خصم من رصيد الكافل», «تحويل إلى كفالة», «إضافة مستفيد لكافل» - at 1440 and 390.
//   AMS_TEST_PASSWORD=… node e2e/cloud/spm-w1.mjs
// Writes (BR-007: nothing deleted; synthetic KPROOF data): per width one KPROOF-SPMW1 donor, one monthly sponsorship of a
// KPROOF household (1,000/month), one approved 500 payment to his balance, two small PENDING payments (they make the open
// form's figures stale so the server refuses), two sponsorship lines on the household (both set «ملغى» by the proof).
// Proves for each form: an empty save shows the spec's field errors; a server refusal lands on the right field / step with
// the API's Arabic text; Escape closes; focus returns to the opener.
import { execFileSync } from 'node:child_process';
import { launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('spm-w1');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const psql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-tAc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } })
    .toString()
    .trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const api = (page, method, path, body) =>
  page.evaluate(
    async ({ method, path, body }) => {
      const t = JSON.parse(localStorage.getItem('ams.auth.tokens') ?? '{}').accessToken;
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
      return { status: r.status, json };
    },
    { method, path, body },
  );

const familyId = psql(`select "Id" from ben."Families" where "NameAr" like 'KPROOF-%' and "Status" = 1 and "MergedIntoId" is null order by "FamilyNumber" limit 1`);
const categoryId = psql(
  `select c."Id" from ben."NeedCategories" c where c."ParentId" is null and c."IsSponsorable" and c."IsActive" and c."IsSelectable" order by c."CreatedAtUtc" desc limit 1`,
);
const account = psql(`select "Id" from fin."FinancialAccounts" where "IsActive" and "NameAr" like 'KPROOF-BS خزينة%' limit 1`);
const today = psql(`select to_char((now() at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD')`);
const month = `${today.slice(0, 7)}-01`;
if (!familyId || !categoryId || !account) throw new Error(`fixtures missing: family ${familyId || '-'} category ${categoryId || '-'} account ${account || '-'}`);
log(`family ${familyId}, category ${categoryId}, tag ${tag}`);

/** The text under an ams-field / a wrapper (its error included). */
const textOf = async (loc) => ((await loc.count()) ? (await loc.first().innerText()).replace(/[⁦-⁩]/g, '') : '');
const focusTestId = (page) => page.evaluate(() => document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid') ?? document.activeElement?.tagName);

async function fixtures(page, w) {
  const sup = await api(page, 'POST', '/api/suppliers', { nameAr: `KPROOF-SPMW1 كافل ${tag}-${w}`, supplierType: 'DonorIndividual', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: null });
  const sponsorId = sup.json?.id;
  proof.check(`@${w} fixture: donor created`, sup.status === 201 && !!sponsorId, `${sup.status}`);
  const spn = await api(page, 'POST', '/api/finance/sponsorships', {
    model: 2, sponsorSupplierId: sponsorId, familyId, beneficiaryId: null, fundId: null, categoryId: null, monthlyAmount: 1000, startMonth: month, endMonth: null, needLineId: null, markNeedSponsored: false, notes: `KPROOF-SPMW1 ${tag}`,
  });
  proof.check(`@${w} fixture: monthly sponsorship 1,000`, spn.status === 201, `${spn.status} ${JSON.stringify(spn.json).slice(0, 160)}`);
  const pay = await api(page, 'POST', `/api/finance/sponsors/${sponsorId}/payments`, { amount: 500, date: today, accountId: account, paymentMethod: 'Cash', reference: `KPROOF-SPMW1-${tag}`, notes: null, month: null, monthAmount: 0 });
  const appr = await api(page, 'POST', `/api/finance/transactions/${pay.json?.transactionId}/approve`, {});
  proof.check(`@${w} fixture: 500 to the balance, approved`, pay.status === 201 && (appr.status === 200 || appr.status === 204), `${pay.status}/${appr.status}`);
  const lines = [];
  for (const amount of [700, 650]) {
    const r = await api(page, 'POST', `/api/families/${familyId}/sponsorship-needs`, { categoryId, beneficiaryId: null, monthlyAmount: amount, priority: 'Normal' });
    proof.check(`@${w} fixture: sponsorship line ${amount} «انتظار»`, r.status === 201 && !!r.json?.lineId, `${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
    lines.push(r.json?.lineId);
  }
  return { sponsorId, name: `KPROOF-SPMW1 كافل ${tag}-${w}`, lines };
}

/** A small pending payment credited to the month: the open form's «available» is now stale (M3). */
const pendingCredit = (page, sponsorId, amount) =>
  api(page, 'POST', `/api/finance/sponsors/${sponsorId}/payments`, { amount, date: today, accountId: account, paymentMethod: 'Cash', reference: `KPROOF-SPMW1-P-${tag}`, notes: null, month, monthAmount: amount });

const cancelLine = (page, lineId) => api(page, 'POST', `/api/need-lines/${lineId}/status`, { status: 'Cancelled', note: 'KPROOF-SPMW1 إغلاق البند للاختبار', markBeneficiaryWaiting: false, markFamilyWaiting: false });

async function findCard(page, name) {
  if ((await page.getByTestId('spm-search').inputValue()) !== name)
    await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/finance/sponsorships/month/sponsors') && r.url().includes('search=')),
    page.getByTestId('spm-search').fill(name),
  ]);
  await sleep(300);
  const card = page.locator('[data-testid="spm-card"]', { hasText: name });
  await card.first().waitFor({ timeout: 15000 });
  return card.first();
}

const browser = await launch();
try {
  const s = await login(browser, 'Admin');
  for (const w of [1440, 390]) {
    await s.page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await visit(s.page, '/home');
    const fx = await fixtures(s.page, w);

    // ─── 1. «تسجيل دفعة من كافل» from the card ──────────────────────────────────────────────────────────────────────
    await visit(s.page, '/finance/sponsorships?tab=dashboard');
    if (w === 390) await s.page.getByTestId('spm-view').locator('[data-segment="cards"]').click();
    let card = await findCard(s.page, fx.name);
    const payBtn = card.getByTestId('spm-card-pay').locator('button');
    await payBtn.click();
    const pd = s.page.getByTestId('spm-payment-dialog');
    await pd.waitFor();
    await sleep(800);
    await pd.getByTestId('dialog-save').locator('button').click();
    await sleep(200);
    const pt = await textOf(pd);
    proof.check(`@${w} payment: empty save → «أدخل المبلغ المدفوع.» + «اختر الحساب.»`, pt.includes('أدخل المبلغ المدفوع.') && pt.includes('اختر الحساب.'), pt.slice(0, 300));
    await pd.getByTestId('spm-pay-amount').locator('input').fill('2000');
    await pd.getByTestId('spm-pay-account').locator('select').selectOption(account);
    await sleep(300);
    const def = await pd.getByTestId('spm-pay-month-amount').locator('input').inputValue();
    proof.check(`@${w} payment: month amount defaults to min(2000, available 1,000)`, Number(def) === 1000, def);
    const live = await textOf(pd.getByTestId('spm-pay-live'));
    proof.check(`@${w} payment: live line «… · يُضاف للرصيد: 1,000.00»`, live.includes('يُضاف للرصيد') && live.includes('1,000.00'), live);
    const pend = await pendingCredit(s.page, fx.sponsorId, 1);
    proof.check(`@${w} payment: a pending 1.00 credit taken meanwhile`, pend.status === 201, String(pend.status));
    const [res] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes(`/api/finance/sponsors/${fx.sponsorId}/payments`)),
      pd.getByTestId('dialog-save').locator('button').click(),
    ]);
    const body = await res.json().catch(() => ({}));
    await sleep(300);
    const fieldText = await textOf(pd.getByTestId('spm-pay-month-amount'));
    proof.check(
      `@${w} payment: server AmountExceedsRemaining under «المبلغ المحسوب للشهر»`,
      res.status() >= 400 && body.title === 'Sponsorship.AmountExceedsRemaining' && !!body.detail && fieldText.includes(body.detail),
      `${res.status()} ${body.title} | ${fieldText.slice(0, 200)}`,
    );
    await s.page.keyboard.press('Escape');
    await sleep(400);
    proof.check(`@${w} payment: Escape closes`, (await pd.count()) === 0);
    proof.check(`@${w} payment: focus back on «تسجيل دفعة»`, (await focusTestId(s.page)) === 'spm-card-pay', String(await focusTestId(s.page)));
    await proof.step(s, `@${w} payment dialog`, { allow403: false });

    // ─── 2. «خصم من رصيد الكافل» from «التفاصيل» ─────────────────────────────────────────────────────────────────────
    card = await findCard(s.page, fx.name);
    await card.getByTestId('spm-card-details').locator('button').click();
    const det = s.page.getByTestId('spm-details');
    await det.getByTestId('spm-details-body').waitFor({ timeout: 15000 });
    const dt = await textOf(det);
    proof.check(`@${w} details: households table + «الإجمالي»`, dt.includes('المستفيدون الذين يكفلهم في') && dt.includes('الإجمالي'), dt.slice(-400));
    await det.getByTestId('spm-details-balance').locator('button').click();
    const bd = s.page.getByTestId('spm-balance-dialog');
    await bd.waitFor();
    await sleep(500);
    const bdef = await bd.getByTestId('spm-bal-amount').locator('input').inputValue();
    proof.check(`@${w} balance: default min(balance 500, remaining 999) = 500`, Number(bdef) === 500, bdef);
    await bd.getByTestId('spm-bal-amount').locator('input').fill('');
    await bd.getByTestId('dialog-save').locator('button').click();
    await sleep(200);
    proof.check(`@${w} balance: empty save → «أدخل مبلغًا أكبر من صفر.»`, (await textOf(bd.getByTestId('spm-bal-amount'))).includes('أدخل مبلغًا أكبر من صفر.'));
    await bd.getByTestId('spm-bal-amount').locator('input').fill('500');
    const pend2 = await pendingCredit(s.page, fx.sponsorId, 999);
    proof.check(`@${w} balance: a pending 999 credit fills the month meanwhile`, pend2.status === 201, String(pend2.status));
    const [bres] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/apply-balance')),
      bd.getByTestId('dialog-save').locator('button').click(),
    ]);
    const bbody = await bres.json().catch(() => ({}));
    await sleep(300);
    const bft = await textOf(bd.getByTestId('spm-bal-amount'));
    proof.check(`@${w} balance: server refusal under «المبلغ»`, bres.status() >= 400 && !!bbody.detail && bft.includes(bbody.detail), `${bres.status()} ${bbody.title} | ${bft.slice(0, 200)}`);
    await s.page.keyboard.press('Escape');
    await sleep(400);
    proof.check(`@${w} balance: Escape closes`, (await bd.count()) === 0);

    // ─── 3. «تحويل إلى كفالة» by its route preset ────────────────────────────────────────────────────────────────────
    await visit(s.page, `/finance/sponsorships?tab=dashboard&convert=${fx.lines[0]}&familyId=${familyId}`);
    const cd = s.page.getByTestId('spm-convert-dialog');
    await cd.getByTestId('spm-convert-summary').waitFor({ timeout: 15000 });
    await cd.getByTestId('dialog-save').locator('button').click();
    await sleep(200);
    proof.check(`@${w} convert: empty save → «اختر الكافل.»`, (await textOf(cd)).includes('اختر الكافل.'));
    const combo = cd.getByRole('combobox').first();
    await combo.fill(fx.name);
    await s.page.getByRole('option', { name: fx.name }).first().click({ timeout: 15000 });
    const c1 = await cancelLine(s.page, fx.lines[0]);
    proof.check(`@${w} convert: the line closed meanwhile («ملغى»)`, c1.status === 200 || c1.status === 204, String(c1.status));
    const [cres] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/finance/sponsorships'),
      cd.getByTestId('dialog-save').locator('button').click(),
    ]);
    const cbody = await cres.json().catch(() => ({}));
    await sleep(300);
    proof.check(
      `@${w} convert: server NeedClosed shown with its Arabic text`,
      cres.status() >= 400 && cbody.title === 'Sponsorship.NeedClosed' && (await textOf(cd.getByTestId('spm-convert-error'))).includes(cbody.detail ?? '§'),
      `${cres.status()} ${cbody.title}`,
    );
    await s.page.keyboard.press('Escape');
    await sleep(400);
    proof.check(`@${w} convert: Escape closes and drops the preset`, (await cd.count()) === 0 && !s.page.url().includes('convert='), s.page.url());

    // ─── 4. «إضافة مستفيد لكافل»: empty, then the preset with a line closed before save ───────────────────────────────
    const head = s.page.getByTestId('spm-head-add').locator('button');
    await head.click();
    const wz = s.page.getByTestId('spm-add-wizard');
    await wz.waitFor();
    await wz.getByTestId('wizard-next').locator('button').click();
    await sleep(300);
    const wt = await textOf(wz);
    proof.check(`@${w} wizard: empty «التالي» → «اختر الكافل.» + «اختر المستفيد.»`, wt.includes('اختر الكافل.') && wt.includes('اختر المستفيد.'), wt.slice(0, 200));
    await s.page.keyboard.press('Escape');
    await sleep(400);
    proof.check(`@${w} wizard: Escape closes`, (await wz.count()) === 0);
    proof.check(`@${w} wizard: focus back on «+ إضافة مستفيد لكافل»`, (await focusTestId(s.page)) === 'spm-head-add', String(await focusTestId(s.page)));

    await visit(s.page, `/finance/sponsorships?tab=dashboard&addHousehold=1&sponsorId=${fx.sponsorId}&familyId=${familyId}&needLineId=${fx.lines[1]}`);
    await wz.waitFor({ timeout: 15000 });
    await wz.locator('[data-step="line"]').waitFor({ timeout: 15000 });
    await wz.locator(`[data-line="${fx.lines[1]}"][aria-checked="true"]`).waitFor({ timeout: 15000 });
    proof.check(`@${w} wizard: preset opens on step 2 with the line chosen`, true);
    await wz.getByTestId('wizard-next').locator('button').click();
    await wz.getByTestId('spm-wiz-review').waitFor();
    const c2 = await cancelLine(s.page, fx.lines[1]);
    proof.check(`@${w} wizard: the line closed meanwhile`, c2.status === 200 || c2.status === 204, String(c2.status));
    const [wres] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/finance/sponsorships'),
      wz.getByTestId('wizard-save').locator('button').click(),
    ]);
    const wbody = await wres.json().catch(() => ({}));
    await sleep(400);
    const onLine = (await wz.locator('[data-step="line"]').count()) === 1;
    const state = await wz.locator('[data-step-key="line"]').getAttribute('data-step-state');
    const lineErr = await textOf(wz.getByTestId('spm-wiz-lines'));
    proof.check(
      `@${w} wizard: server NeedClosed → step 2 «ناقص», text under «بند الاحتياج»`,
      wbody.title === 'Sponsorship.NeedClosed' && onLine && state === 'invalid' && lineErr.includes(wbody.detail ?? '§'),
      `${wres.status()} ${wbody.title} step2=${onLine} state=${state}`,
    );
    await proof.step(s, `@${w} wizard server error`);
  }
} catch (error) {
  proof.fail(`aborted: ${error?.message ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
