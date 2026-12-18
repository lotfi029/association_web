import type { PillVariant } from '@ui/pill/pill';
import type { PartyPocket, PartyStatus, PartyType } from '@data/finance/models/party-account.model';

/** The free pocket's name (a pocket with no sponsorship). */
export const FREE_POCKET = 'رصيد حر';

/** «رصيد حر», or the sponsorship's number and name. */
export function pocketLabel(p: Pick<PartyPocket, 'sponsorshipId' | 'sponsorshipNumber' | 'sponsorshipNameAr'>): string {
  if (!p.sponsorshipId) return FREE_POCKET;
  return [p.sponsorshipNumber, p.sponsorshipNameAr].filter(Boolean).join(' — ') || '—';
}

/** The account status pill (STATUS_MAP stays shared and untouched - the C6 convention). */
export function partyStatusPill(status: PartyStatus): PillVariant {
  return status === 'Closed' ? 'archived' : 'success';
}

export function partyTypePill(type: PartyType): PillVariant {
  return type === 'Sponsor' ? 'info' : type === 'Family' ? 'accent' : 'neutral';
}

/** A pocket's key (fund + sponsorship; the free pocket has none). */
export function pocketKey(fundId: string, sponsorshipId: string | null): string {
  return `${fundId}|${sponsorshipId ?? ''}`;
}
