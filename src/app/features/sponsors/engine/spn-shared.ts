import { HttpErrorResponse } from '@angular/common/http';
import type { PillVariant } from '@ui/pill/pill';
import type { FieldOption } from '@ui/field/field';
import { enumLabel, type EnumKind } from '@util/enum-labels';
import type { SpnExportFormat, SpnRecipient } from '@data/sponsors/models/spn.model';

/** SPN screens: the Arabic words come from `util/enum-labels.ts` (`spn*` groups); the pill tones live here, once. */
export function spnLabel(group: EnumKind, value: string | null | undefined): string {
  return value ? enumLabel(group, value) : '—';
}

/** SPN-R: one recipient label - «BEN_… اسم الأسرة» or «كفيل: الاسم». */
export function recipientText(r: SpnRecipient | null | undefined): string {
  if (!r) return '—';
  if (r.kind === 'Sponsor') return `كفيل: ${r.nameAr ?? '—'}`;
  return `${r.number ?? ''} ${r.nameAr ?? ''}`.trim() || '—';
}

/** SPN-R: where a recipient's page is - the family page, or the sponsor page. */
export function recipientLink(r: SpnRecipient | null | undefined): readonly string[] | null {
  if (!r) return null;
  return r.kind === 'Sponsor' ? ['/sponsors', r.id] : ['/beneficiaries', r.id];
}

export function needStatusVariant(s: string): PillVariant {
  switch (s) {
    case 'Approved':
      return 'info';
    case 'Sponsored':
      return 'success';
    case 'PendingApproval':
      return 'warning';
    case 'Ended':
    case 'Cancelled':
      return 'archived';
    default:
      return 'neutral';
  }
}

export function sponsorshipStatusVariant(s: string): PillVariant {
  return s === 'Active' ? 'success' : s === 'Suspended' ? 'warning' : s === 'Closed' ? 'archived' : 'neutral';
}

export function paymentStatusVariant(s: string): PillVariant {
  return s === 'Approved' ? 'success' : s === 'Pending' ? 'warning' : s === 'Rejected' ? 'danger' : 'archived';
}

/** PTY: an SPN document's Finance state pill - posted, waiting, refused/cancelled in Finance, reversed. */
export function financeStateVariant(s: string | null | undefined): PillVariant {
  switch (s) {
    case 'Posted':
      return 'success';
    case 'Waiting':
      return 'warning';
    case 'Rejected':
    case 'Cancelled':
      return 'danger';
    default:
      return 'archived';
  }
}

export function orderStatusVariant(s: string): PillVariant {
  switch (s) {
    case 'Prepared':
      return 'warning';
    case 'Approved':
      return 'info';
    case 'Executed':
      return 'accent';
    case 'Completed':
      return 'success';
    default:
      return 'archived';
  }
}

export function fundingVariant(s: string): PillVariant {
  return s === 'Member' ? 'success' : s === 'Pool' ? 'info' : s === 'Advance' ? 'warning' : 'danger';
}

export function deliveryVariant(s: string): PillVariant {
  return s === 'Delivered' ? 'success' : s === 'NotReceived' ? 'danger' : 'neutral';
}

export function options(group: EnumKind, values: readonly string[]): readonly FieldOption[] {
  return values.map((v) => ({ value: v, label: enumLabel(group, v) }));
}

export const EXPORT_FORMATS: readonly { readonly id: SpnExportFormat; readonly label: string }[] = [
  { id: 'xlsx', label: 'إكسل' },
  { id: 'pdf', label: 'بي دي إف' },
  { id: 'docx', label: 'وورد' },
  { id: 'csv', label: 'CSV' },
];

export const PAGE_SIZE = 20;

/** An HTTP error, or null for anything else (a failed read is shown on its own line). */
export function httpError(e: unknown): HttpErrorResponse | null {
  return e instanceof HttpErrorResponse ? e : null;
}
