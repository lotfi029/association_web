import type { FamilyAidItem, FamilyAidKind } from '@data/beneficiaries/models/family-aid.model';
import type { PillVariant } from '@ui/pill/pill';
import { formatMonth } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { needState } from '../needs/need-rules';

/** The kind of an aid row, as the design names it. */
export const AID_KIND_LABEL: Readonly<Record<FamilyAidKind, string>> = { Need: 'احتياج', Sponsorship: 'كفالة', Distribution: 'توزيع', Lending: 'إعارة' };

/** What the row is called: a sponsorship payment also says its month. */
export function aidTitle(row: Pick<FamilyAidItem, 'kind' | 'titleAr' | 'dueDate'>): string {
  return row.kind === 'Sponsorship' && row.dueDate ? `${row.titleAr} - ${formatMonth(row.dueDate)}` : row.titleAr;
}

const STATES: Readonly<Record<string, { readonly label: string; readonly tone: PillVariant }>> = {
  'Distribution:Submitted': { label: 'صُرف', tone: 'success' },
  'Distribution:Cancelled': { label: 'ملغى', tone: 'danger' },
  'Distribution:Returned': { label: 'مرتجع', tone: 'neutral' },
  'Lending:Open': { label: 'ما زال لديها', tone: 'info' },
  'Lending:Overdue': { label: 'متأخر الإرجاع', tone: 'danger' },
};
const DELIVERY_TONE: Readonly<Record<string, PillVariant>> = { Delivered: 'success', NotReceived: 'danger', Pending: 'warning' };

/** Where the row stands. A need reads exactly as in the needs list (`needState`). */
export function aidState(row: Pick<FamilyAidItem, 'kind' | 'state' | 'outcomeAr' | 'need'>): { readonly label: string; readonly tone: PillVariant } {
  if (row.need) return needState(row.need);
  if (row.kind === 'Sponsorship') return { label: enumLabel('spnDelivery', row.state), tone: DELIVERY_TONE[row.state] ?? 'neutral' };
  return STATES[`${row.kind}:${row.state}`] ?? { label: row.outcomeAr ?? '—', tone: 'neutral' };
}
