import type { LendableUnitDetail } from '@data/inventory/models/lending.model';

/** A form of a device: into maintenance and out of it, its condition, and «عُثر عليه». */
export type DeviceForm = 'repair' | 'repaired' | 'condition' | 'found';

export interface DeviceStep {
  readonly form: DeviceForm;
  readonly label: string;
}

/** What a device in this state may be asked for: its main step, the others, and a retirement request. */
export interface DeviceSteps {
  readonly main: DeviceStep | null;
  readonly others: readonly DeviceStep[];
  readonly retire: boolean;
  /** The request it waits for, to open. */
  readonly request: string | null;
}

/** `manage` = `Inventory.Lending.Manage`, `retire` = `Inventory.Retirement.Request`. A device with a family changes only by its return. */
export function deviceSteps(d: LendableUnitDetail | null, may: { readonly manage: boolean; readonly retire: boolean }): DeviceSteps {
  const status = d?.unit.status;
  const here = status === 'Available' || status === 'UnderMaintenance';
  const main: DeviceStep | null = !may.manage
    ? null
    : status === 'UnderMaintenance'
      ? { form: 'repaired', label: 'انتهت الصيانة' }
      : d?.canBeFound
        ? { form: 'found', label: 'عُثر عليه' }
        : null;
  const others: readonly DeviceStep[] = [
    ...(may.manage && status === 'Available' ? [{ form: 'repair', label: 'إلى الصيانة' } as const] : []),
    ...(may.manage && here ? [{ form: 'condition', label: 'تعديل الحالة الفنية' } as const] : []),
  ];
  return { main, others, retire: may.retire && here, request: may.retire ? (d?.retirementRequestId ?? null) : null };
}
