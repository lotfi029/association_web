import type { InstallmentItem, SponsorshipDetail, SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { enumLabel } from '@util/enum-labels';
import type { PillVariant } from '@ui/pill/pill';

/** W10: how a sponsorship and its schedule read on screen (prototype v3.5 `SPST`, `instStatus`, `PRESET`). */

export interface PillInfo {
  readonly variant: PillVariant;
  readonly label: string;
}

const STATUS_VARIANT: Readonly<Record<string, PillVariant>> = {
  Draft: 'archived',
  Active: 'success',
  Suspended: 'warning',
  Completed: 'accent',
  Cancelled: 'archived',
};

export function sponsorshipStatusPill(status: string): PillInfo {
  return { variant: STATUS_VARIANT[status] ?? 'accent', label: enumLabel('sponsorshipStatus', status) };
}

/** «شهري», or «مخصص (كل 10 يوم)» for Custom. */
export function periodicityLabel(s: Pick<SponsorshipSummary, 'preset' | 'intervalUnit' | 'intervalCount'>): string {
  const preset = enumLabel('sponsorshipPreset', s.preset);
  return s.preset === 'Custom' ? `${preset} (كل ${s.intervalCount} ${enumLabel('intervalUnit', s.intervalUnit)})` : preset;
}

/**
 * The schedule row's pill — the server's derived `paymentStatus` and `isOverdue` (never recomputed here), plus «قادم» for an
 * unpaid open installment not yet due (prototype `instStatus`). Overdue wins over partly paid, as in the prototype.
 */
export function installmentPill(i: InstallmentItem, today: string): PillInfo {
  if (i.state !== 'Open') return { variant: 'archived', label: enumLabel('installmentPaymentStatus', i.paymentStatus) };
  if (i.paymentStatus === 'Paid') return { variant: 'success', label: enumLabel('installmentPaymentStatus', 'Paid') };
  if (i.isOverdue) return { variant: 'danger', label: 'متأخر' };
  if (i.paymentStatus === 'PartiallyPaid') return { variant: 'warning', label: enumLabel('installmentPaymentStatus', 'PartiallyPaid') };
  if (i.dueDate > today) return { variant: 'archived', label: 'قادم' };
  return { variant: 'info', label: 'مستحق' };
}

/** The unpaid part of an open installment (0 for a parked one — it is not expected, O6). */
export function installmentRemaining(i: InstallmentItem): number {
  return i.state === 'Open' ? Math.max(0, round2(i.expectedAmount - i.paidAmount)) : 0;
}

/** What a new payment may still be under the Reject policy: remaining − credit − pending (the server's own check). */
export function payableAmount(d: Pick<SponsorshipDetail, 'totals'>): number {
  return Math.max(0, round2(d.totals.remaining - d.totals.credit - d.totals.pending));
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
