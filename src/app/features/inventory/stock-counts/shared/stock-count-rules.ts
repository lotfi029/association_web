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

/** The part of a count row the add rule reads. */
export interface CountRowKey {
  readonly key: string;
  readonly productId: string;
  readonly batchId: string | null;
  /** UOM: a row is (product, batch, unit). */
  readonly unitId?: string | null;
}

/**
 * Why a product can't be added to an opening count, or null. Mirrors `UpdateStockCountHandler`: a row added here has no
 * batch, and the count already holding a `(product, no batch)` row refuses it (`StockCount.DuplicateLine`); a lendable
 * product is counted by its units, never here (`Product.IsLendable`). A tracked product held only in batches can take one
 * «دفعة جديدة» row. UOM: rows are per (product, batch, unit), so the same product can be added again in another unit.
 */
export function addRowBlock(
  rows: readonly CountRowKey[],
  productId: string,
  isLendable: boolean | undefined,
  unitId: string | null = null,
): { readonly reason: 'lendable' } | { readonly reason: 'exists'; readonly key: string } | null {
  if (isLendable) return { reason: 'lendable' };
  const existing = rows.find((r) => r.productId === productId && r.batchId === null && (r.unitId ?? null) === unitId);
  return existing ? { reason: 'exists', key: existing.key } : null;
}


/** True while a row takes a new batch's number and expiry: an opening count's row with no batch, of a product that is not
 * known to be untracked (the API ignores both for an untracked product — `ApplyUntrackedCountAsync`). */
export function takesNewBatch(opening: boolean, batchId: string | null, isBatchTracked: boolean | undefined): boolean {
  return opening && batchId === null && isBatchTracked !== false;
}

/**
 * The Arabic message for a count 409 whose `detail` names a product by id (`args[0]`), built from the product's name and
 * the row's batch text — never the GUID. UOM: the API appends the row's unit id (`args[2]` for a duplicate line); RVF-LOW
 * (W2) names it too, since one item can be counted once per unit. Null for any other code, or when the args are missing.
 */
export function countProblemMessage(
  code: string,
  args: readonly string[] | undefined,
  productName: (productId: string) => string,
  batchText: (productId: string, batchId: string | null) => string,
  unitName: (unitId: string) => string = () => '',
): { readonly message: string; readonly productId: string; readonly batchId: string | null; readonly unitId: string | null } | null {
  const productId = args?.[0];
  if (!productId) return null;
  const name = productName(productId);
  if (code === 'StockCount.DuplicateLine') {
    const batchId = args[1] && args[1] !== '-' ? args[1] : null;
    const unitId = args[2] && args[2] !== '-' ? args[2] : null;
    const unit = unitId ? unitName(unitId) : '';
    return {
      message: `الصنف «${name}» (${batchText(productId, batchId)}${unit ? `، بوحدة «${unit}»` : ''}) له سطر آخر في هذا الجرد — أدخل كميته في سطر واحد.`,
      productId,
      batchId,
      unitId,
    };
  }
  if (code === 'StockCount.StockChangedSinceCount') {
    return {
      message: `تغيّر رصيد الصنف «${name}» في المخزن منذ تحميل الجرد، فلا يُرحَّل برصيد قديم — ابدأ جردًا جديدًا.`,
      productId,
      batchId: null,
      unitId: null,
    };
  }
  return null;
}
