// RETIRED (NOAPP, review 2026-12-16): this proof drove the loans «تنتظر اعتمادك» tab and /loans/pending (removed by NOAPP); those routes answer 410 Approval.RouteGone.
// The one-step actions are proved by the API's scripts/kproof/noapp/probe.mjs. Kept as history; it exits without running.
console.log('r2wfu1.mjs is retired (NOAPP) - the approval steps it drove were removed.');
process.exit(0);
// R2W-FU1 live proof (A-2 «تنتظر اعتمادك» from `GET /api/finance/loans/pending`), through the real /login. KPROOF-R2W-FU1
// data through the API in node (own borrowers; the fin11/fin15 loans are never acted on, N3). Nothing is deleted.
//   1. FinanceManager: the five non-null sections are drawn; each KPROOF row is in its section; the collection shows the
//      server's sentence, ⚠ (needsReview) and «مع 1 تحصيل آخر معلّق»; the concurrent loan lists the borrower's other
//      loan; the `lnAppr` badge = `/pending/count`.
//   2. FinanceManager's own write-off request (`canApprove` false) has no buttons and reads «أنشأتها أنت — يعتمدها شخص آخر».
//   3. RequireDifferentApprover on (Admin sets, restored in finally): FinanceManager's own payout → no buttons.
//   4. Actions: approve the concurrent loan, «تمت المراجعة», approve a payout → the rows leave, the badge follows.
//   5. Accountant and LoansOfficer: no «تنتظر اعتمادك» tab and no `/loans/pending*` request (the network log).
import { api, must, tokenFor } from './api.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';
import { fundedAccount, loanWorld, nid, today } from './r2lib.mjs';

const proof = new Proof('r2wfu1');
const browser = await launch();
const TAG = newTagFU('R2W-FU1');
const API = process.env.AMS_API_URL ?? 'http://localhost:5280';
const OWN = 'أنشأتها أنت — يعتمدها شخص آخر';

