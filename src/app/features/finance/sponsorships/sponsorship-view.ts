import type { InstallmentItem, SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { formatDateOnly, formatMonth } from '@util/date';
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

/** BS-W5a: the month statuses (Detail.dc.html «جدول الشهور» plus K3's «مستحق»; BS-W7 C-3 «مدفوع جزئيًا مقدمًا»). The key
 * order is the legend's order. */
export type MonthStatus = 'paid' | 'advance' | 'partAdvance' | 'late' | 'notStarted' | 'due' | 'suspended' | 'cancelled' | 'waived';

export const MONTH_STATUS: Readonly<Record<MonthStatus, PillInfo>> = {
  paid: { variant: 'success', label: 'مدفوع' },
  advance: { variant: 'accent', label: 'مدفوع مقدمًا' },
  partAdvance: { variant: 'accent', label: 'مدفوع جزئيًا مقدمًا' },
  late: { variant: 'warning', label: 'متأخر' },
  notStarted: { variant: 'neutral', label: 'لم يبدأ' },
  due: { variant: 'info', label: 'مستحق' },
  suspended: { variant: 'archived', label: 'موقوف' },
  cancelled: { variant: 'archived', label: 'ملغى' },
  waived: { variant: 'archived', label: 'معفى' },
};

/**
 * BS-W5a: one installment's month status, from the API's fields only — the stored `state`, the paid / expected amounts, the
 * server's `isOverdue` (BS-A9 D1: the one late rule; never recomputed here) and `periodStart` against today (Cairo):
 * - a parked row reads its state: موقوف / ملغى / معفى;
 * - fully paid: «مدفوع مقدمًا» when its period hasn't started, else «مدفوع»;
 * - `isOverdue` → «متأخر» (started, not fully paid, past the sponsor's grace — a pending payment doesn't clear it);
 * - not started and paid in part (0 < paid < expected) → «مدفوع جزئيًا مقدمًا» (BS-W7 C-3);
 * - not started and unpaid → «لم يبدأ»;
 * - started, not fully paid, not late → «مستحق» (K3: inside a sponsor's own grace days; unreachable at the global 0).
 */
export function monthStatus(i: Pick<InstallmentItem, 'state' | 'paidAmount' | 'expectedAmount' | 'isOverdue' | 'periodStart'>, today: string): MonthStatus {
  if (i.state === 'Suspended') return 'suspended';
  if (i.state === 'Cancelled') return 'cancelled';
  if (i.state === 'Waived') return 'waived';
  const started = i.periodStart <= today;
  if (i.paidAmount >= i.expectedAmount) return started ? 'paid' : 'advance';
  if (i.isOverdue) return 'late';
  if (started) return 'due';
  return i.paidAmount > 0 ? 'partAdvance' : 'notStarted';
}

/** The month grid's legend: the statuses a schedule shows, once each, in `MONTH_STATUS` key order. */
export function monthLegend(statuses: Iterable<MonthStatus>): readonly PillInfo[] {
  const present = new Set(statuses);
  return (Object.keys(MONTH_STATUS) as MonthStatus[]).filter((s) => present.has(s)).map((s) => MONTH_STATUS[s]);
}

/** The schedule row's pill (the table view and the month card): `MONTH_STATUS[monthStatus(i, today)]`. */
export function installmentPill(i: InstallmentItem, today: string): PillInfo {
  return MONTH_STATUS[monthStatus(i, today)];
}

/** A month card's title: «أكتوبر 2026» for a monthly-or-longer period, «الفترة 7» for weekly / day-based ones. */
export function monthTitle(i: Pick<InstallmentItem, 'seqNo' | 'periodStart'>, s: Pick<SponsorshipSummary, 'preset' | 'intervalUnit'>): string {
  const short = s.preset === 'Weekly' || (s.preset === 'Custom' && (s.intervalUnit === 'Day' || s.intervalUnit === 'Week'));
  return short ? `الفترة ${i.seqNo}` : formatMonth(i.periodStart.slice(0, 7));
}

/** «مفتوحة المدة · من 01/01/2026» or «01/01/2026 — 31/12/2026». */
export function periodText(s: Pick<SponsorshipSummary, 'startDate' | 'endDate'>): string {
  return s.endDate ? `${formatDateOnly(s.startDate)} — ${formatDateOnly(s.endDate)}` : `من ${formatDateOnly(s.startDate)} · مفتوحة المدة`;
}

/** The unpaid part of an open installment (0 for a parked one — it is not expected, O6). */
export function installmentRemaining(i: InstallmentItem): number {
  return i.state === 'Open' ? Math.max(0, round2(i.expectedAmount - i.paidAmount)) : 0;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
