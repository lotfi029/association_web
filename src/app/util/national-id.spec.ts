import { describe, expect, it } from 'vitest';
import { isNationalId, memberNationalIdWarning, nationalIdMessage, normalizeNationalId } from './national-id';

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

describe('family member national ID (FAM-W1)', () => {
  it('normalises like the API: Arabic and Persian digits, spaces and dashes', () => {
    expect(normalizeNationalId('٢٩٠٠١٠١٠١٢٣٤٥٦')).toBe('29001010123456');
    expect(normalizeNationalId(' 2900-1010 123456 ')).toBe('29001010123456');
    expect(normalizeNationalId('۲۹۰')).toBe('290');
    expect(normalizeNationalId(' - ')).toBeNull();
    expect(normalizeNationalId(null)).toBeNull();
  });

  it('warns on a malformed id, never on an empty or a well-formed one', () => {
    expect(memberNationalIdWarning('')).toBe('');
    expect(memberNationalIdWarning('29001010123456')).toBe('');
    expect(memberNationalIdWarning('٢٩٠٠١٠١٠١٢٣٤٥٦')).toBe('');
    expect(memberNationalIdWarning('123')).toBe('الرقم القومي غير مطابق للصيغة — سيُحفظ كما هو');
    expect(memberNationalIdWarning('29013010123456')).not.toBe('');
  });
});
