import { describe, expect, it } from 'vitest';
import { PrintOnce } from './print-once';

describe('PrintOnce (FRD correction 6)', () => {
  it('prints once the document is loaded, never on a reload during the same request', () => {
    const p = new PrintOnce();
    expect(p.next(true, null)).toBe(false);
    expect(p.next(true, 'a')).toBe(true);
    expect(p.next(true, 'a')).toBe(false);
  });

  it('a second request for the document already open prints again', () => {
    const p = new PrintOnce();
    expect(p.next(true, 'a')).toBe(true);
    expect(p.next(false, 'a')).toBe(false);
    expect(p.next(true, 'a')).toBe(true);
  });

  it('never prints without a request, and a reset arms the next document', () => {
    const p = new PrintOnce();
    expect(p.next(false, 'a')).toBe(false);
    expect(p.next(true, 'b')).toBe(true);
    p.reset();
    expect(p.next(true, 'b')).toBe(true);
  });
});
