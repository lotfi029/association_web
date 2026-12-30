import { countAr } from '@util/date';

/** «خلال 24 ساعة»: how near its end a batch of meals is counted, by the kitchen's setting (association_docs#301). An older API says none: 24. */
export function withinHours(hours: number | undefined): string {
  return `خلال ${hours === 1 ? 'ساعة واحدة' : countAr(hours ?? 24, 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;
}
