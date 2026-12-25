/**
 * W1 (M9.5 G5, the F14 rollout): one rule for every quantity field.
 *
 * - A product quantity follows its unit's `AllowsFractions` (from `ReferenceStore.items()` / a kitchen product
 *   lookup): fractional units step by 0.001, whole units by 1, and a fraction on a whole unit is refused before the
 *   request goes out (the API refuses it too, with a less specific message).
 * - Integer-only fields (servings, planned servings, meal-distribution qty, waste, yield, shelf life) always step by 1.
 * - Clearing a field leaves `null` (`ams-field` already does that); callers send `null` or skip the request, never
 *   `NaN` or the string "null".
 */
export interface QuantityInputRules {
  readonly step: number;
  readonly minValue: number;
}

/** `[step]` / `[minValue]` for a product quantity. `allowsFractions` unknown (not resolved yet) → the permissive rule. */
export function quantityRules(allowsFractions: boolean | null | undefined): QuantityInputRules {
  return { step: allowsFractions === false ? 1 : 0.001, minValue: 0 };
}

/** Three decimals at most, as the API takes a quantity. `1.005 * 1000` is 1004.9999999999999 here, so an exact comparison refuses it. */
export function hasThreeDecimals(value: number): boolean {
  return Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6;
}

/** `[step]` / `[minValue]` for an integer-only field. */
export const WHOLE_NUMBER_RULES: QuantityInputRules = { step: 1, minValue: 0 };

/**
 * The Arabic error for a product quantity, or null when it is valid. `allowZero` for fields where 0 is meaningful
 * (an adjustment's counted quantity, a received-short line, a product's minimum stock).
 */
export function quantityError(
  value: number | null | undefined,
  allowsFractions: boolean | null | undefined,
  { allowZero = false, label = 'الكمية' }: { readonly allowZero?: boolean; readonly label?: string } = {},
): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) return `${label} مطلوبة.`;
  if (allowZero ? value < 0 : value <= 0) return allowZero ? `${label} لا يمكن أن تكون سالبة.` : `${label} يجب أن تكون أكبر من صفر.`;
  if (allowsFractions === false && !Number.isInteger(value)) return `وحدة هذا الصنف لا تقبل الكسور — أدخل ${label} عددًا صحيحًا.`;
  return null;
}

/** The Arabic error for an integer-only field (servings, waste, yield, shelf life…), or null. */
export function wholeNumberError(
  value: number | null | undefined,
  { label = 'العدد', allowZero = false }: { readonly label?: string; readonly allowZero?: boolean } = {},
): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) return `${label} مطلوب.`;
  if (!Number.isInteger(value)) return `${label} يجب أن يكون عددًا صحيحًا.`;
  if (allowZero ? value < 0 : value <= 0) return allowZero ? `${label} لا يمكن أن يكون سالبًا.` : `${label} يجب أن يكون أكبر من صفر.`;
  return null;
}
