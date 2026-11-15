import { enumLabel } from '@util/enum-labels';

/** Which module a purchase-order screen is mounted from (route `data.context`): the inventory's `invpo` page or the
 * kitchen's. INV3-W1: moved out of the retired kitchen-store section (WD3). */
export type StoreSide = 'kitchen' | 'inventory';

/** KW5: a purchase order's source in words. `purchaseOrderSource` (enum-labels) predates Kitchen V2; the two kitchen sources
 * the API added since (KX `KitchenExtra`, KV2-K6 `KitchenLine`) are named here until that shared table carries them. */
export function purchaseOrderSourceLabel(source: string | null | undefined): string {
  if (source === 'KitchenLine') return 'بند إنتاج';
  if (source === 'KitchenExtra') return 'مادة إضافية';
  return enumLabel('purchaseOrderSource', source);
}
