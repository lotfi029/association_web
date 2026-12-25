import type { KitchenStoreItem, LineLeftover } from '@data/kitchen/models/kv2.model';

/** One closed line that still holds some of an item. */
export interface LeftOnLine {
  readonly lineId: string;
  readonly name: string;
  readonly number: string;
  readonly qty: number;
}

/** What closed lines still hold of one item, the line closed first at the top. */
export interface ItemLeft {
  readonly qty: number;
  readonly unit: string | null;
  readonly lines: readonly LeftOnLine[];
}

/** By item, what closed lines hold in one warehouse. The API sends the lines of every warehouse together, so the others are left
 * out here; a line with no warehouse is in none. */
export function leftByItem(lines: readonly LineLeftover[], warehouseId: string | null): ReadonlyMap<string, ItemLeft> {
  const left = new Map<string, ItemLeft>();
  if (!warehouseId) return left;
  for (const line of lines) {
    if (line.warehouseId !== warehouseId) continue;
    for (const { itemId, qty, stockUomNameAr } of line.items) {
      const before = left.get(itemId);
      left.set(itemId, {
        qty: Math.round(((before?.qty ?? 0) + qty) * 1000) / 1000,
        unit: stockUomNameAr,
        lines: [...(before?.lines ?? []), { lineId: line.lineId, name: line.nameAr ?? line.number, number: line.number, qty }],
      });
    }
  }
  return left;
}

/** In the store, and all of it kept for lines. An item that is only on the way is not in the store yet. */
export function noneShared(item: KitchenStoreItem): boolean {
  return (item.qty > 0 || item.attributed > 0) && item.shared <= 0;
}
