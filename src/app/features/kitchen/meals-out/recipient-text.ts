import type { MealDistributionSummary } from '@data/kitchen/models/kv2.model';

/** Who a distribution goes to, in words (the list cell and the record window share it). */
export function recipientText(
  row: Pick<MealDistributionSummary, 'mode' | 'destinationNameAr' | 'recipientNote' | 'lines'>,
): string {
  if (row.mode === 'Destination') return row.destinationNameAr ?? '—';
  if (row.mode === 'Bulk') return row.recipientNote || '—';
  const families = new Set(row.lines.map((l) => l.familyId).filter((id) => !!id));
  return families.size ? `${families.size} أسرة` : '—';
}
