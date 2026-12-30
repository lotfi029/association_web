import type { SpnNeedSummary, SpnSponsorshipDetail } from '@data/sponsors/models/spn.model';
import type { FieldOption } from '@ui/field/field';

/** On whom a need is put when it is linked to this sponsorship: the sponsor of a direct one; of a batch, its balance or a member who
 * answers for needs of his own. */
export function assignMemberOptions(d: SpnSponsorshipDetail | null): readonly FieldOption[] {
  if (!d) return [];
  const active = d.members.filter((m) => m.status === 'Active');
  if (d.sponsorship.type === 'Direct') return active.map((m) => ({ value: m.id, label: m.supplierNameAr ?? '—' }));
  return [
    { value: '', label: 'رصيد الكفالة (الأعضاء بالمبلغ الثابت)' },
    ...active.filter((m) => m.share === 'Responsible').map((m) => ({ value: m.id, label: `${m.supplierNameAr ?? '—'} — مسؤول` })),
  ];
}

/** SPN-R (A2): a sponsor never sponsors himself. The API refuses such a link (`Spn.SelfSponsorship`), whoever of the members carries it. */
export function sponsorsHimself(need: SpnNeedSummary, d: SpnSponsorshipDetail | null): boolean {
  return need.recipient.kind === 'Sponsor' && !!d?.members.some((m) => m.supplierId === need.recipient.id);
}
