import { describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { mayCheckAccounts, accountNextStep, accountsToCheck, checkedToday, collectionNextStep, loanNextStep, reconciliationNextStep, reconciliationResult, entryNextStep, entrySettleState, needsReconciliation, reviewRoute, transactionNextStep, type EntryStepRow, type ReviewRow, type TransactionStepRow } from './next-step';

const ALL = () => true;
const row = (patch: Partial<TransactionStepRow>): TransactionStepRow => ({
  type: 'Expense',
  status: 'Draft',
  amount: 100,
  accountId: 'a1',
  categoryId: 'c1',
  fromAccountId: null,
  toAccountId: null,
  needsReview: false,
  ...patch,
});

describe('transactionNextStep (FRD)', () => {
  it('a complete Draft posts', () => {
    expect(transactionNextStep(row({}), ALL)?.label).toBe('ترحيل');
  });

  it('a PendingApproval document left from before NOAPP posts too', () => {
    expect(transactionNextStep(row({ status: 'PendingApproval' }), ALL)).toEqual({ label: 'ترحيل', action: 'post', permission: FinancePermissions.Transactions.Submit });
  });

  it('a waiting document with no account or amount asks to complete it, never to post', () => {
    expect(transactionNextStep(row({ accountId: null, amount: 0 }), ALL)?.label).toBe('أكمل البيانات');
    expect(transactionNextStep(row({ status: 'PendingApproval', amount: 0 }), ALL)?.label).toBe('أكمل البيانات');
    expect(transactionNextStep(row({ categoryId: null }), ALL)?.label).toBe('أكمل البيانات');
    expect(transactionNextStep(row({ type: 'Transfer', accountId: null, categoryId: null, fromAccountId: 'a', toAccountId: null }), ALL)?.label).toBe('أكمل البيانات');
  });

  it('a transfer between funds asks to be completed only without the account the money is in', () => {
    const between = { type: 'FundTransfer' as const, categoryId: null };
    expect(transactionNextStep(row({ ...between, accountId: null }), ALL)?.label).toBe('أكمل البيانات');
    expect(transactionNextStep(row(between), ALL)?.label).toBe('ترحيل');
  });

  it('a count needs all the funds: an account holds money of each', () => {
    const { Reconciliation, Funds } = FinancePermissions;
    expect([ALL, (p: string) => p !== Funds.AllFunds, (p: string) => p !== Reconciliation.Prepare].map(mayCheckAccounts)).toEqual([true, false, false]);
  });

  it('a Draft that needs review asks to complete it', () => {
    expect(transactionNextStep(row({ needsReview: true }), ALL)?.action).toBe('open');
  });

  it('an approved income prints its document; other approved, rejected and cancelled rows have nothing', () => {
    expect(transactionNextStep(row({ type: 'Income', status: 'Approved' }), ALL)?.label).toBe('طباعة المستند');
    expect(transactionNextStep(row({ status: 'Approved' }), ALL)).toBeNull();
    expect(transactionNextStep(row({ status: 'Cancelled' }), ALL)).toBeNull();
    expect(transactionNextStep(row({ status: 'Rejected' }), ALL)).toBeNull();
  });

  it('an approved row flagged for review opens its window, never the print or a post', () => {
    const review = { label: 'مراجعة', action: 'open', permission: FinancePermissions.Transactions.View };
    for (const type of ['Income', 'Expense', 'Transfer', 'Adjustment', 'Reversal'] as const) {
      expect(transactionNextStep(row({ type, status: 'Approved', needsReview: true }), ALL)).toEqual(review);
    }
    expect(transactionNextStep(row({ status: 'Cancelled', needsReview: true }), ALL)).toBeNull();
    expect(transactionNextStep(row({ status: 'Rejected', needsReview: true }), ALL)).toBeNull();
  });

  it('shows nothing without the action permission', () => {
    const viewOnly = (p: string) => p === FinancePermissions.Transactions.View;
    expect(transactionNextStep(row({}), viewOnly)).toBeNull();
    expect(transactionNextStep(row({ needsReview: true }), viewOnly)?.label).toBe('أكمل البيانات');
    expect(transactionNextStep(row({ status: 'Approved', needsReview: true }), viewOnly)?.label).toBe('مراجعة');
  });
});

describe('reviewRoute («تمت المراجعة»)', () => {
  const doc = (patch: Partial<ReviewRow>): ReviewRow => ({ type: 'Expense', status: 'Approved', needsReview: true, loanId: null, ...patch });
  const only = (p: string) => (q: string) => q === p;
  const { Loans, Transactions } = FinancePermissions;

  it("a loan collection takes the loans' route with Loans.Manage", () => {
    const collection = doc({ type: 'Income', loanId: 'l1' });
    expect(reviewRoute(collection, only(Loans.Manage))).toEqual({ route: 'collection', permission: Loans.Manage });
    expect(reviewRoute(collection, only(Transactions.Reverse))).toBeNull();
  });

  it("any other document takes the transactions' route with Transactions.Reverse, a loan's payout or reversal too", () => {
    const others = [doc({}), doc({ loanId: undefined }), doc({ type: 'Income' }), doc({ type: 'Transfer' }), doc({ loanId: 'l1' }), doc({ type: 'Reversal', loanId: 'l1' })];
    for (const other of others) {
      expect(reviewRoute(other, only(Transactions.Reverse))).toEqual({ route: 'transaction', permission: Transactions.Reverse });
      expect(reviewRoute(other, only(Loans.Manage))).toBeNull();
    }
  });

  it('nothing for a document that is not posted or not flagged', () => {
    for (const status of ['Draft', 'PendingApproval', 'Rejected', 'Cancelled'] as const) {
      expect(reviewRoute(doc({ status }), ALL)).toBeNull();
      expect(reviewRoute(doc({ status, type: 'Income', loanId: 'l1' }), ALL)).toBeNull();
    }
    expect(reviewRoute(doc({ needsReview: false }), ALL)).toBeNull();
  });
});

describe('entryNextStep (FRD)', () => {
  const entry = (patch: Partial<EntryStepRow>): EntryStepRow => ({ template: 'Bill', status: 'Approved', amount: 400, openAmount: 400, loanId: null, ...patch });
  it('a Draft asks to complete and post it; a system Draft has nothing', () => {
    expect(entryNextStep(entry({ status: 'Draft', openAmount: null }), ALL)).toEqual({ label: 'أكمل وثبّت', action: 'open', permission: FinancePermissions.Entries.Create });
    expect(entryNextStep(entry({ status: 'Draft', template: 'Free' }), ALL)?.permission).toBe(FinancePermissions.Entries.Free);
    expect(entryNextStep(entry({ status: 'Draft', isSystemGenerated: true }), ALL)).toBeNull();
  });
  it('a Pending entry left from before NOAPP posts', () => {
    expect(entryNextStep(entry({ status: 'Pending' }), ALL)?.action).toBe('post');
  });
  it("an open bill is paid, an open amount owed to us collected; a loan's or a settled one has nothing", () => {
    expect(entryNextStep(entry({}), ALL)).toEqual({ label: 'سجّل الدفع', action: 'pay', permission: FinancePermissions.Transactions.Create });
    expect(entryNextStep(entry({ template: 'OwedToUs' }), ALL)?.label).toBe('سجّل التحصيل');
    expect(entryNextStep(entry({ template: 'OwedToUs', loanId: 'l1' }), ALL)).toBeNull();
    expect(entryNextStep(entry({ openAmount: 0 }), ALL)).toBeNull();
    expect(entryNextStep(entry({ template: 'Retype', openAmount: null }), ALL)).toBeNull();
  });
  it('shows nothing without the permission', () => {
    expect(entryNextStep(entry({}), (p) => p !== FinancePermissions.Transactions.Create)).toBeNull();
  });
  it('derives «مسوّاة» / «مدفوع جزئيًا» / «محصّل جزئيًا» from openAmount against amount', () => {
    expect(entrySettleState(entry({ openAmount: 0 }))?.label).toBe('مسوّاة');
    expect(entrySettleState(entry({ openAmount: 150 }))?.label).toBe('مدفوع جزئيًا');
    expect(entrySettleState(entry({ template: 'OwedToUs', openAmount: 150 }))?.label).toBe('محصّل جزئيًا');
    expect(entrySettleState(entry({}))).toBeNull();
    expect(entrySettleState(entry({ status: 'Draft', openAmount: 0 }))).toBeNull();
  });
});

describe('accountNextStep (FRD)', () => {
  const today = '2026-12-19';
  it('a safe is counted, a bank reconciled; a bank is urgent past 30 days or never', () => {
    expect(accountNextStep({ type: 'Cash', isActive: true, lastReconciledOn: '2026-12-15' }, ALL, today)).toEqual({ label: 'جرد خزينة', action: 'reconcile', permission: FinancePermissions.Reconciliation.Prepare, urgent: false });
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: null }, ALL, today)?.label).toBe('مطابقة بنك');
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: null }, ALL, today)?.urgent).toBe(true);
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: '2026-11-18' }, ALL, today)?.urgent).toBe(true);
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: '2026-11-19' }, ALL, today)?.urgent).toBe(false);
  });
  it('an inactive account, or no Reconciliation.Prepare, has nothing', () => {
    expect(accountNextStep({ type: 'Cash', isActive: false }, ALL, today)).toBeNull();
    expect(accountNextStep({ type: 'Cash', isActive: true }, (p) => p !== FinancePermissions.Reconciliation.Prepare, today)).toBeNull();
    expect(accountNextStep({ type: 'Cash', isActive: true }, (p) => p !== FinancePermissions.Reconciliation.View, today)).toBeNull();
    expect(needsReconciliation({ type: 'Cash', isActive: false, lastReconciledOn: null }, today)).toBe(false);
  });
  it('an account already checked today offers nothing: the API takes no second check of the day', () => {
    const at = (type: string, lastReconciledOn: string | null) => ({ type, isActive: true, lastReconciledOn });
    for (const type of ['Cash', 'Bank']) {
      expect(accountNextStep(at(type, today), ALL, today)).toBeNull();
      expect(accountNextStep(at(type, '2026-12-18'), ALL, today)).not.toBeNull();
    }
    expect(checkedToday(at('Cash', today), today)).toBe('جُردت اليوم');
    expect(checkedToday(at('Bank', today), today)).toBe('طوبقت حتى اليوم');
    expect(checkedToday(at('Cash', '2026-12-18'), today)).toBeNull();
    expect(checkedToday(at('Cash', null), today)).toBeNull();
  });
  it('a cash box is due from the seventh day after its last count, or when it was never counted', () => {
    const due = (lastReconciledOn: string | null, day = today) => needsReconciliation({ type: 'Cash', isActive: true, lastReconciledOn }, day);
    expect(due(today)).toBe(false);
    expect(due('2026-12-13')).toBe(false);
    expect(due('2026-12-12')).toBe(true);
    expect(due(null)).toBe(true);
    // Over the end of a year.
    expect(due('2026-12-28', '2027-01-03')).toBe(false);
    expect(due('2026-12-27', '2027-01-03')).toBe(true);
  });
  it('the home takes the cash boxes from the accounts list and the banks from the dashboard', () => {
    const listed = (accountId: string, type: string) => ({ accountId, number: accountId, nameAr: accountId, type, lastReconciled: null });
    const account = (id: string, type: string, lastReconciledOn: string | null) => ({ id, number: id, nameAr: id, type, isActive: true, lastReconciledOn });
    const dashboard = [listed('old-box', 'Cash'), listed('bank', 'Bank')];
    const accounts = [account('week-box', 'Cash', '2026-12-10'), account('fresh-box', 'Cash', '2026-12-18'), account('new-bank', 'Bank', null)];
    const rows = accountsToCheck(dashboard, accounts, today);
    expect(rows.map((a) => [a.accountId, a.lastReconciled])).toEqual([['week-box', '2026-12-10'], ['bank', null]]);
    expect(accountsToCheck(dashboard, undefined, today)).toBe(dashboard);
  });
});

