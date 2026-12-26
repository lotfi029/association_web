// PTY P6 (party accounts) live web proof, through the real /login, on the API of association_api's branch.
//   Data: KPROOF-PTY-W {tag} through the API as Admin (UTF-8 from node; nothing deleted).
//   Money reader (Admin, desktop 1440):
//     the parties tab (KPIs, facets window, paging); a sponsor's account window; a move; an over-move showing the server
//     sentence and «المتاح»; the limit edit; the statement (print, CSV); the confirm-payment window with an account;
//     the execute window - «رفض التنفيذ» offers no execute, «الباقي من أموال الجمعية» + reason + account executes;
//     the register filtered by the sponsor + the drawer's party lines; the three reports; the sponsor card → the statement;
//     the family card (its documents, never the party accounts: fmo1.mjs) and the family's own statement on the Finance tab.
//   Money reader 2 (FinanceManager): the parties tab and a report.
//   Sponsorship-only reader (PtyReader = kproof.ptyreader, no role, only Beneficiaries.Sponsorships.View), desktop and
//   phone 390: amounts «—» (never 0.00), no move / limit / CSV buttons, the sponsor card's «كشف الحساب» link.
//   Every step: no failed call (≥ 400), no GUID, no Latin outside dir="ltr", no foreign date; a responsive sweep on the tab.
//
//   AMS_TEST_PASSWORD=… AMS_KPROOF_DB=ams_modular_pty AMS_KPROOF_CONFIRM=ams_modular_pty [AMS_CHROMIUM_PATH=…] node e2e/cloud/pty.mjs
import { join } from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { api, client, must, tokenFor } from './api.mjs';
import { lib, finlib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('pty');
const browser = await launch();
const TAG = Date.now().toString(36).toUpperCase();
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });
const fin = await finlib();
const today = lib.today();

