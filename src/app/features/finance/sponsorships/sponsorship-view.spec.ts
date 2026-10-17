import { describe, expect, it } from 'vitest';
import { plainText } from '@util/date';
import type { InstallmentItem } from '@data/finance/models/sponsorship.model';
import { MONTH_STATUS, monthLegend, monthStatus, monthTitle, periodText } from './sponsorship-view';

const TODAY = '2026-10-17';
const row = (over: Partial<InstallmentItem>): InstallmentItem => ({
  id: 'x',
  seqNo: 1,
  periodStart: '2026-10-01',
  periodEnd: '2026-10-31',
  dueDate: '2026-10-01',
  expectedAmount: 1000,
  paidAmount: 0,
  state: 'Open',
  paymentStatus: 'Unpaid',
  isOverdue: false,
  ...over,
});

/** BS-W5a (W-R5): the month statuses from the API's fields — lateness is the server's `isOverdue`, never recomputed. */
describe('monthStatus (BS-W5a)', () => {
  it.each([
    // [case, row, expected]
    ['started, fully paid', { paidAmount: 1000, paymentStatus: 'Paid' }, 'paid'],
    ['started, overpaid by rounding', { paidAmount: 1000.01 }, 'paid'],
    ['not started, fully paid (an advance)', { periodStart: '2026-11-01', dueDate: '2026-11-01', paidAmount: 1000 }, 'advance'],
    ['started, unpaid, server says late', { isOverdue: true }, 'late'],
    ['started, partly paid, server says late', { paidAmount: 400, paymentStatus: 'PartiallyPaid', isOverdue: true }, 'late'],
    ['K3: started, unpaid, inside the sponsor grace (server: not late)', { isOverdue: false }, 'due'],
    ['K3: started, partly paid, inside the grace', { paidAmount: 400, isOverdue: false }, 'due'],
    ['not started, unpaid', { periodStart: '2026-11-01', dueDate: '2026-11-01' }, 'notStarted'],
    ['C-3: not started, partly paid in advance', { periodStart: '2026-12-01', dueDate: '2026-12-01', paidAmount: 300 }, 'partAdvance'],
    ['C-3: not started, 0.01 paid', { periodStart: '2026-12-01', dueDate: '2026-12-01', paidAmount: 0.01 }, 'partAdvance'],
    ['C-3: not started, 0 paid', { periodStart: '2026-12-01', dueDate: '2026-12-01', paidAmount: 0 }, 'notStarted'],
    ['starts today: started', { periodStart: TODAY, dueDate: TODAY, isOverdue: true }, 'late'],
    ['suspended (parked), even if the server flag were set', { state: 'Suspended', paymentStatus: 'Suspended', isOverdue: true }, 'suspended'],
    ['cancelled, partly paid', { state: 'Cancelled', paymentStatus: 'Cancelled', paidAmount: 200 }, 'cancelled'],
    ['waived', { state: 'Waived', paymentStatus: 'Waived' }, 'waived'],
  ] as const)('%s → %s', (_case, over, expected) => {
    expect(monthStatus(row(over), TODAY)).toBe(expected);
  });

  it('a late row is never derived from dates: the same unpaid started row is «مستحق» unless the server flags it', () => {
    const old = row({ periodStart: '2025-01-01', dueDate: '2025-01-01' });
    expect(monthStatus(old, TODAY)).toBe('due');
    expect(monthStatus({ ...old, isOverdue: true }, TODAY)).toBe('late');
  });

  it('C-3: «مدفوع جزئيًا مقدمًا» is an accent pill, listed in the legend right after «مدفوع مقدمًا»', () => {
    expect(MONTH_STATUS.partAdvance).toEqual({ variant: 'accent', label: 'مدفوع جزئيًا مقدمًا' });
    const legend = monthLegend(['notStarted', 'partAdvance', 'paid', 'advance', 'partAdvance']).map((p) => p.label);
    expect(legend).toEqual(['مدفوع', 'مدفوع مقدمًا', 'مدفوع جزئيًا مقدمًا', 'لم يبدأ']);
  });

  it('every status has an Arabic label and a pill tone', () => {
    expect(Object.values(MONTH_STATUS).map((s) => s.label)).toEqual(['مدفوع', 'مدفوع مقدمًا', 'مدفوع جزئيًا مقدمًا', 'متأخر', 'لم يبدأ', 'مستحق', 'موقوف', 'ملغى', 'معفى']);
  });
});

describe('monthTitle / periodText (BS-W5a)', () => {
  it('a month name for monthly periods, the period number for weekly / day-based ones', () => {
    expect(monthTitle(row({ seqNo: 3 }), { preset: 'Monthly', intervalUnit: 'Month' })).toBe('أكتوبر 2026');
    expect(monthTitle(row({ seqNo: 3 }), { preset: 'Weekly', intervalUnit: 'Week' })).toBe('الفترة 3');
    expect(monthTitle(row({ seqNo: 4 }), { preset: 'Custom', intervalUnit: 'Day' })).toBe('الفترة 4');
    expect(monthTitle(row({ seqNo: 4 }), { preset: 'Custom', intervalUnit: 'Month' })).toBe('أكتوبر 2026');
  });

  it('open-ended vs closed-ended period text, dd/mm/yyyy', () => {
    expect(plainText(periodText({ startDate: '2026-01-01', endDate: null }))).toBe('من 01/01/2026 · مفتوحة المدة');
    expect(plainText(periodText({ startDate: '2026-01-01', endDate: '2026-12-31' }))).toBe('01/01/2026 — 31/12/2026');
  });
});
