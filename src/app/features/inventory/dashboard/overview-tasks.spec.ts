import { describe, expect, it } from 'vitest';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { orderSections, shortagePlaces } from './overview-tasks';

const task = (id: string, late = false) => ({ id, late });
const said = (sections: readonly { key: string; tasks: readonly { id: string }[] }[]): string[] => sections.map((s) => `${s.key}: ${s.tasks.map((t) => t.id).join(' ')}`);

describe('where an item is under «حد الطلب»', () => {
  const low = (itemId: string, warehouseNameAr: string, qty: number, minQty: number, templateId: string | null = null) => ({ itemId, warehouseNameAr, qty, minQty, templateId }) as LowStockRow;

  it.each([
    ['one warehouse', [low('rice', 'الرئيسي', 2, 10)], 'الرئيسي: 2 من 10'],
    ['two warehouses, both by name', [low('rice', 'الرئيسي', 2, 10), low('rice', 'الفرع', 0, 4)], 'الرئيسي: 2 من 10، الفرع: 0 من 4'],
    ['two variants in one warehouse', [low('large', 'الرئيسي', 1, 3, 'chair'), low('small', 'الرئيسي', 0, 3, 'chair')], 'متغيران في الرئيسي'],
    ['one variant in two', [low('large', 'الرئيسي', 1, 3, 'chair'), low('large', 'الفرع', 0, 3, 'chair')], 'متغير واحد في الرئيسي، الفرع'],
  ])('%s', (_, rows, said) => {
    expect(shortagePlaces(rows, String)).toBe(said);
  });
});

describe('«المطلوب الآن»: the order of the work', () => {
  it('a section with late work comes before the others, its late rows first; an empty one is not there; the rest keep their order', () => {
    const sections = [
      { key: 'transfers', tasks: [task('t1')] },
      { key: 'loans', tasks: [] },
      { key: 'orders', tasks: [task('o1'), task('o2', true), task('o3'), task('o4', true)] },
      { key: 'low', tasks: [task('l1')] },
    ];
    expect(said(orderSections(sections))).toEqual(['orders: o2 o4 o1 o3', 'transfers: t1', 'low: l1']);
  });
});
