import type { CountReason, StockCountStatus } from '@data/inventory/models/stock-count.model';
import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';

/**
 * INV2-S8. The stock count's rules as the screens read them — one place, mirrored from the API
 * (`StockCountEndpoints` gates, `StockCount.Create`):
 * - create / edit a Draft: `Inventory.StockCounts.Create`, or `Kitchen.Store.Operate` (the kitchen side of a kitchen store);
 * - an opening count's reason is always `Opening`; a normal count never picks `Opening` or `TransitLoss` (system only);
 * - `Other` needs a reason text.
 */
export type HasPermission = (permission: string) => boolean;

export function canCreateCount(has: HasPermission): boolean {
  return has('Inventory.StockCounts.Create') || has('Kitchen.Store.Operate');
}

/** The reasons a user picks for a normal count, in the order shown. */
export const PICKABLE_COUNT_REASONS: readonly CountReason[] = ['Periodic', 'Damaged', 'Lost', 'Expired', 'DataEntry', 'Other'];

const STATUS_VARIANT: Readonly<Record<StockCountStatus, PillVariant>> = {
  Draft: 'archived',
  Submitted: 'success',
  Cancelled: 'danger',
};

export function stockCountStatusPill(status: string): { readonly variant: PillVariant; readonly label: string } {
  return { variant: STATUS_VARIANT[status as StockCountStatus] ?? 'neutral', label: enumLabel('stockCountStatus', status) };
}

/** Counted − system, or null while the row is not counted. */
export function countDifference(system: number, counted: number | null): number | null {
  return counted === null ? null : Math.round((counted - system) * 1000) / 1000;
}
