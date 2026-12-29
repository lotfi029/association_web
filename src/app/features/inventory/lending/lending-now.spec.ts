import { describe, expect, it } from 'vitest';
import type { LendingSummary } from '@data/inventory/models/lending.model';
import { devicesText, dueText, rowSteps } from './lending-now';

const TODAY = '2026-06-15';
const loan = (over: Partial<LendingSummary>) => ({ status: 'Active', periodType: 'Fixed', lentOn: '2026-01-01', expectedReturnDate: null, ...over }) as LendingSummary;

describe('what a loan says about its date', () => {
  it.each([
    ['2026-06-14', 'متأخرة يومًا واحدًا'],
    ['2026-06-13', 'متأخرة يومين'],
    ['2026-06-10', 'متأخرة 5 أيام'],
    ['2026-05-15', 'متأخرة 31 يومًا'],
    ['2026-06-15', 'موعدها اليوم'],
    ['2026-06-16', 'باقٍ يوم واحد'],
    ['2026-06-17', 'باقٍ يومان'],
    ['2026-06-22', 'باقٍ 7 أيام'],
    ['2026-06-27', 'باقٍ 12 يومًا'],
  ])('to return on %s: «%s»', (expectedReturnDate, says) => {
    expect(dueText(loan({ expectedReturnDate }), TODAY)).toBe(says);
  });

  it('an open loan says how long it is out', () => {
    expect(dueText(loan({ periodType: 'Open', lentOn: '2025-11-27' }), TODAY)).toBe('مفتوحة منذ 200 يوم');
    expect(dueText(loan({ periodType: 'Open', lentOn: TODAY }), TODAY)).toBe('مفتوحة منذ اليوم');
  });

  it('a draft, a finished and a cancelled loan wait for no date', () => {
    for (const status of ['Draft', 'Returned', 'Cancelled'] as const) expect(dueText(loan({ status, expectedReturnDate: '2026-06-01' }), TODAY)).toBeNull();
  });
});

describe('the devices of a loan', () => {
  it('names each item, with the count when there are more', () => {
    expect(devicesText(loan({ devices: [{ nameAr: 'سرير طبي', count: 1 }, { nameAr: 'كرسي متحرك', count: 2 }] }))).toBe('سرير طبي، كرسي متحرك ×2');
  });

  it('says that all came back, and nothing for a cancelled loan', () => {
    expect(devicesText(loan({ status: 'Returned', devices: [] }))).toBe('أُعيدت كلها');
    expect(devicesText(loan({ status: 'Cancelled', devices: [] }))).toBe('—');
  });
});

describe('the buttons of a row', () => {
  const labels = (over: Partial<LendingSummary>, canManage = true) => rowSteps(loan(over), canManage).map((s) => s.label);

  it('a loan with a date is taken back or extended, an open one is taken back or given a date', () => {
    expect(labels({})).toEqual(['إرجاع', 'تمديد']);
    expect(labels({ status: 'PartiallyReturned' })).toEqual(['إرجاع', 'تمديد']);
    expect(labels({ periodType: 'Open' })).toEqual(['إرجاع', 'تحديد موعد']);
  });

  it('there is none for who may not change loans, nor on a loan that is not with a family', () => {
    expect(labels({}, false)).toEqual([]);
    for (const status of ['Draft', 'Returned', 'Cancelled'] as const) expect(labels({ status })).toEqual([]);
  });
});