/** No failed call, no Latin, since `from`; GUIDs and dates are checked by proof.step. */
async function clean(s, label, from) {
  const failed = s.net.slice(from).filter((r) => r.status >= 400);
  proof.check(`${label}: no failed call`, failed.length === 0, failed.map((f) => `${f.method} ${f.path} ${f.status}`).join(', '));
  const latin = await latinWords(s.page);
  proof.check(`${label}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, label);
}

const dialog = (page, id) => page.locator(`[data-testid="${id}"]`);
const fieldInput = (scope, id) => scope.locator(`[data-testid="${id}"] input, [data-testid="${id}"] textarea`).first();
const fieldSelect = (scope, id) => scope.locator(`[data-testid="${id}"] select`).first();
async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}

// ─── the dedicated sponsorship-only reader (no role, one grant; never a shared role user) ─────────────────────────
async function ensureReader() {
  const admin = await tokenFor('Admin');
  const user = { email: 'kproof.ptyreader@local', nationalId: '29001010199911' };
  let emp = await client.findEmployee(admin, user);
  if (!emp) {
    const departments = await must('Admin', 'GET', '/api/departments');
    const department = departments.find((d) => d.isActive) ?? proof.fail('no active department');
    await must('Admin', 'POST', '/api/employees', {
      firstNameAr: 'KPROOF-PTY', lastNameAr: 'قارئ الكفالات', nationalId: user.nationalId, departmentId: department.id,
      hireDate: '2026-01-01', notes: 'KPROOF pty: Beneficiaries.Sponsorships.View only, no role', email: user.email,
    }, [201]);
    emp = await client.findEmployee(admin, user);
  }
  await client.ensureUserLogin(admin, emp.id, emp.userName ?? 'kproof.ptyreader', { grant: !emp.hasSystemAccess });
  const granted = lib.sql1(`select count(*) from hr.user_permission_overrides where "UserId" = '${emp.id}' and "Permission" = 'Beneficiaries.Sponsorships.View' and "IsGranted" and "IsActive"`);
  if (granted === '0') {
    await must('Admin', 'POST', `/api/employees/${emp.id}/permissions/grant`, {
      permission: 'Beneficiaries.Sponsorships.View', reason: 'KPROOF pty: the sponsorship-only reader', expiresAt: null }, [200, 204]);
  }
  const roles = await must('Admin', 'GET', `/api/employees/${emp.id}/roles`);
  proof.check('the reader has no role', roles.length === 0, roles.map((r) => r.name).join(', '));
}

try {
  await ensureReader();

  // ─── data (Admin = kproof.admin, every permission) ──────────────────────────────────────────────────────────────
  const GEN = fin.FUND.general();
  const cash = await fin.createAccount(await tokenFor('Admin'), { nameAr: `KPROOF-PTY-W خزينة ${TAG}`, fundId: GEN, opening: 0 });
  const gift = (await must('Admin', 'POST', '/api/finance/incomes', {
    date: today, amount: 5000, accountId: cash, categoryId: fin.categoryId('DONATIONS'), paymentMethod: null, sourceSupplierId: null,
    sourceText: 'KPROOF', reference: null, notes: 'KPROOF', kitchenId: null, seasonId: null }, [201])).id;
  await must('Admin', 'POST', `/api/finance/transactions/${gift}/submit`, undefined, [204]);

  const social = (await must('Admin', 'POST', '/api/social-statuses', { nameAr: `KPROOF-PTY-W حالة ${TAG}` }, [201])).id;
  const caseType = (await must('Admin', 'POST', '/api/case-types', { nameAr: `KPROOF-PTY-W نوع ${TAG}` }, [201])).id;
  const familyName = `KPROOF-PTY-W أسرة ${TAG}`;
  const family = (await must('Admin', 'POST', '/api/families', lib.familyBody({ fullNameAr: familyName, socialStatusId: social,
    caseTypeIds: [caseType], head: lib.familyHead(familyName) }), [201])).id;
  const sponsorName = `KPROOF-PTY-W كافل ${TAG}`;
  const sponsor = (await must('Admin', 'POST', '/api/suppliers', { nameAr: sponsorName, supplierType: 'DonorIndividual',
    phone: '0105' + String(Math.floor(Math.random() * 9e6) + 1e6), email: null, address: null, contactPerson: null, taxNumber: null,
    notes: 'KPROOF pty web' }, [201])).id;
  const monthly = lib.sql1(`select "Id" from spn."DurationTypes" where "Unit" = 3 and "Every" = 1 and "IsActive" limit 1`);
  const sp = (await must('Admin', 'POST', '/api/spn/sponsorships', { type: 'Direct',
    sponsorship: { nameAr: `KPROOF-PTY-W كفالة ${TAG}`, fundId: GEN, createFund: false, targetFamilies: null, startDate: today, endDate: null, notes: null },
    sponsor: { supplierId: sponsor, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: today, endDate: null, notes: null } }, [201])).id;
  const need = (await must('Admin', 'POST', `/api/spn/families/${family}/needs`, {
    need: { beneficiaryId: null, titleAr: `KPROOF-PTY-W مصروف ${TAG}`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly,
      dueDate: today, endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
    cost: { quantity: null, unitPrice: null, amount: 300 }, cashAlternative: null }, [201])).id;
  await must('Admin', 'POST', `/api/spn/needs/${need}/submit`, undefined, [200]);
  await must('Admin', 'POST', `/api/spn/sponsorships/${sp}/activate`, undefined, [204]);
  await must('Admin', 'POST', `/api/spn/sponsorships/${sp}/assignments`, { needId: need, memberId: null, fromDate: today }, [201]);
  const member = (await must('Admin', 'GET', `/api/spn/sponsorships/${sp}`)).members[0].id;
  const payment = (await must('Admin', 'POST', `/api/spn/sponsorships/${sp}/payments`, { memberId: member, amount: 200, paidOn: today,
    reference: `KPROOF ${TAG}`, notes: null }, [201])).id;
  log(`seeded sponsor ${sponsorName}, family ${familyName}, payment Pending 200`);

  // ─── Admin, desktop ────────────────────────────────────────────────────────────────────────────────────────────
  const admin = await login(browser, 'Admin');
  const ap = admin.page;
  let from = admin.net.length;

  // The confirm-payment window with an account: the payment's income is posted at once.
  await visit(ap, '/sponsorships?tab=payments');
  await ap.locator('tr', { hasText: sponsorName }).first().getByTestId('spn-payment-confirm').click();
  const cw = dialog(ap, 'spn-confirm-window');
  await cw.waitFor();
  await settle(ap);
  const accountOptions = await fieldSelect(cw, 'confirm-account').locator('option').allTextContents();
  const cashOption = accountOptions.find((o) => o.includes(`KPROOF-PTY-W خزينة ${TAG}`));
  proof.check('confirm window offers the cash account', !!cashOption, accountOptions.join(' | '));
  await fieldSelect(cw, 'confirm-account').selectOption({ label: cashOption });
  await cw.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await cw.waitFor({ state: 'detached' });
  await settle(ap);
  const party = lib.sql1(`select "Id" from fin."PartyAccounts" where "PartyType" = 1 and "PartyId" = '${sponsor}'`);
  proof.check('the payment was posted into his pocket (an account exists)', !!party, party);
  // Close-out B: the exact wording - posted.
  const toastPosted = ap.locator('.ams-toast-stack button', { hasText: 'أُكّدت الدفعة ورُحّلت.' });
  await toastPosted.waitFor({ timeout: 10000 }).catch(() => {});
  proof.check('B: the confirm toast says «أُكّدت الدفعة ورُحّلت.»', (await toastPosted.count()) === 1,
    (await ap.locator('.ams-toast-stack button').allTextContents()).join(' | '));
  await settle(ap);
  const pill = await ap.locator('tr', { hasText: sponsorName }).first().getByTestId('spn-payment-finance').textContent().catch(() => null);
  proof.check('B: the payment row shows «مُرحّل»', pill?.trim() === 'مُرحّل', pill ?? 'no pill');

  // Close-out B: an inactive sponsor's payment confirmed WITH an account stays a Draft - «بانتظار الترحيل».
  {
    const offName = `KPROOF-PTY-W كافل موقوف ${TAG}`;
    const off = (await must('Admin', 'POST', '/api/suppliers', { nameAr: offName, supplierType: 'DonorIndividual',
      phone: '0106' + String(Math.floor(Math.random() * 9e6) + 1e6), email: null, address: null, contactPerson: null, taxNumber: null,
      notes: 'KPROOF pty web inactive' }, [201])).id;
    const spOff = (await must('Admin', 'POST', '/api/spn/sponsorships', { type: 'Direct',
      sponsorship: { nameAr: `KPROOF-PTY-W كفالة موقوف ${TAG}`, fundId: GEN, createFund: false, targetFamilies: null, startDate: today, endDate: null, notes: null },
      sponsor: { supplierId: off, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: today, endDate: null, notes: null } }, [201])).id;
    const needOff = (await must('Admin', 'POST', `/api/spn/families/${family}/needs`, {
      need: { beneficiaryId: null, titleAr: `KPROOF-PTY-W مصروف موقوف ${TAG}`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly,
        dueDate: today, endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
      cost: { quantity: null, unitPrice: null, amount: 40 }, cashAlternative: null }, [201])).id;
    await must('Admin', 'POST', `/api/spn/needs/${needOff}/submit`, undefined, [200]);
    await must('Admin', 'POST', `/api/spn/sponsorships/${spOff}/activate`, undefined, [204]);
    await must('Admin', 'POST', `/api/spn/sponsorships/${spOff}/assignments`, { needId: needOff, memberId: null, fromDate: today }, [201]);
    const memberOff = (await must('Admin', 'GET', `/api/spn/sponsorships/${spOff}`)).members[0].id;
    await must('Admin', 'POST', `/api/spn/sponsorships/${spOff}/payments`, { memberId: memberOff, amount: 30, paidOn: today,
      reference: `KPROOF ${TAG}`, notes: null }, [201]);
    await must('Admin', 'PUT', `/api/suppliers/${off}/active`, { isActive: false }, [204]);
    from = admin.net.length;
    await visit(ap, '/sponsorships?tab=payments');
    await ap.locator('tr', { hasText: offName }).first().getByTestId('spn-payment-confirm').click();
    const cwOff = dialog(ap, 'spn-confirm-window');
    await cwOff.waitFor();
    await settle(ap);
    const offOptions = await fieldSelect(cwOff, 'confirm-account').locator('option').allTextContents();
    await fieldSelect(cwOff, 'confirm-account').selectOption({ label: offOptions.find((o) => o.includes(`KPROOF-PTY-W خزينة ${TAG}`)) });
    await cwOff.getByRole('button', { name: 'تأكيد', exact: true }).click();
    await cwOff.waitFor({ state: 'detached' });
    const toastWaiting = ap.locator('.ams-toast-stack button', { hasText: 'أُكّدت الدفعة — بانتظار الترحيل في المالية.' });
    await toastWaiting.waitFor({ timeout: 10000 }).catch(() => {});
    proof.check('B: an inactive sponsor’s confirm says «أُكّدت الدفعة — بانتظار الترحيل في المالية.»', (await toastWaiting.count()) === 1,
      (await ap.locator('.ams-toast-stack button').allTextContents()).join(' | '));
    await settle(ap);
    const offPill = await ap.locator('tr', { hasText: offName }).first().getByTestId('spn-payment-finance').textContent().catch(() => null);
    proof.check('B: his payment row shows «بانتظار الترحيل»', offPill?.trim() === 'بانتظار الترحيل', offPill ?? 'no pill');
    await clean(admin, 'B: inactive sponsor payment confirmed with an account', from);
  }
  await clean(admin, 'confirm payment with an account', from);

  // The parties tab: KPIs, the filters window, the list.
  from = admin.net.length;
  await visit(ap, `/finance/transactions?tab=parties`);
  await settle(ap);
  const kpi = await ap.locator('[data-kpi="sponsors"] .ams-kpi__value').textContent();
  proof.check('money reader: the KPI tile shows a figure', !!kpi && kpi.trim() !== '—', kpi ?? '');
  // Close-out C: the tiles come from the facets' totals - one (paged) list call, no unpaged one.
  const adminList = admin.net.slice(from).filter((r) => r.method === 'GET' && r.path.split('?')[0] === '/api/finance/party-accounts');
  proof.check('C: money reader - one paged list call, no unpaged KPI call', adminList.length === 1 && adminList[0].path.includes('page='),
    adminList.map((c) => c.path).join(' | '));
  await ap.getByTestId('party-filters-open').click();
  await dialog(ap, 'party-filters').waitFor();
  await settle(ap);
  await ap.keyboard.press('Escape');
  await ap.locator('.party-toolbar input').fill(sponsorName);
  await settle(ap);
  await ap.waitForTimeout(500);
  await clean(admin, 'parties tab (search, filters window)', from);
  await ap.screenshot({ path: join(OUT, 'pty-parties-admin-1440.png') });
  await proof.sweep(admin, 'pty-parties', { table: true });

  // The account window: a move, an over-move, the limit.
  from = admin.net.length;
  await visit(ap, `/finance/transactions?tab=parties&open=${party}`);
  const aw = dialog(ap, 'party-account-window');
  await aw.waitFor();
  await settle(ap);
  await aw.getByTestId('party-open-move').click();
  const mw = dialog(ap, 'party-move-window');
  await mw.waitFor();
  const toOptions = await fieldSelect(mw, 'move-to').locator('option').allTextContents();
  await fieldSelect(mw, 'move-to').selectOption({ label: toOptions.find((o) => o.includes('رصيد حر')) });
  await fieldInput(mw, 'move-amount').fill('999');
  await mw.getByRole('button', { name: 'نقل', exact: true }).click();
  await mw.getByTestId('move-error').waitFor();
  const overText = await mw.getByTestId('move-error').textContent();
  proof.check('an over-move shows the server sentence with «المتاح»', /المتاح/.test(overText ?? ''), overText ?? '');
  const overCall = admin.net.slice(from).filter((r) => r.path.endsWith('/moves') && r.status === 409);
  proof.check('the over-move was refused by the server (409)', overCall.length === 1, JSON.stringify(overCall));
  await fieldInput(mw, 'move-amount').fill('50');
  await mw.getByRole('button', { name: 'نقل', exact: true }).click();
  await mw.waitFor({ state: 'detached' });
  await settle(ap);
  const free = lib.sql1(`select coalesce(sum(case when "Direction" = 1 then "Amount" else -"Amount" end), 0)::numeric(18,2)
    from fin."PartyLedger" where "PartyAccountId" = '${party}' and "SponsorshipId" is null`);
  proof.check('the move landed in the free pocket (50)', free === '50.00', free);
  const moveFrom = admin.net.length;
  await aw.getByTestId('pocket-limit-edit').first().click();
  const lw = dialog(ap, 'party-limit-dialog');
  await lw.waitFor();
  await fieldInput(lw, 'pocket-limit-value').fill('1000');
  await lw.getByRole('button', { name: 'حفظ', exact: true }).click();
  await lw.waitFor({ state: 'detached' });
  await settle(ap);
  const limit = lib.sql1(`select "SpendLimit" from fin."PartyPocketLimits" where "PartyAccountId" = '${party}' and "SponsorshipId" = '${sp}'`);
  proof.check('the spending limit was saved (1000)', limit === '1000.00', limit);
  // The over-move 409 is the expected refusal; every other call of the window is clean.
  const unexpected = admin.net.slice(from).filter((r) => r.status >= 400 && !(r.path.endsWith('/moves') && r.status === 409));
  proof.check('account window: no other failed call', unexpected.length === 0, JSON.stringify(unexpected));
  await proof.step(admin, 'account window: move, over-move, limit');
  void moveFrom;
  from = admin.net.length;

  // The statement: print and CSV.
  await aw.getByTestId('party-open-statement').click();
  const sw = dialog(ap, 'party-statement-window');
  await sw.waitFor();
  await settle(ap);
  await ap.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed += 1; }; });
  await sw.getByTestId('statement-print').click();
  proof.check('statement: print called', (await ap.evaluate(() => window.__printed)) === 1);
  const [download] = await Promise.all([ap.waitForEvent('download'), sw.getByTestId('statement-csv').click()]);
  const csvPath = join(OUT, `pty-statement-${TAG}.csv`);
  await download.saveAs(csvPath);
  const csv = readFileSync(csvPath, 'utf8');
  proof.check('statement: the CSV downloaded with its Arabic title', csv.includes('كشف حساب') && csv.includes('دفعة كفالة'), csv.slice(0, 120));
  await clean(admin, 'statement window: print and CSV', from);
  await ap.screenshot({ path: join(OUT, 'pty-statement-admin-1440.png') });
  await proof.sweep(admin, 'pty-statement', {});

  // A short cash order: 300 needed, his pockets hold 200 (150 + 50) → shortfall 100.
  const due = await must('Admin', 'GET', `/api/spn/due?sponsorshipId=${sp}`);
  const row = due.rows.find((r) => r.needId === need) ?? proof.fail('no due row');
  const order = (await must('Admin', 'POST', '/api/spn/orders', { sponsorshipId: sp, kind: 'Cash',
    rows: [{ assignmentId: row.assignmentId, day: row.day }], notes: `KPROOF pty web ${TAG}` }, [201])).id;
  from = admin.net.length;
  await visit(ap, '/sponsorships?tab=orders');
  await ap.locator('tr', { hasText: `KPROOF-PTY-W كفالة ${TAG}` }).first().click();
  const ow = dialog(ap, 'spn-order-window');
  await ow.waitFor();
  await settle(ap);
  await ow.getByTestId('spn-order-execute').click();
  const ew = dialog(ap, 'spn-execute-window');
  await ew.waitFor();
  await ew.getByTestId('spn-execute-shortfall').waitFor();
  const shortfall = await ew.getByTestId('spn-execute-shortfall').textContent();
  proof.check('execute window: the shortfall is 100', /100\.00/.test(shortfall ?? ''), shortfall ?? '');
  const beforeRefuse = admin.net.length;
  const executeButtons = await ew.getByRole('button', { name: 'تنفيذ', exact: true }).count();
  proof.check('«رفض التنفيذ» (default): no execute button, no call', executeButtons === 0
    && !admin.net.slice(beforeRefuse).some((r) => r.path.endsWith('/execute')), `buttons ${executeButtons}`);
  await ew.getByTestId('choice-association').check();
  await fieldInput(ew, 'execute-reason').fill('KPROOF: الكفيل لم يسدد كامل المصروف');
  const accounts = await fieldSelect(ew, 'execute-account').locator('option').allTextContents();
  await fieldSelect(ew, 'execute-account').selectOption({ label: accounts.find((o) => o.includes(`KPROOF-PTY-W خزينة ${TAG}`)) });
  await ew.getByRole('button', { name: 'تنفيذ', exact: true }).click();
  await ew.waitFor({ state: 'detached' });
  await settle(ap);
  const charged = lib.sql1(`select count(*) || ':' || coalesce(sum("Amount"), 0)::numeric(18,2) from spn."OrderCharges" where "OrderId" = '${order}'`);
  proof.check('executed: the sponsor paid 200 and the association 100', charged.endsWith(':300.00'), charged);
  const toastExec = ap.locator('.ams-toast-stack button', { hasText: 'نُفّذ الأمر ورُحّل مستند الصرف.' });
  await toastExec.waitFor({ timeout: 10000 }).catch(() => {});
  proof.check('B: the execute toast says «نُفّذ الأمر ورُحّل مستند الصرف.»', (await toastExec.count()) === 1,
    (await ap.locator('.ams-toast-stack button').allTextContents()).join(' | '));
  const posted = lib.sql1(`select "Status" from fin."FinancialTransactions" where "SourceSponsorshipDocumentId" = '${order}'`);
  proof.check('the expense was posted at once (Approved)', posted === '3', posted);
  await clean(admin, 'execute window: association pays the rest, posted', from);

  // A: a FULLY covered cash order (his pocket holds it all) still offers the account picker and posts at once.
  {
    const sp2 = (await must('Admin', 'POST', '/api/spn/sponsorships', { type: 'Direct',
      sponsorship: { nameAr: `KPROOF-PTY-W كفالة مغطاة ${TAG}`, fundId: GEN, createFund: false, targetFamilies: null, startDate: today, endDate: null, notes: null },
      sponsor: { supplierId: sponsor, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: today, endDate: null, notes: null } }, [201])).id;
    const need2 = (await must('Admin', 'POST', `/api/spn/families/${family}/needs`, {
      need: { beneficiaryId: null, titleAr: `KPROOF-PTY-W مصروف مغطى ${TAG}`, kind: 'Repeating', nature: 'Cash', durationTypeId: monthly,
        dueDate: today, endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
      cost: { quantity: null, unitPrice: null, amount: 80 }, cashAlternative: null }, [201])).id;
    await must('Admin', 'POST', `/api/spn/needs/${need2}/submit`, undefined, [200]);
    await must('Admin', 'POST', `/api/spn/sponsorships/${sp2}/activate`, undefined, [204]);
    await must('Admin', 'POST', `/api/spn/sponsorships/${sp2}/assignments`, { needId: need2, memberId: null, fromDate: today }, [201]);
    const member2 = (await must('Admin', 'GET', `/api/spn/sponsorships/${sp2}`)).members[0].id;
    const pay2 = (await must('Admin', 'POST', `/api/spn/sponsorships/${sp2}/payments`, { memberId: member2, amount: 100, paidOn: today,
      reference: `KPROOF ${TAG}`, notes: null }, [201])).id;
    await must('Admin', 'POST', `/api/spn/payments/${pay2}/confirm`, { accountId: cash }, [204]);
    const due2 = await must('Admin', 'GET', `/api/spn/due?sponsorshipId=${sp2}`);
    const row2 = due2.rows.find((r) => r.needId === need2) ?? proof.fail('no due row (covered order)');
    const order2 = (await must('Admin', 'POST', '/api/spn/orders', { sponsorshipId: sp2, kind: 'Cash',
      rows: [{ assignmentId: row2.assignmentId, day: row2.day }], notes: `KPROOF pty web covered ${TAG}` }, [201])).id;
    from = admin.net.length;
    await visit(ap, '/sponsorships?tab=orders');
    await ap.locator('tr', { hasText: `KPROOF-PTY-W كفالة مغطاة ${TAG}` }).first().click();
    const ow2 = dialog(ap, 'spn-order-window');
    await ow2.waitFor();
    await settle(ap);
    await ow2.getByTestId('spn-order-execute').click();
    const ew2 = dialog(ap, 'spn-execute-window');
    await ew2.waitFor();
    await ew2.getByTestId('spn-execute-shortfall').waitFor();
    await settle(ap);
    const picker = await fieldSelect(ew2, 'execute-account').count();
    proof.check('A: a covered order offers the account picker', picker === 1, `pickers ${picker}`);
    if (picker === 1) {
      const opts = await fieldSelect(ew2, 'execute-account').locator('option').allTextContents();
      await fieldSelect(ew2, 'execute-account').selectOption({ label: opts.find((o) => o.includes(`KPROOF-PTY-W خزينة ${TAG}`)) });
    }
    await ew2.getByRole('button', { name: 'تنفيذ', exact: true }).click();
    await ew2.waitFor({ state: 'detached' });
    await settle(ap);
    const st2 = lib.sql1(`select "Status" from fin."FinancialTransactions" where "SourceSponsorshipDocumentId" = '${order2}'`);
    proof.check('A: the expense of the covered order is posted at once (Approved, not a Draft)', st2 === '3', st2);
    await clean(admin, 'A: covered order executed with an account', from);
  }

  // D: removing a type still in use from a supplier-type rule - the server's sentence and «عرض الكل» (the full list).
  {
    const rules = await must('Admin', 'GET', '/api/suppliers/type-rules');
    const rule = rules.find((r) => r.feature === 'Sponsorship') ?? proof.fail('no Sponsorship rule');
    const original = [...rule.supplierTypeIds];
    const donorType = lib.sql1(`select "Id" from sup."SupplierTypes" where "Code" = 'DonorIndividual'`);
    const donorTypeName = lib.sql1(`select "NameAr" from sup."SupplierTypes" where "Code" = 'DonorIndividual'`);
    try {
      from = admin.net.length;
      await visit(ap, '/suppliers?tab=types');
      await settle(ap);
      const fs2 = ap.locator('[data-testid="stype-rule"]', { has: ap.locator('legend', { hasText: rule.nameAr }) });
      await fs2.locator('label', { hasText: donorTypeName }).locator('input[type=checkbox]').uncheck();
      await fs2.getByRole('button', { name: 'حفظ', exact: true }).click();
      await fs2.getByTestId('stype-rule-error').waitFor();
      const sentence = await fs2.getByTestId('stype-rule-error').textContent();
      proof.check('D: the refusal shows the server sentence', /لا يمكن إزالة هذا النوع/.test(sentence ?? ''), (sentence ?? '').slice(0, 120));
      const refused = admin.net.slice(from).filter((r) => r.path.startsWith('/api/suppliers/type-rules/') && r.status === 409);
      proof.check('D: the server refused the rule (409)', refused.length === 1, JSON.stringify(refused));
      await fs2.getByTestId('stype-rule-all').click();
      const win = dialog(ap, 'stype-rule-all-window');
      await win.waitFor();
      const listed = await win.locator('li').count();
      proof.check('D: «عرض الكل» lists more than 20 numbers', listed > 20, `${listed} numbers`);
      await ap.keyboard.press('Escape');
      const back = (await must('Admin', 'GET', '/api/suppliers/type-rules')).find((r) => r.feature === 'Sponsorship').supplierTypeIds;
      proof.check('D: the rule is unchanged', [...back].sort().join() === [...original].sort().join() && back.includes(donorType), '');
      const unexpected = admin.net.slice(from).filter((r) => r.status >= 400 && !(r.path.startsWith('/api/suppliers/type-rules/') && r.status === 409));
      proof.check('D: no other failed call', unexpected.length === 0, JSON.stringify(unexpected));
      await proof.step(admin, 'D: supplier types - RuleInUse with the full list');
    } finally {
      // The rule is put back whatever happened above (BR-007: a configuration set, restored).
      await must('Admin', 'PUT', '/api/suppliers/type-rules/Sponsorship', { supplierTypeIds: original }, [204]);
    }
  }

  // The register filtered by the sponsor + the drawer's party lines.
  from = admin.net.length;
  await visit(ap, `/finance/transactions?tab=register&partyType=Sponsor&partyId=${sponsor}`);
  await settle(ap);
  const partyCells = await ap.locator('[data-testid="transactions-table"] tbody tr, table tbody tr').allTextContents();
  proof.check('register: every row names the sponsor', partyCells.length > 0 && partyCells.every((t) => t.includes(sponsorName)), `${partyCells.length} rows`);
  const expense = lib.sql1(`select "Id" from fin."FinancialTransactions" where "SourceSponsorshipDocumentId" = '${order}'`);
  await visit(ap, `/finance/transactions?tab=register&partyType=Sponsor&partyId=${sponsor}&open=${expense}`);
  await ap.getByTestId('tx-party-lines').waitFor();
  const lines = await ap.getByTestId('tx-party-lines').textContent();
  proof.check('drawer: the party lines name the sponsor, the association and the family', lines.includes(sponsorName) && lines.includes('الجمعية') && lines.includes(familyName), '');
  await clean(admin, 'register party filter + drawer party lines', from);

  // The three reports.
  for (const r of ['party-balances', 'family-received', 'association-money']) {
    from = admin.net.length;
    await visit(ap, `/reports?m=finance&r=${r}`);
    await settle(ap);
    await clean(admin, `report ${r}`, from);
  }

  // The sponsor card → the statement; the family card, and the family's statement.
  from = admin.net.length;
  await visit(ap, `/sponsors/${sponsor}`);
  await ap.getByTestId('sponsor-statement-link').click();
  await dialog(ap, 'party-statement-window').waitFor();
  await settle(ap);
  await clean(admin, 'sponsor card → statement', from);
  from = admin.net.length;
  // FMO-1: the family card reads the documents that name the family (two executed orders: 300 + 80), not its party account.
  await visit(ap, `/beneficiaries/${family}/money`);
  const familyCard = ap.getByTestId('family-finance-card');
  await familyCard.getByTestId('family-finance-received').waitFor();
  await settle(ap);
  const received = await familyCard.getByTestId('family-finance-received').textContent();
  proof.check('family card: it received 380', /380\.00/.test(received ?? ''), received ?? '');
  const partyCalls = admin.net.slice(from).filter((r) => r.path.includes('/party-accounts')).map((r) => r.path);
  proof.check('family card: no party-accounts call and no link to a party account', partyCalls.length === 0
    && (await familyCard.locator('a[href*="tab=parties"]').count()) === 0, partyCalls.join(' | '));
  await clean(admin, 'family card', from);
  // The family's party account itself still works: its statement opens on the Finance tab.
  from = admin.net.length;
  const familyParty = lib.sql1(`select "Id" from fin."PartyAccounts" where "PartyType" = 2 and "PartyId" = '${family}'`);
  proof.check('the family has a party account', !!familyParty, familyParty);
  await visit(ap, `/finance/transactions?tab=parties&open=${familyParty}&view=statement`);
  await dialog(ap, 'party-statement-window').waitFor();
  await settle(ap);
  await clean(admin, 'family statement on the Finance tab', from);
  await admin.context.close();

  // ─── FinanceManager: another money reader ───────────────────────────────────────────────────────────────────────
  const fm = await login(browser, 'FinanceManager');
  from = fm.net.length;
  await visit(fm.page, `/finance/transactions?tab=parties&open=${party}`);
  await dialog(fm.page, 'party-account-window').waitFor();
  await settle(fm.page);
  await clean(fm, 'finance manager: parties tab + account window', from);
  await fm.context.close();

  // ─── the sponsorship-only reader: desktop and phone ────────────────────────────────────────────────────────────
  for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const rd = await login(browser, 'PtyReader', { viewport });
    const rp = rd.page;
    from = rd.net.length;
    await visit(rp, '/finance/transactions?tab=parties');
    await settle(rp);
    const kpis = await rp.locator('.ams-kpi__value').allTextContents();
    proof.check(`reader ${label}: the KPI tiles are «—»`, kpis.length === 3 && kpis.every((k) => k.trim() === '—'), kpis.join(' | '));
    // The list call is the only party-list GET: a money reader would make a second, unpaged one for the KPI tiles.
    const listCalls = rd.net.slice(from).filter((r) => r.method === 'GET' && r.path.split('?')[0] === '/api/finance/party-accounts');
    proof.check(`reader ${label}: no unpaged KPI call`, listCalls.length === 1 && listCalls[0].path.includes('page='), listCalls.map((c) => c.path).join(' | '));
    await clean(rd, `reader ${label}: parties tab`, from);
    from = rd.net.length;
    await visit(rp, `/finance/transactions?tab=parties&open=${party}`);
    const raw = dialog(rp, 'party-account-window');
    await raw.waitFor();
    await settle(rp);
    const moneyCells = await raw.locator('[data-money]').allTextContents();
    proof.check(`reader ${label}: every amount is «—», never 0.00`, moneyCells.length > 0 && moneyCells.every((t) => t.trim() === '—'), moneyCells.join(' | '));
    proof.check(`reader ${label}: no move / limit buttons`, (await raw.getByTestId('party-open-move').count()) + (await raw.getByTestId('pocket-limit-edit').count()) === 0);
    await raw.getByTestId('party-open-statement').click();
    const rsw = dialog(rp, 'party-statement-window');
    await rsw.waitFor();
    await settle(rp);
    proof.check(`reader ${label}: no CSV button`, (await rsw.getByTestId('statement-csv').count()) === 0);
    const opening = await rsw.getByTestId('statement-opening').textContent();
    proof.check(`reader ${label}: the statement amounts are «—»`, opening?.trim() === '—', opening ?? '');
    await clean(rd, `reader ${label}: account and statement windows`, from);
    if (label === 'desktop') {
      // The sponsor page's card link, clicked as this reader (the parties tab's any-of guard lets him in).
      from = rd.net.length;
      await visit(rp, `/sponsors/${sponsor}`);
      await rp.getByTestId('sponsor-statement-link').click();
      await dialog(rp, 'party-statement-window').waitFor();
      await settle(rp);
      proof.check('reader: the card link opened the statement on the Finance tab', rp.url().includes('tab=parties') && rp.url().includes('view=statement'), rp.url());
      await clean(rd, 'reader: sponsor card → statement', from);
    }
    await rp.screenshot({ path: join(OUT, `pty-reader-${viewport.width}.png`) });
    if (label === 'phone') await proof.sweep(rd, 'pty-reader-parties', { table: true });
    await rd.context.close();
  }
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  await browser.close();
  proof.finish();
}
