import { TERMS, householdStatusLabel } from './terms';

describe('RD2 terms (A5)', () => {
  it('names the household «الأسرة» and its head «رب الأسرة» everywhere', () => {
    for (const value of Object.values(TERMS)) {
      expect(value).not.toMatch(/المستفيد|العائل/);
      expect(value.trim()).toBe(value);
      expect(value.length).toBeGreaterThan(0);
    }
    expect(TERMS.household).toBe('الأسرة');
    expect(TERMS.persons).toBe('الأفراد');
    expect(TERMS.head).toBe('رب الأسرة');
  });

  it('maps the four household statuses', () => {
    expect(householdStatusLabel('Active')).toBe('نشطة');
    expect(householdStatusLabel('Waiting')).toBe('قائمة انتظار');
    expect(householdStatusLabel('Suspended')).toBe('موقوفة');
    expect(householdStatusLabel('Inactive')).toBe('غير نشطة');
    expect(householdStatusLabel(null)).toBe('—');
  });
});
