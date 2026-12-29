import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { countAr } from '@util/date';

interface Tasks {
  readonly tasks: readonly { readonly late: boolean }[];
}

/** The sections as they stand on the page: those with something in them, the ones with late work first, and in each its late rows
 * first. Otherwise the order they were given in stays. */
export function orderSections<S extends Tasks>(sections: readonly S[]): readonly S[] {
  const lateFirst = <T>(all: readonly T[], late: (one: T) => boolean): T[] => [...all.filter(late), ...all.filter((one) => !late(one))];
  const filled = sections.filter((s) => s.tasks.length > 0).map((s) => ({ ...s, tasks: lateFirst(s.tasks, (t) => t.late) }));
  return lateFirst(filled, (s) => s.tasks.some((t) => t.late));
}

/** Where an item is under «حد الطلب», every warehouse by name: «المخزن الرئيسي: 2 من 10، مخزن الفرع: 0 من 4». Of an item with variants, how
 * many of them and where. */
export function shortagePlaces(rows: readonly LowStockRow[], format: (n: number) => string): string {
  const variants = new Set(rows.filter((r) => r.templateId).map((r) => r.itemId));
  if (!variants.size) return rows.map((r) => `${r.warehouseNameAr}: ${format(r.qty)} من ${format(r.minQty)}`).join('، ');
  const places = [...new Set(rows.map((r) => r.warehouseNameAr))].join('، ');
  return `${countAr(variants.size, 'متغير واحد', 'متغيران', 'متغيرات', 'متغيرًا')} في ${places}`;
}
