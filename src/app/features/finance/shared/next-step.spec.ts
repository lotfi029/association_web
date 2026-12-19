import { describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { accountNextStep, collectionNextStep, loanNextStep, reconciliationNextStep, reconciliationResult, entryNextStep, entrySettleState, needsReconciliation, transactionNextStep, type EntryStepRow, type TransactionStepRow } from './next-step';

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

  it('a Draft that needs review asks to complete it', () => {
    expect(transactionNextStep(row({ needsReview: true }), ALL)?.action).toBe('open');
  });

  it('an approved income prints its receipt; other approved, rejected and cancelled rows have nothing', () => {
    expect(transactionNextStep(row({ type: 'Income', status: 'Approved' }), ALL)?.label).toBe('طباعة الإيصال');
    expect(transactionNextStep(row({ status: 'Approved' }), ALL)).toBeNull();
    expect(transactionNextStep(row({ status: 'Cancelled' }), ALL)).toBeNull();
    expect(transactionNextStep(row({ status: 'Rejected' }), ALL)).toBeNull();
  });

  it('shows nothing without the action permission', () => {
    const viewOnly = (p: string) => p === FinancePermissions.Transactions.View;
    expect(transactionNextStep(row({}), viewOnly)).toBeNull();
    expect(transactionNextStep(row({ needsReview: true }), viewOnly)?.label).toBe('أكمل البيانات');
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
  it('a safe is counted, a bank reconciled; urgent past 30 days or never', () => {
    expect(accountNextStep({ type: 'Cash', isActive: true, lastReconciledOn: '2026-12-10' }, ALL, today)).toEqual({ label: 'ابدأ الجرد', action: 'reconcile', permission: FinancePermissions.Reconciliation.Prepare, urgent: false });
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: null }, ALL, today)?.label).toBe('ابدأ التسوية');
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: null }, ALL, today)?.urgent).toBe(true);
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: '2026-11-18' }, ALL, today)?.urgent).toBe(true);
    expect(accountNextStep({ type: 'Bank', isActive: true, lastReconciledOn: '2026-11-19' }, ALL, today)?.urgent).toBe(false);
  });
  it('an inactive account, or no Reconciliation.Prepare, has nothing', () => {
    expect(accountNextStep({ type: 'Cash', isActive: false }, ALL, today)).toBeNull();
    expect(accountNextStep({ type: 'Cash', isActive: true }, (p) => p !== FinancePermissions.Reconciliation.Prepare, today)).toBeNull();
    expect(needsReconciliation({ type: 'Cash', isActive: false, lastReconciledOn: null }, today)).toBe(false);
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
  it('derives «بفرق» / «مطابقة» on approved rows only', () => {
    expect(reconciliationResult({ kind: 'CashCount', status: 'Approved', difference: -35 })).toBe('WithDifference');
    expect(reconciliationResult({ kind: 'CashCount', status: 'Approved', difference: 0 })).toBe('Matched');
    expect(reconciliationResult({ kind: 'CashCount', status: 'Draft', difference: null })).toBeNull();
  });
});

describe('loanNextStep (FRD)', () => {
  const only = (p: string) => (q: string) => q === p;
  it('a Draft (or a pre-NOAPP waiting loan) is completed; an Active one is collected; the rest has nothing', () => {
    for (const status of ['Draft', 'AwaitingApproval', 'PayoutPending']) expect(loanNextStep({ status }, ALL)?.action).toBe('open');
    expect(loanNextStep({ status: 'Active' }, ALL)).toEqual({ label: 'تحصيل قسط', action: 'collect', permission: FinancePermissions.Loans.Collect });
    for (const status of ['Paid', 'WrittenOff', 'Cancelled']) expect(loanNextStep({ status }, ALL)).toBeNull();
  });
  it('each step needs its permission', () => {
    expect(loanNextStep({ status: 'Draft' }, only(FinancePermissions.Loans.Collect))).toBeNull();
    expect(loanNextStep({ status: 'Active' }, only(FinancePermissions.Loans.Manage))).toBeNull();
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
