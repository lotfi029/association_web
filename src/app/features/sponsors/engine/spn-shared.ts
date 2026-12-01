import { HttpErrorResponse } from '@angular/common/http';
import type { PillVariant } from '@ui/pill/pill';
import type { FieldOption } from '@ui/field/field';
import { enumLabel, type EnumKind } from '@util/enum-labels';
import type { SpnExportFormat } from '@data/sponsors/models/spn.model';

/** SPN screens: the Arabic words come from `util/enum-labels.ts` (`spn*` groups); the pill tones live here, once. */
export function spnLabel(group: EnumKind, value: string | null | undefined): string {
  return value ? enumLabel(group, value) : '—';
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
