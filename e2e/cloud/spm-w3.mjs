// Linux cloud container only. SPM-W3 (plan §3.1, §4.2, §4.4, §4.5; review fixes F1-F4): the household's «بنود الكفالة»,
// its «الكفالات» tab, the sponsor page («الشهر» / «الأشهر السابقة» / «حركة الرصيد»), the sponsorable flag in the needs tree.
//   AMS_TEST_PASSWORD=… node e2e/cloud/spm-w3.mjs
// Writes (BR-007: nothing deleted): one KPROOF-SPMW3 needs-tree root per run, one sponsorship line on a KPROOF household,
// one sponsor payment (approved) and one balance credit (then cancelled through the UI) on a KPROOF sponsor.
// Proves at 1440 and 390: the root's «قابل للكفالة» save; «+ بند كفالة» empty save → field errors, saved «انتظار»;
// «تغيير الحالة» → «مكفول» and back; «تحويل إلى كفالة» navigates with the right query; the sponsor page loads with ONE
// /api/finance/sponsors/{id} call, no /api/suppliers?includeInactive and no per-sponsorship GET; its three money tabs render;
// «إلغاء الحساب» returns the credit to the balance; F3 phone optional; F4 labels; 0 horizontal overflow; screenshots.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'spm-shots');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('spm-w3');
const tag = Date.now().toString(36).slice(-5).toUpperCase();
const psql = (q) =>
  execFileSync('psql', ['-h', 'localhost', '-p', '5544', '-U', 'postgres', '-d', 'ams_modular', '-tAc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } })
    .toString()
    .trim();
const WIDTHS = [390, 768, 1100, 1440];
const btn = (loc, id) => loc.getByTestId(id).locator('button').first();
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Calls the API with the page's own token (the session of the role that is signed in). */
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

async function shots(page, name) {
  const original = page.viewportSize();
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : 900 });
    await page.waitForTimeout(400);
    const o = await overflow(page);
    proof.check(`${name} @${w}: no horizontal overflow`, o <= 0, `${o}px`);
    await page.screenshot({ path: join(SHOTS, `${name}-${w}.png`), fullPage: true });
  }
  if (original) await page.setViewportSize(original);
}

// The KPROOF fixtures: an Active KPROOF household, a KPROOF sponsor with something to pay this month, a cash account.
const familyId = psql(`select "Id" from ben."Families" where "NameAr" like 'KPROOF-%' and "Status" = 1 and "MergedIntoId" is null order by "FamilyNumber" limit 1`);
const sponsorId = psql(
  `select s."Id" from sup."Suppliers" s where s."NameAr" like 'KPROOF-كافل D %' and s."SupplierType" <> 1 and s."IsActive" order by s."CreatedAtUtc" limit 1`,
);
if (!familyId || !sponsorId) throw new Error(`fixtures missing: family ${familyId || '-'} sponsor ${sponsorId || '-'}`);
log(`family ${familyId}, sponsor ${sponsorId}, tag ${tag}`);

