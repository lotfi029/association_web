import { number } from '@core/format/format';
import type { RunPreviewItem } from '@data/kitchen/models/kv2.model';

/** One material as it is typed about: what was used of it, what was wasted, and why it differs from its plan. */
export interface FinishRow {
  readonly item: RunPreviewItem;
  readonly used: number | null;
  readonly wasted: number | null;
  readonly reason: string;
}

export interface FinishProblem {
  /** The item of the row; null when it is not about a row. */
  readonly itemId: string | null;
  readonly field: 'servings' | 'used' | 'wasted' | 'reason' | 'notes';
  readonly text: string;
}

/** API `RunRules.VariancePercent`. */
const VARIANCE_PERCENT = 10;
/** Quantities are the store's: three decimals. Whole thousandths compare exactly, as the API's decimals do. */
const thousandths = (value: number): number => Math.round(value * 1000);
const isQuantity = (value: number): boolean => Math.abs(value * 1000 - thousandths(value)) < 1e-6;

/** API `FinishProductionLineHandler`: more than 10% away from the plan, either way. An item with no plan never needs one. */
export function needsReason(planned: number, used: number | null): boolean {
  if (used === null) return false;
  const plan = thousandths(planned);
  return plan > 0 && Math.abs(thousandths(used) - plan) * 100 > plan * VARIANCE_PERCENT;
}

export function isServings(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value > 0;
}
export const SERVINGS_REFUSED: FinishProblem = { itemId: null, field: 'servings', text: 'عدد الحصص يجب أن يكون عددًا صحيحًا أكبر من صفر.' };

/** The first thing the API would refuse, in the words the person needs; null when it can be sent. */
export function finishProblem(servings: number, max: number, rows: readonly FinishRow[], notes: string): FinishProblem | null {
  if (servings > max) return { itemId: null, field: 'servings', text: `أقصى ما يمكن إنتاجه مما هو متاح ${number(max)} حصة.` };
  for (const { item, used, wasted, reason } of rows) {
    const name = item.itemNameAr ?? '—';
    const refuse = (field: FinishProblem['field'], text: string): FinishProblem => ({ itemId: item.itemId, field, text });
    if (used === null) return refuse('used', `اكتب ما استُهلك من «${name}»، أو صفرًا.`);
    for (const [field, value] of [['used', used], ['wasted', wasted ?? 0]] as const) {
      if (value < 0) return refuse(field, 'الكمية لا تكون سالبة.');
      if (!isQuantity(value)) return refuse(field, 'الكمية بثلاثة أرقام عشرية على الأكثر.');
    }
    const taken = thousandths(used) + thousandths(wasted ?? 0);
    if (taken > thousandths(item.available)) {
      return refuse(wasted ? 'wasted' : 'used', `لا يكفي «${name}»: المستهلك والهدر ${number(taken / 1000)}، والمتاح ${number(item.available)}.`);
    }
    if (!needsReason(item.planned, used)) continue;
    if (!reason.trim()) return refuse('reason', `اكتب سبب الفرق في «${name}».`);
    if (reason.trim().length > 500) return refuse('reason', 'سبب الفرق لا يزيد عن 500 حرف.');
  }
  return notes.trim().length > 1000 ? { itemId: null, field: 'notes', text: 'الملاحظات لا تزيد عن 1000 حرف.' } : null;
}
