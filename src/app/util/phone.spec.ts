import { describe, expect, it } from 'vitest';
import { telHref, waHref } from './phone';

describe('phone links (R2W1, C8)', () => {
  it('tel: keeps the number as stored', () => {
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
