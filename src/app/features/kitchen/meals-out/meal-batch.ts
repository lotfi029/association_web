import type { MealBatchSummary, MealWasteSummary } from '@data/kitchen/models/kv2.model';

/** There are servings here, and they are still in date. */
export const canBeHandedOut = (b: MealBatchSummary): boolean => b.status === 'Available' && b.remaining > 0;

/** What can be handed out first, the batch that expires soonest on top (the order the API hands them out in); then the rest,
 * the newest first. */
export function bySoonest(a: MealBatchSummary, b: MealBatchSummary): number {
  const ready = canBeHandedOut(a);
  if (ready !== canBeHandedOut(b)) return ready ? -1 : 1;
  return (ready ? 1 : -1) * a.useByUtc.localeCompare(b.useByUtc) || a.number.localeCompare(b.number);
}

/** The addresses that open a new hand-out and new waste with this batch chosen. Without `OverrideBatch` the hand-out's form
 * takes the meal and what is left only, and the API picks the batch. */
export const handOutQuery = (b: Pick<MealBatchSummary, 'id' | 'mealId'>) => ({ tab: 'distributions', new: '1', meal: b.mealId, batch: b.id });
export const wasteQuery = (b: MealBatchSummary) => ({ tab: 'waste', new: '1', batch: b.id });

/** Where waste came from: written by a person, by the expiry job, by a delivery of fewer than were handed out, or by cancelling
 * a hand-out whose servings had expired meanwhile. */
export type WasteSource = 'manual' | 'expiry' | 'shortfall' | 'cancelled';

export const WASTE_SOURCE_LABELS: Readonly<Record<WasteSource, string>> = {
  manual: 'يدوي',
  expiry: 'تلقائي: انتهت الصلاحية',
  shortfall: 'نقص عند التسليم',
  cancelled: 'صرف أُلغي بعد انتهاء الصلاحية',
};

/** The API writes a shortfall as `Other` and the servings of a cancelled hand-out as `Expired`; its job has no employee. */
export function wasteSource(w: MealWasteSummary): WasteSource {
  if (w.sourceDistributionId) return w.reason === 'Expired' ? 'cancelled' : 'shortfall';
  return w.employeeId ? 'manual' : 'expiry';
}
