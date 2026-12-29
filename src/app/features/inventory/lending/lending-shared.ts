import { computed, inject, type Signal } from '@angular/core';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import type { PillVariant } from '@ui/pill/pill';
import type { FieldOption } from '@ui/field/field';
import { enumOptions } from '@util/enum-labels';
import type {
  LendingStatus,
  LendingSummary,
  UnitStatus,
} from '@data/inventory/models/lending.model';

/** LR: the status pill colours (local - `STATUS_MAP` stays untouched, the R2W rule). */
export function unitStatusVariant(status: UnitStatus): PillVariant {
  switch (status) {
    case 'Available':
      return 'success';
    case 'OnLoan':
      return 'info';
    case 'UnderMaintenance':
      return 'warning';
    case 'PendingRetirement':
      return 'danger';
    default:
      return 'archived';
  }
}

export function lendingStatusVariant(status: LendingStatus): PillVariant {
  switch (status) {
    case 'Active':
      return 'info';
    case 'PartiallyReturned':
      return 'warning';
    case 'Returned':
      return 'success';
    case 'Cancelled':
      return 'archived';
    default:
      return 'neutral';
  }
}

/** The due badge of plan §7.3: في الموعد · قرب الموعد · متأخرة · مفتوحة منذ مدة طويلة (Open loans are never overdue - D8). */
export function dueBadge(
  row: Pick<LendingSummary, 'isOverdue' | 'isDueSoon' | 'isOpenFollowUp' | 'status' | 'periodType'>,
): { readonly label: string; readonly variant: PillVariant } | null {
  if (row.status !== 'Active' && row.status !== 'PartiallyReturned') return null;
  if (row.isOverdue) return { label: 'متأخرة', variant: 'danger' };
  if (row.isDueSoon) return { label: 'قرب الموعد', variant: 'warning' };
  if (row.isOpenFollowUp) return { label: 'مفتوحة منذ مدة طويلة', variant: 'warning' };
  return row.periodType === 'Open'
    ? { label: 'مفتوحة', variant: 'accent' }
    : { label: 'في الموعد', variant: 'success' };
}

/** The warehouses this person may lend from and take back into: active, not the kitchen's, and one they work in. */
export function lendingWarehouses(scope: ScopeStore): readonly FieldOption[] {
  return scope
    .warehouseScope()
    .warehouses.filter((w) => w.isActive && !w.isKitchenStore && scope.canOperateWarehouse(w.id))
    .map((w) => ({ value: w.id, label: w.nameAr }));
}

export const CONDITION_OPTIONS: readonly FieldOption[] = enumOptions('unitCondition');
export const UNIT_STATUS_OPTIONS: readonly FieldOption[] = enumOptions('unitStatus').filter(
  (o) => o.value !== 'Voided',
);
export const LENDING_STATUS_OPTIONS: readonly FieldOption[] = enumOptions('lendingStatus');
export const RETIREMENT_REASON_OPTIONS: readonly FieldOption[] = enumOptions('retirementReason');
export const DISPOSAL_OPTIONS: readonly FieldOption[] = enumOptions('disposalMethod');
export const RETURN_OUTCOME_OPTIONS: readonly FieldOption[] = enumOptions('returnOutcome');

/** The name of a warehouse of the person's own, or one the reference lists know; «—» until it is there. Call it in an injection context. */
export function warehouseNames(): (id: string) => string {
  const scope = inject(ScopeStore);
  const reference = inject(ReferenceStore);
  scope.ensureWarehouseScopeLoaded();
  return (id) => scope.warehouseScope().warehouses.find((w) => w.id === id)?.nameAr ?? reference.warehouses().get(id)?.nameAr ?? '—';
}

/** `lendingWarehouses`, read when they are in. Call it in an injection context. */
export function ownWarehouses(): Signal<readonly FieldOption[]> {
  const scope = inject(ScopeStore);
  scope.ensureWarehouseScopeLoaded();
  return computed(() => lendingWarehouses(scope));
}

/** The warehouse a form starts on: the one the page shows when it is one of `options`, else the first. */
export function firstWarehouse(options: readonly FieldOption[], shown: string | null): string {
  return options.find((o) => o.value === shown)?.value ?? options[0]?.value ?? '';
}
