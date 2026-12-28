import type { MealDistributionLineItem } from '@data/kitchen/models/kv2.model';
import { number } from '@core/format/format';

export { recipientText } from '@data/kitchen/recipient-text';

type MealLines = readonly Pick<MealDistributionLineItem, 'mealId' | 'mealNameAr' | 'requested'>[];

function mealTexts(lines: MealLines): readonly string[] {
  const meals = new Map<string, { name: string; servings: number }>();
  for (const l of lines) meals.set(l.mealId, { name: l.mealNameAr ?? '—', servings: (meals.get(l.mealId)?.servings ?? 0) + l.requested });
  return [...meals.values()].map((m) => `${number(m.servings)} ${m.name}`);
}

/** «12 عدس، 3 أرز»: the servings asked for, by meal. */
export function mealsText(lines: MealLines): string {
  return mealTexts(lines).join('، ');
}

/** The most letters the meals take in a row of the list. */
const ROW_LETTERS = 48;

/** The same for one line of a list: whole meals while they fit, and «…» when there are more. The window shows them all. */
export function mealsInRow(lines: MealLines): string {
  const all = mealTexts(lines);
  if (!all.length) return '';
  const fit = all.filter((_, i) => all.slice(0, i + 1).join('، ').length <= ROW_LETTERS);
  if (!fit.length) return `${all[0].slice(0, ROW_LETTERS).trimEnd()}…`;
  return fit.join('، ') + (fit.length < all.length ? '، …' : '');
}