describe('reconciliationNextStep (FRD)', () => {
  it('a Draft asks for the count or the statement; a PendingApproval one posts its difference; approved has nothing', () => {
    expect(reconciliationNextStep({ kind: 'CashCount', status: 'Draft', difference: null }, ALL)?.label).toBe('أدخل العد');
    expect(reconciliationNextStep({ kind: 'BankStatement', status: 'Draft', difference: null }, ALL)?.label).toBe('أدخل رصيد الكشف');
    expect(reconciliationNextStep({ kind: 'CashCount', status: 'PendingApproval', difference: -35 }, ALL)?.label).toBe('ترحيل الفرق');
    expect(reconciliationNextStep({ kind: 'CashCount', status: 'Approved', difference: 0 }, ALL)).toBeNull();
    expect(reconciliationNextStep({ kind: 'CashCount', status: 'Draft', difference: null }, () => false)).toBeNull();
  });
  it('derives «بفرق» / «بلا فرق» on approved rows only', () => {
    expect(reconciliationResult({ kind: 'CashCount', status: 'Approved', difference: -35 })).toBe('WithDifference');
    expect(reconciliationResult({ kind: 'CashCount', status: 'Approved', difference: 0 })).toBe('Matched');
    expect(reconciliationResult({ kind: 'CashCount', status: 'Draft', difference: null })).toBeNull();
  });
});

