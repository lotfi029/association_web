import { describe, expect, it } from 'vitest';
import { isNationalId, nationalIdMessage } from './national-id';

describe('national ID (R2W1)', () => {
  it('accepts exactly 14 digits', () => {
    expect(isNationalId('28501011234567')).toBe(true);
    expect(isNationalId(' 28501011234567 ')).toBe(true);
    expect(isNationalId('2850101123456')).toBe(false);
    expect(isNationalId('2850101123456a')).toBe(false);
    expect(isNationalId(null)).toBe(false);
  });

  it('explains what is wrong', () => {
    expect(nationalIdMessage('')).toBe('');
    expect(nationalIdMessage('123')).toBe('الرقم القومي 14 رقمًا (الآن 3)');
    expect(nationalIdMessage('12a')).toBe('الرقم القومي أرقام فقط');
    expect(nationalIdMessage('28501011234567')).toBe('');
  });
});
