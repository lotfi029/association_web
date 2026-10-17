import { describe, expect, it } from 'vitest';
import { fileNameFrom } from './download';

describe('fileNameFrom (W0 download helper)', () => {
  it('prefers the RFC 6266 filename* form and decodes it (Arabic names survive)', () => {
    const header = `attachment; filename="report.csv"; filename*=UTF-8''${encodeURIComponent('تقرير الإنتاج.csv')}`;
    expect(fileNameFrom(header)).toBe('تقرير الإنتاج.csv');
  });

  it('BS-W3 (W-R4): the .NET ContentDispositionHeaderValue shape of an attachment (inline image, `_` plain fallback)', () => {
    // `SetHttpFileName` writes an ASCII-only `filename` (Arabic letters → `_`) and the exact name in `filename*`.
    const name = 'شهادة ميلاد (نسخة ١).pdf';
    const header = `attachment; filename="____ _____ (____ _).pdf"; filename*=UTF-8''${encodeURIComponent(name).replace(/[()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`;
    expect(fileNameFrom(header)).toBe(name);
    expect(fileNameFrom(`inline; filename=_.png; filename*=UTF-8''${encodeURIComponent('صورة.png')}`)).toBe('صورة.png');
  });

  it('falls back to the plain filename, quoted or not', () => {
    expect(fileNameFrom('attachment; filename="fund-statement.csv"')).toBe('fund-statement.csv');
    expect(fileNameFrom('attachment; filename=r1.csv')).toBe('r1.csv');
  });

  it('returns null without a header or a name', () => {
    expect(fileNameFrom(null)).toBeNull();
    expect(fileNameFrom('inline')).toBeNull();
  });
});