function newTagFU(step) {
  return `${step}-${Date.now().toString(36)}`;
}
const tabCount = async (page, tab) => {
  const t = await page
    .locator(`.hub [role="tab"][data-tab-id="${tab}"] .ams-tabs__count`)
    .first()
    .innerText()
    .catch(() => '0');
  return Number(t.trim() || 0);
};
const submitIfDraft = async (role, id) => {
  const t = await must('FinanceManager', 'GET', `/api/finance/transactions/${id}`);
  if (t.status === 'Draft') await must(role, 'POST', `/api/finance/transactions/${id}/submit`, {});
};
async function register(role, world, name, borrowerId = null) {
  const id = (
    await must(role, 'POST', '/api/finance/loans', {
      borrowerId,
      newBorrower: borrowerId
        ? null
        : {
            fullName: name,
            nationalId: nid(),
            phone: '01000000000',
            centerId: world.center,
            villageId: world.village,
            familyId: null,
            notes: 'KPROOF',
          },
      productId: world.product,
      projectId: world.project,
      registrationDate: today(),
      executionDateOverride: null,
      guarantor: null,
      notes: 'KPROOF',
    })
  ).id;
  return (await must(role, 'GET', `/api/finance/loans/${id}`)).loan;
}
async function payoutPending(role, loanId, account) {
  const doc = await must(role, 'POST', `/api/finance/loans/${loanId}/payout`, {
    accountId: account,
    date: today(),
    method: null,
    reference: null,
  });
  await submitIfDraft(role, doc.transactionId);
  return doc;
}
async function collect(role, loanId, account, amount) {
  const r = await must(role, 'POST', `/api/finance/loans/${loanId}/collections`, {
    date: today(),
    amount,
    accountId: account,
    method: null,
    notes: 'KPROOF',
  });
  await submitIfDraft(role, r.transactionId);
  return r;
}
async function writeOff(role, loanId, reason) {
  const body = new FormData();
  body.append('reason', reason);
  const res = await fetch(`${API}/api/finance/loans/${loanId}/write-off`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await tokenFor(role)}` },
    body,
  });
  if (res.status !== 201 && res.status !== 200) throw new Error(`write-off -> ${res.status}`);
  return (await res.json()).id;
}

let restoreSetting = null;
try {
  // ─── data ──────────────────────────────────────────────────────────────────────────────────────────────────
  const world = await loanWorld(TAG);
  const account = await fundedAccount(TAG, { label: 'خزينة الاعتماد', amount: 80000 });
  // a pending payout (LoansOfficer → FinanceManager may approve)
  const pay = await register('LoansOfficer', world, `KPROOF-مستفيد صرف ${TAG}`);
  const payDoc = await payoutPending('LoansOfficer', pay.id, account);
  // an active loan with two pending collections (one needs review) and an approved needs-review one
  const act = await register('LoansOfficer', world, `KPROOF-مستفيد تحصيل ${TAG}`);
  const actDoc = await payoutPending('LoansOfficer', act.id, account);
  await must(
    'FinanceManager',
    'POST',
    `/api/finance/transactions/${actDoc.transactionId}/approve`,
    {},
  );
  const reviewed = await collect('LoansOfficer', act.id, account, 1300);
  await must(
    'FinanceManager',
    'POST',
    `/api/finance/transactions/${reviewed.transactionId}/approve`,
    {},
  );
  const c1 = await collect('LoansOfficer', act.id, account, 1200);
  const c2 = await collect('LoansOfficer', act.id, account, 900);
  // a concurrent loan for the same borrower (LoansOfficer registers → needs the manager)
  const conc = await register('LoansOfficer', world, null, act.borrowerId);
  // a write-off requested by FinanceManager on a third loan (own → canApprove false)
  const wl = await register('LoansOfficer', world, `KPROOF-مستفيد إعفاء ${TAG}`);
  const wlDoc = await payoutPending('LoansOfficer', wl.id, account);
  await must(
    'FinanceManager',
    'POST',
    `/api/finance/transactions/${wlDoc.transactionId}/approve`,
    {},
  );
  const woId = await writeOff('FinanceManager', wl.id, `KPROOF-${TAG} إعفاء تجربة`);
  const wo = await must('FinanceManager', 'GET', `/api/finance/entries/${woId}`);
  log(
    `data ${TAG}: payout ${payDoc.number}, collections ${c1.number}/${c2.number}, reviewed ${reviewed.number}, concurrent ${conc.number}, write-off ${wo.number}`,
  );

  // ─── 1. FinanceManager: the sections, the rows, the badge ──────────────────────────────────────────────────
  const fm = await login(browser, 'FinanceManager');
  const work = await must('FinanceManager', 'GET', '/api/finance/loans/pending');
  await visit(fm.page, '/finance/loans?tab=pending');
  await fm.page.waitForSelector('[data-testid="pending-payouts"]', { timeout: 15000 });
  const drawn = {};
  for (const s of ['payouts', 'collections', 'review', 'concurrent', 'writeoffs'])
    drawn[s] = (await fm.page.locator(`[data-testid="pending-${s}"]`).count()) === 1;
  proof.check(
    'FinanceManager: every section the API returns (none null) is drawn',
    Object.values(drawn).every(Boolean) &&
      ['payouts', 'collections', 'reviewed', 'concurrentLoans', 'writeOffs'].every((k) =>
        Array.isArray(work[k]),
      ),
    JSON.stringify(drawn),
  );
  const payRow = fm.page.locator(
    `[data-testid="pending-payouts"] li[data-number="${payDoc.number}"]`,
  );
  proof.check(
    `payout ${payDoc.number}: the loan number and «اعتماد»`,
    (await payRow.innerText()).includes(pay.number) &&
      (await payRow.locator('[data-testid="approve-payout"]').count()) === 1,
    '',
  );
  const apiC1 = work.collections.find((c) => c.transactionId === c1.transactionId);
  const c1Row = fm.page.locator(
    `[data-testid="pending-collections"] li[data-number="${c1.number}"]`,
  );
  const c1Text = await c1Row.innerText();
  proof.check(
    `collection ${c1.number}: the server sentence «${apiC1.sentence}»`,
    (await c1Row.locator('[data-testid="collection-sentence"]').innerText()).trim() ===
      apiC1.sentence.trim(),
    '',
  );
  proof.check(
    '… ⚠ when needsReview',
    apiC1.needsReview === c1Text.includes('⚠'),
    `needsReview=${apiC1.needsReview}`,
  );
  proof.check(
    `… «مع ${apiC1.otherPendingOnLoan} تحصيل آخر معلّق»`,
    apiC1.otherPendingOnLoan === 1 && c1Text.includes('مع 1 تحصيل آخر معلّق'),
    String(apiC1.otherPendingOnLoan),
  );
  proof.check(
    `reviewed ${reviewed.number} is in «تحصيلات تحتاج مراجعة»`,
    (await fm.page
      .locator(`[data-testid="pending-review"] li[data-number="${reviewed.number}"]`)
      .count()) === 1,
    '',
  );
  const concRow = fm.page.locator(
    `[data-testid="pending-concurrent"] li[data-loan="${conc.number}"]`,
  );
  proof.check(
    `concurrent ${conc.number}: the borrower's other loan ${act.number} is listed`,
    (await concRow.innerText()).includes(act.number),
    '',
  );
  const woRow = fm.page.locator(`[data-testid="pending-writeoffs"] li[data-number="${wo.number}"]`);
  proof.check(
    `own write-off ${wo.number}: no buttons, «${OWN}»`,
    (await woRow.locator('ams-button').count()) === 0 && (await woRow.innerText()).includes(OWN),
    '',
  );
  const count = (await must('FinanceManager', 'GET', '/api/finance/loans/pending/count')).count;
  proof.check(
    `the lnAppr badge = /pending/count (${count})`,
    (await tabCount(fm.page, 'pending')) === count && work.count === count,
    String(await tabCount(fm.page, 'pending')),
  );
  await proof.step(fm, 'pending › five sections');
  await proof.axe(fm, 'pending');
  await proof.sweep(fm, 'r2wfu1-pending');

  // ─── 2. actions ───────────────────────────────────────────────────────────────────────────────────────────
  await concRow.locator('[data-testid="approve-concurrent"]').click();
  await fm.page.waitForTimeout(1200);
  await fm.page.waitForLoadState('networkidle');
  proof.check(
    'approve the concurrent loan → the row leaves',
    (await fm.page
      .locator(`[data-testid="pending-concurrent"] li[data-loan="${conc.number}"]`)
      .count()) === 0,
    '',
  );
  await fm.page
    .locator(
      `[data-testid="pending-review"] li[data-number="${reviewed.number}"] [data-testid="mark-reviewed"]`,
    )
    .click();
  await fm.page.waitForTimeout(1200);
  await fm.page.waitForLoadState('networkidle');
  proof.check(
    '«تمت المراجعة» → the row leaves',
    (await fm.page
      .locator(`[data-testid="pending-review"] li[data-number="${reviewed.number}"]`)
      .count()) === 0,
    '',
  );
  await payRow.locator('[data-testid="approve-payout"]').click();
  await fm.page.waitForTimeout(1500);
  await fm.page.waitForLoadState('networkidle');
  proof.check(
    'approve the payout → the row leaves and the loan is Active',
    (await fm.page
      .locator(`[data-testid="pending-payouts"] li[data-number="${payDoc.number}"]`)
      .count()) === 0 &&
      (await must('FinanceManager', 'GET', `/api/finance/loans/${pay.id}`)).loan.status ===
        'Active',
    '',
  );
  const after = (await must('FinanceManager', 'GET', '/api/finance/loans/pending/count')).count;
  await fm.page.waitForTimeout(800);
  proof.check(
    `the badge follows (${count} → ${after})`,
    after === count - 3 && (await tabCount(fm.page, 'pending')) === after,
    String(await tabCount(fm.page, 'pending')),
  );
  await proof.step(fm, 'pending › after the actions');

  // ─── 3. RequireDifferentApprover on: FinanceManager's own payout has no buttons ───────────────────────────────
  restoreSetting = (await must('Admin', 'GET', '/api/finance/settings')).find(
    (s) => s.key === 'Finance.RequireDifferentApprover',
  ).value;
  await must('Admin', 'PUT', '/api/finance/settings/Finance.RequireDifferentApprover', {
    value: 'true',
  });
  const own = await register('FinanceManager', world, `KPROOF-مستفيد صرف ذاتي ${TAG}`);
  const ownDoc = await payoutPending('FinanceManager', own.id, account);
  const ownApi = (await must('FinanceManager', 'GET', '/api/finance/loans/pending')).payouts.find(
    (p) => p.transactionId === ownDoc.transactionId,
  );
  await visit(fm.page, '/finance/loans?tab=pending');
  const ownRow = fm.page.locator(
    `[data-testid="pending-payouts"] li[data-number="${ownDoc.number}"]`,
  );
  await ownRow.waitFor({ timeout: 10000 });
  proof.check(
    `RequireDifferentApprover on: own payout ${ownDoc.number} → canApprove false, no buttons, «${OWN}»`,
    ownApi?.canApprove === false &&
      (await ownRow.locator('ams-button').count()) === 0 &&
      (await ownRow.innerText()).includes(OWN),
    '',
  );
  await proof.step(fm, 'pending › own payout (RequireDifferentApprover on)');
  await must('Admin', 'PUT', '/api/finance/settings/Finance.RequireDifferentApprover', {
    value: restoreSetting,
  });
  restoreSetting = null;

  // ─── 4. Accountant and LoansOfficer: no tab, no call ───────────────────────────────────────────────────────
  for (const role of ['Accountant', 'LoansOfficer']) {
    const s = await login(browser, role);
    const calls = [];
    s.page.on('request', (r) => {
      if (r.url().includes('/api/finance/loans/pending')) calls.push(r.url());
    });
    await visit(s.page, '/finance/loans');
    await s.page.waitForTimeout(1500);
    await visit(s.page, '/finance/loans?tab=pending');
    await s.page.waitForTimeout(1000);
    const tab = await s.page.locator('.hub [role="tab"][data-tab-id="pending"]').count();
    proof.check(
      `${role}: no «تنتظر اعتمادك» tab and no /loans/pending* request`,
      tab === 0 && calls.length === 0,
      `tab=${tab} calls=${calls.length}`,
    );
    await proof.step(s, `${role} › loans`);
  }
} catch (e) {
  proof.fail(`crash: ${e?.stack ?? e}`);
} finally {
  if (restoreSetting !== null)
    await api('Admin', 'PUT', '/api/finance/settings/Finance.RequireDifferentApprover', {
      value: restoreSetting,
    });
  await browser.close();
  proof.finish();
}
