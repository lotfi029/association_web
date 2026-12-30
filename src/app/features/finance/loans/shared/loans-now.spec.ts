import { describe, expect, it } from 'vitest';
import type { LoanFigures } from '@data/finance/models/loan.model';
import { plainText } from '@util/date';
import { dueText, loansNow, nowGroup, requiredNow, type NowLoan } from './loans-now';

const TODAY = '2026-12-26';

const loan = (patch: Partial<Omit<NowLoan, 'figures'>> = {}, figures: Partial<LoanFigures> = {}): NowLoan => ({
  number: 'LN_1',
  status: 'Active',
  amount: 12000,
  installmentCount: 12,
  installmentAmount: 900,
  lastInstallmentAmount: 905,
  ...patch,
  figures: {
    collected: 0, remaining: 10800, paidCount: 0, remainingCount: 12, paymentRatio: 0, dueToDate: 0, late: 0, requiredThisMonth: 0,
    amountThisMonth: 0, paidThisMonth: 0, firstUnpaid: null, lastInstallmentDate: '2027-12-01', displayStatus: 'Regular', ...figures,
  },
});

describe('nowGroup (late, or due soon)', () => {
  const due = (firstUnpaid: string | null, late = 0) => nowGroup(loan({}, { firstUnpaid, late }), TODAY);

  it('late is the count the API sends, whatever the date', () => {
    expect(due('2026-10-01', 3)).toBe('late');
  });

  it('near is what the API says, whatever the date', () => {
    const soon = (dueSoon: boolean, firstUnpaid: string) => nowGroup(loan({}, { firstUnpaid, dueSoon }), TODAY);
    expect(soon(true, '2026-12-29')).toBe('soon');
    expect(soon(false, '2026-12-30')).toBeNull();
    expect(nowGroup(loan({}, { firstUnpaid: '2026-12-20', dueSoon: false, late: 1 }), TODAY)).toBe('late');
  });

  it('an API that does not say: due up to the seventh day, the next month included; the eighth day waits', () => {
    expect(due('2026-12-26')).toBe('soon');
    expect(due('2027-01-02')).toBe('soon');
    expect(due('2027-01-03')).toBeNull();
  });

  it('past its date and still inside the grace days: due, not late', () => {
    expect(due('2026-12-23')).toBe('soon');
  });

  it('nothing left to pay is not asked for', () => {
    expect(due(null)).toBeNull();
  });

  it('a loan not paid out or not activated waits, even with a schedule already behind; an ended one is out', () => {
    for (const status of ['Draft', 'AwaitingApproval', 'PayoutPending']) expect(nowGroup(loan({ status }, { late: 2, firstUnpaid: '2026-10-01' }), TODAY)).toBe('wait');
    for (const status of ['Paid', 'WrittenOff', 'Cancelled']) expect(nowGroup(loan({ status }, { firstUnpaid: '2026-12-20' }), TODAY)).toBeNull();
  });
});

describe('loansNow', () => {
  it('the most late first, then what is due, then what waits', () => {
    const rows = [
      loan({ number: 'wait', status: 'Draft' }),
      loan({ number: 'next' }, { firstUnpaid: '2027-01-01' }),
      loan({ number: 'late-1' }, { firstUnpaid: '2026-12-10', late: 1 }),
      loan({ number: 'far' }, { firstUnpaid: '2027-02-01' }),
      loan({ number: 'late-3' }, { firstUnpaid: '2026-10-10', late: 3 }),
      loan({ number: 'grace' }, { firstUnpaid: '2026-12-24' }),
    ];
    expect(loansNow(rows, TODAY).map((r) => `${r.group} ${r.loan.number}`)).toEqual(['late late-3', 'late late-1', 'soon grace', 'soon next', 'wait wait']);
  });

  it('the same day: the larger balance first, then the number', () => {
    const same = { firstUnpaid: '2026-12-01', late: 1 };
    const rows = [loan({ number: 'b' }, { ...same, remaining: 500 }), loan({ number: 'a' }, { ...same, remaining: 500 }), loan({ number: 'c' }, { ...same, remaining: 900 })];
    expect(loansNow(rows, TODAY).map((r) => r.loan.number)).toEqual(['c', 'a', 'b']);
  });
});

describe('requiredNow (figures the API sends)', () => {
  it('what is asked for up to the end of the month, with how much of it is late', () => {
    expect(requiredNow(loan({}, { requiredThisMonth: 3, late: 2, amountThisMonth: 2700 }))).toEqual({ amount: 2700, note: '3 أقساط حتى آخر الشهر، المتأخر 2' });
    expect(requiredNow(loan({}, { requiredThisMonth: 1, amountThisMonth: 900 }))).toEqual({ amount: 900, note: 'قسط واحد حتى آخر الشهر' });
  });

  it('an installment of next month: the installment itself, the last one with its own amount, never more than what is left', () => {
    expect(requiredNow(loan())).toEqual({ amount: 900, note: 'القسط القادم' });
    expect(requiredNow(loan({}, { paidCount: 11, remaining: 905 })).amount).toBe(905);
    expect(requiredNow(loan({}, { paidCount: 11, remaining: 300 })).amount).toBe(300);
  });

  it('a loan that waits shows its own amount', () => {
    expect(requiredNow(loan({ status: 'Draft' }))).toEqual({ amount: 12000, note: 'قيمة القرض' });
  });
});

describe('dueText', () => {
  const text = (firstUnpaid: string, late = 0) => plainText(dueText(loan({}, { firstUnpaid, late }), TODAY));

  it('says how late, or when it is due', () => {
    expect(text('2026-12-14', 1)).toBe('متأخر منذ 12 يومًا');
    expect(text('2026-12-23')).toBe('استحق 23/12/2026');
    expect(text('2026-12-26')).toBe('يستحق اليوم');
    expect(text('2027-01-02')).toBe('يستحق 02/01/2027');
  });

  it('says what a waiting loan waits for', () => {
    expect(dueText(loan({ status: 'Draft' }), TODAY)).toBe('لم يُصرف بعد');
    expect(dueText(loan({ status: 'AwaitingApproval' }), TODAY)).toBe('ينتظر التفعيل');
    expect(dueText(loan({ status: 'PayoutPending' }), TODAY)).toBe('الصرف لم يُرحَّل');
  });
});
