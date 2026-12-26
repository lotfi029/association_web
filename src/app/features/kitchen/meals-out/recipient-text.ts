import type { MealDistributionLineItem } from '@data/kitchen/models/kv2.model';
import { number } from '@core/format/format';

export { recipientText } from '@data/kitchen/recipient-text';

/** «12 عدس، 3 أرز»: the servings asked for, by meal. */
export function mealsText(lines: readonly Pick<MealDistributionLineItem, 'mealId' | 'mealNameAr' | 'requested'>[]): string {
  const meals = new Map<string, { name: string; servings: number }>();
  for (const l of lines) meals.set(l.mealId, { name: l.mealNameAr ?? '—', servings: (meals.get(l.mealId)?.servings ?? 0) + l.requested });
  return [...meals.values()].map((m) => `${number(m.servings)} ${m.name}`).join('، ');
}
