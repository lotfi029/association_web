import { describe, expect, it } from 'vitest';
import { FinancePermissions } from '@core/permissions/permissions';
import type { FinanceDashboard, FinanceFundBalance } from '@data/finance/models/finance-dashboard.model';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import { docStep, fundsBelowZero, lateLoans, missingOf, moneyNow, oldestCheck } from './home-view';

const { Submit, View } = FinancePermissions.Transactions;
const fund = (fundId: string, cash: number, bank: number, accounts: readonly (readonly [string, string])[] = []): FinanceFundBalance => ({
  fundId, fundNameAr: `صندوق ${fundId}`, fundKind: 'Other', cash, bank, total: cash + bank,
  accounts: accounts.map(([accountId, type]) => ({ accountId, type, number: accountId, nameAr: accountId, isActive: true, balance: 0 })),
});
const dashboard = (patch: Partial<FinanceDashboard>): FinanceDashboard => ({ funds: [], cashTotal: 0, bankTotal: 0, accountsNotReconciled: [], ...patch }) as unknown as FinanceDashboard;
const doc = (patch: Partial<TransactionSummary> = {}): TransactionSummary =>
  ({ type: 'Expense', status: 'Draft', date: '2026-12-20', amount: 75, accountId: 'a', categoryId: 'c', fromAccountId: null, toAccountId: null, needsReview: false, ...patch }) as TransactionSummary;

describe('moneyNow', () => {
  it('keeps the bank and the cash apart, and counts an account two funds use once', () => {
    const d = dashboard({ cashTotal: 30, bankTotal: -5, funds: [fund('1', 10, 0, [['x', 'Cash'], ['b', 'Bank']]), fund('2', 20, -5, [['x', 'Cash'], ['y', 'Cash']])] });
    expect(moneyNow(d)).toEqual({ bank: -5, cash: 30, banks: 1, boxes: 2 });
  });

  it('says nothing for a person with no fund, never 0', () => {
    expect(moneyNow(dashboard({}))).toBeNull();
    expect(moneyNow(undefined)).toBeNull();
  });
});

describe('fundsBelowZero', () => {
  it('goes by the whole balance, never by one part, the lowest first', () => {
    const d = dashboard({ funds: [fund('1', -50, 80), fund('2', -10, 0), fund('3', 0, 0), fund('4', 5, -100)] });
    expect(fundsBelowZero(d).map((f) => [f.fundId, f.total])).toEqual([['4', -95], ['2', -10]]);
  });
});

describe('docStep: the one button of a waiting document', () => {
  const poster = (p: string) => p === Submit || p === View;
  const reader = (p: string) => p === View;

  it('posts at once when nothing is missing, whatever its type', () => {
    expect(docStep(doc(), poster)).toEqual({ label: 'ترحيل', action: 'post' });
    expect(docStep(doc({ type: 'Transfer', accountId: null, categoryId: null, fromAccountId: 'a', toAccountId: 'b' }), poster).action).toBe('post');
    expect(docStep(doc({ type: 'Reversal', categoryId: null }), poster).action).toBe('post');
  });

  it('opens the window at the question when something is missing', () => {
    expect(docStep(doc({ accountId: null, amount: 0 }), poster)).toEqual({ label: 'إكمال', action: 'complete' });
    expect(missingOf(doc({ accountId: null, amount: 0 }))).toEqual(['الحساب', 'المبلغ']);
  });

  it('a hidden amount is not a missing one', () => {
    expect(missingOf(doc({ amount: null as unknown as number }))).toEqual([]);
  });

  it('a flagged document is looked at, never posted from the list', () => {
    expect(docStep(doc({ needsReview: true }), poster)).toEqual({ label: 'مراجعة', action: 'open' });
  });

  it('who may not post only opens it', () => {
    expect([docStep(doc(), reader), docStep(doc({ accountId: null }), reader)]).toEqual([{ label: 'فتح', action: 'open' }, { label: 'فتح', action: 'open' }]);
  });
});

describe('oldestCheck', () => {
  const row = (accountId: string, type: string, lastReconciled: string | null) => ({ accountId, number: accountId, nameAr: accountId, type, lastReconciled });
  const rows = [row('a', 'Cash', '2026-12-10'), row('b', 'Bank', '2026-10-01'), row('c', 'Cash', '2026-12-01'), row('d', 'Cash', null)];

  it('names the one never counted, else the longest ago, and says how many more', () => {
    expect(oldestCheck(rows, 'Cash')).toEqual({ account: rows[3], more: 2 });
    expect(oldestCheck(rows.slice(0, 3), 'Cash')).toEqual({ account: rows[2], more: 1 });
    expect(oldestCheck(rows, 'Bank')).toEqual({ account: rows[1], more: 0 });
    expect(oldestCheck([], 'Cash')).toBeNull();
  });
});

describe('lateLoans', () => {
  it('adds up the late loans of every centre', () => {
    expect(lateLoans({ byCenter: [{ late: 2 }, { late: 0 }, { late: 1 }] })).toBe(3);
  });
});