describe('loanNextStep (FRD)', () => {
  const only = (p: string) => (q: string) => q === p;
  it('a Draft is paid out, a waiting one is activated, an old unposted payout is completed; an Active one is collected; the rest has nothing', () => {
    expect(loanNextStep({ status: 'Draft' }, ALL)).toEqual({ label: 'صرف القرض', action: 'payout', permission: FinancePermissions.Loans.Manage });
    expect(loanNextStep({ status: 'AwaitingApproval' }, ALL)).toEqual({ label: 'تفعيل القرض', action: 'activate', permission: FinancePermissions.Loans.Manage });
    expect(loanNextStep({ status: 'PayoutPending' }, ALL)).toEqual({ label: 'أكمل القرض', action: 'open', permission: FinancePermissions.Loans.Manage });
    expect(loanNextStep({ status: 'Active' }, ALL)).toEqual({ label: 'تحصيل قسط', action: 'collect', permission: FinancePermissions.Loans.Collect });
    for (const status of ['Paid', 'WrittenOff', 'Cancelled']) expect(loanNextStep({ status }, ALL)).toBeNull();
  });
  it('each step needs its permission', () => {
    expect(loanNextStep({ status: 'Draft' }, only(FinancePermissions.Loans.Collect))).toBeNull();
    expect(loanNextStep({ status: 'Active' }, only(FinancePermissions.Loans.Manage))).toBeNull();
  });
  it('«تفعيل القرض» is for Loans.Manage or Loans.Setup, as its call is', () => {
    expect(loanNextStep({ status: 'AwaitingApproval' }, only(FinancePermissions.Loans.Setup))?.permission).toBe(FinancePermissions.Loans.Setup);
    expect(loanNextStep({ status: 'AwaitingApproval' }, only(FinancePermissions.Loans.Collect))).toBeNull();
    expect(loanNextStep({ status: 'Draft' }, only(FinancePermissions.Loans.Setup))).toBeNull();
  });
});

describe('collectionNextStep (FRD)', () => {
  it('a Draft or PendingApproval collection posts; an approved or reversed one has nothing', () => {
    expect(collectionNextStep({ status: 'Draft', reversed: false }, ALL)?.label).toBe('ترحيل');
    expect(collectionNextStep({ status: 'PendingApproval', reversed: false }, ALL)?.action).toBe('post');
    expect(collectionNextStep({ status: 'Approved', reversed: false }, ALL)).toBeNull();
    expect(collectionNextStep({ status: 'Draft', reversed: true }, ALL)).toBeNull();
    expect(collectionNextStep({ status: 'Draft', reversed: false }, (p) => p !== FinancePermissions.Transactions.Submit)).toBeNull();
  });
});
