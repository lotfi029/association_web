import { describe, expect, it } from 'vitest';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { balanceText, shortagesByItem, shortageText } from './item-shortage';

const row = (itemId: string, warehouseNameAr: string, qty: number, minQty: number, templateId: string | null = null): LowStockRow => ({
  itemId, itemCode: itemId, itemNameAr: itemId, warehouseId: warehouseNameAr, warehouseNameAr, qty, minQty, shortfall: minQty - qty, onOrder: 0, templateId,
});
const plain = (n: number): string => String(n);

describe('what an item needs, in a row of the list', () => {
  it('names the first warehouse and counts the others', () => {
    expect(shortageText([], plain)).toBe('—');
    expect(shortageText([row('i', 'الرئيسي', 5, 12)], plain)).toBe('الرئيسي: 5 من 12');
    expect(shortageText([row('i', 'الرئيسي', 5, 12), row('i', 'الفرع', 0, 4)], plain)).toBe('الرئيسي: 5 من 12 ومخزن آخر');
    expect(shortageText(['أ', 'ب', 'ج'].map((w) => row('i', w, 0, 1)), plain)).toBe('أ: 0 من 1 ومخزنان آخران');
  });

  it('counts the variants that run low once each, whatever the number of their warehouses', () => {
    expect(shortageText([row('v1', 'أ', 0, 1, 'i'), row('v1', 'ب', 0, 1, 'i')], plain)).toBe('متغير واحد تحت حد الطلب');
    expect(shortageText([row('v1', 'أ', 0, 1, 'i'), row('v2', 'أ', 0, 1, 'i')], plain)).toBe('متغيران تحت حد الطلب');
  });

  it("puts a variant's shortage under the item it is a variant of", () => {
    const by = shortagesByItem([row('v1', 'أ', 0, 1, 'i'), row('i', 'أ', 0, 1), row('other', 'أ', 0, 1)]);
    expect([...by].map(([id, rows]) => `${id} ${rows.length}`)).toEqual(['i 2', 'other 1']);
  });

  it('never adds up two units, and says 0 for an item with no balance', () => {
    expect(balanceText([{ qty: 3, stockUomNameAr: 'كيس' }, { qty: 7, stockUomNameAr: 'علبة' }], 'كيس', plain)).toBe('3 كيس · 7 علبة');
    expect(balanceText([], 'كيس', plain)).toBe('0 كيس');
  });
});
