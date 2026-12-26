import { describe, expect, it } from 'vitest';
import type { TransactionSummary } from '@data/finance/models/transaction.model';
import { rowTitle } from './transaction-labels';

const title = (row: Partial<Record<keyof TransactionSummary, unknown>>, toFund: string | null = null): string => rowTitle(row as unknown as TransactionSummary, toFund);

describe('rowTitle', () => {
  it('is the other party when the row has one', () => {
    expect(title({ type: 'Income', counterpartyNameAr: 'فاعل خير', categoryNameAr: 'تبرعات' })).toBe('فاعل خير');
    expect(title({ type: 'Income', party: { nameAr: 'كفيل' } })).toBe('كفيل');
    expect(title({ type: 'Income', borrowerName: 'مقترض' })).toBe('مقترض');
  });
  it('says what a transfer moved between: accounts, or funds', () => {
    expect(title({ type: 'Transfer', fromAccountNameAr: 'الخزينة', toAccountNameAr: 'البنك' })).toBe('من الخزينة إلى البنك');
    expect(title({ type: 'Transfer', isInterFund: true, fundNameAr: 'الخير', fromAccountNameAr: 'الخزينة' }, 'المطبخ')).toBe('من الخير إلى المطبخ');
  });
  it('never hides that a side of a transfer was not given', () => {
    expect(title({ type: 'Transfer', isInterFund: true, fundNameAr: 'الخير' })).toBe('من الخير إلى —');
    expect(title({ type: 'Transfer' })).toBe('—');
  });
  it('falls back to the category, then to «—»', () => {
    expect(title({ type: 'Expense', categoryNameAr: 'كهرباء' })).toBe('كهرباء');
    expect(title({ type: 'Adjustment', categoryNameAr: 'فرق جرد', accountNameAr: 'الخزينة' })).toBe('فرق جرد في الخزينة');
    expect(title({ type: 'Expense' })).toBe('—');
  });
});
