import { describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import { transactionNextStep, type TransactionStepRow } from './next-step';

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
