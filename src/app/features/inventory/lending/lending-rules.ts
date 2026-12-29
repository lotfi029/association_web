import { addDays } from '@util/date';

/** The date «تمديد» starts at (association_docs#244): 30 days after the date it replaces, or after today when that has passed. */
export function extendsTo(due: string, today: string): string {
  return addDays(due < today ? today : due, 30);
}

/**
 * INV3-W4: the register dialog's own checks, run before any request (the API checks again:
 * `RegisterLendableUnitsValidator`). Returns the first problem, or null.
 */
export interface RegisterInput {
  readonly productId: string;
  readonly warehouseId: string;
  readonly count: string;
  readonly unitValue: string;
}

export const REGISTER_MAX_UNITS = 500;

export function registerProblem(r: RegisterInput, serialCount: number): string | null {
  if (!r.productId) return 'اختر الصنف.';
  if (!r.warehouseId) return 'اختر المخزن.';
  const count = Number(r.count);
  if (!Number.isInteger(count) || count < 1 || count > REGISTER_MAX_UNITS)
    return `عدد الأجهزة من 1 إلى ${REGISTER_MAX_UNITS}.`;
  if (serialCount > 0 && serialCount !== count)
    return `عدد الأرقام التسلسلية (${serialCount}) يجب أن يساوي عدد الأجهزة (${count}).`;
  if (r.unitValue !== '') {
    const v = Number(r.unitValue);
    if (!Number.isFinite(v) || v < 0) return 'قيمة الجهاز لا تكون سالبة.';
  }
  return null;
}
