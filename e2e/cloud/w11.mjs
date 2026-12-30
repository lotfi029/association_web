// RETIRED (NOAPP, review 2026-12-16): this proof drove the reconciliation «اعتماد وترحيل الفرق» step (NOAPP: «ترحيل» posts at submit); those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('w11.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// W11 live proof (docs/WEB-CHAIN-PLAN.md W11 — Finance 4: reconciliation, reports and badges), as Accountant,
// FinanceManager and Admin through the real /login. KPROOF data: this run's OWN cash account (a KPROOF name, opening
// balance), reconciled only here — concurrent proofs use other accounts. The finance users come from the API's finance
// fixture; the fixture's Kitchen world (chain()) is not needed here, so only the admin token is taken (the /api/auth rate
// limit is shared with the other proofs). Every UI step records role, action, URL, /api/ statuses (no 403, no 5xx) and
// the visible-GUID check; the touched pages get the Latin-word check and the responsive sweep.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { finlib, lib } from './chain.mjs';
import { navBadge, latinWords, launch, log, login, Proof, visit, todaysBell } from './login.mjs';

const proof = new Proof('w11');
todaysBell(); // the counts read below are on that bell (association_docs#293)
const browser = await launch();
const numbers = {};
const drawer = (page) => page.locator('.ams-drawer').first();
const field = (scope, label) => scope.locator('ams-field', { hasText: label }).first();
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
const latin = async (session, label) => {
  const words = await latinWords(session.page);
  proof.check(`Arabic-only: no Latin words on ${label} (${session.role})`, words.length === 0, words.join(', ') || 'none');
};
const R = '/api/finance/reconciliations';
const onPath = (method, suffix) => (r) => r.request().method() === method && new URL(r.url()).pathname.endsWith(suffix);
// D1 (design v2): an old nav item's badge, read from the bell (login.mjs `navBadge`).
const badge = (page, navId) => navBadge(page, navId);
const OUT = join(import.meta.dirname, 'out');
/** login() once more when the shared dev server reloaded the page mid-login (another agent's rebuild) or the shared
 * /api/auth rate limit swallowed the click — the proof's own logins stay at three. */
const signIn = async (role) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await login(browser, role);
    } catch (error) {
      if (attempt >= 3) throw error;
      log(`${role}: login attempt ${attempt} failed (${String(error?.message ?? error).split('\n')[0]}); retrying`);
      await new Promise((r) => setTimeout(r, 15000));
    }
  }
};

