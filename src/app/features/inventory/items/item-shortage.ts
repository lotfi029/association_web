import type { LowStockRow, StockBalanceRow } from '@data/inventory/models/stock-report.model';
import { countAr } from '@util/date';

type Format = (n: number) => string;

/** The rows of each item of a list: a variant's shortage belongs to the item it is a variant of. */
export function shortagesByItem(rows: readonly LowStockRow[]): ReadonlyMap<string, readonly LowStockRow[]> {
  const out = new Map<string, LowStockRow[]>();
  for (const r of rows) {
    const id = r.templateId ?? r.itemId;
    out.set(id, [...(out.get(id) ?? []), r]);
  }
  return out;
}

/** What a list says of an item under «حد الطلب»: the first warehouse and how many more, or how many of its variants. */
export function shortageText(rows: readonly LowStockRow[], format: Format): string {
  const [first] = rows;
  if (!first) return '—';
  const variants = new Set(rows.filter((r) => r.templateId).map((r) => r.itemId));
  if (variants.size) return `${countAr(variants.size, 'متغير واحد', 'متغيران', 'متغيرات', 'متغيرًا')} تحت حد الطلب`;
  const others = rows.length - 1;
  return `${first.warehouseNameAr}: ${format(first.qty)} من ${format(first.minQty)}${others ? ` و${countAr(others, 'مخزن آخر', 'مخزنان آخران', 'مخازن أخرى', 'مخزنًا آخر')}` : ''}`;
}

/** A balance with its unit. An item whose variants are kept in different units has one part for each: they are never added up. */
export function balanceText(rows: readonly Pick<StockBalanceRow, 'qty' | 'stockUomNameAr'>[], unit: string, format: Format): string {
  return rows.length ? rows.map((r) => `${format(r.qty)} ${r.stockUomNameAr ?? unit}`).join(' · ') : `${format(0)} ${unit}`;
}
