import { number as formatNumber } from '@core/format/format';
import type { RetirementSummary } from '@data/inventory/models/lending.model';
import type { PillVariant } from '@ui/pill/pill';

/** A form of a request: «تكهين», which carries it out, and «إلغاء الطلب». */
export type RetirementForm = 'retire' | 'cancel';

export function requestStatusVariant(status: RetirementSummary['status']): PillVariant {
  switch (status) {
    case 'Pending':
      return 'warning';
    case 'Approved':
      return 'success';
    case 'Rejected':
      return 'danger';
    default:
      return 'archived';
  }
}

/** What a request takes out: «سرير طبي، كرسي متحرك ×2». */
export function requestItems(r: Pick<RetirementSummary, 'items'>): string {
  return r.items.map((i) => (i.quantity === 1 ? i.nameAr : `${i.nameAr} ×${formatNumber(i.quantity)}`)).join('، ') || '—';
}

/** The same, for a title: past two items, the first one and how many others. */
export function requestTitle(r: Pick<RetirementSummary, 'items'>): string {
  const others = r.items.length - 1;
  if (others < 2) return requestItems(r);
  return `${requestItems({ items: r.items.slice(0, 1) })} و${others === 2 ? 'صنفان آخران' : others > 10 ? `${others} صنفًا آخر` : `${others} أصناف أخرى`}`;
}

/** `may` = `Inventory.Retirement.Request`. Who asked may take it back; one raised by a return is only carried out. */
export function requestSteps(r: RetirementSummary | null, may: boolean): { readonly retire: boolean; readonly cancel: boolean } {
  const waits = may && r?.status === 'Pending';
  return { retire: waits && r.canDecide, cancel: waits && !!r.isMine && !r.sourceReturnId };
}
