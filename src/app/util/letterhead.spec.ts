import { arabicIndicDigits, letterheadLines } from './letterhead';

describe('letterhead', () => {
  it('writes the registration number in Arabic-Indic digits on the Arabic side only', () => {
    const lines = letterheadLines({
      nameAr: 'جمعية',
      nameLatin: 'Society',
      ministryAr: 'وزارة',
      ministryLatin: 'Ministry',
      registrationNo: '2157',
      registrationYear: '2014',
    });
    expect(lines.arabicLines).toEqual(['وزارة', 'جمعية', `المشهرة برقم ${arabicIndicDigits('2157')} لسنة ${arabicIndicDigits('2014')}`]);
    expect(lines.arabicLines[2]).not.toMatch(/[0-9]/);
    expect(lines.latinLines).toEqual(['Ministry', 'Society', 'Registered with No. 2157 for the year 2014']);
  });

  it('leaves out the lines that are not set', () => {
    const lines = letterheadLines({
      nameAr: 'جمعية',
      nameLatin: null,
      ministryAr: null,
      ministryLatin: null,
      registrationNo: null,
      registrationYear: null,
    });
    expect(lines.arabicLines).toEqual(['جمعية']);
    expect(lines.latinLines).toEqual([]);
  });

  it('maps every digit', () => {
    expect(arabicIndicDigits('0123456789')).toBe(String.fromCharCode(...Array.from({ length: 10 }, (_, i) => 0x0660 + i)));
  });
});
