import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  countAr,
  dateInputText,
  datePresetRange,
  daysAgo,
  formatDateOnly,
  formatDateRange,
  formatInstantCairo,
  formatMonth,
  maskDateDigits,
  monthNameAr,
  parseDateText,
  parseMonthText,
  plainText,
  weekdayOf,
} from './date';

/** BS-W0: the one formatter (dd/mm/yyyy, dd/mm/yyyy HH:mm, Latin digits, bidi-isolated) and the date field's parser. */
describe('core/date (BS-W0)', () => {
  it('says how long ago a day was', () => {
    const ago = (date: string) => daysAgo(date, '2026-12-23');
    expect(['2026-12-23', '2026-12-22', '2026-12-21', '2026-12-18', '2026-12-11', '2026-11-24'].map(ago)).toEqual(['اليوم', 'أمس', 'منذ يومين', 'منذ 5 أيام', 'منذ 12 يومًا', 'منذ 29 يومًا']);
    expect(['2026-11-22', '2026-10-20', '2026-07-20', '2026-01-10', '2025-12-23', '2024-12-01', '2021-01-01'].map(ago)).toEqual(['منذ شهر', 'منذ شهرين', 'منذ 5 أشهر', 'منذ 11 شهرًا', 'منذ سنة', 'منذ سنتين', 'منذ 5 سنوات']);
    expect(ago('2026-12-25')).toContain('25/12/2026');
  });

  it('counts people', () => {
    expect([1, 2, 3, 10, 11, 100, 103].map((n) => countAr(n, 'فرد', 'فردان', 'أفراد', 'فردًا'))).toEqual(['فرد', 'فردان', '3 أفراد', '10 أفراد', '11 فردًا', '100 فرد', '103 أفراد']);
  });

  it('formats a DateOnly as dd/mm/yyyy, isolated, «—» when empty', () => {
    expect(formatDateOnly('2026-10-17')).toBe('⁦17/10/2026⁩');
    expect(plainText(formatDateOnly('2026-10-17'))).toBe('17/10/2026');
    expect(plainText(formatDateOnly('2026-10-17T00:00:00'))).toBe('17/10/2026');
    expect(formatDateOnly(null)).toBe('—');
    expect(formatDateOnly('')).toBe('—');
  });

  it('formats an instant in Cairo time as dd/mm/yyyy HH:mm with Latin digits', () => {
    // 21:59 UTC on 21 Sep = 00:59 on 22 Sep in Cairo (UTC+3, summer time)
    expect(plainText(formatInstantCairo('2026-09-21T21:59:59Z'))).toBe('22/09/2026 00:59');
    expect(formatInstantCairo(undefined)).toBe('—');
  });

  it('names months and ranges', () => {
    expect(monthNameAr(10)).toBe('أكتوبر');
    expect(monthNameAr(13)).toBe('');
    expect(formatMonth('2026-10')).toBe('أكتوبر 2026');
    expect(formatMonth('2026-01-15')).toBe('يناير 2026');
    expect(plainText(formatDateRange('2026-10-01', '2026-10-31'))).toBe('01/10/2026 – 31/10/2026');
  });

  it('parses the field text: dd/mm/yyyy, ISO, Arabic-Indic digits; refuses impossible dates', () => {
    expect(parseDateText('17/10/2026')).toBe('2026-10-17');
    expect(parseDateText('1/2/2026')).toBe('2026-02-01');
    expect(parseDateText('2026-10-17')).toBe('2026-10-17');
    expect(parseDateText('١٧/١٠/٢٠٢٦')).toBe('2026-10-17');
    expect(parseDateText('31/02/2026')).toBeNull();
    expect(parseDateText('29/02/2028')).toBe('2028-02-29');
    expect(parseDateText('29/02/2027')).toBeNull();
    expect(parseDateText('17/13/2026')).toBeNull();
    expect(parseDateText('17/10')).toBeNull();
    expect(parseMonthText('10/2026')).toBe('2026-10');
    expect(parseMonthText('2026-10')).toBe('2026-10');
    expect(parseMonthText('13/2026')).toBeNull();
  });

  it('masks typed digits', () => {
    expect(maskDateDigits('17')).toBe('17');
    expect(maskDateDigits('1710')).toBe('17/10');
    expect(maskDateDigits('17102026')).toBe('17/10/2026');
    expect(maskDateDigits('17/10/20269')).toBe('17/10/2026');
    expect(maskDateDigits('ab17x')).toBe('17');
    expect(maskDateDigits('102026', 'month')).toBe('10/2026');
    expect(dateInputText('2026-10-17')).toBe('17/10/2026');
    expect(dateInputText(null)).toBe('');
  });

  it('does calendar arithmetic without a timezone', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(weekdayOf('2026-10-17')).toBe(6); // a Saturday
  });
});

describe('datePresetRange (date-range shortcuts)', () => {
  it('computes each shortcut from the Cairo today, inclusive', () => {
    const today = '2026-10-18';
    expect(datePresetRange('today', today)).toEqual({ from: '2026-10-18', to: '2026-10-18' });
    expect(datePresetRange('yesterday', today)).toEqual({ from: '2026-10-17', to: '2026-10-17' });
    expect(datePresetRange('last7', today)).toEqual({ from: '2026-10-12', to: '2026-10-18' });
    expect(datePresetRange('thisMonth', today)).toEqual({ from: '2026-10-01', to: '2026-10-18' });
    expect(datePresetRange('lastMonth', today)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(datePresetRange('yearStart', today)).toEqual({ from: '2026-01-01', to: '2026-10-18' });
  });

  it('crosses month and year edges', () => {
    expect(datePresetRange('lastMonth', '2026-01-05')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(datePresetRange('lastMonth', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(datePresetRange('last7', '2026-03-03')).toEqual({ from: '2026-02-25', to: '2026-03-03' });
    expect(datePresetRange('yesterday', '2026-01-01')).toEqual({ from: '2025-12-31', to: '2025-12-31' });
  });
});
