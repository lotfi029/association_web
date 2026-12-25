import type { MealDistributionLineItem, MealDistributionSummary } from '@data/kitchen/models/kv2.model';
import { number } from '@core/format/format';

/** «وأسرة أخرى», «و3 أسر أخرى»: the receivers after the first one. */
function otherFamilies(n: number): string {
  if (n === 1) return ' وأسرة أخرى';
  if (n === 2) return ' وأسرتان أخريان';
  return n <= 10 ? ` و${n} أسر أخرى` : ` و${n} أسرة أخرى`;
}

function otherSponsors(n: number): string {
  if (n === 1) return ' وكفيل آخر';
  if (n === 2) return ' وكفيلان آخران';
  return n <= 10 ? ` و${n} كفلاء آخرين` : ` و${n} كفيلًا آخر`;
}

/** Who a hand-out goes to, in words (its row and its window share it): the first receiver by name, then how many others.
 * `familyName` answers null while a name is loading. */
export function recipientText(row: Pick<MealDistributionSummary, 'mode' | 'recipientNote' | 'lines'>, familyName: (id: string) => string | null): string {
  if (row.mode === 'Bulk') return row.recipientNote || '—';
  if (row.mode === 'Sponsor') {
    const sponsors = new Map(row.lines.filter((l) => l.supplierId).map((l) => [l.supplierId, l.supplierNameAr]));
    return sponsors.size ? ([...sponsors.values()][0] ?? '—') + (sponsors.size > 1 ? otherSponsors(sponsors.size - 1) : '') : '—';
  }
  const families = [...new Set(row.lines.map((l) => l.familyId).filter((id): id is string => !!id))];
  return families.length ? (familyName(families[0]) ?? '—') + (families.length > 1 ? otherFamilies(families.length - 1) : '') : '—';
}

/** «12 عدس، 3 أرز»: the servings asked for, by meal. */
export function mealsText(lines: readonly Pick<MealDistributionLineItem, 'mealId' | 'mealNameAr' | 'requested'>[]): string {
  const meals = new Map<string, { name: string; servings: number }>();
  for (const l of lines) meals.set(l.mealId, { name: l.mealNameAr ?? '—', servings: (meals.get(l.mealId)?.servings ?? 0) + l.requested });
  return [...meals.values()].map((m) => `${number(m.servings)} ${m.name}`).join('، ');
}
