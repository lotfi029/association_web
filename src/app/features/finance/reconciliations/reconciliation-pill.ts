import { enumLabel } from '@util/enum-labels';
import type { PillVariant } from '@ui/pill/pill';

/** W11: the status pill of a reconciliation (prototype `stP`: PendingApproval reads as submitted, amber). */
export function reconciliationPill(status: string): { readonly variant: PillVariant; readonly label: string } {
  const variant: PillVariant =
    status === 'Approved' ? 'success' : status === 'PendingApproval' ? 'warning' : status === 'Cancelled' ? 'archived' : 'info';
  return { variant, label: enumLabel('reconciliationStatus', status) };
}