const browser = await launch();
try {
  const s = await login(browser, 'Admin');

  // ─── 1. Settings: a KPROOF root flagged «قابل للكفالة» ─────────────────────────────────────────────────────────────
  await visit(s.page, '/beneficiaries/settings/tree');
  const tree = s.page.getByTestId('need-tree-card');
  await tree.waitFor({ timeout: 15000 });
  const form = s.page.getByTestId('need-tree-form');
  await btn(tree, 'need-add-root').click();
  await form.getByTestId('need-tree-name').locator('input').fill(`KPROOF-SPMW3 كفالة ${tag}`);
  await form.getByTestId('need-tree-target').locator('select').selectOption('Family');
  proof.check('F4: «لمن» options read المستفيد / فرد / أيٌّ منهما', (await form.getByTestId('need-tree-target').locator('option').allInnerTexts()).join('|').includes('المستفيد|فرد|أيٌّ منهما'));
  await form.getByTestId('quick-more').locator('button').click(); // FW: the root's rules are under «المزيد من التفاصيل»
  await form.getByTestId('need-tree-sponsorable').check();
  const [rootRes] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/need-categories'),
    form.getByTestId('dialog-save').locator('button').first().click(),
  ]);
  const rootId = (await rootRes.json()).id;
  proof.check('settings: root saved with isSponsorable = true', rootRes.status() === 201 && JSON.parse(rootRes.request().postData()).isSponsorable === true, String(rootRes.status()));
  await tree.getByTestId(`need-sponsorable-${rootId}`).waitFor({ timeout: 10000 });
  proof.check('settings: the row shows «قابل للكفالة»', true);
  await proof.step(s, 'needs tree sponsorable root');

  // Finance settings: the switch day row.
  await visit(s.page, '/finance/settings');
  await s.page.locator('[data-setting="Finance.Sponsorships.MonthSwitchDay"]').waitFor({ timeout: 15000 });
  proof.check('Finance settings: «يوم الانتقال للشهر التالي»', (await s.page.locator('[data-setting="Finance.Sponsorships.MonthSwitchDay"]').innerText()).includes('يوم الانتقال للشهر التالي'));

  // ─── 2. Household «الاحتياجات» › «بنود الكفالة» ────────────────────────────────────────────────────────────────────
  for (const width of [1440, 390]) {
    await s.page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await visit(s.page, `/beneficiaries/${familyId}/needs`);
    const section = s.page.getByTestId('sponsorship-needs');
    await section.waitFor({ timeout: 15000 });
    proof.check(`@${width}: «بنود الكفالة» above the other needs, hint shown`, (await section.innerText()).includes('الحالة تُغيَّر يدويًا فقط'));
    await btn(section, 'spn-add').click();
    const dlg = s.page.getByTestId('spn-add-dialog');
    await dlg.getByTestId('dialog-save').locator('button').first().click();
    await s.page.waitForTimeout(300);
    const dlgText = await dlg.innerText();
    proof.check(`@${width}: empty save → field errors`, dlgText.includes('اختر نوع الكفالة.') && dlgText.includes('أدخل المبلغ الشهري.'));
    const catSelect = dlg.getByTestId('spn-category').locator('select');
    await catSelect.selectOption(rootId);
    proof.check(`@${width}: person select defaults to «كل الأسرة»`, (await dlg.getByTestId('spn-person').locator('select option:checked').innerText()).includes('كل الأسرة'));
    await dlg.getByTestId('spn-amount').locator('input').fill('1500');
    const [addRes] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/families\/[^/]+\/sponsorship-needs$/.test(new URL(r.url()).pathname)),
      dlg.getByTestId('dialog-save').locator('button').first().click(),
    ]);
    const added = await addRes.json();
    proof.check(`@${width}: «حفظ البند» → 201`, addRes.status() === 201 && JSON.parse(addRes.request().postData()).monthlyAmount === 1500, String(addRes.status()));
    const lineId = added.lineId;
    const pill = s.page.getByTestId(`spn-status-${lineId}`);
    await pill.waitFor({ timeout: 10000 });
    proof.check(`@${width}: saved «انتظار»`, (await pill.innerText()).trim() === 'انتظار');
    if (width === 1440) await shots(s.page, 'household-sponsorship-needs');

    // «تغيير الحالة» → مكفول, then back to انتظار (the fixed note, D-26).
    await btn(s.page, `spn-change-status-${lineId}`).click();
    const sd = s.page.getByTestId('spn-status-dialog');
    await sd.getByTestId('spn-status-opt-InProgress').check();
    const [st1] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/need-lines/${lineId}/status`),
      sd.getByTestId('dialog-save').locator('button').first().click(),
    ]);
    await s.page.waitForTimeout(600);
    proof.check(`@${width}: status → «مكفول»`, st1.ok() && (await pill.innerText()).trim() === 'مكفول', String(st1.status()));
    await btn(s.page, `spn-change-status-${lineId}`).click();
    await sd.getByTestId('spn-status-opt-Waiting').check();
    const [st2] = await Promise.all([
      s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/need-lines/${lineId}/status`),
      sd.getByTestId('dialog-save').locator('button').first().click(),
    ]);
    await s.page.waitForTimeout(600);
    proof.check(
      `@${width}: status back to «انتظار» with the fixed note`,
      st2.ok() && JSON.parse(st2.request().postData()).note === 'تغيير يدوي من بنود الكفالة' && (await pill.innerText()).trim() === 'انتظار',
      String(st2.status()),
    );
    await proof.step(s, `@${width} household sponsorship needs`);

    // «تحويل إلى كفالة» → Finance with the preset query.
    await btn(s.page, `spn-convert-${lineId}`).click();
    await s.page.waitForURL((u) => u.pathname === '/finance/sponsorships', { timeout: 10000 });
    const q = new URL(s.page.url()).searchParams;
    proof.check(`@${width}: «تحويل إلى كفالة» → ?tab=dashboard&convert=&familyId=`, q.get('tab') === 'dashboard' && q.get('convert') === lineId && q.get('familyId') === familyId, s.page.url());
  }

  // ─── 3. Household «الكفالات» tab ─────────────────────────────────────────────────────────────────────────────────
  await s.page.setViewportSize({ width: 1440, height: 900 });
  await visit(s.page, `/beneficiaries/${familyId}/sponsorships`);
  await s.page.getByTestId('beneficiary-sponsorships').waitFor({ timeout: 15000 });
  const tabText = await s.page.locator('app-beneficiary-sponsorships').innerText();
  proof.check('«الكفالات»: hint + columns', tabText.includes('تُدار من المالية · هنا للعرض والإضافة') && ['الرقم', 'الكافل', 'الفرد', 'البند', 'المبلغ الشهري', 'شهر الكافل'].every((h) => tabText.includes(h)));
  await btn(s.page, 'bs-pick-sponsor').click();
  await s.page.waitForURL((u) => u.pathname === '/finance/sponsorships', { timeout: 10000 });
  const pq = new URL(s.page.url()).searchParams;
  proof.check('«+ اختيار كافل» → ?tab=dashboard&addHousehold=1&familyId=', pq.get('addHousehold') === '1' && pq.get('familyId') === familyId, s.page.url());

  // ─── 4. A credit on the sponsor: payment to the balance (approved), then «خصم من الرصيد» through the API ─────────────
  await visit(s.page, '/home');
  const account = psql(`select "Id" from fin."FinancialAccounts" where "IsActive" and "NameAr" like 'KPROOF-BS خزينة%' limit 1`);
  const today = psql(`select to_char((now() at time zone 'Africa/Cairo')::date, 'YYYY-MM-DD')`);
  const pay = await api(s.page, 'POST', `/api/finance/sponsors/${sponsorId}/payments`, {
    amount: 300, date: today, accountId: account, paymentMethod: 'Cash', reference: `KPROOF-SPMW3-${tag}`, notes: null, month: null, monthAmount: 0,
  });
  proof.check('API: sponsor payment recorded (201)', pay.status === 201, `${pay.status} ${JSON.stringify(pay.json).slice(0, 200)}`);
  let appr = await api(s.page, 'POST', `/api/finance/transactions/${pay.json?.transactionId}/approve`, {});
  if (appr.status !== 200 && appr.status !== 204) {
    log(`self-approval refused (${appr.status}); approving as FinanceManager`);
    const fm = await login(browser, 'FinanceManager');
    appr = await api(fm.page, 'POST', `/api/finance/transactions/${pay.json?.transactionId}/approve`, {});
    await fm.context.close();
  }
  proof.check('API: payment approved', appr.status === 200 || appr.status === 204, String(appr.status));
  const monthNow = `${today.slice(0, 7)}-01`;
  const credit = await api(s.page, 'POST', `/api/finance/sponsors/${sponsorId}/apply-balance`, { month: monthNow, amount: 100 });
  proof.check('API: «خصم من الرصيد» 100 → a credit (201)', credit.status === 201, `${credit.status} ${JSON.stringify(credit.json).slice(0, 200)}`);
  const balanceBefore = (await api(s.page, 'GET', `/api/finance/sponsors/${sponsorId}/month`)).json?.sponsor?.balance;

  // ─── 5. The sponsor page (F1/F2) ─────────────────────────────────────────────────────────────────────────────────
  const mark = s.net.length;
  await visit(s.page, `/sponsors/${sponsorId}/month`);
  await s.page.getByTestId('sponsor-month').waitFor({ timeout: 15000 });
  await s.page.waitForTimeout(800);
  const calls = s.net.slice(mark).map((c) => c.path);
  proof.check('F1: exactly ONE GET /api/finance/sponsors/{id}', calls.filter((p) => p.split('?')[0] === `/api/finance/sponsors/${sponsorId}`).length === 1, calls.join(' , '));
  proof.check('F1: no /api/suppliers list read and no name search', !calls.some((p) => p.startsWith('/api/suppliers') || p.startsWith('/api/finance/sponsors?')), calls.join(' , '));
  proof.check('F2: no per-sponsorship GET /api/finance/sponsorships/{id}', !calls.some((p) => /^\/api\/finance\/sponsorships\/[0-9a-f-]{36}(\?|$)/.test(p)));
  const monthText = await s.page.locator('app-sponsor-profile-page').innerText();
  proof.check('«الشهر»: KPIs المطلوب منه / يكفلهم / المدفوع / المتبقي / رصيد الكافل', ['المطلوب منه', 'يكفلهم', 'المدفوع', 'المتبقي', 'رصيد الكافل'].every((k) => monthText.includes(k)));
  proof.check('tabs: الشهر / الأشهر السابقة / حركة الرصيد, no المستحقات', ['الشهر', 'الأشهر السابقة', 'حركة الرصيد'].every((k) => monthText.includes(k)) && !monthText.includes('المستحقات'));
  await proof.step(s, 'sponsor «الشهر»');
  await shots(s.page, 'sponsor-month');
  // Month switcher: next, then «العودة إلى …».
  await btn(s.page, 'sponsor-month-next').click();
  await s.page.getByTestId('sponsor-month-back').waitFor({ timeout: 10000 });
  proof.check('month switcher: manual view + «العودة إلى»', (await s.page.getByTestId('sponsor-month-back').innerText()).startsWith('العودة إلى'));
  await s.page.getByTestId('sponsor-month-back').click();

  await visit(s.page, `/sponsors/${sponsorId}/months`);
  await s.page.waitForTimeout(800);
  const pastText = await s.page.locator('app-sponsor-profile-page').innerText();
  proof.check('«الأشهر السابقة» renders', ['الشهر', 'المطلوب', 'المدفوع', 'المتبقي', 'الحالة'].every((k) => pastText.includes(k)) || pastText.includes('لا أشهر سابقة.'));
  await proof.step(s, 'sponsor «الأشهر السابقة»');
  await shots(s.page, 'sponsor-months');

  await visit(s.page, `/sponsors/${sponsorId}/ledger`);
  await s.page.getByTestId('sponsor-ledger').waitFor({ timeout: 15000 });
  const ledgerText = await s.page.getByTestId('sponsor-ledger').innerText();
  proof.check('«حركة الرصيد»: دفعة + حساب شهر + من الرصيد + معتمدة + محسوب', ['دفعة', 'حساب شهر', 'من الرصيد', 'معتمدة', 'محسوب'].every((k) => ledgerText.includes(k)));
  await shots(s.page, 'sponsor-ledger');
  const cancelBtn = btn(s.page, `sponsor-credit-cancel-${credit.json?.id}`);
  await cancelBtn.click();
  const [cancelRes] = await Promise.all([
    s.page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/finance/sponsor-credits/${credit.json?.id}/cancel`),
    s.page.locator('ams-confirm-dialog').getByRole('button', { name: 'إلغاء الحساب' }).click(),
  ]);
  await s.page.waitForTimeout(800);
  const balanceAfter = (await api(s.page, 'GET', `/api/finance/sponsors/${sponsorId}/month`)).json?.sponsor?.balance;
  proof.check('«إلغاء الحساب» → 204, the credit is back in the balance (+100)', cancelRes.status() === 204 && Math.abs(balanceAfter - balanceBefore - 100) < 0.001, `${cancelRes.status()} ${balanceBefore} → ${balanceAfter}`);
  proof.check('ledger: the credit reads «ملغى» and has no cancel button', (await s.page.getByTestId('sponsor-ledger').innerText()).includes('ملغى') && (await s.page.getByTestId(`sponsor-credit-cancel-${credit.json?.id}`).count()) === 0);
  await proof.step(s, 'sponsor «حركة الرصيد» cancel');

  // Actions → Finance presets.
  await visit(s.page, `/sponsors/${sponsorId}/sponsorships`);
  await shots(s.page, 'sponsor-sponsorships');
  await btn(s.page, 'sponsor-pay').click();
  await s.page.waitForURL((u) => u.pathname === '/finance/sponsorships', { timeout: 10000 });
  proof.check('«تسجيل دفعة» → ?tab=dashboard&pay=', new URL(s.page.url()).searchParams.get('pay') === sponsorId, s.page.url());

  // F3: phone optional in the sponsor dialog.
  await visit(s.page, '/sponsors?new=1');
  const sd = s.page.getByTestId('sponsor-dialog');
  await sd.waitFor({ timeout: 10000 });
  await sd.getByTestId('dialog-save').locator('button').first().click();
  await s.page.waitForTimeout(300);
  const sdText = await sd.innerText();
  proof.check('F3: phone optional, hint «يفضل إضافة رقم للتواصل», no «الهاتف مطلوب.»', sdText.includes('يفضل إضافة رقم للتواصل') && !sdText.includes('الهاتف مطلوب.') && sdText.includes('الاسم مطلوب.'));
  await s.page.keyboard.press('Escape');

  // Phone 390: the sponsor page's month tab.
  await s.page.setViewportSize({ width: 390, height: 844 });
  await visit(s.page, `/sponsors/${sponsorId}/month`);
  await s.page.getByTestId('sponsor-month').waitFor({ timeout: 15000 });
  proof.check('390: sponsor page no horizontal overflow', (await overflow(s.page)) <= 0);
  await proof.step(s, '390 sponsor «الشهر»');
} catch (error) {
  proof.fail(`aborted: ${error?.message ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
