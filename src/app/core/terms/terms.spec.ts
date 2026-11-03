import { TERMS, householdStatusLabel } from './terms';

describe('RD2 terms (A5)', () => {
  it('uses the new wording, never the old', () => {
    for (const value of Object.values(TERMS)) {
      expect(value).not.toContain('رب الأسرة');
      expect(value).not.toMatch(/^(الأسرة|الأسر)$/);
      expect(value.trim()).toBe(value);
      expect(value.length).toBeGreaterThan(0);
    }
    expect(TERMS.household).toBe('المستفيد');
    expect(TERMS.persons).toBe('الأفراد');
    expect(TERMS.head).toBe('العائل');
  });

  it('maps the four household statuses', () => {
    expect(householdStatusLabel('Active')).toBe('نشط');
    expect(householdStatusLabel('Waiting')).toBe('قائمة انتظار');
    expect(householdStatusLabel('Suspended')).toBe('موقوف');
    expect(householdStatusLabel('Inactive')).toBe('غير نشط');
    expect(householdStatusLabel(null)).toBe('—');
  });
});
