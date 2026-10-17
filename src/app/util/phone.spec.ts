import { describe, expect, it } from 'vitest';
import { telHref, waHref } from './phone';

/** R2W1 (the borrower's links, C8) — kept as they were before BS-W5b's stricter normalisation. */
describe('phone links (R2W1, C8)', () => {
  it('tel: the dialable number', () => {
    expect(telHref('01012345678')).toBe('tel:01012345678');
    expect(telHref('  ')).toBeNull();
    expect(telHref(null)).toBeNull();
  });

  it('wa.me/20 + the digits without the leading 0', () => {
    expect(waHref('01012345678')).toBe('https://wa.me/201012345678');
    expect(waHref('0101 234 5678')).toBe('https://wa.me/201012345678');
    expect(waHref('+201012345678')).toBe('https://wa.me/201012345678');
    expect(waHref('00201012345678')).toBe('https://wa.me/201012345678');
  });

  it('no usable number → null', () => {
    expect(waHref('')).toBeNull();
    expect(waHref(null)).toBeNull();
    expect(waHref('123')).toBeNull();
  });
});

/** BS-W5b (W-R6): «اتصال» / «واتساب» — normalised, or null (the screen shows «—» with no link). */
describe('waHref (BS-W5b)', () => {
  it.each([
    ['01012345678', 'https://wa.me/201012345678'],
    ['010 1234 5678', 'https://wa.me/201012345678'],
    ['010-1234-5678', 'https://wa.me/201012345678'],
    ['(010) 1234.5678', 'https://wa.me/201012345678'],
    ['+201112345678', 'https://wa.me/201112345678'],
    ['+20 122 345 6789', 'https://wa.me/201223456789'],
    ['00201512345678', 'https://wa.me/201512345678'],
    ['201012345678', 'https://wa.me/201012345678'],
  ] as const)('%s → %s', (phone, href) => expect(waHref(phone)).toBe(href));

  it.each([
    [null],
    [undefined],
    [''],
    ['—'],
    ['0101234567'], // 10 digits
    ['010123456789'], // 12 digits
    ['01312345678'], // not a mobile prefix
    ['0223456789'], // a Cairo landline
    ['+966501234567'], // not Egyptian
    ['abc01012345678'],
  ] as const)('%j → null', (phone) => expect(waHref(phone)).toBeNull());
});

describe('telHref (BS-W5b)', () => {
  it('keeps a dialable form, separators stripped', () => {
    expect(telHref('010 1234-5678')).toBe('tel:01012345678');
    expect(telHref('+20 10 1234 5678')).toBe('tel:+201012345678');
    expect(telHref('02 2345 6789')).toBe('tel:0223456789');
  });

  it('null for anything not dialable', () => {
    expect(telHref(null)).toBeNull();
    expect(telHref('')).toBeNull();
    expect(telHref('12345')).toBeNull();
    expect(telHref('٠١٠١٢٣٤٥٦٧٨')).toBeNull();
    expect(telHref('010x12345678')).toBeNull();
    expect(telHref('++201012345678')).toBeNull();
  });
});