try {
  // ─── data: the finance users, and this run's own KPROOF cash account (opening 500, ten days ago) ────────────────────
  const fin = await finlib();
  const tag = `${Date.now().toString(36).toUpperCase()}`;
  const f = { tag, tokens: { admin: await lib.adminToken() } };
  const ff = await fin.financeFixture(f);
  const acc = ff.tokens.accountant;
  const fm = ff.tokens.financemanager;
  const accountName = `KPROOF-خزينة W11 ${tag}`;
  const accountId = await fin.createAccount(fm, { nameAr: accountName, fundId: fin.FUND.general(), opening: 500, date: lib.dayOffset(-10) });
  numbers.account = (await lib.api('GET', `/api/finance/accounts/${accountId}`, fm)).number;
  const asOf = lib.dayOffset(-1);
  log(`data ${tag}: account ${numbers.account} «${accountName}» opening 500, as-of ${asOf}`);

  // ─── Accountant: a cash count with a shortage, prepared in the UI ─────────────────────────────────────────────────
  const as = await signIn('Accountant');
  await visit(as.page, '/finance/reconciliations');
  await as.page.getByRole('button', { name: 'جرد خزينة' }).click();
  const form = as.page.locator('[data-testid="reconciliation-create"]');
  await field(form, 'الخزينة').locator('select').selectOption(accountId);
  await field(form, 'حتى تاريخ').locator('input').fill(asOf);
  // FW: the create window asks the account and the date; the notes are under «المزيد من التفاصيل».
  await as.page.locator('[data-testid="quick-more"] button').click();
  await field(as.page.locator('[data-testid="quick-details"]'), 'ملاحظات').locator('input').fill(`KPROOF W11 ${tag}`);
  const [created] = await Promise.all([as.page.waitForResponse(onPath('POST', R)), as.page.getByRole('button', { name: 'إنشاء الجرد' }).click()]);
  const recId = (await created.json()).id;
  numbers.reconciliation = (await lib.api('GET', `${R}/${recId}`, acc)).number;
  proof.check('W11 Accountant: «جرد خزينة» → POST 201, the drawer opens on the Draft', created.status() === 201, numbers.reconciliation);
  const d = drawer(as.page);
  await d.locator('[data-testid="cash-count"]').waitFor();
  await d.locator('[data-denomination="200"] input').fill('2');
  await d.locator('[data-denomination="50"] input').fill('1');
  const total = await text(d.locator('[data-testid="count-total"]'));
  const preview = await text(d.locator('[data-testid="preview-figures"]'));
  proof.check('W11 Accountant: the live count total 450.00 against the system 500.00, difference −50.00', total.includes('450.00') && preview.includes('500.00') && preview.includes('-50.00'), `${total} | ${preview}`);
  // no reason → the client refuses (no submit request)
  const before = as.net.length;
  await d.getByRole('button', { name: 'إرسال للاعتماد' }).click();
  await as.page.waitForTimeout(500);
  const submitsNoReason = as.net.slice(before).filter((c) => c.method === 'POST' && c.path.endsWith('/submit')).length;
  const reasonMsg = await d.locator('[data-testid="reason-error"]').innerText().catch(() => '');
  proof.check('W11 Accountant: a difference without a reason → «يحتاج سببًا», no submit sent (Reconciliation.ReasonRequired mirrored)', submitsNoReason === 0 && reasonMsg.includes('سبب'), reasonMsg);
  await field(d, 'سبب الفرق').locator('input').fill('KPROOF W11: عجز خمسين جنيهًا في الجرد');
  const [countPut, submitted] = await Promise.all([
    as.page.waitForResponse(onPath('PUT', '/cash-count')).catch(() => null),
    as.page.waitForResponse(onPath('POST', `${recId}/submit`)),
    d.getByRole('button', { name: 'إرسال للاعتماد' }).click(),
  ]);
  await as.page.waitForTimeout(600);
  const afterSubmit = await lib.api('GET', `${R}/${recId}`, acc);
  proof.check('W11 Accountant: «إرسال للاعتماد» saves the count (PUT) then submits → PendingApproval, snapshot system 500 counted 450 difference −50',
    countPut?.status() === 204 && submitted.status() === 204 && afterSubmit.status === 'PendingApproval' && afterSubmit.systemBalance === 500 && afterSubmit.countedBalance === 450 && afterSubmit.difference === -50,
    `${afterSubmit.status} ${afterSubmit.systemBalance}/${afterSubmit.countedBalance}/${afterSubmit.difference}`);
  await proof.step(as, `W11 cash count ${numbers.reconciliation} submitted`);
  await latin(as, 'the reconciliation drawer');
  await proof.sweep(as, 'w11-acc-reconciliation', { drawer: '.ams-drawer' });

  // OpenExists: a second cash count on the same account → the Arabic 409 and «فتح الجرد المفتوح»
  await visit(as.page, '/finance/reconciliations');
  await as.page.getByRole('button', { name: 'جرد خزينة' }).click();
  await field(form, 'الخزينة').locator('select').selectOption(accountId);
  const [dup] = await Promise.all([as.page.waitForResponse(onPath('POST', R)), as.page.getByRole('button', { name: 'إنشاء الجرد' }).click()]);
  const dupBody = await dup.json();
  await as.page.getByRole('button', { name: 'فتح الجرد المفتوح' }).click();
  await d.locator('[data-testid="reconciliation-detail"]').waitFor();
  proof.check('W11 Accountant: a second count on the account → 409 Reconciliation.OpenExists «' + (dupBody.detail ?? '') + '», «فتح الجرد المفتوح» opens it',
    dup.status() === 409 && dupBody.title === 'Reconciliation.OpenExists' && new URL(as.page.url()).searchParams.get('open') === recId, `${dup.status()} ${dupBody.title}`);
  await proof.step(as, 'W11 OpenExists → open the existing one');
  await latin(as, 'the reconciliations list');
  await proof.sweep(as, 'w11-acc-reconciliations', { table: true });

  // ─── Accountant: a bank statement — statement balance + cleared items from the candidates, difference 0 ──────────────
  const bankId = await fin.createAccount(fm, {
    nameAr: `KPROOF-بنك W11 ${tag}`, type: 'Bank', fundId: fin.FUND.general(), opening: 1000, date: lib.dayOffset(-10), bankName: 'KPROOF Bank', accountNumber: `KP-W11-${tag}`,
  });
  const deposit = await fin.income(acc, { accountId: bankId, amount: 300, date: lib.dayOffset(-5), method: 'BankTransfer' });
  await fin.submit(acc, deposit);
  await fin.approve(fm, deposit);
  numbers.deposit = (await fin.txn(acc, deposit)).number;
  await visit(as.page, '/finance/reconciliations');
  await as.page.getByRole('button', { name: 'مطابقة بنك' }).click();
  await field(form, 'الحساب البنكي').locator('select').selectOption(bankId);
  await field(form, 'حتى تاريخ').locator('input').fill(asOf);
  const [bankCreated] = await Promise.all([as.page.waitForResponse(onPath('POST', R)), as.page.getByRole('button', { name: 'إنشاء المطابقة' }).click()]);
  const bankRecId = (await bankCreated.json()).id;
  numbers.bankReconciliation = (await lib.api('GET', `${R}/${bankRecId}`, acc)).number;
  const candidates = d.locator('[data-testid="candidates"]');
  await candidates.locator('td', { hasText: numbers.deposit }).waitFor({ timeout: 10000 });
  await field(d, 'رصيد الكشف').locator('input').fill('1300');
  await as.page.waitForTimeout(400);
  const beforeTick = await text(d.locator('[data-testid="preview-figures"]'));
  await candidates.locator('tr', { hasText: numbers.deposit }).locator('input[type="checkbox"]').check();
  await as.page.waitForTimeout(400);
  const afterTick = await text(d.locator('[data-testid="preview-figures"]'));
  proof.check(`W11 Accountant: bank statement 1300 with ${numbers.deposit} unticked → a deposit in transit 300.00, difference 300.00; ticked → difference 0.00`,
    beforeTick.includes('300.00') && /الفرق 300\.00/.test(beforeTick) && /الفرق 0\.00/.test(afterTick), `${beforeTick} | ${afterTick}`);
  const [bankSubmit] = await Promise.all([as.page.waitForResponse(onPath('POST', `${bankRecId}/submit`)), d.getByRole('button', { name: 'إرسال للاعتماد' }).click()]);
  const bankAfter = await lib.api('GET', `${R}/${bankRecId}`, acc);
  proof.check('W11 Accountant: «إرسال للاعتماد» saves the statement balance and the cleared item, submits with no reason → PendingApproval, difference 0',
    bankSubmit.status() === 204 && bankAfter.status === 'PendingApproval' && bankAfter.statementBalance === 1300 && bankAfter.difference === 0 && bankAfter.clearedLedgerEntryIds.length === 1,
    `${bankAfter.status} statement ${bankAfter.statementBalance} difference ${bankAfter.difference} cleared ${bankAfter.clearedLedgerEntryIds.length}`);
  await proof.step(as, `W11 bank statement ${numbers.bankReconciliation} submitted`);
  await latin(as, 'the bank statement drawer');
  await proof.sweep(as, 'w11-acc-bank', { drawer: '.ams-drawer' });

  // ─── the balance moves after submit (API): an income dated before the as-of date, approved ─────────────────────────
  const late = await fin.income(acc, { accountId, amount: 20, date: lib.dayOffset(-3) });
  await fin.submit(acc, late);
  await fin.approve(fm, late);
  numbers.lateIncome = (await fin.txn(acc, late)).number;
  log(`moved: ${numbers.lateIncome} +20 dated ${lib.dayOffset(-3)} approved → balance ${(await lib.api('GET', `/api/finance/accounts/${accountId}`, fm)).balance}`);

  // ─── FinanceManager: approve → 409 SnapshotChanged → the banner → «إعادة إلى المسودة» ────────────────────────────────
  const fms = await signIn('FinanceManager');
  await visit(fms.page, `/finance/reconciliations?open=${recId}`);
  const fd = drawer(fms.page);
  await fd.locator('[data-testid="reconciliation-detail"]').waitFor();
  const [stale] = await Promise.all([fms.page.waitForResponse(onPath('POST', `${recId}/approve`)), fd.getByRole('button', { name: 'اعتماد وترحيل الفرق' }).click()]);
  const staleBody = await stale.json();
  const banner = fd.locator('[data-testid="snapshot-changed"]');
  await banner.waitFor({ timeout: 8000 });
  numbers.snapshotChanged = staleBody.detail;
  proof.check('W11 FinanceManager: approve after the balance moved → 409 Reconciliation.SnapshotChanged, the banner with «إعادة إلى المسودة»',
    stale.status() === 409 && staleBody.title === 'Reconciliation.SnapshotChanged' && (await text(banner)).includes('إعادة إلى المسودة'), `«${staleBody.detail}»`);
  await proof.step(fms, 'W11 SnapshotChanged banner');
  await latin(fms, 'the SnapshotChanged banner');
  await proof.sweep(fms, 'w11-fm-snapshot-changed', { drawer: '.ams-drawer' });
  const [back] = await Promise.all([fms.page.waitForResponse(onPath('POST', `${recId}/return-to-draft`)), banner.getByRole('button', { name: 'إعادة إلى المسودة' }).click()]);
  await fms.page.waitForTimeout(600);
  const draftAgain = await lib.api('GET', `${R}/${recId}`, acc);
  proof.check('W11 FinanceManager: «إعادة إلى المسودة» → 204, Draft again with the count kept (450)', back.status() === 204 && draftAgain.status === 'Draft' && draftAgain.countedBalance === 450, `${draftAgain.status} counted ${draftAgain.countedBalance}`);
  await proof.step(fms, 'W11 return to draft');

  // ─── Accountant: re-submit (system now 520 → difference −70) ─────────────────────────────────────────────────────
  await visit(as.page, `/finance/reconciliations?open=${recId}`);
  await d.locator('[data-testid="cash-count"]').waitFor();
  const preview2 = await text(d.locator('[data-testid="preview-figures"]'));
  await field(d, 'سبب الفرق').locator('input').fill('KPROOF W11: عجز سبعين جنيهًا بعد إعادة الجرد');
  const [resub] = await Promise.all([as.page.waitForResponse(onPath('POST', `${recId}/submit`)), d.getByRole('button', { name: 'إرسال للاعتماد' }).click()]);
  const resubmitted = await lib.api('GET', `${R}/${recId}`, acc);
  proof.check('W11 Accountant: re-submitted with the new system 520.00 → difference −70', resub.status() === 204 && preview2.includes('520.00') && resubmitted.difference === -70, `${preview2}`);
  await proof.step(as, 'W11 re-submit');

  // ─── FinanceManager: approve → the ADJ_ document ──────────────────────────────────────────────────────────────────
  await visit(fms.page, `/finance/reconciliations?open=${recId}`);
  await fd.locator('[data-testid="reconciliation-detail"]').waitFor();
  const [approved] = await Promise.all([fms.page.waitForResponse(onPath('POST', `${recId}/approve`)), fd.getByRole('button', { name: 'اعتماد وترحيل الفرق' }).click()]);
  const approvedBody = await approved.json();
  const adjCell = fd.locator('[data-testid="adjustment-number"]');
  await adjCell.waitFor({ timeout: 8000 });
  numbers.adjustment = approvedBody.adjustmentNumber;
  const adj = await fin.txn(fm, approvedBody.adjustmentTransactionId);
  const balanceAfter = (await lib.api('GET', `/api/finance/accounts/${accountId}`, fm)).balance;
  proof.check('W11 FinanceManager: «اعتماد وترحيل الفرق» → 200 with an ADJ_ document (Approved, 70, dated the as-of date), shown in the drawer; the balance = counted 450',
    approved.status() === 200 && /^ADJ_\d+$/.test(numbers.adjustment ?? '') && adj.type === 'Adjustment' && adj.status === 'Approved' && adj.amount === 70 && adj.date === asOf
      && (await text(adjCell)).includes(numbers.adjustment) && balanceAfter === 450,
    `${numbers.adjustment} ${adj.type}/${adj.status}/${adj.amount}/${adj.date}; balance ${balanceAfter}`);
  const locked = await text(fd.locator('[data-testid="period-locked"]'));
  proof.check('W11 FinanceManager: the approved drawer says the period is locked', locked.includes('مقفلة'), locked);
  await proof.step(fms, `W11 approved ${numbers.reconciliation} → ${numbers.adjustment}`);
  await latin(fms, 'the approved reconciliation');
  await proof.sweep(fms, 'w11-fm-approved', { drawer: '.ams-drawer' });

  // the bank statement: approved with no difference → no adjustment
  await visit(fms.page, `/finance/reconciliations?open=${bankRecId}`);
  await fd.locator('[data-testid="reconciliation-detail"]').waitFor();
  const [bankApproved] = await Promise.all([fms.page.waitForResponse(onPath('POST', `${bankRecId}/approve`)), fd.getByRole('button', { name: 'اعتماد وترحيل الفرق' }).click()]);
  const bankApprovedBody = await bankApproved.json();
  await fd.locator('[data-testid="adjustment-number"]').waitFor({ timeout: 8000 });
  proof.check(`W11 FinanceManager: the bank statement ${numbers.bankReconciliation} approved with no difference → no adjustment, «لا فرق»`,
    bankApproved.status() === 200 && bankApprovedBody.adjustmentNumber === null && (await text(fd.locator('[data-testid="adjustment-number"]'))).includes('لا فرق'), JSON.stringify(bankApprovedBody.difference));
  await proof.step(fms, `W11 approved ${numbers.bankReconciliation}`);

  // ─── the period lock: a document dated in the reconciled period → Finance.PeriodReconciled ───────────────────────────
  const inPeriod = await fin.expense(acc, { accountId, amount: 10, date: lib.dayOffset(-2) });
  await fin.submit(acc, inPeriod);
  numbers.inPeriod = (await fin.txn(acc, inPeriod)).number;
  const lockRes = await lib.request('POST', `/api/finance/transactions/${inPeriod}/approve`, { token: fm });
  numbers.periodReconciled = lockRes.data?.detail;
  proof.check(`W11 API: ${numbers.inPeriod} dated ${lib.dayOffset(-2)} (in the reconciled period) → 409 Finance.PeriodReconciled «${lockRes.data?.detail ?? ''}»`,
    lockRes.status === 409 && lockRes.data?.title === 'Finance.PeriodReconciled', `${lockRes.status} ${lockRes.data?.title}`);

  // ─── badges: fAppr / fRev / fOver for the right roles ─────────────────────────────────────────────────────────────
  const apprCount = (await lib.api('GET', '/api/finance/approvals?page=1&size=1', fm)).totalCount;
  const revCount = (await lib.api('GET', '/api/finance/transactions?status=Draft&needsReview=true&page=1&size=1', acc)).totalCount;
  let overCount = 0;
  for (let page = 1; page <= 10; page++) {
    const p = await lib.api('GET', `/api/finance/sponsorships?overdueOnly=true&page=${page}&size=200`, acc);
    overCount += p.items.reduce((s, x) => s + x.totals.overdueCount, 0);
    if (page * 200 >= p.totalCount) break;
  }
  // R2W9: a zero badge is not drawn (it reads `null`) — an API count of 0 expects no badge.
  const shownCount = (n) => (n > 0 ? n : null);
  await visit(fms.page, '/finance/dashboard');
  await fms.page.waitForTimeout(1500);
  const fmBadges = { fAppr: await badge(fms.page, 'fappr'), fRev: await badge(fms.page, 'ftx'), fOver: await badge(fms.page, 'fspn') };
  proof.check('W11 FinanceManager: nav badges fAppr / fRev / fOver match the API counts', fmBadges.fAppr === shownCount(apprCount) && fmBadges.fRev === shownCount(revCount) && fmBadges.fOver === shownCount(overCount),
    `badges ${JSON.stringify(fmBadges)} vs API ${JSON.stringify({ fAppr: apprCount, fRev: revCount, fOver: overCount })}`);
  await proof.step(fms, 'W11 FinanceManager badges');
  await visit(as.page, '/finance/dashboard');
  await as.page.waitForTimeout(1500);
  const accBadges = { fAppr: await badge(as.page, 'fappr'), fRev: await badge(as.page, 'ftx'), fOver: await badge(as.page, 'fspn') };
  const accApprItem = await as.page.locator('[data-nav-id="fappr"]').count();
  proof.check('W11 Accountant: fRev and fOver shown, no «الاعتمادات» item (no Transactions.Approve) so no fAppr and no approvals call',
    accApprItem === 0 && accBadges.fAppr === null && accBadges.fRev === shownCount(revCount) && accBadges.fOver === shownCount(overCount) && !as.net.some((c) => c.path.startsWith('/api/finance/approvals')),
    JSON.stringify(accBadges));
  await proof.step(as, 'W11 Accountant badges');
  // the in-period document stayed pending so fAppr counted it; cancelled now (BR-007: cancel, never delete)
  await lib.api('POST', `/api/finance/transactions/${inPeriod}/cancel`, acc, { reason: 'KPROOF W11: مستند اختبار قفل الفترة' }, [204]);
  await fms.context.close();

  // ─── reports: each of the 10 opens as the Accountant, CSV downloads in Arabic ─────────────────────────────────────
  const reports = [
    ['fund', 'كشف الصندوق'],
    ['account', 'كشف حساب', `&accountId=${accountId}&from=${lib.dayOffset(-10)}`],
    ['balances', 'الأرصدة في تاريخ'],
    ['cash', 'حركة النقدية'],
    ['bank', 'حركة البنوك'],
    ['ie', 'الإيرادات والمصروفات'],
    ['kitchen', 'تقرير المطبخ المالي'],
    ['spn', 'تقرير الكفالات', '&groupBy=sponsor'],
    ['aging', 'أعمار المتأخرات'],
    ['register', 'سجل المستندات'],
  ];
  for (const [key, label, extra] of reports) {
    await visit(as.page, `/finance/reports?r=${key}${extra ?? ''}`);
    const view = as.page.locator(`[data-report-view="${key}"]`);
    await view.waitFor({ timeout: 15000 });
    const body = await text(view);
    const [download] = await Promise.all([as.page.waitForEvent('download', { timeout: 20000 }), as.page.locator('[data-testid="report-csv"]').click()]);
    const path = join(OUT, `w11-${key}.csv`);
    await download.saveAs(path);
    const bytes = readFileSync(path);
    let decoded = '';
    let utf8 = true;
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      utf8 = false;
    }
    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    const arabic = /[؀-ۿ]/.test(decoded);
    const firstLine = decoded.replace(/^﻿/, '').split(/\r?\n/)[0];
    proof.check(`W11 Accountant: report «${label}» opens and its CSV downloads as UTF-8 with Arabic (${download.suggestedFilename()})`,
      body.length > 0 && utf8 && arabic, `${bytes.length} bytes, BOM ${bom}, first line «${firstLine.slice(0, 80)}»`);
    if (key === 'account') {
      proof.check('W11 Accountant: the account statement shows the ADJ_ row and the closing 450.00', body.includes(numbers.adjustment) && body.includes('450.00'), body.slice(0, 160));
    }
    await proof.step(as, `W11 report ${key}`, { expectUrl: '/finance/reports' });
    await latin(as, `the report «${label}»`);
    if (['fund', 'account', 'spn', 'register'].includes(key)) await proof.sweep(as, `w11-acc-report-${key}`, {});
  }
  await as.context.close();

  // ─── HR regression ──────────────────────────────────────────────────────────────────────────────────────────────
  const adm = await signIn('Admin');
  for (const path of ['/employees', '/departments', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
  }
  await adm.context.close();
  log(`numbers ${JSON.stringify(numbers)}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
