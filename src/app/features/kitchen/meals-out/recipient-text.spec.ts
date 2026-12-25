import { describe, expect, it } from 'vitest';
import { handOut, handOutLine } from './hand-out.fixture';
import { mealsText, recipientText } from './recipient-text';

const NAMES = new Map([['f1', 'سعاد علي'], ['f2', 'منى حسن']]);
const name = (id: string): string | null => NAMES.get(id) ?? null;
const families = (...ids: string[]) => handOut({ mode: 'Beneficiaries', lines: ids.map((familyId) => handOutLine({ familyId })) });
const sponsors = (...names: string[]) =>
  handOut({ mode: 'Sponsor', lines: names.map((n) => handOutLine({ supplierId: n, supplierNameAr: n })) });

describe('recipientText', () => {
  it('a general hand-out is its written receiver', () => {
    expect(recipientText(handOut({ mode: 'Bulk', recipientNote: 'مسجد الرحمة' }), name)).toBe('مسجد الرحمة');
  });

  it('families are named by the first, then how many others', () => {
    expect(recipientText(families('f1'), name)).toBe('سعاد علي');
    expect(recipientText(families('f1', 'f2'), name)).toBe('سعاد علي وأسرة أخرى');
    expect(recipientText(families('f1', 'a', 'b'), name)).toBe('سعاد علي وأسرتان أخريان');
    expect(recipientText(families('f1', 'a', 'b', 'c'), name)).toBe('سعاد علي و3 أسر أخرى');
    expect(recipientText(families('f1', ...'abcdefghijk'), name)).toBe('سعاد علي و11 أسرة أخرى');
  });

  it('a family with several meals is one receiver, and a name not known yet is «—», never an id', () => {
    expect(recipientText(families('f1', 'f1'), name)).toBe('سعاد علي');
    expect(recipientText(families('0193a000-0000-7000-8000-000000000042'), name)).toBe('—');
  });

  it('sponsors are named the same way', () => {
    expect(recipientText(sponsors('أحمد'), name)).toBe('أحمد');
    expect(recipientText(sponsors('أحمد', 'هدى'), name)).toBe('أحمد وكفيل آخر');
    expect(recipientText(sponsors('أحمد', 'هدى', 'علي', 'عمر'), name)).toBe('أحمد و3 كفلاء آخرين');
  });
});

describe('mealsText', () => {
  it('adds up the servings of each meal', () => {
    const lines = [
      handOutLine({ mealId: 'm1', mealNameAr: 'عدس', requested: 5 }),
      handOutLine({ mealId: 'm2', mealNameAr: 'أرز', requested: 3 }),
      handOutLine({ mealId: 'm1', mealNameAr: 'عدس', requested: 7 }),
    ];
    expect(mealsText(lines)).toBe('12 عدس، 3 أرز');
  });
});
