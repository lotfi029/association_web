import { FAMILY_STATUS_LABELS, type FamilyStatus } from '@data/beneficiaries/models/beneficiary.model';
import type { PillVariant } from '@ui/pill/pill';

/**
 * FC-FIX-2 (W-H1): the one family-status pill - the four states (schema v5 §6), never `isActive` (true for every state
 * but Inactive, D-3), so a Waiting or Suspended family never reads «نشطة».
 */
export function familyStatusVariant(status: FamilyStatus): PillVariant {
  return status === 'Active' ? 'success' : status === 'Waiting' ? 'warning' : status === 'Suspended' ? 'danger' : 'archived';
}

export function familyStatusLabel(status: FamilyStatus): string {
  return FAMILY_STATUS_LABELS[status];
}
